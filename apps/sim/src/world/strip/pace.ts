/* The speed a car can carry along a route (pure, metres): held to its grip in the bends, its brakes before them and its
   engine after them. Without it a computer car takes a bend at whatever its steering can follow (2.6 to 3.6 g). */
import { routePoint, type Route } from './routes';

/** what is asked of the car: top speed m/s, pull from a standstill, braking and cornering m/s² */
export type Reach = { top: number; acc: number; brk: number; lat: number };
export type Pace = { v: Float32Array; at(s: number): number };
const PACE_M = 4, WIN = 9; // the plan's grid; a bend is measured over 2 x WIN metres, the least a car's own line can round off
export function paceOf(route: Route, r: Reach): Pace {
  const n = Math.ceil(route.len / PACE_M), v = new Float32Array(n + 1), L = route.len, head = (s: number) => { const p = routePoint(route, route.loop ? s : Math.max(0, Math.min(L, s))); return Math.atan2(p.tx, p.tz); };
  for (let i = 0; i <= n; i++) { const d = head(i * PACE_M + WIN) - head(i * PACE_M - WIN), turn = Math.abs(Math.atan2(Math.sin(d), Math.cos(d))); v[i] = Math.min(r.top, Math.sqrt(r.lat * 2 * WIN / Math.max(1e-4, turn))); }
  for (let pass = route.loop ? 2 : 1; pass > 0; pass--) { // a loop's end runs into its start: twice round
    for (let i = 1; i <= n; i++) v[i] = Math.min(v[i], Math.sqrt(v[i - 1] ** 2 + 2 * r.acc * Math.max(.04, 1 - (v[i - 1] / r.top) ** 2) * PACE_M));
    if (route.loop) v[0] = Math.min(v[0], v[n]);
    for (let i = n; i-- > 0;) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * r.brk * PACE_M));
    if (route.loop) v[n] = Math.min(v[n], v[0]);
  }
  return { v, at(s) { const x = (route.loop ? ((s % L) + L) % L : Math.max(0, Math.min(L, s))) / PACE_M, i = Math.min(n - 1, Math.floor(x)); return v[i] + (v[i + 1] - v[i]) * Math.min(1, x - i); } };
}
