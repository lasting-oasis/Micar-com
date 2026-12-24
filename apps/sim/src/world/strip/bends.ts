/* The bends of a route, from its shape alone: a sprint's next-bend cue and a Street X's clean exits read them. The same
   rule as the circuit maps' corner numbers (tools/blender/circuit_maps.py and trackside.py), so both count alike.
   Pure: no THREE, no DOM. */
import type { Route } from './routes';

/** Metres along the route where it begins, is sharpest and ends; `r` its radius there, `turn` radians in all, + right (as the driver sees it, and as the car steers). */
export type Bend = { a: number; s: number; b: number; r: number; turn: number };
/** Tighter than a 300 m radius, one bend when nearer than 25 m the same way, and at least 25 degrees in all. */
export const BEND_K = 1 / 300, BEND_GAP = 25, BEND_TURN = 25 * Math.PI / 180;
const W = 3, SMOOTH = 6; // points (3 m apart): the curvature's reach each way, then its average over 13 (about 40 m)

const cache = new WeakMap<Route, Bend[]>();
/** A route's bends, in driving order from its start. */
export function bends(route: Route): Bend[] { let l = cache.get(route); if (!l) { l = find(route); cache.set(route, l); } return l; }

function find(route: Route): Bend[] {
  const { pts, cum, loop } = route, n = pts.length, ix = (i: number) => ((i % n) + n) % n, off = (i: number) => !loop && (i < 0 || i >= n);
  const raw = pts.map((b, i) => { if (off(i - W) || off(i + W)) return 0;
    const a = pts[ix(i - W)], c = pts[ix(i + W)], ax = b[0] - a[0], az = b[1] - a[1], bx = c[0] - b[0], bz = c[1] - b[1], la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
    return la * lb ? 2 * (ax * bz - az * bx) / (la * lb * (la + lb)) : 0; });
  const k = raw.map((_, i) => { let t = 0, m = 0; for (let j = i - SMOOTH; j <= i + SMOOTH; j++) if (!off(j)) { t += raw[ix(j)]; m++; } return t / m; });
  const step = (i: number) => i + 1 < n || loop ? cum[i + 1] - cum[i] : 0, sg = k.map(v => Math.abs(v) > BEND_K ? Math.sign(v) : 0);
  // one lap of indices from a straight (a loop's bend over the line stays whole), past n on a loop: at() is metres from the start
  const from = loop ? Math.max(0, sg.indexOf(0)) : 0, at = (i: number) => cum[ix(i)] + (i >= n ? route.len : 0), runs: { g: number; i: number[] }[] = [];
  for (let i = from; i < from + n; i++) { const g = sg[ix(i)], last = runs[runs.length - 1]; if (!g) continue;
    if (last?.g === g && at(i) - at(last.i[last.i.length - 1]) < BEND_GAP) last.i.push(i); else runs.push({ g, i: [i] }); }
  return runs.flatMap(({ g, i }) => {
    const turn = i.reduce((t, j) => t + Math.abs(k[ix(j)]) * step(ix(j)), 0), top = i.reduce((p, j) => Math.abs(k[ix(j)]) > Math.abs(k[ix(p)]) ? j : p, i[0]), m = (j: number) => at(j) % (loop ? route.len : Infinity);
    return turn < BEND_TURN ? [] : [{ a: m(i[0]), s: m(top), b: m(i[i.length - 1]), r: 1 / Math.abs(k[ix(top)]), turn: g * turn }];
  }).sort((p, q) => p.s - q.s);
}

/** The bend a car `s` metres along drives up to: its number from 1, and the metres to where it begins (0 once in it). From a
 *  bend's sharpest point on it is the next one. Null past an open route's last. */
export function nextBend(route: Route, s: number): { bend: Bend; n: number; d: number } | null {
  const L = route.len, l = bends(route), at = route.loop ? ((s % L) + L) % L : s; if (!l.length) return null;
  let i = l.findIndex(b => b.s > at); const wrap = i < 0 ? L : 0; if (i < 0) { if (!route.loop) return null; i = 0; }
  const b = l[i], a = b.a > b.s ? b.a - L : b.a; return { bend: b, n: i + 1, d: Math.max(0, a + wrap - at) };
}

/** What a sprint says of the next bend: how tight, by its radius (to 40 m, to 90 m, wider), which way, and the metres to it. */
export type BendCue = { word: 'tight' | 'bend' | 'fast'; right: boolean; d: number };
export const TIGHT_R = 40, BEND_R = 90;
export function bendCue(route: Route, s: number): BendCue | null {
  const q = nextBend(route, s); return q && { word: q.bend.r <= TIGHT_R ? 'tight' : q.bend.r <= BEND_R ? 'bend' : 'fast', right: q.bend.turn > 0, d: q.d };
}
