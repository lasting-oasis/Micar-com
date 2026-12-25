/* The grid of a race of people: sixteen places in rows of two behind the start point, following the circuit back from it
   (a straight line back leaves the asphalt on seven of the eighteen events). Metres; pure. */
import { routeFor, trackLoaded, trackOfEvent } from './district';
import { nearestRoadPoint, roadRoute, routePoint } from './routes';
import { zoneRoads } from './zone';

/** as many places as the biggest room can hand out: race.ts's ROOM_MAX_LIMIT, which this file cannot import (race.ts reads
 *  events.ts, which reads this one: the constant would not be set yet). grid.test.ts holds the two together. */
export const GRID_PLACES = 16, GRID_ROW_M = 8, GRID_LANE_M = 3;
/** `h`: the car's heading there; `s`: how far along the event's route the place is (behind the line of a lap race: negative). */
export type GridPlace = { x: number; z: number; h: number; s: number };

/** Where the car on `slot` (0 is pole) stands at the start of `eventId`. Row r is 8r m behind the start along the circuit's
 *  closed centre line, the even place 3 m to its left, the odd 3 m to its right, facing the way the line runs there. A slot
 *  past the last is the last; one that is no number is pole. */
export function gridPlace(eventId: string, slot: number): GridPlace {
  const track = trackLoaded(trackOfEvent(eventId));
  if (!track) throw new Error('track not loaded: ' + trackOfEvent(eventId));
  const n = Number.isFinite(slot) ? Math.min(GRID_PLACES - 1, Math.max(0, Math.floor(slot))) : 0;
  const route = routeFor(eventId), p0 = routePoint(route, 0), road = zoneRoads({ kind: 'track', track })[0];
  const at = nearestRoadPoint(p0.x, p0.z, [road]), centre = roadRoute(road);
  const dir = at.tx * p0.tx + at.tz * p0.tz >= 0 ? 1 : -1; // the race may run against the order of the centre line's points
  const back = Math.floor(n / 2) * GRID_ROW_M, q = routePoint(centre, at.s - dir * back), tx = q.tx * dir, tz = q.tz * dir;
  const side = n % 2 ? GRID_LANE_M : -GRID_LANE_M;
  return { x: q.x - tz * side, z: q.z + tx * side, h: Math.atan2(tx, tz), s: route.loop && back ? -back : 0 };
}
