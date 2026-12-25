/* The drift score (pure, metres). A slide earns by the ground it gains through a bend, the tail to the bend's outside: at its angle and its
   speed, times the chain's multiplier, which goes up with every 30 degrees the road turns under the chain. A slide on a straight, or with the
   tail to the inside, is worth nothing and has to be made good before the next one counts: a car swung from side to side by a clock, all the
   way, used to get up to four times the best driver's points. The same ground never pays twice, so neither a circle on the spot nor a way back
   is worth anything.
   The player's car and the computer's are scored by the same function: a computer driver has a slide planned along the whole route from the
   event, the stage and a seed, and gets what that slide is worth. */
import { hashString, mulberry32 } from '@micar/engine';
import { routePoint, type Route } from './routes';

/** The scoring rule's version, part of every record's stamp (world/rules.ts): one up when a number below changes. */
export const DRIFT_RULES = 2;
export type DriftState = {
  /** points of the chain that is on, before its multiplier; banked points; the multiplier; how far the road has turned under this chain, rad; seconds since it earned; the last chain's worth, and its multiplier */
  cur: number; score: number; mult: number; turn: number; idle: number; lastBank: number; lastMult: number;
  /** the furthest the car has been along the route, m; seconds since it last got further; seconds until a slide counts again */
  far: number; stall: number; wait: number;
};
/** One physics step of a slide: `s` metres along the route, `u` forward speed and `vs` speed along the route (m/s), `beta` the slip angle (rad), `bend` what the road does there (bendAt), `hit` the hardest contact (m/s), `moved` metres driven. */
export type DriftSample = { s: number; u: number; vs: number; beta: number; bend: number; hit: number; moved: number };

/** points for a metre gained at an angle of 1 rad; the least speed along the route (25 km/h); the grip (m/s2) whose speed for the bend pays a metre
 *  in full, at most FULL_V m/s (below it by the square of the speed); and the angles that count, rad */
const RATE = 17, MIN_V = 25 / 3.6, GRIP = 7, FULL_V = 28, MIN_ANG = .17, MAX_ANG = 1;
/** seconds without earning after which a chain is banked, and its multiplier with it; how far the road turns for one more on it, rad, and the most */
const HOLD = .7, GROW = Math.PI / 6, MAX_MULT = 6;
/** a contact (m/s) that loses the chain; seconds after a touch, however light, that earn nothing (a car that leans on a wall comes off it at every joint); seconds without getting further after which the slide is over */
const CRASH = 4, TOUCHED = .25, STALL = .15;
/** a slide that does not count keeps the next one waiting for as long as it lasted, this many seconds at most: of a swing from side to side, the half that suits the bend is no slide through it */
const WAITS = 3;
/** the road, every GRID m: a bend is tighter than TIGHT (1/m) for BEND m, and begins and ends LEAD m further out: that is where a car is thrown into it, and gathered up */
const GRID = 2, TIGHT = 1 / 160, BEND = 12, LEAD = 10;

type Road = { /** how the road turns, 1/m, + to the left */ k: Float32Array; /** the same in its bends, TIGHT at the least; 0 elsewhere */ bend: Float32Array };
const roads = new WeakMap<Route, Road>();
function roadOf(route: Route): Road {
  let r = roads.get(route); if (r) return r;
  const n = Math.floor(route.len / GRID), k = new Float32Array(n + 1), bend = new Float32Array(n + 1), out = LEAD / GRID, head = (s: number) => { const p = routePoint(route, s); return Math.atan2(p.tx, p.tz); };
  for (let i = 0; i <= n; i++) { const a = Math.max(0, i * GRID - 10), b = Math.min(route.len, i * GRID + 10), d = head(b) - head(a); k[i] = Math.atan2(Math.sin(d), Math.cos(d)) / (b - a); }
  for (let i = 0; i <= n;) {
    const a = i, sg = Math.sign(k[i]); if (Math.abs(k[i]) <= TIGHT) { i++; continue; }
    while (i <= n && sg * k[i] > TIGHT) i++;
    if ((i - a) * GRID >= BEND) for (let j = Math.max(0, a - out); j <= Math.min(n, i - 1 + out); j++) if (!bend[j] || (j >= a && j < i)) bend[j] = sg * Math.max(TIGHT, sg * k[j]); // (of two that meet, each has its own)
  }
  r = { k, bend }; roads.set(route, r); return r;
}
/** The bend a slide at `s` metres goes through, 1/m (+ to the left); 0: none, the road is as good as straight. */
export const bendAt = (route: Route, s: number): number => { const { bend } = roadOf(route); return bend[Math.max(0, Math.min(bend.length - 1, Math.round(s / GRID)))]; };

export const freshDrift = (s = 0): DriftState => ({ cur: 0, score: 0, mult: 1, turn: 0, idle: 0, lastBank: 0, lastMult: 1, far: Math.max(0, s), stall: 0, wait: 0 });
/** The chain is gone, and its multiplier with it. */
export function loseDrift(D: DriftState): void { D.cur = 0; D.turn = 0; D.mult = 1; }
/** The chain into the score; returns what it was worth. */
export function bankDrift(D: DriftState): number { const b = Math.round(D.cur * D.mult); D.score += b; if (b) { D.lastBank = b; D.lastMult = D.mult; } loseDrift(D); return b; }
export function stepDrift(D: DriftState, p: DriftSample, dt: number): 'bank' | 'crash' | null {
  // new ground only, and no more of it than was driven: a place read further on (a short cut, a reset) is not a slide
  const gain = Math.max(0, Math.min(p.s - D.far, 1.5 * p.moved + .5)); if (p.s > D.far) D.far = p.s;
  D.stall = gain > 0 ? 0 : D.stall + dt;
  const ang = Math.abs(p.beta), k = Math.abs(p.bend), slides = p.u > 0 && p.vs > MIN_V && ang > MIN_ANG, counts = slides && p.beta * p.bend < 0; // (in a left bend, k > 0, the nose points further left than the car goes: beta < 0)
  D.wait = Math.max(p.hit > 0 ? TOUCHED : 0, slides && !counts ? Math.min(WAITS, D.wait + dt) : D.wait - dt);
  if (p.hit > CRASH) { const had = D.cur > 0; loseDrift(D); return had ? 'crash' : null; }
  if (counts && D.wait <= 0 && D.stall < STALL) {
    D.cur += RATE * Math.min(ang, MAX_ANG) * Math.min(1, (p.vs / Math.min(FULL_V, Math.sqrt(GRIP / k))) ** 2) * gain; D.turn += k * gain; D.idle = 0; D.mult = 1 + Math.min(MAX_MULT - 1, Math.floor(D.turn / GROW)); return null;
  }
  D.idle += dt;
  return D.idle > HOLD && D.cur > 0 && bankDrift(D) >= 0 ? 'bank' : null;
}
/** The most a run can score: every metre at the best angle under the highest multiplier (and the step's half metre). */
export const driftCeiling = (len: number): number => Math.ceil(RATE * MAX_ANG * MAX_MULT * len) + 50;

/* ---- a computer driver's slide ---- */
/** The slip angle (the nose to the left of the way it goes: +) and the score so far, each GRID metres of the route; what the run is worth. */
export type DriftPlan = { slip: Float32Array; pts: Float32Array; total: number };
const WIDEST = .95; // the widest angle a computer driver holds, rad
/** What the stage's drivers aim at: a share of what the road is worth to one who holds the widest slide through the whole of every bend. A lent car held in one clean slide through each bend makes a quarter to a third of that, but
 *  half of it at Figure Eight, whose four bends lie far apart: there they do MORE of it. driftEvent.test.ts holds the two ends: that car beats the first of them up to stage 3; one swung by a clock is behind the last of them at
 *  stage 5. And how much of it the first, second and third of them do. */
const MORE: Record<string, number> = { figure8_drift: 1.5 };
export const driftAim = (stage: number, ev = ''): number => .46 / 1.5 ** (5 - stage) * (MORE[ev] ?? 1);
export const DRIFT_RANK = [1.02, .93, .84];
export const driftSeed = (ev: string, stage: number, seed: number, i: number): number => hashString(`${ev}|${stage}|${seed}|${i}`);
export function planDrift(route: Route, stage: number, seed: number, rank = 0, ev = ''): DriftPlan {
  const { k, bend } = roadOf(route), n = k.length - 1, rnd = mulberry32(seed), v = new Float32Array(n + 1), top = 50 * (.74 + .06 * stage), slip = new Float32Array(n + 1), pts = new Float32Array(n + 1);
  // a speed for the road (the shape of the computer cars' own: ai.ts)
  for (let i = 0; i <= n; i++) v[i] = Math.min(top, Math.sqrt(15 / Math.max(1e-4, Math.abs(k[i]))) + 1.5);
  v[0] = 4; for (let i = 1; i <= n; i++) v[i] = Math.min(v[i], Math.sqrt(v[i - 1] ** 2 + 2 * 5 * GRID)); for (let i = n; i-- > 0;) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * 8.5 * GRID));
  /** what the slide in `slip` is worth at that speed */
  const worth = (): number => {
    const D = freshDrift(); pts[0] = 0;
    for (let j = 1; j <= n; j++) { const vs = Math.max(3, (v[j] + v[j - 1]) / 2); stepDrift(D, { s: j * GRID, u: vs * Math.cos(slip[j]), vs, beta: -slip[j], bend: bend[j], hit: 0, moved: GRID }, GRID / vs); pts[j] = D.score + D.cur * D.mult; }
    bankDrift(D); return pts[n] = D.score;
  };
  for (let j = 0; j <= n; j++) slip[j] = Math.sign(bend[j]) * WIDEST;
  const goal = driftAim(stage, ev) * DRIFT_RANK[Math.min(rank, 2)] * (1 + .03 * (2 * rnd() - 1)) * worth();
  // the slides: one through each bend; the lower the stage, the sooner it is over
  const legs: { a: number; b: number; sg: number; w: number }[] = [], held = .5 + .1 * stage;
  for (let i = 0; i <= n;) { const a = i, sg = Math.sign(bend[i]); while (i <= n && Math.sign(bend[i]) === sg) i++; if (sg) legs.push({ a: a - 1, b: a - 1 + Math.ceil((i - a + 1) * held), sg, w: .85 + .3 * rnd() }); }
  // `e`: how far the car is thrown. `q` stretches only what is over the angle that counts, so the chains stay the same and the score is a straight line in it
  const run = (e: number, q: number): { total: number; max: number } => {
    slip.fill(0); let max = 0;
    for (const l of legs) { const A = .75 * e * l.w + .02, len = l.b - l.a; for (let j = Math.max(0, l.a); j <= Math.min(n, l.b); j++) { const x = (j - l.a) / len, y = A * Math.max(0, Math.min(1, x / .2, (1 - x) / .2)), z = y > MIN_ANG ? MIN_ANG + .001 + (y - MIN_ANG) * q : y; if (z > Math.abs(slip[j])) slip[j] = l.sg * z; if (y > max) max = y; } }
    return { total: worth(), max };
  };
  // of sixteen ways to throw it, the one that needs the least stretching to do what the stage's drivers do
  let e0 = 1, q0 = 1, err = Infinity;
  for (let i = 1; i <= 16; i++) {
    const e = 1.4 * i / 16, r1 = run(e, 1), r0 = run(e, 0); if (r1.total <= r0.total) continue;
    const q = Math.max(.25, Math.min((WIDEST - MIN_ANG) / Math.max(.01, r1.max - MIN_ANG), (goal - r0.total) / (r1.total - r0.total)));
    const miss = Math.abs(r0.total + q * (r1.total - r0.total) - goal) / goal, d = Math.abs(Math.log(q)) + 40 * Math.max(0, miss - .01); if (d < err) { err = d; e0 = e; q0 = q; }
  }
  const { total } = run(e0, q0); return { slip, pts, total };
}
const on = (v: Float32Array, s: number): number => { const x = Math.max(0, Math.min(v.length - 1, s / GRID)), i = Math.floor(x), j = Math.min(v.length - 1, i + 1); return v[i] + (v[j] - v[i]) * (x - i); };
/** The planned score and slip angle at `s` metres. */
export const planAt = (p: DriftPlan, s: number): number => on(p.pts, s);
export const slipAt = (p: DriftPlan, s: number): number => on(p.slip, s);
