/* Finding the way in the hub (pure geometry, metres). A Nav is the way to one place: the ribbon on the tarmac, the big map,
   the minimap and the HUD's arrow all read the same `path`, which starts at the car and ends at the target. On the open
   apron the way is a straight line, bent round the other portals' rings and round what stands there; on the roads it
   follows them. The part already driven is dropped; a car that leaves the way gets a new one from where it is. */
import { HUB, RENTAL, type Pt } from './district';
import { shortestPath } from './roadGraph';

/** Enter works within this many metres of a marker or a portal, and there the GPS has done its job. */
export const NEAR_M = 11;
/** a way keeps this far (metres, from its middle) from anything solid: half a car (.98) and .6 to spare */
export const CLEAR_M = 1.6;
/** and out of the Enter circles of the portals it only passes */
const RING_M = NEAR_M + 1;
/** off the way by more than OFF_M for OFF_S seconds: a new one, at most every REPLAN_S; the line joins the way JOIN_M ahead of the car */
export const OFF_M = 12, OFF_S = .6, REPLAN_S = 1;
const JOIN_M = 8, SCAN_M = 40, LOOK_M = 20, BEND_M = 2;
/** the same three on a course laid out beforehand, which is to be driven as it is: between cones no corner is cut by 2 m */
const LAID = { JOIN: 2, LOOK: 5, BEND: .6 };

// ---- the apron: the ground inside the fence
const FENCE = HUB.walls[0], xs = FENCE.map(p => p[0]), zs = FENCE.map(p => p[1]);
export const APRON = { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
export const onApron = (x: number, z: number): boolean => x > APRON.minX && x < APRON.maxX && z > APRON.minZ && z < APRON.maxZ;
/** Where a car on the apron is put back (R): there is no road to put it on, so where it stands, or just inside the fence with its nose to the open; where
 *  there is no room (`free`), the nearest place with some, behind it first. Null outside the fence. */
export function apronPose(x: number, z: number, h: number, free: (x: number, z: number, h: number) => boolean = () => true, edge = 4): { x: number; z: number; h: number } | null {
  if (!onApron(x, z)) return null;
  const inside = (qx: number, qz: number): Pt => [Math.max(APRON.minX + edge, Math.min(APRON.maxX - edge, qx)), Math.max(APRON.minZ + edge, Math.min(APRON.maxZ - edge, qz))];
  const [px, pz] = inside(x, z), to = px === x && pz === z ? h : Math.atan2(px - x, pz - z); if (free(px, pz, to)) return { x: px, z: pz, h: to };
  for (const r of [3, 6, 9, 12]) for (const k of [4, 3, 5, 2, 6, 1, 7, 0]) { const a = to + k * Math.PI / 4, [qx, qz] = inside(px + Math.sin(a) * r, pz + Math.cos(a) * r); if (free(qx, qz, to)) return { x: qx, z: qz, h: to }; }
  return { x: px, z: pz, h: to };
}
/** the gate: the gap between the fence's two ends, driven on the right of the lamp post that stands in its middle */
const G0 = FENCE[0], G1 = FENCE[FENCE.length - 1], GX = (G0[0] + G1[0]) / 2, GZ = (G0[1] + G1[1]) / 2;
export const GATE = { x: GX, z: GZ, in: [GX + 3.6, GZ] as Pt, out: [GX - 3.6, GZ] as Pt, road: [GX, GZ + 14] as Pt };
/** Straight in, straight out: the way over the apron begins and ends this far inside the gate, or it would cut across the other lane right in it. */
const WELL_IN = GZ - 10;

/** the lamps stand in a row along the fence, 3 m inside it, north and south */
const LAMPS = [-150, -100, -50, 0, 50, 100, 150];
/** what stands on the apron, as capsules: ax, az, bx, bz, radius (public/strip/hub.glb and scene/world/rentalLot.ts; nav.test.ts holds this list to the model) */
export type Solid = readonly [number, number, number, number, number];
const post = (x: number, z: number, r = .25): Solid => [x, z, x, z, r];
const { bay, kiosk } = RENTAL, fx = Math.sin(bay.h), fz = Math.cos(bay.h);
/** a point `f` metres ahead of the rental bay's middle and `r` to its right */
const byBay = (f: number, r: number): Pt => [bay.x + fx * f - fz * r, bay.z + fz * f + fx * r];
export const SOLIDS: readonly Solid[] = [
  [APRON.minX + 6, 39, APRON.minX + 6, 121, 4.5], post(APRON.minX + 4, 40, .3), post(APRON.minX + 4, 20, .3), // the garages and their sign's legs
  ...Object.values(HUB.portals).map(p => post(p[0], p[1] - 12)), // each portal's sign post
  ...LAMPS.flatMap(x => [post(x, APRON.minZ + 3), post(x, APRON.maxZ - 3)]), // the lamps
  ...[[3.8, 2.8], [3.8, -2.8], [-3.8, 2.8], [-3.8, -2.8]].map(([f, r]) => post(...byBay(f, r))), post(kiosk.x, kiosk.z, 2.7), // the canopy's posts, the booth
];
const RINGS: readonly Pt[] = Object.values(HUB.portals);

/** the distance from (px, pz) to the segment a-b */
export function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz, t = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L2)) : 0;
  return Math.hypot(ax + dx * t - px, az + dz * t - pz);
}
/** the distance between two segments (0 where they cross) */
export function segGap(a: Pt, b: Pt, cx: number, cz: number, dx: number, dz: number): number {
  const o = (px: number, pz: number, qx: number, qz: number, rx: number, rz: number) => (qx - px) * (rz - pz) - (qz - pz) * (rx - px);
  if (o(a[0], a[1], b[0], b[1], cx, cz) * o(a[0], a[1], b[0], b[1], dx, dz) < 0 && o(cx, cz, dx, dz, a[0], a[1]) * o(cx, cz, dx, dz, b[0], b[1]) < 0) return 0;
  return Math.min(segDist(a[0], a[1], cx, cz, dx, dz), segDist(b[0], b[1], cx, cz, dx, dz), segDist(cx, cz, a[0], a[1], b[0], b[1]), segDist(dx, dz, a[0], a[1], b[0], b[1]));
}
export const FENCES: readonly Solid[] = HUB.walls.flatMap(w => w.slice(1).map((q, i): Solid => [w[i][0], w[i][1], q[0], q[1], 0]));
const wellIn = (p: Pt): boolean => p[0] > APRON.minX + CLEAR_M && p[0] < APRON.maxX - CLEAR_M && p[1] > APRON.minZ + CLEAR_M && p[1] < APRON.maxZ - CLEAR_M;
/** A car can drive straight from a to b on the apron: clear of the fence and the solids, and not through a ring that neither end is in.
 *  An end that already stands closer than that may leave, but not get closer. */
export function clearRun(a: Pt, b: Pt): boolean {
  const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), z0 = Math.min(a[1], b[1]), z1 = Math.max(a[1], b[1]);
  const hits = ([cx, cz, dx, dz, r]: Solid): boolean => {
    const m = CLEAR_M + r; if (Math.max(cx, dx) < x0 - m || Math.min(cx, dx) > x1 + m || Math.max(cz, dz) < z0 - m || Math.min(cz, dz) > z1 + m) return false;
    return segGap(a, b, cx, cz, dx, dz) < Math.min(m, segDist(a[0], a[1], cx, cz, dx, dz) - .01, segDist(b[0], b[1], cx, cz, dx, dz) - .01);
  };
  if (!(wellIn(a) && wellIn(b)) && FENCES.some(hits)) return false; // the fence is a box: two points well inside it see each other
  if (SOLIDS.some(hits)) return false;
  for (const [x, z] of RINGS) if (Math.hypot(a[0] - x, a[1] - z) > RING_M && Math.hypot(b[0] - x, b[1] - z) > RING_M && segDist(x, z, a[0], a[1], b[0], b[1]) < RING_M) return false;
  return true;
}

// ---- the apron's junctions: four round each portal, before and behind the rental bay and at its corners, round the booth, inside the gate and at the fence's end beside it, and on either side of the lamps along that fence
type Net = { at: Pt[]; to: { k: number; w: number }[][] };
let net: Net | undefined;
function junctions(): Net {
  const R = RING_M + 2, at: Pt[] = [];
  for (const [x, z] of RINGS) at.push([x - R, z - R], [x + R, z - R], [x - R, z + R], [x + R, z + R]);
  at.push(byBay(9, 0), byBay(-9, 0), byBay(6.5, 5), byBay(6.5, -5), byBay(-6.5, 5), byBay(-6.5, -5)); for (const [i, j] of [[-6, -6], [6, -6], [-6, 6], [6, 6]]) at.push([kiosk.x + i, kiosk.z + j]);
  at.push(GATE.in, GATE.out, [GATE.in[0], WELL_IN], [GATE.out[0], WELL_IN], [GATE.out[0] - 1.9, GZ - 2]);
  for (const x of LAMPS) for (const i of [x - 7, x + 7]) if (x && i > LAMPS[0]) at.push([i, GZ - 6]);
  const to: Net['to'] = at.map(() => []);
  for (let i = 0; i < at.length; i++) for (let k = i + 1; k < at.length; k++) if (clearRun(at[i], at[k])) { const w = Math.hypot(at[i][0] - at[k][0], at[i][1] - at[k][1]); to[i].push({ k, w }); to[k].push({ k: i, w }); }
  return { at, to };
}
/** The way over the apron: straight when it is clear, else the shortest by the junctions. */
export function across(a: Pt, b: Pt): Pt[] {
  if (clearRun(a, b)) return [a, b];
  const N = net ??= junctions(), n = N.at.length, off = N.at.map(p => Math.hypot(p[0] - a[0], p[1] - a[1])), dist = off.map((d, i) => clearRun(a, N.at[i]) ? d : Infinity), prev = new Array<number>(n).fill(-1), done = new Array<boolean>(n).fill(false);
  if (dist.every(d => d === Infinity)) { const k = off.indexOf(Math.min(...off)); dist[k] = off[k]; } // from a corner none of them is seen from: to the nearest all the same, and on from there, not straight through everything
  let end = -1, best = Infinity;
  for (;;) {
    let u = -1; for (let i = 0; i < n; i++) if (!done[i] && dist[i] < best && (u < 0 || dist[i] < dist[u])) u = i;
    if (u < 0) break;
    done[u] = true;
    const L = dist[u] + Math.hypot(N.at[u][0] - b[0], N.at[u][1] - b[1]); if (L < best && clearRun(N.at[u], b)) { best = L; end = u; }
    for (const e of N.to[u]) if (dist[u] + e.w < dist[e.k]) { dist[e.k] = dist[u] + e.w; prev[e.k] = u; }
  }
  const mid: Pt[] = []; for (let v = end; v >= 0; v = prev[v]) mid.push(N.at[v]);
  return [a, ...mid.reverse(), b];
}

/** The way from one place in the hub to another, as a polyline that starts and ends exactly there. A road is used only from outside the fence (by the nearest point of it) or to get there. */
export function planRoute(from: Pt, to: Pt): Pt[] {
  const a = onApron(from[0], from[1]), b = onApron(to[0], to[1]), mouth = !a && Math.abs(from[0] - GX) < 8 && from[1] >= GZ && from[1] < GATE.road[1];
  const p = a && b ? across(from, to)
    : b ? [from, ...(mouth ? [] : shortestPath(from, GATE.road)), GATE.in, ...across([GATE.in[0], WELL_IN], to)]
    : a ? [...across(from, from[1] < WELL_IN || from[0] > GATE.in[0] - CLEAR_M ? [GATE.out[0], WELL_IN] : GATE.out), GATE.out, ...shortestPath(GATE.road, to), to] // (from nearer than that straight out, but not across the lane of those who come in)
    : [from, ...shortestPath(from, to), to];
  return p.filter((q, i) => !i || i === p.length - 1 || Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) > .5).map((q): Pt => [q[0], q[1]]);
}

// ---- the way being driven
export type Nav = {
  target: Pt;
  /** what is left of the way: the car first, the target last (one array for everything that draws it) */
  path: Pt[];
  /** metres left along it */
  left: number;
  /** the point of it to steer for (the HUD's arrow) */
  aim: Pt;
  /** the way as planned (another array for each new one), the distance along it of each point, the first point still ahead, and how far along the car is */
  way: Pt[]; cum: number[]; next: number; s: number;
  off: number; wait: number;
  /** it was laid out beforehand (startNav's `way`), until the car leaves it */
  laid: boolean;
};
function lay(n: Nav, way: Pt[]): void {
  n.way = way; n.cum = [0]; for (let i = 1; i < way.length; i++) n.cum.push(n.cum[i - 1] + Math.hypot(way[i][0] - way[i - 1][0], way[i][1] - way[i - 1][1]));
  n.s = n.off = 0; n.next = -1; n.wait = REPLAN_S;
}
/** Start on the way to `target` (`way`: a course laid out beforehand instead of the shortest one). */
export function startNav(x: number, z: number, target: Pt, way?: Pt[]): Nav {
  const n: Nav = { target, path: [], left: 0, aim: target, way: [], cum: [], next: -1, s: 0, off: 0, wait: 0, laid: !!way };
  lay(n, way ?? planRoute([x, z], target)); trim(n, x, z, 0); return n;
}
function trim(n: Nav, x: number, z: number, v: number): void {
  const last = n.way.length - 1; let k = Math.max(1, n.next); while (k < last && n.cum[k] < n.s + (n.laid ? LAID.JOIN : JOIN_M)) k++;
  if (k !== n.next) { n.next = k; n.path = [[x, z], ...n.way.slice(k)]; } else { n.path[0][0] = x; n.path[0][1] = z; }
  const p = n.path; n.left = Math.hypot(p[1][0] - x, p[1][1] - z) + n.cum[last] - n.cum[k];
  // look ahead along it, but not round a corner: the straight line there may not leave the way by more than BEND_M
  let look = (n.laid ? LAID.LOOK : LOOK_M) + Math.abs(v); const most = n.laid ? LAID.BEND : BEND_M; n.aim = p[1];
  for (let i = 1; i < p.length && look > 0; i++) {
    const [ax, az] = p[i - 1], d = Math.hypot(p[i][0] - ax, p[i][1] - az), t = d > look ? look / d : 1, q: Pt = [ax + (p[i][0] - ax) * t, az + (p[i][1] - az) * t];
    let bend = false; for (let j = 1; j < i && !bend; j++) bend = segDist(p[j][0], p[j][1], x, z, q[0], q[1]) > most;
    if (bend) break;
    n.aim = q; look -= d;
  }
}
/** Once per frame: the car is at (x, z) doing v m/s. 'there': inside the ring, Enter works; 'new': the car had left the way and got another. */
export function stepNav(n: Nav, x: number, z: number, v: number, dt: number): 'on' | 'new' | 'there' {
  n.wait -= dt;
  let bd = Infinity, bs = n.s, k = 0; while (k + 2 < n.way.length && n.cum[k + 1] <= n.s) k++;
  for (; k + 1 < n.way.length && n.cum[k] <= n.s + SCAN_M; k++) {
    const [ax, az] = n.way[k], [bx, bz] = n.way[k + 1], L = n.cum[k + 1] - n.cum[k]; if (L < 1e-6) continue;
    const s = Math.max(n.s, n.cum[k] + Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / (L * L))) * L), t = (s - n.cum[k]) / L, d = Math.hypot(ax + (bx - ax) * t - x, az + (bz - az) * t - z);
    if (d < bd) { bd = d; bs = s; }
  }
  n.off = bd > OFF_M ? n.off + dt : 0;
  const fresh = n.off > OFF_S && n.wait <= 0; if (fresh) { lay(n, planRoute([x, z], n.target)); n.laid = false; } else n.s = bs;
  trim(n, x, z, v);
  return Math.hypot(x - n.target[0], z - n.target[1]) < NEAR_M ? 'there' : fresh ? 'new' : 'on';
}
