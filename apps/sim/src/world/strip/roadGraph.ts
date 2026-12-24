// The hub's roads as a graph: shortest paths for the GPS, random walks for the wandering traffic (pure geometry).
import { HUB, type Pt, type RoadData } from './district';
import { roadRoute, routePoint } from './routes';
import { rnd } from '../random';

type Edge = { to: number; w: number };
type Graph = { pts: Pt[]; adj: Edge[][] };
let graph: Graph | undefined;
const JUNCTION = 3, MERGE = 0.05, STRAIGHT_ON = 0.6;

function roadById(id: string): RoadData {
  const r = HUB.roads.find((x) => x.id === id);
  if (!r) throw new Error(`unknown hub road: ${id}`);
  return r;
}

function build(): Graph {
  const pts: Pt[] = [], owner: number[] = [], adj: Edge[][] = [];
  const link = (a: number, b: number) => {
    if (a === b || adj[a].some((e) => e.to === b)) return;
    const w = Math.hypot(pts[a][0] - pts[b][0], pts[a][1] - pts[b][1]);
    adj[a].push({ to: b, w }); adj[b].push({ to: a, w });
  };
  HUB.roads.forEach((road, ri) => {
    const ids: number[] = [];
    for (const p of road.pts) {
      // coincident points (also repeated points within a road) share one node (no zero-length edges)
      let id = -1;
      for (let i = 0; i < pts.length; i++) if (Math.hypot(pts[i][0] - p[0], pts[i][1] - p[1]) < MERGE) { id = i; break; }
      if (id < 0) { id = pts.length; pts.push([p[0], p[1]]); owner.push(ri); adj.push([]); }
      ids.push(id);
    }
    for (let k = 1; k < ids.length; k++) link(ids[k - 1], ids[k]);
    if (road.loop && ids.length > 2) link(ids[ids.length - 1], ids[0]);
  });
  for (let a = 0; a < pts.length; a++) for (let b = a + 1; b < pts.length; b++) {
    if (owner[a] !== owner[b] && Math.hypot(pts[a][0] - pts[b][0], pts[a][1] - pts[b][1]) <= JUNCTION) link(a, b);
  }
  return { pts, adj };
}
const G = (): Graph => (graph ??= build());

// Ties go to the lowest index (harmless: coincident nodes are merged).
function nearestNode(g: Graph, x: number, z: number): number {
  let best = 0, bd = Infinity;
  for (let i = 0; i < g.pts.length; i++) { const d = (g.pts[i][0] - x) ** 2 + (g.pts[i][1] - z) ** 2; if (d < bd) { bd = d; best = i; } }
  return best;
}

/** The point of the roads nearest (x, z), and the edge (nodes a, b) it lies on. */
function onEdge(g: Graph, x: number, z: number): { a: number; b: number; p: Pt; d: number } {
  let out = { a: 0, b: 0, p: g.pts[0], d: Infinity };
  for (let a = 0; a < g.pts.length; a++) for (const e of g.adj[a]) {
    if (e.to < a) continue; const [ax, az] = g.pts[a], [bx, bz] = g.pts[e.to], dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))), px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z);
    if (d < out.d) out = { a, b: e.to, p: [px, pz], d };
  }
  return out;
}
/** Along the roads between the points of them nearest `from` and `to` (on the edges, not the nodes: both ends are exact); always at least 2 points. */
export function shortestPath(from: Pt, to: Pt): Pt[] {
  const g = G(), A = onEdge(g, from[0], from[1]), B = onEdge(g, to[0], to[1]);
  if (A.a === B.a && A.b === B.b) return [A.p, B.p];
  const n = g.pts.length, dist = new Array<number>(n).fill(Infinity), prev = new Array<number>(n).fill(-1), done = new Array<boolean>(n).fill(false);
  const far = (i: number, p: Pt) => Math.hypot(g.pts[i][0] - p[0], g.pts[i][1] - p[1]);
  dist[A.a] = far(A.a, A.p); dist[A.b] = far(A.b, A.p);
  const open = [A.a, A.b]; let end = A.a, best = Infinity; // the open list stays a handful long: the roads are chains
  while (open.length) {
    let k = 0; for (let i = 1; i < open.length; i++) if (dist[open[i]] < dist[open[k]]) k = i;
    const u = open.splice(k, 1)[0]; if (done[u]) continue; done[u] = true;
    if (dist[u] >= best) break;
    if (u === B.a || u === B.b) { const L = dist[u] + far(u, B.p); if (L < best) { best = L; end = u; } }
    for (const e of g.adj[u]) if (dist[u] + e.w < dist[e.to]) { dist[e.to] = dist[u] + e.w; prev[e.to] = u; open.push(e.to); }
  }
  const mid: Pt[] = []; for (let v = end; v >= 0; v = prev[v]) mid.push(g.pts[v]);
  const out = [A.p, ...mid.reverse(), B.p].map((p): Pt => [p[0], p[1]]);
  return out.filter((p, i) => !i || i === out.length - 1 || Math.hypot(p[0] - out[i - 1][0], p[1] - out[i - 1][1]) > .01);
}


/** Walk on from node cur (arrived from prevNode, heading dir) until `length` m have been added to out. */
function walk(g: Graph, cur: number, prevNode: number, dir: Pt | null, length: number, out: Pt[]): void {
  let got = 0, guard = 0;
  while (got < length && guard++ < 100000) {
    let opts = g.adj[cur].filter((e) => e.to !== prevNode);
    if (!opts.length) opts = g.adj[cur];
    if (!opts.length) break;
    if (dir && opts.length > 1) {
      const d = dir;
      const fwd = opts.filter((e) => {
        const vx = g.pts[e.to][0] - g.pts[cur][0], vz = g.pts[e.to][1] - g.pts[cur][1];
        return (vx * d[0] + vz * d[1]) / (Math.hypot(vx, vz) || 1) >= -0.5;
      });
      if (fwd.length) opts = fwd;
    }
    let pick = opts[0];
    if (opts.length > 1) {
      const dx = dir ? dir[0] : 0, dz = dir ? dir[1] : 0;
      const score = (e: Edge) => { const vx = g.pts[e.to][0] - g.pts[cur][0], vz = g.pts[e.to][1] - g.pts[cur][1]; return (vx * dx + vz * dz) / (Math.hypot(vx, vz) || 1); };
      let straight = opts[0];
      for (const e of opts) if (score(e) > score(straight)) straight = e;
      if (!dir || rnd() < STRAIGHT_ON) pick = straight;
      else { const others = opts.filter((e) => e !== straight); pick = others[Math.floor(rnd() * others.length)]; }
    }
    const vx = g.pts[pick.to][0] - g.pts[cur][0], vz = g.pts[pick.to][1] - g.pts[cur][1], L = Math.hypot(vx, vz) || 1;
    if (L > 0.01) dir = [vx / L, vz / L]; got += pick.w; prevNode = cur; cur = pick.to;
    out.push([g.pts[cur][0], g.pts[cur][1]]);
  }
}

export function wanderFrom(at: Pt, length: number): Pt[] {
  const g = G(), s = nearestNode(g, at[0], at[1]), out: Pt[] = [[g.pts[s][0], g.pts[s][1]]];
  walk(g, s, -1, null, length, out);
  return out;
}

export function extendWander(path: Pt[], length: number): Pt[] {
  if (!path.length) return [];
  const g = G(), last = path[path.length - 1], cur = nearestNode(g, last[0], last[1]), out = path.slice();
  let prevNode = -1, dir: Pt | null = null;
  if (path.length > 1) {
    const p = path[path.length - 2], vx = last[0] - p[0], vz = last[1] - p[1], L = Math.hypot(vx, vz);
    if (L > 1e-6) { dir = [vx / L, vz / L]; const pn = nearestNode(g, p[0], p[1]); if (pn !== cur) prevNode = pn; }
  }
  walk(g, cur, prevNode, dir, length, out);
  return out;
}

/** The road ahead of a car at `at` facing `h`: straight on at every fork, for `length` metres or to a dead end. It starts at
 *  the nearest point of a road that runs the car's way: at a junction the side road's end can be nearer than the car's own road. */
export function roadAhead(at: Pt, h: number, length: number): Pt[] {
  const g = G(); let cur = 0, prev = -1, dx = Math.sin(h), dz = Math.cos(h), near = Infinity, got = 0;
  const along = (i: number, e: Edge) => { const vx = g.pts[e.to][0] - g.pts[i][0], vz = g.pts[e.to][1] - g.pts[i][1]; return (vx * dx + vz * dz) / (Math.hypot(vx, vz) || 1); };
  g.pts.forEach((p, i) => { const d = Math.hypot(p[0] - at[0], p[1] - at[1]); if (d >= near) return; const c = d + 20 * (1 - Math.max(0, ...g.adj[i].map(e => Math.abs(along(i, e))))); if (c < near) { near = c; cur = i; } });
  const out: Pt[] = [[g.pts[cur][0], g.pts[cur][1]]];
  while (got < length) {
    let best: Edge | null = null, most = -.5; for (const e of g.adj[cur]) { if (e.to === prev) continue; const a = along(cur, e); if (a > most) { most = a; best = e; } }
    if (!best) break;
    const vx = g.pts[best.to][0] - g.pts[cur][0], vz = g.pts[best.to][1] - g.pts[cur][1]; if (best.w > .01) { dx = vx / best.w; dz = vz / best.w; }
    got += best.w; prev = cur; cur = best.to; out.push([g.pts[cur][0], g.pts[cur][1]]);
  }
  return out;
}
export function pointOnRoad(roadId: string, s: number): Pt {
  const p = routePoint(roadRoute(roadById(roadId)), s);
  return [p.x, p.z];
}
/** A random point on the hub's wander road (where hub traffic and rivals are put back). */
export function hubPoint(): Pt { return pointOnRoad(HUB.wander, rnd() * roadRoute(roadById(HUB.wander)).len); }
