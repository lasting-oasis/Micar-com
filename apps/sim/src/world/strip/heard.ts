/* Whom the sound is told of: in a race of one's own the rivals, in a room the other people's cars where the screen shows them,
   in the city the rival of an outrun. Never the traffic. What the engine does is read from the car where there is one (a race's
   rivals drive the player's own physics) and worked out from the speed where there is none. Metres; no THREE, no DOM. */
import { drivingSoundFacts } from '../../sound/drivingSoundFacts';
import { noRevs, revsAt, type Revs } from '../../sound/revs';
import type { RivalEngine } from '../../sound/rivalLoop';
import { engineLoad, type Opponent } from '../audio';
import { ARCHETYPES, STOCK_CFG, TUNE_DEF, specFor, type BodyStyle } from '../data';
import { carParams, type Params, type Vehicle } from '../physics';
import type { AI } from './ai';
import { QUIET_MS } from './remote';
import type { StripSim } from './sim';

/** A rival this near (m) may be raced soon: its loops are begun. An outrun is offered at 32. */
export const SOON_M = 80;
type Car = { P: Params; engine: RivalEngine | null };

export class Opponents {
  /** the race or the outrun the list is of, and where its cars' numbers begin: a voice never slides from a car of the last one to a car of this */
  private of: object | null = null; private base = 0;
  private readonly out: Opponent[] = []; private readonly pool: Opponent[] = []; private revs: Revs[] = []; private readonly cars: Partial<Record<BodyStyle, Car>> = {};
  /** The other cars as they are in this frame, `dt` s after the last; `styleOf`: the body a car of the city is drawn with. The list and its records are used again by the next call. */
  now(S: StripSim, dt: number, styleOf: (A: AI) => BodyStyle): readonly Opponent[] {
    const a = S.runner.active, o = a ? null : S.outrun, P = S.runner.PV.P, of = a ?? o; this.out.length = 0; if (of !== this.of) { this.of = of; this.base += 32; this.revs = []; }
    if (a?.net) a.racers.forEach((R, i) => { if (!R.parked && !((R.quiet ?? 0) >= QUIET_MS)) this.bySpeed(i, R, P, null, dt); }); // everybody drives the car the room lends
    else if (a) { a.pack?.cars.forEach(({ V }, i) => this.driven(i, V)); a.drag.ai.forEach(({ V }, i) => this.driven(i, V)); }
    else if (o) { const c = this.car(styleOf(o.A)); this.bySpeed(0, o.A, c.P, c.engine, dt); }
    return this.out;
  }
  /** The engine of the city's rival who is near: null when nobody is, or something is being driven already. */
  soon(S: StripSim, at: { x: number; z: number }, styleOf: (A: AI) => BodyStyle): RivalEngine | null {
    if (S.runner.active || S.outrun) return null; const A = S.ais.find(A => A.kind === 'rival' && !A.parked && Math.hypot(A.x - at.x, A.z - at.z) < SOON_M); return A ? this.car(styleOf(A)).engine : null;
  }
  /** A body of the city with the engine and the gears of its kind. */
  private car(style: BodyStyle): Car { return this.cars[style] ??= { P: carParams(ARCHETYPES[style], STOCK_CFG.perf, TUNE_DEF), engine: drivingSoundFacts({ bodyStyle: style }, style, specFor({ bodyStyle: style }).redline) }; }
  /** physics.ts reads the revs off the wheels, and its box shifts up on the throttle only: a car spun round rolls on in first at twice its redline. An engine turns no faster than its limiter. */
  private driven(i: number, V: Vehicle): void { this.put(i, V, V.vx, V.vz, null, Math.min(V.rpm, V.P.redline + 150), engineLoad(V)); }
  private bySpeed(i: number, A: AI, P: Params, engine: RivalEngine | null, dt: number): void { const r = revsAt(P, A.v, dt, this.revs[i] ??= noRevs()); this.put(i, A, Math.sin(A.h) * A.v, Math.cos(A.h) * A.v, engine, r.rpm, r.load); }
  private put(i: number, at: { x: number; z: number }, vx: number, vz: number, engine: RivalEngine | null, rpm: number, load: number): void {
    if (!Number.isFinite(at.x + at.z + vx + vz + rpm + load)) return; // an AudioParam throws on a number that is none, and the frame with it
    this.out.push(Object.assign(this.pool[i] ??= {} as Opponent, { id: this.base + i, x: at.x, z: at.z, vx, vz, engine, rpm, load: Math.max(0, load) }));
  }
}
