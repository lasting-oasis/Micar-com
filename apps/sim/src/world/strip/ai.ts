// AI drivers and collisions (pure, mesh-free, metres). Ported from Night Tuner 05-world.js.
// The mesh `m` and `tag` are opaque handles owned by the renderer; visibility toggling lives there.
import { CAR_MU, HULL_BOX, boxFree, boxPair, hashWalls, hitWalls, noTouch, slideCar, type Body, type Hull, type Touch, type WallHash } from '../contact';
import { ARCHETYPES, type BodyStyle } from '../data';
import { hullFor } from '../hull';
import { clamp, syncBody, type Vehicle } from '../physics';
import { routePoint, routeProgress, type Pt, type Route } from './routes';
import type { Pace } from './pace';
import type { Trip } from './traffic';

export type AI = {
  x: number; z: number; h: number; v: number; s: number; lane: number;
  route: Route | null;
  /** its weight (kg) and size, as a car that hits it feels them; and how fast it is being shoved, on top of its own driving (m/s) */ mass: number; hull: Hull; sx: number; sz: number;
  /** how long something has stood in its way (s; below 0 it is backing off it), and the lane it goes round it in, for so many metres yet (below 0: it is past it), with so much more room (m) as it has had to back off */ jam: number; by: number; round: number; wide: number;
  vmax: number; acc: number; brk: number; stun: number; nm: number; laps: number; done: boolean; ft: number | null;
  kind: 'traffic' | 'rival' | 'racer'; name: string; score: number; hold: boolean; parked: boolean; steer: number; cool: number;
  /** the speed it keeps to along its route (pace.ts); without one it slows for the bends it sees */
  pace?: Pace;
  /** no faster than this: somebody is in its way (an outrun's rival: eyes.ts) */
  cap?: number;
  /** a car of the hub's traffic: where it is going (traffic.ts drives it), and how long it stays in a portal */
  trip?: Trip; rest: number;
  /** the player is passing it closely: a near miss, if they part without touching */
  pass?: boolean;
  /** how far the car hangs out of its way, rad (a drift racer: drawn, not driven) */
  slip?: number;
  m?: unknown; tag?: unknown;
};

export function makeAI(opts: Partial<AI> = {}): AI {
  return Object.assign({ x: 0, z: 0, h: 0, v: 0, s: 0, lane: 3.2, route: null, vmax: 13, acc: 5, brk: 8, stun: 0, nm: 0, laps: 0, done: false, ft: null, kind: 'traffic' as const, name: '', rest: 0, score: 0, hold: false, parked: false, steer: 0, cool: 0, mass: 1500, hull: HULL_BOX, sx: 0, sz: 0, jam: 0, by: 0, round: -Infinity, wide: 0 }, opts) as AI;
}

/** What it is to hit one of these cars: the weight and the size of the body it is drawn with. */
export const bodyOf = (style: string, meshId?: string | null): Pick<AI, 'mass' | 'hull'> => ({ mass: ARCHETYPES[style as BodyStyle]?.mass ?? 1500, hull: hullFor({ bodyStyle: style, meshId }) });

/** A way to drive, from `s` metres along it: nothing is left of what the car was going round on its last one. */
export function sendOn(A: AI, route: Route, s: number): void { A.route = route; A.s = s; A.jam = A.wide = 0; A.round = -Infinity; }

export function parkAI(A: AI): void { A.parked = true; A.x = -1e4; A.z = -1e4; A.sx = A.sz = 0; }

/** The step a contact is answered at (driver.ts). */
const STEP = 1 / 120;
/** A car slower than CRAWL m/s that it runs into is in its way: it goes round it at that speed, ROOM m clear, and no further than EDGE m from the middle of the road if the other side has room.
 *  Held by it, or by a wall, for HELD s, it first backs off for BACK_S at up to BACK_V m/s, and leaves WIDER m more the next time. */
const CRAWL = 5, EDGE = 4.5, ROOM = .8, HELD = .4, BACK_S = 2, WIDER = 1;
export const BACK_V = 3;
/** How far ahead (m) the point lies that an outrun's rival steers for: nearer at walking pace, to get out from behind somebody. */
export const aimFor = (v: number): number => 2 + 5 * Math.min(1, v * v / 100) + v * .5;
/** And how far its nose is turned (radians to the right of the road) while it backs off to get `by` m further right: out as from a parking space. */
const noseTo = (by: number): number => clamp(Math.atan2(by, 3), -.6, .6);
/** Whether a push of (px, pz) is from something that stands before it. */
const ahead = (A: AI, px: number, pz: number): boolean => px * Math.sin(A.h) + pz * Math.cos(A.h) < -.5 * Math.hypot(px, pz);
function heldBy(A: AI): void { if (A.jam >= 0 && A.v < CRAWL && !A.hold && !A.done) A.jam += 2 * STEP; }
/** The lane that clears the car it has met, and how far along it is past it: on the side with less to go, and on the side it has begun on. */
function goRound(A: AI, V: Vehicle): void {
  if (!A.route) return; const p = routePoint(A.route, A.s), side = (x: number, z: number) => (z - p.z) * p.tx - (x - p.x) * p.tz, fx = Math.sin(V.h), fz = Math.cos(V.h), H = V.P.hull, on = Math.abs(fx * p.tx + fz * p.tz), over = Math.abs(fz * p.tx - fx * p.tz);
  const going = A.round > 0; if (!going) A.wide = 0; const clear = H.hl * over + H.hw * on + A.hull.hw + ROOM + A.wide, at = side(V.x, V.z), from = going ? A.by : side(A.x, A.z), far = (l: number) => Math.abs(l - from) + 99 * Math.max(0, Math.abs(l) - EDGE);
  A.by = far(at - clear) < far(at + clear) ? at - clear : at + clear; A.round = (V.x - p.x) * p.tx + (V.z - p.z) * p.tz + H.hl * on + H.hw * over + A.hull.hl + ROOM;
}

const body: Body = { x: 0, z: 0, h: 0, vx: 0, vz: 0, w: 0, P: { mass: 1, Iz: Infinity } }, felt = noTouch();
/** The walls hold it as they hold the player's car: out of them and along them, slower by what that cost. Or another car does (`B`: one of the traffic, rammed into the next), which takes its part of the shove. */
export function wallsHold(A: AI, B?: AI): void {
  const fx = Math.sin(A.h), fz = Math.cos(A.h); body.x = A.x; body.z = A.z; body.h = A.h; body.vx = fx * A.v + A.sx; body.vz = fz * A.v + A.sz; body.w = 0; body.P.mass = B ? A.mass : 1; noTouch(felt);
  const hit = B ? boxPair(body, A.hull, B, 1 / B.mass, CAR_MU, felt) : hitWalls(body, A.hull, zoneHash, felt); A.x = body.x; A.z = body.z; if (!(hit > 0)) return;
  const on = body.vx * fx + body.vz * fz; A.v = clamp(on, Math.min(0, A.v), Math.max(0, A.v)); A.sx = body.vx - fx * A.v; A.sz = body.vz - fz * A.v; if (ahead(A, felt.jx, felt.jz)) heldBy(A);
}

/** A car somebody else moves (traffic.ts): only the shove it has had, as far as a wall; `rolls`: rammed off the road, so nobody does, and it also goes where its wheels take it. */
export function shove(A: AI, dt: number, rolls = false): void {
  if (!A.sx && !A.sz && !(rolls && A.v)) return; slideCar(A, dt); if (rolls) { A.x += Math.sin(A.h) * A.v * dt; A.z += Math.cos(A.h) * A.v * dt; } wallsHold(A);
}

export function stepAI(A: AI, dt: number): void {
  if (A.parked) return; slideCar(A, dt);
  if (A.hold || A.done || !A.route) return wallsHold(A);
  if (A.jam > HELD) { A.jam = -BACK_S; A.wide += WIDER; } else A.jam = A.jam > 0 ? Math.max(0, A.jam - dt) : Math.min(0, A.jam + dt); const back = A.jam < 0, round = A.round > 0;
  const rt = A.route, la = round ? 2 + A.v * .5 : A.cap === undefined ? 7 + A.v * .5 : aimFor(A.v);
  const p = routePoint(rt, A.s + la); let lane = round ? A.by : A.lane;
  if (!round && A.kind === 'rival') { const o = routePoint(rt, A.s); lane += clamp(Math.atan2(o.tz * p.tx - o.tx * p.tz, o.tx * p.tx + o.tz * p.tz) * (la / 2 - 1.44), -4, 4); } // aiming at a point ahead cuts the bend by this much: past the traffic it keeps to the middle
  const tx = p.x - p.tz * lane, tz = p.z + p.tx * lane;
  const want = back ? Math.atan2(p.tx, p.tz) - (A.cap === undefined ? 0 : noseTo(A.lane - (A.z - p.z) * p.tx + (A.x - p.x) * p.tz)) : Math.atan2(tx - A.x, tz - A.z); let dh = want - A.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
  const steer = clamp(dh * 1.8, -.6, .6) * (back ? -1 : 1); A.steer += (steer - A.steer) * Math.min(1, dt * 8); A.h += clamp(A.v * Math.tan(A.steer) / 2.6, -2.5, 2.5) * dt;
  let vT = A.vmax; let pa = Math.atan2(p.tx, p.tz);
  if (A.pace) vT = Math.min(vT, A.pace.at(A.s + A.v * dt), A.cap ?? Infinity);
  else for (let d = 10; d <= 150; d += 10) {
    const q = routePoint(rt, A.s + la + d); const qa = Math.atan2(q.tx, q.tz); let turn = qa - pa; turn = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))); pa = qa;
    if (turn > .12) { const vc = Math.sqrt(150 / turn) + 1.5; vT = Math.min(vT, Math.sqrt(vc * vc + 2 * A.brk * .85 * Math.max(0, d - 8))); }
  }
  if (Math.abs(dh) > .6) vT = Math.min(vT, 7); if (round) vT = Math.min(vT, CRAWL);
  if (A.stun > 0) { A.stun -= dt; vT = Math.min(vT, A.v * .9); }
  if (back) A.v = Math.max(-BACK_V, A.v - A.brk * dt); else if (A.v < vT) A.v = Math.min(vT, A.v + A.acc * dt); else A.v = Math.max(vT, A.v - A.brk * dt);
  A.x += Math.sin(A.h) * A.v * dt; A.z += Math.cos(A.h) * A.v * dt; wallsHold(A);
  const s = A.s; A.s = routeProgress(rt, A.x, A.z, s + A.v * dt, 40).s; A.round -= A.s - s;
  A.nm = Math.max(0, A.nm - dt);
}

export function separateAIs(list: AI[]): void {
  for (let i = 0; i < list.length; i++) {
    const a = list[i]; if (a.parked || a.done) continue;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j]; if (b.parked || b.done) continue;
      const dx = a.x - b.x, dz = a.z - b.z; if (Math.abs(dx) > 4 || Math.abs(dz) > 4) continue;
      const d = Math.hypot(dx, dz);
      if (d < 3.8 && d > 1e-4) {
        const p = (3.8 - d) / 2; a.x += dx / d * p; a.z += dz / d * p; b.x -= dx / d * p; b.z -= dz / d * p;
      }
    }
  }
}

const NONE: AI[] = [], spare = noTouch();
let extraWalls: Pt[][] | null = null, extraHash: WallHash = hashWalls([]), zoneHash: WallHash = hashWalls([]);

export function setWallZone(walls: Pt[][]): void { zoneHash = hashWalls(walls); }
/** The walls of the zone, for whoever looks for a clear place in it (reset.ts). */
export const zoneWallHash = (): WallHash => zoneHash;

/** The car against the walls (the zone's unless others are given): out of them, and what it lost. Returns the closing speed of the hardest hit (m/s). */
export function collideWalls(V: Vehicle, walls?: Pt[][], T: Touch = noTouch(spare)): number {
  if (walls && walls !== extraWalls) { extraWalls = walls; extraHash = hashWalls(walls); }
  const hit = hitWalls(V, V.P.hull, walls ? extraHash : zoneHash, T); if (hit > 0) syncBody(V); return hit;
}

/** The car against one of the computer's: both are pushed, by their weights. Returns the closing speed (m/s). */
export function collideCar(V: Vehicle, A: AI, T: Touch = noTouch(spare)): number {
  if (A.parked) return 0;
  const x = A.x, z = A.z, u = V.vx * Math.sin(A.h) + V.vz * Math.cos(A.h), hit = boxPair(V, V.P.hull, A, 1 / A.mass, CAR_MU, T);
  if ((A.x !== x || A.z !== z) && !boxFree(A.x, A.z, A.h, A.hull, zoneHash, NONE, 0)) { V.x += x - A.x; V.z += z - A.z; A.x = x; A.z = z; } // it has a wall behind it: the player's car does all the giving way
  if (hit > 0) { syncBody(V); if (Math.abs(u) < CRAWL && ahead(A, -T.jx, -T.jz)) { heldBy(A); goRound(A, V); } } if (hit > 2) A.stun = Math.max(A.stun, 1.2);
  return hit;
}
