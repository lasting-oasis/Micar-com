/* A circuit as a driver knows it: the road sampled at even steps (so a look-up is an index, not a search), the line that
   opens its bends, and how fast each lane can be driven on a given grip. Built once for a route and shared by everyone on it.
   Metres and m/s; no THREE, no DOM. */
import { routePoint, routeProgress, type Route } from './routes';

type RoutePoint = ReturnType<typeof routePoint>;
import { bendAt } from './plan';

/** `end`: how far along the road is known (a sprint's goes on past its finish, along the circuit it is part of). `x z tx tz k` at i·ds along the centre line (k: 1/m, positive to the left); `half`: from the centre to the road's edge; `line`: metres to the right of the centre of the line that opens the bends; `kl` its bend. */
export type Course = { route: Route; n: number; ds: number; end: number; loop: boolean; half: number; x: Float64Array; z: Float64Array; tx: Float64Array; tz: Float64Array; k: Float64Array; line: Float64Array; kl: Float64Array };

/** metres between samples; passes over the line at each spacing */
const STEP_M = 3, PASSES = 30;
/** how far past a sprint's finish the road is known: room to run off and pull up, clear of the line */
const BEYOND_M = 260;
/** a car's half width and a hand's breadth: how near its middle may come to the road's edge */
export const EDGE = 1.3;

const cache = new WeakMap<Route, Course>();
/** The course of a route; `round`: the circuit a sprint is part of, which it runs on along past its finish. */
export function courseOf(route: Route, width: number, round?: Route): Course {
  const have = cache.get(route); if (have && have.half === width / 2) return have;
  const n = Math.max(8, Math.round(route.len / STEP_M)), ds = route.len / n, on = route.loop ? undefined : round, m = route.loop ? n : n + 1 + (on ? Math.round(BEYOND_M / ds) : 0), f = () => new Float64Array(m);
  const c: Course = { route, n: m, ds, end: route.loop ? route.len : (m - 1) * ds, loop: route.loop, half: width / 2, x: f(), z: f(), tx: f(), tz: f(), k: f(), line: f(), kl: f() };
  // where the finish lies on the circuit, and which way round it the sprint runs
  const last = routePoint(route, route.len), from = on ? closest(on, last.x, last.z) : 0, there = on ? routePoint(on, from) : last, way = there.tx * last.tx + there.tz * last.tz < 0 ? -1 : 1;
  const at = (s: number): RoutePoint => { if (!on || s <= route.len) return routePoint(route, s); const p = routePoint(on, from + way * (s - route.len)); return way > 0 ? p : { ...p, tx: -p.tx, tz: -p.tz }; };
  const heading = (s: number) => { const a = at(s - 3), b = at(s + 3), l = Math.hypot(a.tx + b.tx, a.tz + b.tz) || 1; return [(a.tx + b.tx) / l, (a.tz + b.tz) / l]; };
  for (let i = 0; i < m; i++) { const s = i * ds, p = at(s); c.x[i] = p.x; c.z[i] = p.z; [c.tx[i], c.tz[i]] = heading(s); c.k[i] = !on || s <= route.len - 10 ? bendAt(route, s) : turnOf(at(s - 10), at(s + 10)); }
  openLine(c); cache.set(route, c); return c;
}
const closest = (r: Route, x: number, z: number): number => { let best = 0, bd = Infinity; for (let s = 0; s < r.len; s += 4) { const p = routePoint(r, s), d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = s; } } return routeProgress(r, x, z, best, 20).s; };
const turnOf = (a: RoutePoint, b: RoutePoint): number => Math.atan2(b.tx * a.tz - b.tz * a.tx, a.tx * b.tx + a.tz * b.tz) / (Math.hypot(b.x - a.x, b.z - a.z) || 1);
export const wrap = (c: Course, i: number): number => c.loop ? ((i % c.n) + c.n) % c.n : i < 0 ? 0 : i >= c.n ? c.n - 1 : i;
export function sample(c: Course, a: Float64Array, s: number): number { const q = s / c.ds, i = Math.floor(q), t = q - i, p = a[wrap(c, i)]; return p + (a[wrap(c, i + 1)] - p) * t; }
/** The point `o` metres to the right of the centre at s. */
export function spot(c: Course, s: number, o: number, out: { x: number; z: number }): void { const x = sample(c, c.x, s), z = sample(c, c.z, s); const tx = sample(c, c.tx, s), tz = sample(c, c.tz, s), on = c.loop ? 0 : s - Math.min(Math.max(s, 0), c.end); out.x = x - tz * o + tx * on; out.z = z + tx * o + tz * on; } // past the end of a road that does not loop: straight on

/** Where a car is on the course, from where it was a moment ago (`s`): how far along (counting on over the laps) and how far to the right of the centre. Behind the start of a road that does not loop, or past its end, the road runs straight on, as for `spot`. Off by more than 30 m, along it or to the side (it was put elsewhere), it is on the piece of road nearest to it. */
export function locate(c: Course, x: number, z: number, s: number, out: { s: number; o: number }): void {
  for (let t = 0, lost = false; t < 2;) { const px = sample(c, c.x, s), pz = sample(c, c.z, s), tx = sample(c, c.tx, s), tz = sample(c, c.tz, s), dx = x - px, dz = z - pz; let d = dx * tx + dz * tz - (c.loop ? 0 : s - Math.min(Math.max(s, 0), c.end)); const o = -dx * tz + dz * tx, bend = 1 + sample(c, c.k, s) * o; d /= bend > .3 ? bend : .3;
    if (!lost && !(Math.abs(d) < 30 && Math.abs(o) < 30)) { lost = true; s = nearest(c, x, z, s); continue; } s += d; out.o = o; t++; }
  out.s = s;
}
/** How far along the piece of road is that lies nearest to a place, wherever on the course: on a circuit, on the lap round `s`; on a sprint that ends where it began, the piece that is nearer to `s` along the road. */
export function nearest(c: Course, x: number, z: number, s: number): number {
  let at = 0, least = Infinity; for (let i = 0; i < c.n; i++) { const dx = c.x[i] - x, dz = c.z[i] - z, far = c.loop ? 0 : (i * c.ds - s) / 1000, d = dx * dx + dz * dz + far * far; if (d < least) { least = d; at = i * c.ds; } }
  return c.loop ? at + c.end * Math.round((s - at) / c.end) : at;
}

/** Another piece of road that a place lies on (or within 2 m of its edge), over 60 m along from the one at `s`: where a circuit crosses itself, and round the start of a sprint, where it ends. NaN: there is none. */
export function elsewhere(c: Course, x: number, z: number, s: number): number {
  let at = NaN, least = (c.half + 2) ** 2; for (let i = 0; i < c.n; i++) { const dx = c.x[i] - x, dz = c.z[i] - z, d = dx * dx + dz * dz, far = i * c.ds - s; if (d < least && Math.abs(c.loop ? far - c.end * Math.round(far / c.end) : far) > 60) { least = d; at = i * c.ds; } }
  return c.loop ? at + c.end * Math.round((s - at) / c.end) : at;
}

/** The line that bends least within the road, by relaxation: every point moves across the road to where the path through its neighbours is smoothest,
 *  first on points 32 m apart, then 16, 8 and 4, so that a long bend is seen whole. The same line every time. */
function openLine(c: Course): void {
  const n = c.n, w = c.half - EDGE, o = c.line, X = new Float64Array(n), Z = new Float64Array(n), lo = new Float64Array(n).fill(-w), hi = new Float64Array(n).fill(w);
  // inside a bend tighter than the road is wide there is no room to cut: no nearer its middle than half its radius, taken over 6 m of road
  for (let i = 0; i < n; i++) { const a = wrap(c, i - 1), b = wrap(c, i + 1), k = Math.atan2(c.tx[b] * c.tz[a] - c.tz[b] * c.tx[a], c.tx[a] * c.tx[b] + c.tz[a] * c.tz[b]) / (2 * c.ds), r = .5 / Math.max(1e-6, Math.abs(k)); if (r < w) { if (k > 0) lo[i] = -r; else hi[i] = r; } }
  const put = (i: number) => { X[i] = c.x[i] - c.tz[i] * o[i]; Z[i] = c.z[i] + c.tx[i] * o[i]; };
  for (let i = 0; i < n; i++) put(i);
  // the turn at a point weighs as its square over the length it takes, so points crowded together inside a bend do not hide how tight it is
  const W = new Float64Array(n);
  for (let hop = 8; hop >= 1; hop >>= 1) {
    const cnt = Math.floor(n / hop); if (cnt < 8) continue; const at = (j: number) => c.loop ? (((j % cnt) + cnt) % cnt) * hop : Math.min(Math.max(j, 0), cnt - 1) * hop, full = 2 * hop * c.ds;
    for (let it = 0; it < PASSES; it++) {
      if (it % 5 === 0) for (let j = 0; j < cnt; j++) { const a = at(j - 1), b = at(j + 1), q = full / Math.max(full * .2, Math.hypot(X[b] - X[a], Z[b] - Z[a])); W[at(j)] = q * q * q; }
      for (let j = 0; j < cnt; j++) {
        const i = at(j), a = at(j - 1), b = at(j + 1), a2 = at(j - 2), b2 = at(j + 2), wa = W[a], wi = W[i], wb = W[b], all = wa + 4 * wi + wb;
        const gx = (2 * (wa + wi) * X[a] + 2 * (wb + wi) * X[b] - wa * X[a2] - wb * X[b2]) / all - X[i], gz = (2 * (wa + wi) * Z[a] + 2 * (wb + wi) * Z[b] - wa * Z[a2] - wb * Z[b2]) / all - Z[i];
        const v = o[i] + 1.4 * (gz * c.tx[i] - gx * c.tz[i]); o[i] = v < lo[i] ? lo[i] : v > hi[i] ? hi[i] : v; put(i);
      }
    }
    if (hop > 1) for (let j = 0; j < cnt; j++) { const i = at(j), b = at(j + 1), span = b > i ? hop : n - i; for (let q = 1; q < span; q++) { const e = i + q; if (e < n) { const v = o[i] + (o[b] - o[i]) * q / span; o[e] = v < lo[e] ? lo[e] : v > hi[e] ? hi[e] : v; put(e); } } }
  }
  // how sharply it bends: the turn between its headings a little before and a little after
  const g = Math.round(7 / c.ds); for (let i = 0; i < n; i++) { const a = wrap(c, i - g), b = wrap(c, i + g), hx = X[i] - X[a], hz = Z[i] - Z[a], jx = X[b] - X[i], jz = Z[b] - Z[i], L = (Math.hypot(hx, hz) + Math.hypot(jx, jz)) / 2 || 1; c.kl[i] = Math.atan2(jx * hz - jz * hx, hx * jx + hz * jz) / L; }
}

/** What a car's tyres can do: sideways at a standstill and per (m/s)² of its wings, and on the brakes (m/s²). */
export type Limits = { lat: number; wing: number; brake: number };
/** The fastest along one lane, as a square of the speed (m²/s²), at i·ds. */
export type Pace = Float64Array;

/** The fastest round a path that bends as `k`: what each bend allows, and back from it the braking for it, less of it the more the tyres are busy turning. */
export function paceOn(c: Course, k: (i: number) => number, g: Limits): Pace {
  const n = c.n, q = new Float64Array(n), K = new Float64Array(n);
  for (let i = 0; i < n; i++) { K[i] = Math.abs(k(i)); const d = K[i] - g.wing; q[i] = d > 1e-6 ? Math.min(1e4, g.lat / d) : 1e4; }
  const back = (i: number, j: number) => { const w = q[j] * K[j] / (g.lat + g.wing * q[j]), free = w < 1 ? Math.sqrt(1 - w * w) : 0, m = q[j] + 2 * g.brake * free * c.ds; if (m < q[i]) q[i] = m; };
  if (c.loop) for (let lap = 0; lap < 2; lap++) for (let i = n - 1; i >= 0; i--) back(i, (i + 1) % n); else { if (c.end > c.route.len) q[n - 1] = 0; for (let i = n - 2; i >= 0; i--) back(i, i + 1); } // past a sprint's finish the car comes to rest at the end of the road it knows
  return q;
}
/** The pace of the opened line and of five lanes across the road, for one grip. */
export type Paces = { line: Pace; lanes: Pace[]; at: number[] };
export function pacesOf(c: Course, g: Limits): Paces {
  const w = c.half - EDGE, at = [-w, -w / 2, 0, w / 2, w];
  return { line: paceOn(c, i => c.kl[i], g), at, lanes: at.map(o => paceOn(c, i => { const k = c.k[i]; return k / Math.max(.2, 1 + k * o); }, g)) };
}
/** The most at s for a car `o` metres to the right of the centre, as a square of the speed: the line's on the line, its lane's off it. `kept`: how far (m) it is held off the line in this bend, where that is more. */
export function paceAt(c: Course, p: Paces, s: number, o: number, kept = 0): number {
  const L = sample(c, p.line, s), off = Math.max(kept, Math.abs(o - sample(c, c.line, s))), f = off < .5 ? 0 : off > 2.5 ? 1 : (off - .5) / 2; if (f === 0) return L;
  const w = p.at[4], q = Math.min(3.999, Math.max(0, (o + w) / (w / 2))), j = Math.floor(q), t = q - j, a = sample(c, p.lanes[j], s), b = sample(c, p.lanes[j + 1], s); return L + (a + (b - a) * t - L) * f;
}
