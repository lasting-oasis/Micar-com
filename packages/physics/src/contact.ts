// Cars meeting: what two bodies do when they touch, and what the air behind one does for the other (DESIGN.md stage 4).
// Both are asked for by the game between steps, where it knows where every car is.
import type { VehicleState } from './types';
import { applyImpulse } from './vehicle';

/** A car's outline: half its length and width, m, about a middle this far ahead of its centre of gravity. */
export type Hull = Readonly<{ halfLength: number; halfWidth: number; ahead: number }>;
/** Speed kept in a hit, as a share of the closing speed: car bodies crush, so little comes back. */
export const RESTITUTION = 0.12;
/** Friction of paint on paint. */
export const BODY_FRICTION = 0.35;

// Scratch: the last overlap found. The normal points from a to b.
const hit = { nx: 0, ny: 0, depth: 0, x: 0, y: 0 };

/** How far a hull reaches from its middle along a direction, m. */
function reach(s: VehicleState, k: Hull, nx: number, ny: number): number {
  return k.halfLength * Math.abs(s.hx * nx + s.hy * ny) + k.halfWidth * Math.abs(s.hx * ny - s.hy * nx);
}

// Whether two outlines overlap (separating axes), and the least way out: fills hit.
function overlap(a: VehicleState, ka: Hull, b: VehicleState, kb: Hull): boolean {
  const ax = a.x + a.hx * ka.ahead, ay = a.y + a.hy * ka.ahead, bx = b.x + b.hx * kb.ahead, by = b.y + b.hy * kb.ahead;
  const dx = bx - ax, dy = by - ay;
  hit.depth = Infinity;
  for (let i = 0; i < 4; i++) {
    const s = i < 2 ? a : b;
    let nx = i % 2 === 0 ? s.hx : -s.hy, ny = i % 2 === 0 ? s.hy : s.hx;
    let d = dx * nx + dy * ny;
    if (d < 0) { nx = -nx; ny = -ny; d = -d; }
    const depth = reach(a, ka, nx, ny) + reach(b, kb, nx, ny) - d;
    if (!(depth > 0)) return false;
    if (depth < hit.depth) { hit.depth = depth; hit.nx = nx; hit.ny = ny; }
  }
  // Where they touch: the middle of the corners of each that lie inside the other, or half way when none does (a cross).
  let n = 0, sx = 0, sy = 0;
  for (let j = 0; j < 2; j++) {
    const s = j === 0 ? a : b, k = j === 0 ? ka : kb, o = j === 0 ? b : a, ko = j === 0 ? kb : ka;
    const ox = o.x + o.hx * ko.ahead, oy = o.y + o.hy * ko.ahead;
    for (let e = 0; e < 4; e++) {
      const f = k.ahead + (e < 2 ? k.halfLength : -k.halfLength), l = e % 2 === 0 ? k.halfWidth : -k.halfWidth;
      const px = s.x + s.hx * f - s.hy * l, py = s.y + s.hy * f + s.hx * l;
      const qx = px - ox, qy = py - oy;
      if (Math.abs(qx * o.hx + qy * o.hy) <= ko.halfLength && Math.abs(qy * o.hx - qx * o.hy) <= ko.halfWidth) { sx += px; sy += py; n++; }
    }
  }
  if (n > 0) { hit.x = sx / n; hit.y = sy / n; } else { hit.x = 0.5 * (ax + bx); hit.y = 0.5 * (ay + by); }
  return true;
}

// The velocity of a car's body at a world point, along a direction.
function speedAt(s: VehicleState, x: number, y: number, nx: number, ny: number): number {
  const vx = s.u * s.hx - s.v * s.hy - s.r * (y - s.y), vy = s.u * s.hy + s.v * s.hx + s.r * (x - s.x);
  return vx * nx + vy * ny;
}
// How easily a push at a point along a direction moves the car there, 1/kg.
function give(s: VehicleState, x: number, y: number, nx: number, ny: number): number {
  const c = s.model.chassis, arm = (x - s.x) * ny - (y - s.y) * nx;
  return (c.mass > 0 ? 1 / c.mass : 0) + (c.izz > 0 ? arm * arm / c.izz : 0);
}

/**
 * Settles two cars that touch: pushes them apart by their masses and gives each the blow the closing speed asks for,
 * with friction along the bodies. Returns the blow, N s (0: they do not touch, or are already parting), for the sound
 * and the damage. A light car bounces off a heavy one, momentum is kept, and no speed is made.
 */
export function collide(a: VehicleState, ka: Hull, b: VehicleState, kb: Hull): number {
  if (!overlap(a, ka, b, kb)) return 0;
  const { nx, ny, depth, x, y } = hit;
  const ia = a.model.chassis.mass > 0 ? 1 / a.model.chassis.mass : 0, ib = b.model.chassis.mass > 0 ? 1 / b.model.chassis.mass : 0;
  if (ia + ib > 0) {
    const pa = depth * ia / (ia + ib), pb = depth * ib / (ia + ib);
    a.x -= nx * pa; a.y -= ny * pa; b.x += nx * pb; b.y += ny * pb;
  }
  const closing = speedAt(a, x, y, nx, ny) - speedAt(b, x, y, nx, ny);
  if (!(closing > 0)) return 0;
  const j = (1 + RESTITUTION) * closing / (give(a, x, y, nx, ny) + give(b, x, y, nx, ny));
  applyImpulse(a, -j * nx, -j * ny, x, y);
  applyImpulse(b, j * nx, j * ny, x, y);
  const tx = -ny, ty = nx;
  const rub = speedAt(a, x, y, tx, ty) - speedAt(b, x, y, tx, ty);
  let jt = rub / (give(a, x, y, tx, ty) + give(b, x, y, tx, ty));
  const most = BODY_FRICTION * j;
  if (jt > most) jt = most; else if (jt < -most) jt = -most;
  applyImpulse(a, -jt * tx, -jt * ty, x, y);
  applyImpulse(b, jt * tx, jt * ty, x, y);
  return j;
}

/** What the tow asks of a car: where it is, which way it points and how fast it goes. A car somebody else drives has no more to give. */
export type Wake = Pick<VehicleState, 'x' | 'y' | 'hx' | 'hy' | 'u'>;

/** How far behind, m, the tow has fallen to nothing. */
export const DRAFT_LENGTH = 40;

/**
 * How deep a car is in the tow of the one ahead, 0 to 1: full on its bumper, none DRAFT_LENGTH behind it, beside it or
 * going another way. The game sets the follower's s.draft to the largest of these over the cars ahead, each step.
 */
export function draftBehind(s: Wake, ks: Hull, lead: Wake, kl: Hull): number {
  const dx = lead.x - s.x, dy = lead.y - s.y;
  const along = dx * lead.hx + dy * lead.hy - (ks.halfLength + kl.halfLength), across = Math.abs(dy * lead.hx - dx * lead.hy);
  const same = s.hx * lead.hx + s.hy * lead.hy;
  if (!(along > -0.5 && along < DRAFT_LENGTH) || !(same > 0.7) || !(lead.u > 10)) return 0;
  // The wake widens as it goes back.
  const width = ks.halfWidth + kl.halfWidth + 0.03 * (along > 0 ? along : 0);
  if (across >= width) return 0;
  const side = 1 - across / width, back = 1 - (along > 0 ? along : 0) / DRAFT_LENGTH;
  return side * back;
}
