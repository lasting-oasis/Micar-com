/* What a car does in a straight line, worked out by driving it: the road's own step (physics.ts, 120 times a second), flat out to the
   end of a quarter mile, then two stops. Everything a player reads about how quick a car is comes from here, so what the garage says is
   what the road does. A mark passed inside a step is timed inside it. The top speed is solved, not driven to. No THREE, no DOM. */
import { STEP } from './driver';
import { NO_INPUT, clamp, copyState, dynoCurve, makeVehicle, stepVehicle, torqueAt, type Params, type Vehicle } from './physics';

export const MPH = .44704, FT = .3048;
/** The game's own drag strip times a car from its first move, over the marks from the start line (strip/dragSlip.ts): what the Garage says. */
export type Card = { sixty: number; eighth: number; quarter: number };
/** A drag strip's slip: seconds from the moment the car has rolled its first foot, as a real strip counts them. A published test counts from there or from the first move, and seldom says which: a researched car's quarter mile has to hold either way (fit.ts, lab `records`). */
export type Slip = { /** the first foot itself */ rollout: number; sixty: number; eighth: number; quarter: number; /** over the last 66 feet */ trapMph: number; card: Card };
/** Times from a standstill (s; null: never), distances to a stop, the top speed (m/s), and the most power and torque with the revs they come at. */
export type Prediction = {
  t60: number | null; t100: number | null; roll5070: number | null; roll80120: number | null; slip: Slip | null;
  topMs: number; stop60Ft: number; stop100M: number; hp: number; hpRpm: number; nm: number; nmRpm: number;
  /** What it holds in a bend (g): on the new physics only, where it is driven. */ grip?: number;
};
const QUARTER = 402.336;
/** Where a strip's lights are (m from the line), and the speeds the times are between (m/s). */
export const MARKS = [FT, 60 * FT, 61 * FT, QUARTER / 2, QUARTER / 2 + FT, QUARTER - 65 * FT, QUARTER, QUARTER + FT];
export const LEVELS = [50 * MPH, 60 * MPH, 70 * MPH, 80 / 3.6, 100 / 3.6, 120 / 3.6];
/** The slip of a run from the times it passed MARKS at; null when it never got to the last. */
export function slipOf(at: readonly number[]): Slip | null {
  if (at.length < MARKS.length) return null; const o = at[0];
  return { rollout: o, sixty: at[2] - o, eighth: at[4] - o, quarter: at[7] - o, trapMph: 66 * FT / (at[7] - at[5]) / MPH, card: { sixty: at[1], eighth: at[3], quarter: at[6] } };
}
/** A set-up that is not driven by physics.ts brings its own figures (the new physics, core/works.ts): its power at once, its times by driving it, giving way every `chunk` steps. */
export type Figures = { power: Pick<Prediction, 'hp' | 'hpRpm' | 'nm' | 'nmRpm'>; dyno: [rpm: number, nm: number, hp: number][]; /** how much of its weight is the driver's */ driverKg: number; run: (chunk: number) => Generator<void, Prediction> };
const own = new WeakMap<Params, Figures>();
export function ownFigures(P: Params, f: Figures): Params { own.set(P, f); return P; }
export const figuresOf = (P: Params): Figures | null => own.get(P) ?? null;
/** The dyno's curve of a set-up, whichever physics it is on. */
export const dynoFor = (P: Params): [rpm: number, nm: number, hp: number][] => own.get(P)?.dyno ?? dynoCurve(P);
const spool = (P: Params, rpm: number): number => P.turbo ? clamp((rpm - 2200) / 3000, 0, 1) : 0;

/** The most power and torque on the dyno. */
export function peaks(P: Params): { hp: number; hpRpm: number; nm: number; nmRpm: number } {
  let hp = 0, hpRpm = 0, nm = 0, nmRpm = 0; const lo = P.motor ? 0 : 1000;
  for (let i = 0; i <= 80; i++) { const r = lo + i * (P.redline - lo) / 80, T = torqueAt(P, r, spool(P, r)), h = T * r / 7121; if (h > hp) { hp = h; hpRpm = r; } if (T > nm) { nm = T; nmRpm = r; } }
  return { hp, hpRpm, nm, nmRpm };
}
/** The highest speed a car reaches flat out (m/s), in the gears its automatic gets to: a longer one is no use to a car that never makes the revs to change into it. */
export function topSpeed(P: Params): number {
  let u = 0;
  for (let g = 0; g < P.gears.length; g++) {
    const last = g === P.gears.length - 1, total = P.gears[g] * P.fin, k = 2 * Math.PI / 60 * P.r / total, up = (last ? P.redline + 150 : P.redline * .96) * k;
    const pulls = (v: number): boolean => { const rpm = Math.max(P.idle, v / k); return torqueAt(P, rpm, spool(P, rpm)) * total * P.eff / P.r * clamp((P.vmax + .25 - v) / .5, 0, 1) > P.cdA * v * v + P.roll; };
    while (u < up && pulls(u + .1)) u += .1;
    if (u >= up && !last) continue;
    let hi = Math.min(u + .1, up); for (let n = 0; n < 20 && u < hi; n++) { const m = (u + hi) / 2; if (pulls(m)) u = m; else hi = m; } return Math.min(u, up);
  }
  return u;
}
/** The time to a speed (m/s) from a standstill, flat out; null: not within `limit` seconds. */
export function timeTo(P: Params, ms: number, limit = 40): number | null {
  const V = makeVehicle(P), I = { ...NO_INPUT, fwd: 1 };
  for (let n = 0; n < limit / STEP; n++) { const u = V.u; stepVehicle(V, I, STEP, false); if (V.u >= ms) return (n + (ms - u) / (V.u - u)) * STEP; }
  return null;
}
/** The whole prediction, giving way every `chunk` steps. */
export function* predictRun(P: Params, chunk = 240): Generator<void, Prediction> {
  const f = own.get(P); if (f) return yield* f.run(chunk);
  const V = makeVehicle(P), I = { ...NO_INPUT, fwd: 1 }, at: number[] = [], when: (number | null)[] = LEVELS.map(() => null), then: (Vehicle | null)[] = LEVELS.map(() => null); let t = 0, d = 0, n = 0;
  while (at.length < MARKS.length && t < 40) {
    const u0 = V.u, d0 = d; stepVehicle(V, I, STEP, false); d += (u0 + V.u) / 2 * STEP;
    for (let i = 0; i < LEVELS.length; i++) if (when[i] === null && V.u >= LEVELS[i]) { when[i] = t + (LEVELS[i] - u0) / (V.u - u0) * STEP; then[i] = copyState(V); }
    while (at.length < MARKS.length && d >= MARKS[at.length]) at.push(t + (MARKS[at.length] - d0) / (d - d0) * STEP);
    t += STEP; if (++n % chunk === 0) yield;
  }
  const dist: number[] = [];
  for (const i of [1, 4]) { // from 60 mph and from 100 km/h, as the car gets there: in that gear, at those revs, still pulling. One that never does is rolling in its last gear
    const B = then[i] ?? { ...makeVehicle(P), gear: P.gears.length }, J = { ...NO_INPUT, back: 1 }; B.u = B.vz = LEVELS[i]; let s = 0;
    while (B.u > .05 && s < 400) { const u0 = B.u; stepVehicle(B, J, STEP, false); s += (u0 + Math.max(0, B.u)) / 2 * STEP; if (++n % chunk === 0) yield; }
    dist.push(s);
  }
  const [t50, t60, t70, k80, k100, k120] = when, gap = (a: number | null, b: number | null) => a === null || b === null ? null : b - a;
  return { t60, t100: k100, roll5070: gap(t50, t70), roll80120: gap(k80, k120), topMs: topSpeed(P), stop60Ft: dist[0] / FT, stop100M: dist[1], ...peaks(P),
    slip: slipOf(at) };
}
const known = new WeakMap<Params, Prediction>();
/** The prediction for this set-up, if it has been worked out. */
export const predicted = (P: Params): Prediction | null => known.get(P) ?? null;
/** The prediction for this set-up, worked out at once (a few milliseconds) and kept for as long as the set-up is. */
export function predict(P: Params): Prediction {
  let r = known.get(P); if (r) return r;
  const g = predictRun(P, Infinity); let x = g.next(); while (!x.done) x = g.next(); r = x.value; known.set(P, r); return r;
}
/** Predictions a slice at a time, for a page that is being drawn: the last set-up asked for is worked out first, and the one before it is dropped unless it is asked for again. */
export class Predictor {
  private jobs: { P: Params; run: Generator<void, Prediction> }[] = [];
  /** The prediction, or null while it is being worked out. */
  ask(P: Params): Prediction | null {
    const r = known.get(P); if (r) return r;
    const i = this.jobs.findIndex(j => j.P === P), job = i < 0 ? { P, run: predictRun(P) } : this.jobs.splice(i, 1)[0];
    this.jobs.unshift(job); this.jobs.length = Math.min(this.jobs.length, 2); return null;
  }
  /** Works for about this long (ms); true while there is more to do. */
  pump(ms = 2, now: () => number = () => performance.now()): boolean {
    const until = now() + ms;
    while (this.jobs.length) { const j = this.jobs[0], x = j.run.next(); if (x.done) { known.set(j.P, x.value); this.jobs.shift(); } if (now() >= until) break; }
    return this.jobs.length > 0;
  }
}
