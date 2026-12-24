/* What the engine does of a car that is known only by its speed: another person's in a room, the city's rival in an outrun. */
import { clamp, type Params } from '../world/physics';

/** `load`: 0 coasting to 1 pulling; `v`, `a`: the last speed and the gain in it, evened out (a pose from the network jitters). */
export type Revs = { gear: number; rpm: number; load: number; v: number; a: number };
export const noRevs = (): Revs => ({ gear: 1, rpm: 0, load: 0, v: 0, a: 0 });
/** One frame on: in the gear the game's own box would hold (up near the limiter, down where the revs fall off: physics.ts), pulling unless it slows. */
export function revsAt(P: Params, v: number, dt: number, r: Revs): Revs {
  const sp = Math.abs(v), at = (g: number) => sp / P.r * 60 / (2 * Math.PI) * P.gears[g - 1] * P.fin; r.gear = Math.min(r.gear, P.gears.length);
  while (r.gear < P.gears.length && at(r.gear) > P.redline * .96) r.gear++; while (r.gear > 1 && at(r.gear) < P.redline * .42) r.gear--;
  r.rpm = clamp(at(r.gear), P.idle, P.redline); if (dt > 0) r.a += ((sp - r.v) / dt - r.a) * Math.min(1, dt / .2); r.v = sp;
  r.load = clamp((r.a + 1.2) / .8, 0, 1) * Math.min(1, sp / 2); return r;
}
