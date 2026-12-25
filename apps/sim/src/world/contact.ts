/* What a car touches: its own size as a box against walls, other cars and houses, and one contact as everything that hears, shows or answers it reads it.
   Pure and in metres. A contact is a push out of the overlap along its normal, shared by weight, then friction along the surface of at most a share of
   that push; and a car driven into something that does not give way digs into it. None of them ever adds energy, so leaning on a wall costs what the
   rubbing costs and no more, and a heavy car shoves a light one. */
import type { Params, Vehicle } from './physics';

/** The box a car is to walls and other cars: half its length, and half its width at the tyres, in metres; and how far its axles are from its middle (hull.ts). */
export type Hull = { hl: number; hw: number; f?: number; r?: number };
/** A car whose size nobody gave: the two circles every car was before (r .98 m, 1.25 m either side of the middle). */
export const HULL_BOX: Hull = { hl: 2.23, hw: .98 };

/** What a contact moves: a car driven by the physics, or one of the computer's for as long as it is up against something (its weight, and what it takes to turn it). */
export type Body = Pick<Vehicle, 'x' | 'z' | 'h' | 'vx' | 'vz' | 'w'> & { P: Pick<Params, 'mass' | 'Iz'> };
/** The contacts of one step. `hit`: the closing speed of the hardest (m/s); `slide`: the speed along what it leans on; (x, z): where; (jx, jz): the
 *  last push it got (kg m/s), which the other car takes the other way. */
export type Touch = { hit: number; slide: number; x: number; z: number; jx: number; jz: number };
export const noTouch = (T: Touch = { hit: 0, slide: 0, x: 0, z: 0, jx: 0, jz: 0 }): Touch => { T.hit = T.slide = T.x = T.z = T.jx = T.jz = 0; return T; };

/** Another car, or a house: `v` m/s the way it faces (`h`), and (sx, sz) of being shoved on top of that. */
export type Box = { x: number; z: number; h: number; v: number; hull: Hull; sx: number; sz: number };

/** What comes back of a knock (of a lean nothing does, so a car can rest against a wall), and the friction of bodywork on a wall and on another car. */
export const BOUNCE = .3, WALL_MU = .3, CAR_MU = .2;
/** A knock into something that does not give way digs in: it takes off the car's speed along it what it is harder than DIGS (m/s), but no more than DEEP or, where that is more, DRAG of the speed the car is pushed off with. (A tail that swings into a wall hits it hard, and little
 *  of the car is behind it.) With the rubbing alone a wall cost less than the brakes do: flat out along the outside one was the quicker way round one bend in six. */
const DIGS = 2, DEEP = 4, DRAG = .7;
/** Two faces this close to parallel (the sine of the angle) meet along their length and not at a corner, or a car lying flat along a wall would rock from end to end. */
const FLAT = .08;
/** A corner that catches this little (m) is brushed aside: it glances off a post, and off the joint in a wall it is leaning on. */
const GRAZE = .1;
/** Less than this (m) is no overlap: a car just put out of a wall stands on its face, and the last digit of its place, which no two browsers agree on, must not decide whether it is answered again. */
const TOUCHING = 1e-9;
/** A joint that turns less than this (its cosine, 12 degrees) is one wall going on; anything sharper is a corner or an end that a car can meet nose first. */
const BEND = .978;
/** How fast a car shoved sideways scrubs to rest on its tyres (m/s2). */
const SCRUB = 8;
/** The step every car is driven at (driver.ts): a contact is answered from where the car was before it. */
const STEP = 1 / 120;
const clamp = (v: number, a: number, b: number): number => v < a ? a : v > b ? b : v;
/** 0 for a car that is only leaning on something, 1 for one that hits it at 2 m/s or more. */
const knock = (closing: number): number => clamp((closing - .5) / 1.5, 0, 1);

/** Answer one contact at (px, pz) from the car's middle, its normal (nx, nz) toward the car, against something moving at (ovx, ovz) that gives way by
 *  `im` (1/kg; 0 for a wall). The push first, the friction from the slide that is left after it, and what digging in takes from what is left then, so that each can only take energy away. Returns the
 *  closing speed, 0 when the two are already parting. The car's own velocities (u, v) follow with syncBody. */
export function answer(V: Body, px: number, pz: number, nx: number, nz: number, mu: number, T: Touch, ovx = 0, ovz = 0, im = 0): number {
  const i1 = 1 / V.P.mass, iI = 1 / V.P.Iz, tx = -nz, tz = nx, rx = V.vx + V.w * pz - ovx, rz = V.vz - V.w * px - ovz, vn = rx * nx + rz * nz, vt = rx * tx + rz * tz;
  if (vn >= 0) return 0;
  const an = pz * nx - px * nz, at = pz * tx - px * tz;
  const J = -(1 + BOUNCE * knock(-vn)) * vn / (i1 + im + an * an * iI), Jt = clamp(-(vt + J * an * at * iI) / (i1 + im + at * at * iI), -mu * J, mu * J);
  T.jx = J * nx + Jt * tx; T.jz = J * nz + Jt * tz; V.vx += T.jx * i1; V.vz += T.jz * i1; V.w += (J * an + Jt * at) * iI;
  if (!im && -vn > DIGS) { const along = V.vx * tx + V.vz * tz, most = Math.min(-vn - DIGS, Math.max(DEEP, DRAG * J * i1)), dug = clamp(along, -most, most); V.vx -= dug * tx; V.vz -= dug * tz; }
  T.hit = Math.max(T.hit, -vn); T.slide = Math.max(T.slide, Math.abs(vt)); T.x = V.x + px; T.z = V.z + pz;
  return -vn;
}

/** The way out of an overlap, as far as it has been found: `o` metres along (nx, nz), and which of the ways it was. */
const way = { rank: 9, key: 0, o: 0, nx: 0, nz: 0, by: 0 };
/** Weigh a way out that the two close at `c` m/s. A brush goes whichever way is least to undo, now and a step on. Otherwise they part the way they met, which is the last gap to have
 *  closed in this step: the shortest way would let two cars that meet at speed out of each other's sides. Two already in each other take the shortest. */
function offer(o: number, nx: number, nz: number, c: number, by: number): void {
  const gap = c * STEP - o, rank = o < GRAZE ? 0 : gap > 0 ? 1 : 2, key = rank === 0 ? o + Math.max(0, c) * STEP : rank === 1 ? -gap / c : o;
  if (rank < way.rank || (rank === way.rank && key < way.key)) { way.rank = rank; way.key = key; way.o = o; way.nx = nx; way.nz = nz; way.by = by; }
}
/** The part of a box that meets something whose normal is (nx, nz): how far along the face (tx, tz) its middle is from the box's own, and half its length. A corner has none. */
const face = { at: 0, half: 0 };
function faceOf(H: Hull, fx: number, fz: number, nx: number, nz: number): void {
  const a = fx * nx + fz * nz, b = fz * nx - fx * nz; // the normal in the box's own frame; the face runs along (-nz, nx), which is (b, -a) in it
  face.at = -H.hl * clamp(a / FLAT, -1, 1) * b + H.hw * clamp(b / FLAT, -1, 1) * a;
  face.half = H.hw * Math.max(0, 1 - Math.abs(b) / FLAT) + H.hl * Math.max(0, 1 - Math.abs(a) / FLAT);
}

/** Where along the two faces they meet: a car that leans is held where it balances, which is the middle of its own face or as near to that as the other one
 *  reaches; a knock lands in the middle of the stretch they share. (`at` and `half`: the car's own face; `from`, `to`: the other one.) */
function meet(at: number, half: number, from: number, to: number, closing: number): number {
  const lo = Math.max(at - half, from), hi = Math.min(at + half, to), mid = (lo + hi) / 2, own = lo < hi ? clamp(at, lo, hi) : mid; return own + (mid - own) * knock(closing);
}

/** Walls by the square of ground they cross. Six numbers a piece: its start, its direction, its length, and which of its ends are open (1: the start, 2: the end). */
export type WallHash = { segs: number[]; cells: Map<number, number[]> };
const WCELL = 40, ck = (i: number, j: number): number => i * 100003 + j;
export function hashWalls(walls: readonly (readonly [number, number])[][]): WallHash {
  const segs: number[] = [], cells = new Map<number, number[]>();
  for (const w of walls) {
    const p = w.filter((q, k) => !k || Math.hypot(q[0] - w[k - 1][0], q[1] - w[k - 1][1]) > 1e-6), n = p.length - 1, d = Array.from({ length: Math.max(0, n) }, (_, k) => { const x = p[k + 1][0] - p[k][0], z = p[k + 1][1] - p[k][1], L = Math.hypot(x, z); return [x / L, z / L, L]; });
    const round = n > 1 && Math.hypot(p[0][0] - p[n][0], p[0][1] - p[n][1]) < 1e-6, goesOn = (a: number[] | undefined, b: number[] | undefined): boolean => !!a && !!b && a[0] * b[0] + a[1] * b[1] > BEND;
    for (let k = 0; k < n; k++) {
      const [ax, az] = p[k], [bx, bz] = p[k + 1], id = segs.length / 6; segs.push(ax, az, d[k][0], d[k][1], d[k][2], (goesOn(d[k ? k - 1 : round ? n - 1 : -1], d[k]) ? 0 : 1) + (goesOn(d[k], d[k < n - 1 ? k + 1 : round ? 0 : n]) ? 0 : 2));
      for (let i = Math.floor(Math.min(ax, bx) / WCELL); i <= Math.floor(Math.max(ax, bx) / WCELL); i++) for (let j = Math.floor(Math.min(az, bz) / WCELL); j <= Math.floor(Math.max(az, bz) / WCELL); j++) { const l = cells.get(ck(i, j)); if (l) l.push(id); else cells.set(ck(i, j), [id]); }
    }
  }
  return { segs, cells };
}
/** The pieces within `r` of a point (and maybe a few more). */
function nearby(W: WallHash, x: number, z: number, r: number, out: number[]): number[] {
  out.length = 0; const S = W.segs;
  for (let i = Math.floor((x - r) / WCELL); i <= Math.floor((x + r) / WCELL); i++) for (let j = Math.floor((z - r) / WCELL); j <= Math.floor((z + r) / WCELL); j++) for (const id of W.cells.get(ck(i, j)) ?? []) {
    const k = id * 6, cx = x - S[k], cz = z - S[k + 1], c = cx * S[k + 2] + cz * S[k + 3]; if (Math.abs(cz * S[k + 2] - cx * S[k + 3]) < r && c > -r && c < S[k + 4] + r && !out.includes(k)) out.push(k);
  }
  return out;
}

/** One wall piece (six numbers at `k` in `S`) against the car, which was at (x0, z0) before the step. A car is pushed out along the wall's own normal, to
 *  the side it came from; only where a wall ends can it be met by the nose or the side of the car instead, or every joint of a wall would stop a car leaning
 *  on it. `corner`: answer it only if the corner of the car that is furthest in is over this piece (true), or only if it is not (false). Returns the closing speed. */
export function wallPiece(V: Body, H: Hull, S: readonly number[], k: number, x0: number, z0: number, corner: boolean, T: Touch): number {
  const ax = S[k], az = S[k + 1], ex = S[k + 2], ez = S[k + 3], L = S[k + 4], open = S[k + 5], fx = Math.sin(V.h), fz = Math.cos(V.h);
  const g = (z0 - az) * ex - (x0 - ax) * ez >= 0 ? 1 : -1, nx = -ez * g, nz = ex * g, d = (V.x - ax) * nx + (V.z - az) * nz, c = (V.x - ax) * ex + (V.z - az) * ez;
  const fn = fx * nx + fz * nz, sn = fz * nx - fx * nz, fe = fx * ex + fz * ez, se = fz * ex - fx * ez, ext = H.hl * Math.abs(fn) + H.hw * Math.abs(sn); if (ext - d <= 0) return 0;
  const deep = c - H.hl * (fn < 0 ? -1 : 1) * fe - H.hw * (sn < 0 ? -1 : 1) * se, over = deep >= 0 && deep <= L; if (over !== corner) return 0;
  // its two ends in the car's own frame, and whether any of it is in the car
  const af = (ax - V.x) * fx + (az - V.z) * fz, as = (ax - V.x) * fz - (az - V.z) * fx, bf = af + fe * L, bs = as + se * L; let t0 = 0, t1 = 1;
  for (const [p, q, h] of [[af, bf, H.hl], [as, bs, H.hw]]) { const m = q - p; if (Math.abs(m) < 1e-9) { if (Math.abs(p) >= h) return 0; continue; } const u = (-h - p) / m, v = (h - p) / m; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)); }
  if (t0 >= t1) return 0;
  // out along the wall's normal: all the way when the deepest corner is over it or it ends there, and where the wall goes on only until this piece of it is out
  const end = deep < 0 ? 1 : 2, e = deep < 0 ? 0 : L, whole = over || (open & end) > 0;
  way.rank = 9; offer(whole ? ext - d : Math.min(Math.abs(fn) > 1e-9 ? (H.hl + Math.sign(fn) * (af + fe * e)) / Math.abs(fn) : Infinity, Math.abs(sn) > 1e-9 ? (H.hw + Math.sign(sn) * (as + se * e)) / Math.abs(sn) : Infinity), nx, nz, -(V.vx * nx + V.vz * nz), over ? 0 : end);
  if (open) for (const [p, q, h, x, z] of [[af, bf, H.hl, fx, fz], [as, bs, H.hw, fz, -fx]]) {
    const lo = p < q ? 1 : 2, vn = V.vx * x + V.vz * z; // (backing off along an axis, the end furthest that way is the last out of the car: it has to be an open one)
    if (open & lo) offer(h - Math.min(p, q), -x, -z, vn, lo); if (open & (3 - lo)) offer(h + Math.max(p, q), x, z, -vn, 3 - lo);
  }
  if (way.o < TOUCHING) return 0; V.x += way.nx * way.o; V.z += way.nz * way.o;
  if (way.by) { const s = way.by === 1 ? 0 : L; return answer(V, ax + ex * s - V.x, az + ez * s - V.z, way.nx, way.nz, WALL_MU, T); }
  faceOf(H, fx, fz, nx, nz); const t = meet(c - face.at * g, face.half, open & 1 ? 0 : -Infinity, open & 2 ? L : Infinity, -(V.vx * nx + V.vz * nz)) - c;
  return answer(V, ex * t - nx * ext, ez * t - nz * ext, nx, nz, WALL_MU, T);
}
const near: number[] = [];
/** The car against the walls: out of every one, with the closing speed of the hardest hit (0: it touches none). */
export function hitWalls(V: Body, H: Hull, W: WallHash, T: Touch): number {
  const x0 = V.x - V.vx * STEP, z0 = V.z - V.vz * STEP, S = W.segs; let hit = 0; if (!nearby(W, V.x, V.z, Math.hypot(H.hl, H.hw) + 1, near).length) return 0;
  for (let pass = 0; pass < 2; pass++) for (const corner of [true, false]) for (const k of near) hit = Math.max(hit, wallPiece(V, H, S, k, x0, z0, corner, T));
  return hit;
}

/** Two boxes: the car's, and one that gives way by `im` (1/kg: another car; 0: a house), both moved out of each other by their weights. Returns the closing speed (0: not touching, or parting). */
export function boxPair(V: Body, H: Hull, A: Box, im: number, mu: number, T: Touch): number {
  const B = A.hull, dx = V.x - A.x, dz = V.z - A.z, R = Math.hypot(H.hl, H.hw) + Math.hypot(B.hl, B.hw); if (dx * dx + dz * dz > R * R) return 0;
  const f1x = Math.sin(V.h), f1z = Math.cos(V.h), f2x = Math.sin(A.h), f2z = Math.cos(A.h), ovx = f2x * A.v + A.sx, ovz = f2z * A.v + A.sz, rx = V.vx - ovx, rz = V.vz - ovz;
  const ext = (h: Hull, fx: number, fz: number, qx: number, qz: number): number => h.hl * Math.abs(fx * qx + fz * qz) + h.hw * Math.abs(fz * qx - fx * qz); way.rank = 9;
  for (const [qx, qz] of [[f1x, f1z], [f1z, -f1x], [f2x, f2z], [f2z, -f2x]]) {
    const s = dx * qx + dz * qz, v = rx * qx + rz * qz, g = s - v * STEP >= 0 ? 1 : -1, o = ext(H, f1x, f1z, qx, qz) + ext(B, f2x, f2z, qx, qz) - s * g; if (o <= 0) return 0;
    offer(o, qx * g, qz * g, -v * g, 0);
  }
  const nx = way.nx, nz = way.nz, c1 = V.z * nx - V.x * nz, c2 = A.z * nx - A.x * nz; faceOf(B, f2x, f2z, -nx, -nz); const from = c2 - face.at - face.half, to = c2 - face.at + face.half;
  const i1 = 1 / V.P.mass, mine = way.o * i1 / (i1 + im), its = way.o - mine; V.x += nx * mine; V.z += nz * mine; if (im > 0) { A.x -= nx * its; A.z -= nz * its; }
  faceOf(H, f1x, f1z, nx, nz); const t = meet(c1 + face.at, face.half, from, to, -(rx * nx + rz * nz)) - c1, e = ext(H, f1x, f1z, nx, nz), hit = answer(V, -nx * e - nz * t, -nz * e + nx * t, nx, nz, mu, T, ovx, ovz, im);
  // what it is pushed the way it faces is its own speed from now on, but a push only ever stops it: a car driven by its speed would drive off backwards. The rest is a shove
  if (hit > 0 && im > 0) { const along = Math.min(im * (T.jx * f2x + T.jz * f2z), Math.max(0, A.v)); A.v -= along; A.sx += along * f2x - im * T.jx; A.sz += along * f2z - im * T.jz; }
  return hit;
}
/** A shoved car scrubs to rest on its tyres: the same place however the time is cut up, as other players' cars and the computer's are not stepped alike. */
export function slideCar(A: Pick<Box, 'x' | 'z' | 'sx' | 'sz'>, dt: number): void {
  const s = Math.hypot(A.sx, A.sz); if (s <= 0) return; const t = Math.min(dt, s / SCRUB), d = (s * t - SCRUB / 2 * t * t) / s, k = (s - SCRUB * t) / s;
  A.x += A.sx * d; A.z += A.sz * d; A.sx *= k; A.sz *= k;
}

/** The widest gap between two boxes along any of their sides (m; below 0 they overlap): never more than the real distance. */
function gap(x: number, z: number, fx: number, fz: number, H: Hull, x2: number, z2: number, gx: number, gz: number, hl: number, hw: number): number {
  let best = -Infinity; const dx = x - x2, dz = z - z2;
  for (const [qx, qz] of [[fx, fz], [fz, -fx], [gx, gz], [gz, -gx]]) best = Math.max(best, Math.abs(dx * qx + dz * qz) - H.hl * Math.abs(fx * qx + fz * qz) - H.hw * Math.abs(fz * qx - fx * qz) - hl * Math.abs(gx * qx + gz * qz) - hw * Math.abs(gz * qx - gx * qz));
  return best;
}
/** The same between two cars as they stand. */
export const boxGap = (a: Pick<Box, 'x' | 'z' | 'h' | 'hull'>, b: Pick<Box, 'x' | 'z' | 'h' | 'hull'>): number => gap(a.x, a.z, Math.sin(a.h), Math.cos(a.h), a.hull, b.x, b.z, Math.sin(b.h), Math.cos(b.h), b.hull.hl, b.hull.hw);
const free: number[] = [];
/** Whether a car of this size can stand here: `wallGap` clear of every wall, and `carGap` clear of every other car and of where it will be in the next second and a half. */
export function boxFree(x: number, z: number, h: number, H: Hull, W: WallHash, others: readonly Box[], wallGap = .3, carGap = 2): boolean {
  const fx = Math.sin(h), fz = Math.cos(h), S = W.segs;
  for (const k of nearby(W, x, z, Math.hypot(H.hl, H.hw) + wallGap, free)) { const L = S[k + 4] / 2, ex = S[k + 2], ez = S[k + 3]; if (gap(x, z, fx, fz, H, S[k] + ex * L, S[k + 1] + ez * L, ex, ez, L, 0) < wallGap) return false; }
  for (const A of others) { const gx = Math.sin(A.h), gz = Math.cos(A.h), on = A.v * .75; if (gap(x, z, fx, fz, H, A.x + gx * on, A.z + gz * on, gx, gz, A.hull.hl + Math.abs(on), A.hull.hw) < carGap) return false; }
  return true;
}
