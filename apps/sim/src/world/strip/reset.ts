/* Where a car goes when it is put back on the road: when its driver asks (R), when an event is left, after too long away from the wheel. It stands on the
   asphalt, faces the way the race or the circuit runs, has room to the walls and to every other car and to where that will be in a moment, and is never
   further on than it had come. Pure and in metres; what a car keeps when it is put somewhere is resetVehicle's to say. */
import { boxFree, type Box, type Hull, type WallHash } from '../contact';
import { resetVehicle, type Vehicle } from '../physics';
import { nearestRoadPoint, roadRoute, routePoint, routeProgress, type RoadData, type Route } from './routes';

/** How much further back it looks each time there is no room, and how far at most (m). */
const BACK = 6, FURTHEST = 60;
/** The lanes to stand in (m to the right of the middle): anywhere on a road that is driven one way, on another one where its traffic drives. */
const ONE_WAY = [0, 3, -3], TWO_WAY = [3.2];

/** `s`: how far along the route the car had come; `dir`: 1 facing the way the route runs, -1 the other way; `free`: whether it can stand at a place, facing `h`. */
export type ResetAsk = { route: Route; s: number; dir: 1 | -1; lanes: readonly number[]; free: (x: number, z: number, h: number) => boolean };
/** The first place with room: beside the one it had come to, lane by lane, then a few metres back at a time. With none it is that place itself, so that asking always does something. */
export function safePose(a: ResetAsk): { x: number; z: number; h: number; s: number } {
  let first: { x: number; z: number; h: number; s: number } | null = null;
  for (let back = 0; back <= FURTHEST; back += BACK) for (const lane of a.lanes) {
    const at = a.s - back * a.dir, s = a.route.loop ? at : Math.min(a.route.len, Math.max(0, at)), p = routePoint(a.route, s), tx = p.tx * a.dir, tz = p.tz * a.dir;
    const pose = { x: p.x - tz * lane, z: p.z + tx * lane, h: Math.atan2(tx, tz), s }; if (a.free(pose.x, pose.z, pose.h)) return pose; first ??= pose;
  }
  return first!;
}

/** Whether a car of this size has room somewhere, among these walls and cars. */
export const clearOf = (hull: Hull, walls: WallHash, others: readonly Box[]): ResetAsk['free'] => (x, z, h) => boxFree(x, z, h, hull, walls, others);

/** Where a circuit crosses itself or runs beside itself, the nearest of its legs may be the other one. Of those not much further off than the nearest (m), a car that nobody has followed there is on the one it faces along,
 *  or, having spun round, back along: a leg counts as so much further off (m) for lying square across the car, and for running against it. */
const BESIDE = 9, ACROSS = 20, AGAINST = 4;
/** How far along a circuit the car stands, by its place and the way it faces; `at`: the nearest place on it. */
function legOf(V: Vehicle, route: Route, at: { x: number; z: number; s: number }): number {
  const { pts, cum } = route, n = pts.length, d = Math.hypot(at.x - V.x, at.z - V.z), off = (i: number): number => (pts[i][0] - V.x) ** 2 + (pts[i][1] - V.z) ** 2; let least = Infinity, s = at.s;
  for (let i = 0, was = off(n - 1), is = off(0); i < n; i++) {
    const next = off((i + 1) % n), top = is <= was && is < next && is < (d + BESIDE + 5) ** 2; was = is; is = next; if (!top) continue; // each leg's nearest place
    const q = routeProgress(route, V.x, V.z, cum[i], 9), run = routePoint(route, q.s), c = Math.sin(V.h) * run.tx + Math.cos(V.h) * run.tz, far = q.d + ACROSS * (1 - Math.abs(c)) + (c < 0 ? AGAINST : 0); if (q.d <= d + BESIDE && far < least) { least = far; s = q.s; }
  }
  return s;
}
const circuit = (road?: RoadData): boolean => !!road?.oneWay && road.loop;
/** The car followed along its circuit, step by step: once it has spun at a crossing, neither its place nor the way it faces says which road it was on. It is looked for LEAP metres either way of its last place, and has left that leg when it is further off than the walls stand (m). */
const LEAP = 12, LOST = 12;
export class Leg {
  private route: Route | null = null; private placed = 0; private s = 0;
  /** How far along this circuit the car is, on the leg it came by; null: it was put there, or has left it. */
  at(V: Vehicle, route: Route): number | null { if (this.route !== route || this.placed !== V.placed) return null; const q = routeProgress(route, V.x, V.z, this.s, LEAP); return q.d < LOST ? q.s : null; }
  /** After each step of the car. */
  step(V: Vehicle, roads: RoadData[]): void {
    if (!circuit(roads[0])) return;
    const route = roadRoute(roads[0]); this.s = this.at(V, route) ?? legOf(V, route, nearestRoadPoint(V.x, V.z, roads)); this.route = route; this.placed = V.placed;
  }
}

/** Back onto the road nearest to the car, stopped: the way that road is driven, or where it is driven both ways, the way the car faces. On a circuit, onto the leg it came by. */
export function snapToRoad(V: Vehicle, roads: RoadData[], free: ResetAsk['free'], leg?: Leg): void {
  const at = nearestRoadPoint(V.x, V.z, roads), road = at.road, route = roadRoute(road), s = circuit(road) ? leg?.at(V, route) ?? legOf(V, route, at) : at.s, run = routePoint(route, s), one = !!road.oneWay, dir = one || Math.sin(V.h) * run.tx + Math.cos(V.h) * run.tz >= 0 ? 1 : -1;
  const p = safePose({ route, s, dir, lanes: one ? ONE_WAY : TWO_WAY, free }); resetVehicle(V, p.x, p.z, p.h);
}
/** Back onto the route of a race, `s` metres along which the car had come, stopped and facing the way it runs. Returns how far along it stands now. */
export function snapToRoute(V: Vehicle, route: Route, s: number, free: ResetAsk['free']): number {
  const p = safePose({ route, s, dir: 1, lanes: ONE_WAY, free }); resetVehicle(V, p.x, p.z, p.h); return p.s;
}
