// A zone is where the player is: the hub, or one circuit (world metres, offset applied).
import { HUB, type Bounds, type HubData, type Pt, type RoadData, type TrackData } from './district';
import hubJson from './hub.json';
import { APRON } from './nav';
import { offsetPts } from './routes';
import { groundOf, type GroundMap } from '../surface';

export type Zone = { kind: 'hub' } | { kind: 'track'; track: TrackData };

// computed once per track data object (the HUD and the runner ask every frame)
const roadsOf = new WeakMap<TrackData, RoadData[]>(), wallsOf = new WeakMap<TrackData, Pt[][]>(), groundsOf = new WeakMap<TrackData, GroundMap>();
export function zoneRoads(z: Zone): RoadData[] {
  if (z.kind === 'hub') return HUB.roads;
  const t = z.track; let r = roadsOf.get(t);
  if (!r) { r = [{ id: 'centre', pts: offsetPts(t.centre.pts, t.offset), loop: true, width: t.centre.width, oneWay: true }]; roadsOf.set(t, r); }
  return r;
}
export function zoneWalls(z: Zone): Pt[][] {
  if (z.kind === 'hub') return HUB.walls;
  const t = z.track; let w = wallsOf.get(t);
  if (!w) { w = t.walls.map(p => offsetPts(p, t.offset)); wallsOf.set(t, w); }
  return w;
}
/** The hub's ground is the one drawn there (zone.test.ts holds it to the model): the roads and the paddock's tarmac, which ends at the fence, are asphalt and the rest is grass.
 *  The roads as they were exported: the model is made of those, and HUB's have rounder corners. */
let hub: GroundMap | undefined;
function hubGround(): GroundMap {
  const roads = (hubJson as unknown as HubData).roads.map(({ pts, loop, width }) => groundOf({ offset: [0, 0], centre: { pts: loop ? pts : [...pts, ...pts.slice(1, -1).reverse()], width, loop: true } } as unknown as TrackData)); // (a circuit is closed: a road that ends runs there and back)
  const apron = (x: number, z: number): number => Math.min(x - APRON.minX, APRON.maxX - x, z - APRON.minZ, APRON.maxZ - z);
  return { edge: (x, z) => Math.max(apron(x, z), ...roads.map(r => r.edge(x, z))), at: (x, z) => apron(x, z) >= 0 || roads.some(r => r.at(x, z) === 'asphalt') ? 'asphalt' : 'grass' };
}
/** What the wheels stand on here. */
export function zoneGround(z: Zone): GroundMap {
  if (z.kind === 'hub') return hub ??= hubGround();
  let g = groundsOf.get(z.track); if (!g) { g = groundOf(z.track); groundsOf.set(z.track, g); }
  return g;
}
export function zoneBounds(z: Zone): Bounds {
  if (z.kind === 'hub') return HUB.bounds;
  const b = z.track.bounds, [ox, oz] = z.track.offset; return { minX: b.minX + ox, minZ: b.minZ + oz, maxX: b.maxX + ox, maxZ: b.maxZ + oz };
}
