// The computer's drivers on the physics core (packages/physics DESIGN.md section 13): the car under each rival is a
// CoreDriver of its own, stepped like the player's, with the same sheet and build. Who drives it is unchanged
// (strip/racer.ts: the line, the passing, the mistakes): this file only says what that driver's hands and feet have to
// know about such a car, and steps it. A rival gets no help the player cannot have: the Standard aids, and nothing that
// depends on how far away the player is. Everybody on the core tows whoever is right behind (physics contact.ts).
import { G, RHO_AIR, draftBehind } from '@micar/physics';
import type { Hull, Wake } from '@micar/physics';
import type { DriveState } from '../driver';
import { clamp, NO_INPUT, type Input, type Vehicle } from '../physics';
import type { AI } from '../strip/ai';
import type { Racer } from '../strip/events';
import { limitsOf, seatedGrip, type Ride, type Rides } from '../strip/racer';
import { CoreDriver } from './driver';
import { coreModelFor, withPower } from './model';

/** Below this road speed (m/s) the brake pedal holds the car and is not kept down, which would select reverse. */
const STOPPED = 0.9;
/** The rear tyres' slip in a bend taken at all the grip there is, rad. */
const REAR_SLIP = 0.08;
/** The share of its standing grip a lap is planned on, sideways. Nine cars hold 0.85 to 0.91 of it round a steady bend (physics lap.ts measureEnvelope); the rest is for changing direction, a tall car's most of all. */
const PLAN_LAT = 0.82;
/** How long a drag opponent has stood staged with its foot down before the lights go: the revs are up. */
const STAGED = 120;

/** One rival's car. */
class CoreRide implements Ride {
  readonly kind = 'core' as const; readonly limits; private readonly J: Input = { ...NO_INPUT };
  constructor(readonly d: CoreDriver) {
    const P = d.V.P, a = d.core.model.aero;
    this.limits = { ...limitsOf(P), lat: PLAN_LAT * P.mu * G, wing: -0.9 * P.mu * 0.5 * RHO_AIR * (a.liftAreaFront + a.liftAreaRear) / P.mass };
  }
  get V() { return this.d.V; }
  most(V: Vehicle, v: number): number { return V.P.mu * G + this.limits.wing / 0.9 * v * v; }
  /** What the rear tyres slip to hold the bend at this speed. Worked out, not read off the car: steering by the angle it has at the moment swings it from side to side. */
  course(V: Vehicle, bend: number): number { return -REAR_SLIP * clamp(V.u * V.u * bend / (V.P.mu * G), -1, 1); }
  /** The road wheels' angle for the bend, a tyre's slip to hold it, and a correction for a car that turns more or less than asked; the aids keep it inside what the front tyres have. */
  steer(V: Vehicle, bend: number, loose: number): number {
    const yaw = V.u * bend, slip = clamp(V.u * yaw / (V.P.mu * G), -1, 1) * 0.03;
    const delta = Math.atan(V.P.L * bend) + slip + (yaw - V.w) * 0.12 * (1 - loose) + loose * V.beta;
    return clamp(-delta / this.d.core.model.chassis.maxSteer, -1, 1);
  }
  pedal(V: Vehicle, free: number): number { return seatedGrip(V, free); }
  step(V: Vehicle, I: Input, _dt: number, held = false): void {
    const J = Object.assign(this.J, I); J.manual = false; J.shiftUp = J.shiftDn = false;
    if (J.back > 0 && V.u < STOPPED) { J.back = 0; J.fwd = 0; }
    this.d.subStep(J, false, held);
  }
}

/** The cars of one player's rivals: that player's own car, as they built it, on the core. */
export class CoreRides implements Rides {
  private readonly out: CoreRide[] = [];
  private readonly seen: Wake = { x: 0, y: 0, hx: 1, hy: 0, u: 0 };
  constructor(private readonly me: CoreDriver) {}
  private ride(state: DriveState, k: number): CoreRide {
    const { me } = this, car = coreModelFor(me.car, state.cfg.perf, state.tune), core = { ...car, model: withPower(car.model, k) }; // the stage's rule for the power (strip/racer.ts rivalParams, events.ts drag)
    const r = new CoreRide(new CoreDriver(me.car, me.V.P.spec, state, { x: 0, z: 0, h: 0 }, { preset: 'standard', core })); this.out.push(r); return r;
  }
  start(): void { this.out.length = 0; this.me.s.draft = 0; }
  /** On the tyres and brakes it came with, without the player's bottle and handling set-up. */
  rival(k: number): Ride {
    const { cfg, tune } = this.me.state;
    return this.ride({ cfg: { ...cfg, perf: { ...cfg.perf, tires: 0, brakes: 0, nos: 0 } }, tune: { ...tune, bias: 0, steer: 0, nitrous: 0 } }, k);
  }
  /** The whole build. */
  drag(k: number): Ride { return this.ride(this.me.state, k); }
  /** Staged: standing with the revs up. */
  stage(r: Ride): void { for (let i = 0; i < STAGED; i++) r.step(r.V, { ...NO_INPUT, fwd: 1 }, 0, true); }
  /** Who is in whose tow, once a step. */
  tow(): void {
    const all = [this.me, ...this.out.map(r => r.d)];
    for (const a of all) { let most = 0; for (const b of all) if (b !== a) most = Math.max(most, draftBehind(a.s, hullOf(a), b.s, hullOf(b))); a.s.draft = most; }
  }
  /** The rivals of a race are met as the cars they are; the others only as what is seen of them: a person's car as it was drawn, the traffic. */
  wake(all: readonly AI[]): void {
    const { me, seen } = this, mine = hullOf(me); let most = 0;
    for (const r of this.out) most = Math.max(most, draftBehind(me.s, mine, r.d.s, hullOf(r.d)));
    for (const A of all) {
      if (A.parked || (A.kind === 'racer' && !(A as Partial<Racer>).remote)) continue;
      seen.x = A.z; seen.y = A.x; seen.hx = Math.cos(A.h); seen.hy = Math.sin(A.h); seen.u = A.v;
      most = Math.max(most, draftBehind(me.s, mine, seen, boxOf(A.hull)));
    }
    me.s.draft = most;
  }
}
const hulls = new WeakMap<object, Hull>();
const hullOf = (d: CoreDriver): Hull => boxOf(d.V.P.hull);
function boxOf(h: { hl: number; hw: number }): Hull { let k = hulls.get(h); if (!k) hulls.set(h, k = { halfLength: h.hl, halfWidth: h.hw, ahead: 0 }); return k; }
