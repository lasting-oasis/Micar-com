/* Where a car goes when it is put back on the road: when its driver asks (R), when an event is left, after too long away from the wheel. It stands on the
   asphalt, faces the way the race or the circuit runs, has room to the walls and to every other car and to where that will be in a moment, and is never
   further on than it had come. Pure and in metres; what a car keeps when it is put somewhere is resetVehicle's to say. */
import { boxFree, type Box, type Hull, type WallHash } from '../contact';
import { resetVehicle, type Vehicle } from '../physics';
import { nearestRoadPoint, roadRoute, routePoint, type RoadData, type Route } from './routes';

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

/** Back onto the road nearest to the car, stopped: the way that road is driven, or where it is driven both ways, the way the car faces. */
export function snapToRoad(V: Vehicle, roads: RoadData[], free: ResetAsk['free']): void {
  const { road, s } = nearestRoadPoint(V.x, V.z, roads), route = roadRoute(road), run = routePoint(route, s), one = !!road.oneWay, dir = one || Math.sin(V.h) * run.tx + Math.cos(V.h) * run.tz >= 0 ? 1 : -1;
  const p = safePose({ route, s, dir, lanes: one ? ONE_WAY : TWO_WAY, free }); resetVehicle(V, p.x, p.z, p.h);
}
/** Back onto the route of a race, `s` metres along which the car had come, stopped and facing the way it runs. Returns how far along it stands now. */
export function snapToRoute(V: Vehicle, route: Route, s: number, free: ResetAsk['free']): number {
  const p = safePose({ route, s, dir: 1, lanes: ONE_WAY, free }); resetVehicle(V, p.x, p.z, p.h); return p.s;
}
