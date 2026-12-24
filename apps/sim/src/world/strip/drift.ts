/* The drift score (pure, metres). A slide earns by the ground it gains along the route, at its angle and its speed, times
   the chain's multiplier; the same ground never pays twice, so neither a circle on the spot nor a way back is worth
   anything, and a crawl is worth less than a slide. The player's car and the computer's are scored by the same function: a computer driver has a slide planned along the whole
   route from the event, the stage and a seed, and gets what that slide is worth. */
import { hashString, mulberry32 } from '@micar/engine';
import { routePoint, type Route } from './routes';

/** The scoring rule's version, part of every record's stamp (world/rules.ts): one up when a number below changes. */
export const DRIFT_RULES = 1;
export type DriftState = {
  /** points of the chain that is on, before its multiplier; banked points; the multiplier; seconds slid in this chain; seconds since; the last chain's worth, and its multiplier */
  cur: number; score: number; mult: number; dT: number; idle: number; lastBank: number; lastMult: number;
  /** the furthest the car has been along the route, m; seconds since it last got further */
  far: number; stall: number;
};
/** One physics step of a slide: `s` metres along the route, `u` forward speed and `vs` speed along the route (m/s), `beta` the slip angle (rad), `hit` the hardest contact (m/s), `moved` metres driven. */
export type DriftSample = { s: number; u: number; vs: number; beta: number; hit: number; moved: number };

/** points for a metre gained at an angle of 1 rad; the least speed along the route (25 km/h), the one from which a metre pays in full
 *  (58 km/h; below it by the square of the speed: a chain grows by the second, so without that the slowest weave paid best), and the angles that count, rad */
const RATE = 12.24, MIN_V = 25 / 3.6, FULL_V = 16, MIN_ANG = .17, MAX_ANG = 1;
/** seconds without a slide after which a chain is banked, and its multiplier with it; seconds of sliding for one more on it, and the most */
const HOLD = .7, GROW = 2.5, MAX_MULT = 6;
/** contact (m/s) that earns nothing while it lasts, and that loses the chain; seconds without getting further after which the slide is over */
const TOUCH = .5, CRASH = 4, STALL = .15;

export const freshDrift = (s = 0): DriftState => ({ cur: 0, score: 0, mult: 1, dT: 0, idle: 0, lastBank: 0, lastMult: 1, far: Math.max(0, s), stall: 0 });
/** The chain into the score; returns what it was worth. */
export function bankDrift(D: DriftState): number { const b = Math.round(D.cur * D.mult); D.score += b; if (b) { D.lastBank = b; D.lastMult = D.mult; } D.cur = 0; D.dT = 0; D.mult = 1; return b; }
export function stepDrift(D: DriftState, p: DriftSample, dt: number): 'bank' | 'crash' | null {
  // new ground only, and no more of it than was driven: a place read further on (a short cut, a reset) is not a slide
  const gain = Math.max(0, Math.min(p.s - D.far, 1.5 * p.moved + .5)); if (p.s > D.far) D.far = p.s;
  D.stall = gain > 0 ? 0 : D.stall + dt;
  if (p.hit > CRASH) { const had = D.cur > 0; D.cur = 0; D.mult = 1; D.dT = 0; return had ? 'crash' : null; }
  const ang = Math.abs(p.beta);
  if (p.u > 0 && p.vs > MIN_V && ang > MIN_ANG && p.hit <= TOUCH && D.stall < STALL) { D.cur += RATE * Math.min(ang, MAX_ANG) * Math.min(1, (p.vs / FULL_V) ** 2) * gain; D.dT += dt; D.idle = 0; D.mult = 1 + Math.min(MAX_MULT - 1, Math.floor(D.dT / GROW)); return null; }
  D.idle += dt;
  return D.idle > HOLD && D.cur > 0 && bankDrift(D) >= 0 ? 'bank' : null;
}
/** The most a run can score: every metre at the best angle under the highest multiplier (and the step's half metre). */
export const driftCeiling = (len: number): number => Math.ceil(RATE * MAX_ANG * MAX_MULT * len) + 50;

/* ---- a computer driver's slide ---- */
/** The slip angle and the score so far, each PLAN_M metres of the route; what the run is worth. */
export type DriftPlan = { slip: Float32Array; pts: Float32Array; total: number };
const PLAN_M = 2, WIDEST = .95, TIGHT = 1 / 160; // the plan's grid, m; the widest angle a computer driver holds, rad; a bend, 1/m
/** The pace the stage's drivers aim at, points a second, and the share of it the first, second and third of them do. */
export const driftPace = (stage: number): number => 90 + 55 * stage;
export const DRIFT_RANK = [1.02, .93, .84];
export const driftSeed = (ev: string, stage: number, seed: number, i: number): number => hashString(`${ev}|${stage}|${seed}|${i}`);
export function planDrift(route: Route, stage: number, seed: number, rank = 0): DriftPlan {
  const n = Math.floor(route.len / PLAN_M), rnd = mulberry32(seed), head = (s: number) => { const p = routePoint(route, s); return Math.atan2(p.tx, p.tz); };
  // the road's bend and a speed for it (the shape of the computer cars' own: ai.ts)
  const k = new Float32Array(n + 1), v = new Float32Array(n + 1), top = 50 * (.74 + .06 * stage);
  for (let i = 0; i <= n; i++) { const a = Math.max(0, i * PLAN_M - 10), b = Math.min(route.len, i * PLAN_M + 10), d = head(b) - head(a); k[i] = Math.atan2(Math.sin(d), Math.cos(d)) / (b - a); v[i] = Math.min(top, Math.sqrt(15 / Math.max(1e-4, Math.abs(k[i]))) + 1.5); }
  v[0] = 4; for (let i = 1; i <= n; i++) v[i] = Math.min(v[i], Math.sqrt(v[i - 1] ** 2 + 2 * 5 * PLAN_M)); for (let i = n; i-- > 0;) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * 8.5 * PLAN_M));
  // the slides: one through each bend, and flicks from side to side between them
  const legs: { a: number; b: number; sg: number; w: number }[] = [];
  for (let i = 0; i <= n;) {
    const a = i, sg = Math.sign(k[i]);
    if (Math.abs(k[i]) > TIGHT) { while (i <= n && Math.abs(k[i]) > TIGHT && Math.sign(k[i]) === sg) i++; if (i - a >= 6) legs.push({ a: Math.max(0, a - 6), b: i + 4, sg, w: .85 + .3 * rnd() }); }
    else { while (i <= n && Math.abs(k[i]) <= TIGHT) i++; for (let j = a + 5, side = rnd() < .5 ? 1 : -1; j < i - 10; side = -side) { const L = Math.round(16 + 14 * rnd()); legs.push({ a: j, b: Math.min(i - 4, j + L), sg: side, w: .5 * (.8 + .4 * rnd()) }); j += L + Math.round(4 + 8 * rnd()); } }
  }
  const slip = new Float32Array(n + 1), pts = new Float32Array(n + 1);
  // `e`: how far the car is thrown. `q` stretches only what is over the angle that counts, so the chains stay the same and the score is a straight line in it
  const run = (e: number, q: number): { total: number; time: number; max: number } => {
    slip.fill(0); let max = 0, t = 0;
    for (const l of legs) { const A = .75 * e * l.w + .02, len = l.b - l.a; for (let j = Math.max(0, l.a); j <= Math.min(n, l.b); j++) { const x = (j - l.a) / len, y = A * Math.max(0, Math.min(1, x / .2, (1 - x) / .2)), z = y > MIN_ANG ? MIN_ANG + .001 + (y - MIN_ANG) * q : y; if (z > Math.abs(slip[j])) slip[j] = l.sg * z; if (y > max) max = y; } }
    const D = freshDrift(); pts[0] = 0;
    for (let j = 1; j <= n; j++) { const vs = Math.max(3, (v[j] + v[j - 1]) / 2), dt = PLAN_M / vs; t += dt; stepDrift(D, { s: j * PLAN_M, u: vs * Math.cos(slip[j]), vs, beta: slip[j], hit: 0, moved: PLAN_M }, dt); pts[j] = D.score + D.cur * D.mult; }
    bankDrift(D); pts[n] = D.score; return { total: D.score, time: t, max };
  };
  // of sixteen ways to throw it, the one that needs the least stretching to do the stage's pace
  const want = driftPace(stage) * DRIFT_RANK[Math.min(rank, 2)] * (1 + .03 * (2 * rnd() - 1)); let e0 = 1, q0 = 1, err = Infinity;
  for (let i = 1; i <= 16; i++) {
    const e = 1.4 * i / 16, r1 = run(e, 1), r0 = run(e, 0), goal = want * r1.time; if (r1.total <= r0.total) continue;
    const q = Math.max(.25, Math.min((WIDEST - MIN_ANG) / Math.max(.01, r1.max - MIN_ANG), (goal - r0.total) / (r1.total - r0.total)));
    const miss = Math.abs(r0.total + q * (r1.total - r0.total) - goal) / goal, d = Math.abs(Math.log(q)) + 40 * Math.max(0, miss - .01); if (d < err) { err = d; e0 = e; q0 = q; }
  }
  const { total } = run(e0, q0); return { slip, pts, total };
}
const on = (v: Float32Array, s: number): number => { const x = Math.max(0, Math.min(v.length - 1, s / PLAN_M)), i = Math.floor(x), j = Math.min(v.length - 1, i + 1); return v[i] + (v[j] - v[i]) * (x - i); };
/** The planned score and slip angle at `s` metres. */
export const planAt = (p: DriftPlan, s: number): number => on(p.pts, s);
export const slipAt = (p: DriftPlan, s: number): number => on(p.slip, s);
