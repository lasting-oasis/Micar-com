/* The lab's test driver: takes the player's car round a route on the same controls a person has (Input), deciding on every
   physics step, so a run of its is the same run on every screen. It is a measuring tool, not a rival: it keeps to a line, at a
   set share of the car's grip, and says so when it cannot. Metres; no THREE, no DOM. */
import { clamp, NO_INPUT, type Input, type Params, type Vehicle } from '../physics';
import { routePoint, routeProgress, type Route } from '../strip/routes';
import { planSpeed, speedPlan, type SpeedPlan } from '../strip/plan';

const G9 = 9.81;
export type PilotOpts = {
  /** the share of the car's grip it asks for, in bends and on the brakes; default 0.8 */
  effort?: number;
  /** metres to the right of the route it keeps to; default 0 */
  lane?: number;
  /** never faster than this (m/s) */
  top?: number;
};

export class Pilot {
  readonly I: Input = { ...NO_INPUT };
  readonly plan: SpeedPlan;
  /** how far along the route the car is (m; counts on over the laps), and how far from it */
  s: number; d = 0;
  readonly lane: number;
  private readonly top: number;

  constructor(readonly route: Route, V: Vehicle, o: PilotOpts = {}) {
    const mu = V.P.mu * (o.effort ?? .8) * G9; this.lane = o.lane ?? 0; this.top = o.top ?? Infinity;
    this.plan = speedPlan(route, { lat: mu, brake: mu * .85 }, this.lane);
    this.s = routeProgress(route, V.x, V.z, 0, 60).s;
  }

  /** The controls for the next step. One reused object. */
  drive(V: Vehicle): Input {
    const I = this.I, P = V.P, q = routeProgress(this.route, V.x, V.z, this.s, 40); this.s = q.s; this.d = q.d;
    // towards a point on its line, further ahead the faster it goes
    const v = Math.max(0, V.u), ahead = 6 + v * .45, p = routePoint(this.route, this.s + ahead), tx = p.x - p.tz * this.lane, tz = p.z + p.tx * this.lane;
    let e = Math.atan2(tx - V.x, tz - V.z) - V.h; e = Math.atan2(Math.sin(e), Math.cos(e));
    I.steer = steerFor(P, V, 2 * Math.sin(e) / Math.max(4, Math.hypot(tx - V.x, tz - V.z)));
    const want = Math.min(this.top, planSpeed(this.plan, this.s + v * .12)), over = v - want;
    I.back = clamp(over * .5 - .2, 0, 1); I.fwd = I.back > 0 || (Math.abs(I.steer) >= 1 && v > 3) ? 0 : clamp(.35 - over * .8, 0, 1); // with the wheel at its stop more speed would only carry it wide
    // power it cannot put down turns the car round: ease off while the driven wheels spin or the tail is out
    if (V.spinR > .2 || Math.abs(V.beta) > .12) I.fwd *= clamp(1 - V.spinR * .7 - Math.max(0, Math.abs(V.beta) - .12) * 4, .1, 1);
    I.shiftUp = V.gear > 0 && V.gear < P.gears.length && V.shift <= 0 && V.rpm > P.redline * .95; // where the gears are the driver's (a drag); an automatic takes no notice
    return I;
  }
}

/** The steering (-1..1, positive to the right) that makes the car's path bend this sharply (1/m, positive to the left): the inverse of what stepVehicle does with it. */
export function steerFor(P: Params, V: Vehicle, bend: number): number {
  const spd = Math.abs(V.u), dmax = (.62 / (1 + Math.pow(spd / 11, 1.4)) + .03) * P.steerMul, fade = 1 - .6 * Math.min(1, Math.abs(V.beta) / .5), assist = clamp((spd - 3) / 5, 0, 1) * V.beta;
  // the wheel angle of the bend itself, the slip the tyres need to hold it, and a correction for a car that turns more or less than asked
  const yaw = spd * bend, slip = clamp(spd * yaw / (P.mu * G9), -1, 1) * .07, delta = Math.atan(P.L * bend) + slip + (yaw - V.w) * .12;
  return clamp(-(delta - assist) / (dmax * fade), -1, 1);
}
