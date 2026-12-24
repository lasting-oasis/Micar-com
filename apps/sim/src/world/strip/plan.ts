/* How fast a line round a route can be driven: what each bend allows for a given grip, and the braking for the bends to come.
   The driving lab's test driver goes by it (lab/pilot.ts); the rivals of a race have a course with lanes (course.ts). Pure geometry; metres and m/s. */
import { routePoint, type Route } from './routes';

/** What the tyres are asked for, in m/s²: sideways in a bend, and backwards under braking. */
export type Grip = { lat: number; brake: number };
/** `v[i]`: the most at i·ds along the route (m/s); `k[i]`: how sharply the line bends there (1/m, positive to the left). */
export type SpeedPlan = { ds: number; loop: boolean; v: Float64Array; k: Float64Array };

/** a sample about every 4 m; a bend is the turn between the headings 10 m either side of it, so a kink in the route's points is not a corner */
const SPACING = 4, SPAN = 10, STRAIGHT = 1e-6;

/** How sharply the line `lane` metres to the right of the route bends at s (1/m, positive to the left): tighter than the route on the inside, wider on the outside. */
export function bendAt(route: Route, s: number, lane = 0): number {
  const a = routePoint(route, s - SPAN), b = routePoint(route, s + SPAN), k = Math.atan2(b.tx * a.tz - b.tz * a.tx, a.tx * b.tx + a.tz * b.tz) / (2 * SPAN);
  return k / Math.max(.2, 1 + k * lane);
}

export function speedPlan(route: Route, grip: Grip, lane = 0): SpeedPlan {
  const n = Math.max(2, Math.ceil(route.len / SPACING)), ds = route.len / n, m = route.loop ? n : n + 1, v = new Float64Array(m), k = new Float64Array(m);
  for (let i = 0; i < m; i++) { k[i] = bendAt(route, i * ds, lane); v[i] = Math.sqrt(grip.lat / Math.max(Math.abs(k[i]), STRAIGHT)); }
  // back from each bend to where the braking for it begins; a loop twice, so the last lap brakes for the first bend across the line
  const back = (i: number, j: number) => { v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * grip.brake * ds)); };
  if (route.loop) for (let lap = 0; lap < 2; lap++) for (let i = m - 1; i >= 0; i--) back(i, (i + 1) % m); else for (let i = m - 2; i >= 0; i--) back(i, i + 1);
  return { ds, loop: route.loop, v, k };
}

function at(p: SpeedPlan, a: Float64Array, s: number): number {
  const m = a.length, q = s / p.ds, f = Math.floor(q), t = q - f;
  if (p.loop) { const i = ((f % m) + m) % m; return a[i] + (a[(i + 1) % m] - a[i]) * t; }
  return f < 0 ? a[0] : f >= m - 1 ? a[m - 1] : a[f] + (a[f + 1] - a[f]) * t;
}
/** The most at s (m/s); past either end of a route that does not loop, the end's. */
export const planSpeed = (p: SpeedPlan, s: number): number => at(p, p.v, s);
export const planBend = (p: SpeedPlan, s: number): number => at(p, p.k, s);
