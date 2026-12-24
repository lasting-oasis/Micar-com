// The Strip's routes: arbitrary polylines in metres (pure geometry).
import { clamp, resetVehicle, type Vehicle } from '../physics';

export type Pt = [number, number];
export type RoadData = { id: string; pts: Pt[]; loop: boolean; width: number };
export type Route = { pts: Pt[]; cum: number[]; len: number; loop: boolean; cps: number[] };

/** A polyline -> route; s = distance along. cps (checkpoint distances) default: loop -> [0]; else [0, len]. */
export function buildRoute(pts: Pt[], loop: boolean, cps?: number[]): Route {
  const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  if (loop) { const a = pts[pts.length - 1], b = pts[0]; cum.push(cum[cum.length - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  const len = cum[cum.length - 1];
  return { pts, cum, len, loop, cps: cps ?? (loop ? [0] : [0, len]) };
}
const versions = new WeakMap<Route, string>();
/** A short name for exactly this line: another one as soon as a point or a checkpoint of it moves by a centimetre. A time belongs to the line it was driven on. */
export function routeVersion(r: Route): string {
  let v = versions.get(r); if (v) return v;
  let h = 2166136261; const add = (n: number) => { h = Math.imul(h ^ (Math.round(n * 100) | 0), 16777619); };
  for (const p of r.pts) { add(p[0]); add(p[1]); } for (const c of r.cps) add(c); add(r.loop ? 1 : 0);
  v = (h >>> 0).toString(36); versions.set(r, v); return v;
}
export function routePoint(route: Route, s: number): { x: number; z: number; tx: number; tz: number } {
  const L = route.len; if (route.loop) s = ((s % L) + L) % L; else s = clamp(s, 0, L);
  const pts = route.pts, cum = route.cum, n = pts.length;
  let lo = 0, hi = cum.length - 1; while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= s) lo = mid; else hi = mid; }
  const p0 = pts[lo], p1 = pts[(lo + 1) % n], segL = cum[lo + 1] - cum[lo] || 1, t = (s - cum[lo]) / segL;
  return { x: p0[0] + (p1[0] - p0[0]) * t, z: p0[1] + (p1[1] - p0[1]) * t, tx: (p1[0] - p0[0]) / segL, tz: (p1[1] - p0[1]) / segL };
}
/** The route's point nearest (x, z), looked for from `span` metres before `sGuess` to `span` after: how far along it is, and how far away.
 *  Exact, on the line itself: a crossing is timed from two of these. On a loop the distance counts on over the laps (below 0 behind the start). */
export function routeProgress(route: Route, x: number, z: number, sGuess: number, span = 50): { s: number; d: number } {
  const { pts, cum, len: L, loop } = route, n = pts.length, last = cum.length - 2, from = sGuess - span, to = sGuess + span;
  let lap = loop ? Math.floor(from / L) : 0, i = 0, hi = last + 1;
  const at = loop ? from - lap * L : from; while (i < hi - 1) { const mid = (i + hi) >> 1; if (cum[mid] <= at) i = mid; else hi = mid; }
  let best = loop ? sGuess : clamp(sGuess, 0, L), bd = Infinity;
  for (;;) {
    const s0 = lap * L + cum[i], segL = cum[i + 1] - cum[i];
    if (segL > 0) {
      const p0 = pts[i], p1 = pts[(i + 1) % n], ex = (p1[0] - p0[0]) / segL, ez = (p1[1] - p0[1]) / segL;
      const t = clamp(clamp((x - p0[0]) * ex + (z - p0[1]) * ez, from - s0, to - s0), 0, segL), dx = p0[0] + ex * t - x, dz = p0[1] + ez * t - z, d = dx * dx + dz * dz;
      if (d < bd) { bd = d; best = s0 + t; }
    }
    if (s0 + segL >= to) break;
    if (++i > last) { if (!loop) break; i = 0; lap++; }
  }
  return { s: best, d: Math.sqrt(bd) };
}

/** A polyline resampled every `step` metres, then averaged over `k` points either side, `n` times (an open one keeps its ends): its corners come out round. */
export function tidy(pts: Pt[], loop: boolean, step = 3, k = 3, n = 3): Pt[] {
  const r = buildRoute(pts, loop), m = Math.max(1, Math.round(r.len / step)), c = loop ? m : m + 1; let p = Array.from({ length: c }, (_, i): Pt => { const q = routePoint(r, i * r.len / m); return [q.x, q.z]; });
  for (; n > 0; n--) p = p.map((_, i): Pt => { const w = loop ? k : Math.min(k, i, c - 1 - i); let x = 0, z = 0; for (let j = -w; j <= w; j++) { const q = p[(i + j + c) % c]; x += q[0]; z += q[1]; } return [x / (2 * w + 1), z / (2 * w + 1)]; });
  return p;
}
export function cpPoint(route: Route, k: number): { x: number; z: number } { const p = routePoint(route, route.cps[k % route.cps.length]); return { x: p.x, z: p.z }; }

/** Closest point on any road: coarse scan of each road's points, then refine on the two adjacent segments (wrapping on loops). */
export function nearestRoadPoint(x: number, z: number, roads: RoadData[]): { x: number; z: number; tx: number; tz: number; road: RoadData; s: number } {
  let bd = Infinity, bi = 0, bk = 0;
  for (let i = 0; i < roads.length; i++) { const pts = roads[i].pts; for (let k = 0; k < pts.length; k++) { const d = (pts[k][0] - x) ** 2 + (pts[k][1] - z) ** 2; if (d < bd) { bd = d; bi = i; bk = k; } } }
  const road = roads[bi], pts = road.pts, n = pts.length, route = roadRoute(road);
  bd = Infinity; let out = { x: pts[bk][0], z: pts[bk][1], tx: 1, tz: 0, road, s: route.cum[bk] };
  const segs: number[] = [];
  if (road.loop) segs.push((bk - 1 + n) % n, bk); else { if (bk > 0) segs.push(bk - 1); if (bk < n - 1) segs.push(bk); }
  for (const a of segs) {
    const p0 = pts[a], p1 = pts[(a + 1) % n], dx = p1[0] - p0[0], dz = p1[1] - p0[1], L2 = dx * dx + dz * dz || 1;
    const t = clamp(((x - p0[0]) * dx + (z - p0[1]) * dz) / L2, 0, 1), px = p0[0] + dx * t, pz = p0[1] + dz * t, d = (px - x) ** 2 + (pz - z) ** 2;
    if (d < bd) { const L = Math.sqrt(L2); bd = d; out = { x: px, z: pz, tx: dx / L, tz: dz / L, road, s: route.cum[a] + t * L }; }
  }
  return out;
}
/** Put the car on the nearest road, facing along it the way it was going: stopped, as wherever a car is put back (resetVehicle). */
export function snapToRoad(V: Vehicle, roads: RoadData[]): void {
  const q = nearestRoadPoint(V.x, V.z, roads), along = Math.sin(V.h) * q.tx + Math.cos(V.h) * q.tz >= 0 ? 1 : -1;
  resetVehicle(V, q.x, q.z, Math.atan2(along * q.tx, along * q.tz));
}
export function offsetPts(pts: Pt[], offset: Pt): Pt[] { return pts.map((p): Pt => [p[0] + offset[0], p[1] + offset[1]]); }
const routeCache = new WeakMap<RoadData, Route>();
export function roadRoute(road: RoadData): Route { let r = routeCache.get(road); if (!r) { r = buildRoute(road.pts, road.loop); routeCache.set(road, r); } return r; }
