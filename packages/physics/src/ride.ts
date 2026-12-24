// The ride: what bumps, kerbs, crests and dips do to the wheels and the body. Four wheels, each on its own tyre spring
// under its own suspension, and the body above them in heave, pitch and roll (the usual seven-freedom ride model).
//
// It is kept apart from chassis.ts, which works out the loads of a car on a smooth road: the suspension is close to
// linear, so what the road's height adds can be worked out on its own and added to each wheel's load. On a level road
// it adds nothing and does no work. Heights are absolute, so a hill the car stands on adds nothing either, a dip
// presses the car down, a crest lightens it, and one taken too fast leaves the wheels in the air.
//
// Runs inside the step: plain arithmetic, nothing allocated.
import type { VehicleState } from './types';

/** Layout of VehicleState.ride. */
export const RIDE_SIZE = 19;
const MODE = 0;                    // 0 not placed yet, 1 on level ground at height 0, 2 at work
const Z = 1, PITCH = 2, ROLL = 3;  // the body: m up, rad nose down, rad right side down
const VZ = 4, VPITCH = 5, VROLL = 6;
const WHEEL = 7;                   // four wheel heights, m
const VWHEEL = 11;                 // and their speeds, m/s
const ROAD = 15;                   // the road as each tyre feels it, m

/**
 * A tyre bridges what is shorter than its contact patch: the road it feels follows the road under it over this many
 * metres rolled, so a kerb's square edge is a short ramp to it.
 */
export const ENVELOPE = 0.12;
/** Damping of a tyre against its own spring, as a share of critical for the wheel: small, but it stops wheel hop for ever. */
export const TYRE_DAMPING = 0.05;
/** A bump stop's stiffness over the spring's. */
export const STOP_STIFFNESS = 8;
/** Share of a bump stop's force left as it lets go again. */
export const STOP_RETURN = 0.3;
/** A change of road height under a wheel this big in one substep, m, is not a bump: the car was moved, or the world has a gap. */
export const ROAD_JUMP = 0.6;

const force = new Float64Array(4);

/**
 * Adds to s.wheelLoad what the road's height under each wheel does, and moves the wheels and the body's ride by h
 * seconds. height: the road under each wheel, m; posX, posY: where the wheels sit on the body, m. s.wheelLoad must
 * hold the loads of the car on a smooth road (chassis.ts wheelLoads).
 */
export function rideStep(s: VehicleState, height: Float64Array, posX: Float64Array, posY: Float64Array, h: number): void {
  const q = s.ride, c = s.model.chassis;
  if (q[MODE] !== 2) {
    const level = height[0] === 0 && height[1] === 0 && height[2] === 0 && height[3] === 0;
    if (level) { q[MODE] = 1; return; }
    // The first look at the road: a car just placed stands on it as it is. One that was on the level meets a bump.
    if (q[MODE] === 0) settle(s, height);
    q[MODE] = 2;
  }
  for (let i = 0; i < 4; i++) {
    const d = height[i] - q[ROAD + i];
    if (!(d < ROAD_JUMP && d > -ROAD_JUMP)) { settle(s, height); break; }
  }

  const speed = s.u < 0 ? -s.u : s.u, side = s.v < 0 ? -s.v : s.v;
  const rolled = (speed + side) * h;
  const follow = rolled / (ENVELOPE + rolled);

  let lift = 0, nose = 0, lean = 0;
  // Each corner's suspension, from the wheel's height against the body's above it.
  for (let i = 0; i < 4; i++) {
    const front = i < 2;
    const x = posX[i], y = posY[i];
    const squash = q[WHEEL + i] - (q[Z] - q[PITCH] * x + q[ROLL] * y);
    const rate = q[VWHEEL + i] - (q[VZ] - q[VPITCH] * x + q[VROLL] * y);
    const k = front ? c.springFront : c.springRear;
    let f = k * squash + (front ? c.damperFront : c.damperRear) * rate;
    // The stops see the whole travel: the ride's and what cornering, braking and downforce have already used.
    const used = squash - (s.heave - s.pitch * x + s.roll * y);
    // A stop is rubber: it gives back little of what it takes in, so a hard landing thumps rather than bounces.
    if (used > c.bumpTravel) f += STOP_STIFFNESS * k * (used - c.bumpTravel) * (rate < 0 ? STOP_RETURN : 1);
    else if (used < -c.droopTravel) f += STOP_STIFFNESS * k * (used + c.droopTravel);
    force[i] = f;
  }
  // The anti-roll bars, twisted by the difference across each axle.
  for (let a = 0; a < 4; a += 2) {
    const t = a === 0 ? c.trackFront : c.trackRear;
    if (!(t > 0)) continue;
    const twist = ((q[WHEEL + a] - q[WHEEL + a + 1]) / t) - q[ROLL];
    const f = (a === 0 ? c.arbFront : c.arbRear) * twist / t;
    force[a] += f; force[a + 1] -= f;
  }

  for (let i = 0; i < 4; i++) {
    const front = i < 2;
    q[ROAD + i] += follow * (height[i] - q[ROAD + i]);
    const mu = 0.5 * (front ? c.unsprungFront : c.unsprungRear);
    // A tyre's vertical spring: about 55 N/m for each newton it is built to carry (4 kN: 220 kN/m).
    const kt = TYRE_RATE_PER_LOAD * (front ? s.model.tyreFront.fz0 : s.model.tyreRear.fz0);
    const ct = 2 * TYRE_DAMPING * Math.sqrt(kt * mu);
    let push = kt * (q[ROAD + i] - q[WHEEL + i]) - ct * q[VWHEEL + i];
    // A tyre only pushes: at worst it takes off all the load there was, and the wheel is in the air.
    const load = s.wheelLoad[i];
    if (push < -load) push = -load;
    s.wheelLoad[i] = load + push;
    if (mu > 0) q[VWHEEL + i] += h * (push - force[i]) / mu;
    lift += force[i]; nose -= force[i] * posX[i]; lean += force[i] * posY[i];
  }
  if (c.sprungMass > 0) q[VZ] += h * lift / c.sprungMass;
  if (c.iyy > 0) q[VPITCH] += h * nose / c.iyy;
  if (c.ixx > 0) q[VROLL] += h * lean / c.ixx;
  q[Z] += q[VZ] * h; q[PITCH] += q[VPITCH] * h; q[ROLL] += q[VROLL] * h;
  for (let i = 0; i < 4; i++) q[WHEEL + i] += q[VWHEEL + i] * h;
}

/** A tyre's vertical stiffness per newton of its reference load, 1/m. */
export const TYRE_RATE_PER_LOAD = 55;

// Stands the car on the road as it lies: every wheel on it, the body level with the plane through the four.
function settle(s: VehicleState, height: Float64Array): void {
  const q = s.ride, c = s.model.chassis;
  const L = c.a + c.b;
  const front = 0.5 * (height[0] + height[1]), rear = 0.5 * (height[2] + height[3]);
  for (let i = 0; i < RIDE_SIZE; i++) q[i] = 0;
  q[MODE] = 2;
  const nose = L > 0 ? (rear - front) / L : 0;
  q[PITCH] = nose;
  q[Z] = front + nose * c.a;
  const tilt = (c.trackFront > 0 ? (height[0] - height[1]) / c.trackFront : 0) + (c.trackRear > 0 ? (height[2] - height[3]) / c.trackRear : 0);
  q[ROLL] = 0.5 * tilt;
  // Already moving with the slope, so that a car placed at speed on a hill is not thrown off it.
  const climb = -nose * s.u;
  q[VZ] = climb;
  for (let i = 0; i < 4; i++) { q[WHEEL + i] = height[i]; q[ROAD + i] = height[i]; q[VWHEEL + i] = climb; }
}

/** How far wheel i's suspension is pressed in from rest, m (negative hangs down), counting the body's own lean and dive. */
export function wheelTravel(s: VehicleState, i: number): number {
  const c = s.model.chassis, q = s.ride;
  const x = i < 2 ? c.a : -c.b, half = 0.5 * (i < 2 ? c.trackFront : c.trackRear), y = i % 2 === 0 ? half : -half;
  return q[WHEEL + i] - (q[Z] - q[PITCH] * x + q[ROLL] * y) - (s.heave - s.pitch * x + s.roll * y);
}
/** The body's height above where it stood at rest on level ground at height 0, m: what a camera and the drawn body follow. */
export function rideHeight(s: VehicleState): number { return s.ride[Z] + s.heave; }
/** The body's pitch (nose down) and roll (right side down) from the road, rad, to add to the state's own. */
export function ridePitch(s: VehicleState): number { return s.ride[PITCH]; }
export function rideRoll(s: VehicleState): number { return s.ride[ROLL]; }
