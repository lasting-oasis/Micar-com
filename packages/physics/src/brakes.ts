// The brakes (DESIGN.md section 6): what the pedal and the handbrake ask of each wheel, and what the ABS unit lets
// through. The unit does two jobs, as real ones do:
//  - ABS: a wheel whose slip runs well past the tyre's braking peak has its pressure dumped until the wheel spins
//    back up, then built again. Past the peak the tyre gives less force and, locked, none to steer with.
//  - Brake-force distribution: a car's fixed front-to-rear bias is right for one deceleration only. Stopping harder,
//    weight moves forward and the rear wheels would lock first, which makes the car swap ends. So a rear wheel whose
//    slip runs past the front's has its pressure held, and trimmed if it keeps going.
// Both go together: with ABS off (or not fitted) the pedal goes straight to the calipers.
// The unit judges slip as a real one does, from each wheel's speed against the road under it. The tyre's own slip
// state lags that by its relaxation length (7 ms at 100 km/h, 36 ms at 18 km/h), and a wheel can lock in less; a unit
// that waited for the tyre would dump late and deep and give back 10 to 25% of the stop of it.
// The handbrake is a separate circuit that the unit does not see, so a handbrake turn still locks the rears.
// Runs inside the step for every wheel: plain arithmetic, nothing allocated.
import type { Controls, VehicleState } from './types';
import { G, dcos, dsin } from './math';
import { peakSlipRatio } from './tyre';
import { fade } from './wear';

/** ABS dumps a wheel's pressure while its braking slip is beyond this many peak slips... */
export const ABS_CUT_SLIP = 1.15;
/** ...and builds it again while the slip is within this many. */
export const ABS_RESTORE_SLIP = 0.6;
/** Time constant, s, of a dump: pressure falls fast through the outlet valve. */
export const ABS_CUT_TAU = 0.03;
/** Time constant, s, of the build back: the pump returns pressure more slowly than the valve lets it out. */
export const ABS_RESTORE_TAU = 0.08;
/**
 * The slip, in peak slips, the unit settles a wheel at between those two: under the peak, so that the tyre keeps grip
 * to steer with, which costs a few percent of the stop. One figure for every car, never set for one. Check: 20 late-model
 * cars with ABS averaged 0.87 to 1.08 g on dry asphalt and concrete (SAE 2023-01-0616), and on the nine cars in
 * data/research with both figures from one tester a stop is about 1.13 times the skidpad g. A unit that worked right
 * through the peak made it 1.20 times, and stopped a sports car at 1.21 g.
 */
export const ABS_AIM_SLIP = 0.8;
/** Time constant, s, of settling there: small steps of the valves, not a dump. */
export const ABS_AIM_TAU = 0.05;
/**
 * Below this wheel speed over the road, m/s, the unit lets the pedal through, as real ones do below 5 to 10 km/h:
 * the wheel-speed signal is too coarse there, and a car held on the brake at rest must stay held.
 */
export const ABS_MIN_SPEED = 2;
/**
 * Brake-force distribution trims a rear wheel's pressure while its slip is past the front axle's, and holds it while
 * the slip is within this many peak slips below that, so the rear settles just under the front instead of cycling.
 */
export const EBD_MARGIN = 0.15;
/** Below this many peak slips a rear tyre is nowhere near locking, and distribution leaves it alone whatever the fronts do. */
export const EBD_FLOOR = 0.3;
/** Time constant, s, of the trim: it corrects a bias, not a lock, so it is gentler than a dump. */
export const EBD_TAU = 0.08;
/**
 * Split grip (one side of the car on ice, wet paint or gravel). Left alone, ABS brakes the gripping side fully and the
 * slippery side hardly at all, and the difference turns the car. Real units hold that back in two ways, and so does this:
 *  - select low: both rear wheels get the pressure the more slippery one can take, so the rear keeps its side grip;
 *  - yaw-moment build-up delay: the gripping front wheel starts from the other's pressure and gains on it over this many
 *    seconds, so that a driver has time to steer against it. (Bosch, Automotive Handbook: "yaw-moment build-up delay".)
 * Both give up some stopping distance on split grip only. A steered car is let through at once (see splitAllowance).
 */
export const SPLIT_BUILD_TIME = 1.2;
/** Yaw rate toward the gripping side, rad/s, past which a car with a yaw sensor (stability control) stops gaining pressure there. */
export const SPLIT_YAW_BAND = 0.03;
/** ...and gives it back in this many seconds per rad/s of yaw beyond the band: 0.1 rad/s over sheds all of it in half a second. */
export const SPLIT_YAW_GAIN = 0.05;
/** Difference in pressure between the front wheels that counts as nothing: left and right cycle out of step by this much. */
export const SPLIT_FLOOR = 0.08;
// A hold factor this close to 1 is 1: the build is asymptotic and "not acting" must be reachable exactly.
const HOLD_FULL = 0.999;

// Moves x toward a target with time constant tau over h seconds, implicitly, so it is stable for any h.
function approach(x: number, target: number, h: number, tau: number): number {
  const k = h / tau;
  return (x + target * k) / (1 + k);
}

/** The share of its force wheel i's brake has left at its disc's heat: all of it unless a race has heat and wear on. */
function faded(s: VehicleState, i: number): number { return s.wearRate > 0 ? fade(s.model.brakes.fadeTemp, s.brakeTemp[i]) : 1; }

function unit(x: number): number { return x > 0 ? (x < 1 ? x : 1) : 0; }

/** The speed of wheel i's centre along the way the wheel points, m/s, from the body's motion and the wheel's steer angle. */
export function wheelRoadSpeed(s: VehicleState, i: number): number {
  const ch = s.model.chassis;
  const front = i < 2;
  const x = front ? ch.a : -ch.b;
  const half = 0.5 * (front ? ch.trackFront : ch.trackRear);
  const y = i === 0 || i === 2 ? half : -half;
  const vx = s.u - s.r * y, vy = s.v + s.r * x;
  const steer = s.wheelSteer[i];
  return steer === 0 ? vx : vx * dcos(steer) + vy * dsin(steer);
}

/**
 * Works out the brake torque at each wheel, N m, from the pedal and the handbrake (both 0 to 1), and lets the car's
 * ABS act on it: per wheel, a slip well past the tyre's braking peak dumps that wheel's pressure (0.03 s) until the
 * slip recovers, then builds it back (0.08 s) and settles it just under the peak, and a rear wheel is held to the front's slip (brake-force
 * distribution). grip is the surface grip under each wheel. Writes s.wheelBrake, s.absHold (the share of pedal
 * torque each wheel is let through) and s.absActive (1 where the unit is holding a braked wheel back).
 */
export function brakeTorques(s: VehicleState, c: Controls, grip: Float64Array, h: number): void {
  const m = s.model, b = m.brakes;
  const pedal = unit(c.brake), hand = unit(c.handbrake);
  const absOn = (m.systems.abs || c.aids) && c.abs;
  // How far the front axle's wheels are slipping under braking, on average: the rears are kept within it.
  let frontSlip = 0;
  if (absOn) {
    frontSlip = 0.5 * (brakingSlip(s, 0, wheelRoadSpeed(s, 0)) + brakingSlip(s, 1, wheelRoadSpeed(s, 1)));
    if (frontSlip < 0) frontSlip = 0;
  }

  if (absOn) splitAllowance(s, pedal, m.systems.esc || c.aids, h);
  for (let i = 0; i < 4; i++) {
    const front = i < 2;
    const pedalTorque = pedal * (front ? b.maxTorqueFront : b.maxTorqueRear) * faded(s, i);
    let hold = s.absHold[i];
    const road = absOn ? wheelRoadSpeed(s, i) : 0;
    if (!absOn) {
      hold = 1;
    } else if (!(pedalTorque > 0) || !(road > ABS_MIN_SPEED || road < -ABS_MIN_SPEED)) {
      // Nothing asked of this wheel, or too slow to judge: the valves go back to letting the pedal through.
      hold = approach(hold, 1, h, ABS_RESTORE_TAU);
    } else {
      const peak = peakSlipRatio(front ? m.tyreFront : m.tyreRear, s.wheelLoad[i], grip[i]);
      const slip = brakingSlip(s, i, road);
      if (slip > ABS_CUT_SLIP * peak) {
        hold = approach(hold, 0, h, ABS_CUT_TAU);
      } else {
        // Brake-force distribution: a rear wheel may slip as much as the front axle, no more. Past that its pressure
        // is trimmed in proportion to how far past it is, so it settles instead of cycling; just under it, held.
        let ref = Infinity;
        if (!front) { const floor = EBD_FLOOR * peak; ref = frontSlip > floor ? frontSlip : floor; }
        if (slip > ref) hold = approach(hold, hold * ref / slip, h, EBD_TAU);
        else if (slip > ref - EBD_MARGIN * peak) { /* held: the inlet valve stays shut */ }
        else if (slip < ABS_RESTORE_SLIP * peak) hold = approach(hold, 1, h, ABS_RESTORE_TAU);
        else { const aim = hold * ABS_AIM_SLIP * peak / slip; hold = approach(hold, aim < 1 ? aim : 1, h, ABS_AIM_TAU); }
      }
    }
    s.absHold[i] = hold > HOLD_FULL ? 1 : hold;
  }
  if (absOn && pedal > 0) { evenOut(s, c, 0); evenOut(s, c, 2); }
  for (let i = 0; i < 4; i++) {
    const front = i < 2;
    const pedalTorque = pedal * (front ? b.maxTorqueFront : b.maxTorqueRear) * faded(s, i);
    const hold = s.absHold[i];
    // The handbrake's own circuit bypasses the unit.
    s.wheelBrake[i] = pedalTorque * hold + (front ? 0 : hand * b.handbrakeTorque);
    s.absActive[i] = hold < 1 && pedalTorque > 0 ? 1 : 0;
  }
}

/**
 * How much more of the pedal one wheel of an axle may have than its partner this substep (s.absSplit, 0 to 1). It starts
 * at nothing when the brakes go on and grows to everything over SPLIT_BUILD_TIME while the wheels differ; a car with a
 * yaw sensor sheds it again while it is turning toward the side that brakes harder. Steering lets the difference
 * through at once, in proportion to the sideways acceleration it asks for: in a corner the outer wheels carry more and
 * must brake more, and a driver already steering against the pull needs no delay.
 */
function splitAllowance(s: VehicleState, pedal: number, yawSensor: boolean, h: number): void {
  if (!(pedal > 0) || !(s.u > ABS_MIN_SPEED || s.u < -ABS_MIN_SPEED)) { s.absSplit = 0; return; }
  const ahead = s.absHold[0] - s.absHold[1];
  const apart = ahead > SPLIT_FLOOR || ahead < -SPLIT_FLOOR;
  let allow = s.absSplit;
  if (!apart && allow === 0) return;
  // Turning toward the side with the higher pressure (left positive), whichever way the car rolls.
  const pull = (ahead > 0 ? s.r : -s.r) * (s.u < 0 ? -1 : 1);
  if (yawSensor && pull > SPLIT_YAW_BAND) allow -= (pull - SPLIT_YAW_BAND) / SPLIT_YAW_GAIN * h;
  else allow += h / SPLIT_BUILD_TIME;
  s.absSplit = unit(allow);
}

// Holds the wheel of an axle (its left wheel l) that has more of the pedal back to its partner's share plus what the
// split allows: at the rear nothing beyond what the steering lets through (select low), at the front the allowance. The
// steering is the driver's own: an aid that holds the car straight against the pull would else let more of the pull through.
function evenOut(s: VehicleState, c: Controls, l: number): void {
  const r = l + 1, a = s.absHold[l], b = s.absHold[r];
  const ch = s.model.chassis;
  const steer = 0.5 * (s.wheelSteer[0] + s.wheelSteer[1]) - c.steerAid * ch.maxSteer;
  const asked = s.u * s.u * (steer < 0 ? -steer : steer) / ((ch.a + ch.b) * G);
  let allow = asked > (l === 0 ? s.absSplit : 0) ? asked : l === 0 ? s.absSplit : 0;
  allow += SPLIT_FLOOR;
  if (a > b + allow) s.absHold[l] = b + allow;
  else if (b > a + allow) s.absHold[r] = a + allow;
}

// How much slower wheel i turns than the road under it (road: wheelRoadSpeed), as a share of the road speed (0
// rolling, 1 locked), the way an ABS unit reads it from its wheel-speed sensor. 0 when the wheel barely moves over the road.
function brakingSlip(s: VehicleState, i: number, road: number): number {
  if (!(road > ABS_MIN_SPEED || road < -ABS_MIN_SPEED)) return 0;
  const radius = i < 2 ? s.model.tyreFront.radius : s.model.tyreRear.radius;
  // (road - omega R) / road: the same in reverse, where both are negative.
  return 1 - s.wheelOmega[i] * radius / road;
}
