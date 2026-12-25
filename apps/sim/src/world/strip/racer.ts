/* The rivals of a race. Each drives a car on the player's own physics (stepVehicle) with the player's own controls (Input),
   one physics step at a time, so none can corner, brake or pull harder than its tyres and engine let it. What differs from
   one to another is the person at the wheel: how much of the grip they use, how much of the good line, how steady they are.
   Every choice comes from the world's seeded random numbers. Metres, seconds; no THREE, no DOM. */
import { carParams, clamp, makeVehicle, NO_INPUT, resetVehicle, startVehicle, stepVehicle, syncBody, torqueAt, type Input, type Params, type Vehicle } from '../physics';
import { rnd, seededRandom } from '../random';
import { STOCK_CFG, TUNE_DEF } from '../data';
import { collideWalls, type AI } from './ai';
import { EDGE, locate, paceAt, pacesOf, sample, spot, wrap, type Course, type Limits, type Paces } from './course';

const G9 = 9.81;
/** a car's length; how far apart the middles of two cars are as one passes the other */
const LEN = 4.6, WIDE = 2.45;
/** they look round every so many steps; a stretch of road over which one keeps one mind (m) */
const LOOK = 12, ZONE = 90;
/** a car this close ahead (m) draws them on: they use this much more of the grip until they are past it. There is no slipstream, and hardly more power: without it one a stage better often sits behind for the whole race. */
const CLOSE = 25, CHASE = .04;
/** the tightest a car turns at racing effort (m): the inside of a bend that leaves less is no way round anybody */
const TURN = 7;
/** the back tyres hold best slipping 0.151 rad (physics.ts tireCurve, B 18 x 1.05); racing they stay under 0.12 for 99 % of the time. Past this they slide. */
const LOOSE = .2;

/** How somebody drives. */
export type Skill = {
  /** the share of the tyres' grip they use, in bends and on the brakes */ effort: number;
  /** how much that changes from one stretch to the next */ wander: number;
  /** the chance, each stretch, that they brake too late for what comes and run wide */ slip: number;
  /** how much of the line that opens the bends they take: 0 the middle of the road, 1 all of it */ line: number;
  /** seconds before they answer the green */ react: number;
  /** they cover the inside, once before a bend, against a car that is coming up behind */ guard: boolean;
};
/** The five stages of the career, each quicker, tidier and harder to pass than the one before. */
export function skillOf(stage: number, r: () => number = rnd): Skill {
  const t = clamp((stage - 1) / 4, 0, 1);
  return { effort: .64 + .26 * t + (r() - .5) * .03, wander: .056 - .04 * t, slip: .05 - .04 * t, line: .35 + .6 * t, react: .5 - .3 * t + r() * .25, guard: stage >= 4 };
}
/** What a driver plans a lap on: the friction a steady bend gets at a hairpin's speed, where the tyres hold least of theirs (0.86 at 8 m/s, 0.93 at 30: racer.test.ts), and three quarters of it on the brakes. At the wheel the car can do a little more, and that is what is left for a mistake. */
export const limitsOf = (P: Params): Limits => ({ lat: .86 * P.mu * G9, wing: .9 * P.mu * P.downK / P.mass, brake: .74 * P.mu * G9 });

const powerOf = (stage: number, r: () => number): number => .86 + .05 * stage + r() * .06;
/** A rival's car: the player's own as they built it, but on the tyres and brakes it came with, and with a little less power in the first stage and a little more in the last (the drag strip's rule). */
export function rivalParams(P: Params, stage: number, r: () => number = rnd): Params {
  const S = carParams(P.spec, STOCK_CFG.perf, TUNE_DEF), k = powerOf(stage, r);
  return { ...P, mu: S.mu, B: S.B, yawDamp: S.yawDamp, brakeMu: S.brakeMu, stop: S.stop, bias: S.bias, steerMul: S.steerMul, nos: S.nos, tqMul: P.tqMul * k, peakT: P.peakT * k };
}

/** The car under a driver, as its hands and feet know it: the old model's (below), or one on the physics core (core/rivals.ts). Each is asked about the car it is given (`V`, the rival's own). */
export type Ride = {
  readonly kind: 'classic' | 'core';
  readonly V: Vehicle;
  /** what a lap is planned on */ readonly limits: Limits;
  /** the most sideways the tyres have in them at this speed (m/s²) */ most(V: Vehicle, v: number): number;
  /** how far off its nose the car travels in a bend this sharp (rad, positive to the left), as its driver allows for it: on real tyres it points into a fast one */ course(V: Vehicle, bend: number): number;
  /** the steering (-1..1, positive to the right) that makes the path bend this sharply (steerFor) */ steer(V: Vehicle, bend: number, loose: number): number;
  /** the pedal the driven wheels can put down with this share of the grip free (seatedGrip) */ pedal(V: Vehicle, free: number): number;
  /** one physics step; `held`: standing on the line */ step(V: Vehicle, I: Input, dt: number, held?: boolean): void;
};
/** Where rivals' cars come from when the player's own is not on the old model. `k`: their power, as a share of the player's. */
export type Rides = { /** a new race: the last one's cars are gone */ start(): void; rival(k: number): Ride; drag(k: number): Ride; stage(r: Ride): void; /** after every step: who runs in whose tow */ tow(): void; /** the player's own tow, everybody on the road counted: people, traffic, an outrun's rival */ wake(all: readonly AI[]): void };
const oldRide = (P: Params): Ride => ({ kind: 'classic', V: makeVehicle(P), limits: limitsOf(P), most: ({ P }, v) => P.mu * G9 + P.mu * P.downK / P.mass * v * v, course: () => 0, steer: (V, bend, loose) => steerFor(V.P, V, bend, loose), pedal: seatedGrip, step: (V, I, dt) => stepVehicle(V, I, dt, false) });

/** One rival: the figures everybody else reads (A), the car under them (V), and what its driver has in mind. */
export type Rival = {
  A: AI; V: Vehicle; ride: Ride; K: Skill; I: Input; rnd: () => number;
  /** m to the right of the middle of the road */ o: number;
  /** the share of grip for this stretch; the stretch; how far along a late braking lasts */ grip: number; zone: number; late: number;
  /** the part of the road it may use as it last looked, and that as it moves over */ lo: number; hi: number; lo1: number; hi1: number;
  /** no faster than this (m/s): somebody is in the way */ cap: number;
  /** CHASE while somebody is close ahead */ chase: number;
  /** on which side it goes round each of the others (-1 left, 1 right) */ side: Int8Array;
  /** where it holds to cover the inside; NaN: nowhere */ cover: number;
  wait: number; stuck: number; free: number; v: number;
  /** for the tests and the lab */ resets: number; hits: number;
};
/** Somebody at the wheel of a car standing where A stands. */
export function seat(A: AI, P: Params, stage: number, rides: Rides | null = null): Rival {
  const r = seededRandom(Math.floor(rnd() * 0x7fffffff)), ride = rides ? rides.rival(powerOf(stage, r)) : oldRide(rivalParams(P, stage, r)), V = ride.V, K = skillOf(stage, r); startVehicle(V, A.x, A.z, A.h);
  return { A, V, ride, K, I: { ...NO_INPUT }, rnd: r, o: 0, grip: K.effort, zone: -1, late: -1, lo: 0, hi: 0, lo1: 0, hi1: 0, cap: Infinity, chase: 0, side: new Int8Array(0), cover: NaN, wait: K.react, stuck: 0, free: 1, v: 0, resets: 0, hits: 0 };
}

export type PackOpts = {
  /** close racing: a rival far ahead of the player eases off and one far behind tries harder, within what its car can do. Off in anything measured. */ catchUp?: boolean;
  /** what its wheels stand on, before each step, and what the walls do to it after: the player's own rules; the second returns how hard it hit */ ground?: (V: Vehicle) => void; road?: (V: Vehicle) => number;
};
/** somebody on the road; and, for whoever is looking, how far ahead they are and how soon it would reach them (-1: level with it) */
type Seen = { s: number; o: number; v: number; ds: number; when: number };
const seen = (): Seen => ({ s: 0, o: 0, v: 0, ds: 0, when: 0 });

export class Pack {
  private readonly paces: Paces; private readonly w: number; private readonly seen: Seen[]; private readonly me = seen(); private readonly order: number[] = [];
  private readonly at = { s: 0, o: 0 }; private readonly aim = { x: 0, z: 0 }; private n = 0;
  constructor(readonly c: Course, readonly cars: Rival[], readonly opts: PackOpts = {}) {
    this.w = c.half - EDGE; this.paces = pacesOf(c, cars[0].ride.limits); // the rivals of a race are on the same tyres
    this.seen = [...cars.map(seen), this.me];
    for (const M of cars) { this.find(M); M.lo = M.lo1 = -this.w; M.hi = M.hi1 = this.w; M.side = new Int8Array(cars.length + 1); }
  }
  private find(M: Rival): void { locate(this.c, M.V.x, M.V.z, M.A.s, this.at); M.A.s = this.at.s; M.o = this.at.o; }
  /** How far ahead of s somebody is (m), the short way round a circuit: a car a lap down is in the way like any other. */
  private gap(b: Seen, s: number): number { const d = b.s - s, L = this.c.end; return this.c.loop && b.s > -1e8 ? d - L * Math.round(d / L) : d; }
  /** One physics step for every rival. `P`: the player's car and how far along the route it is; null: the rivals are alone. */
  step(dt: number, P: { V: Vehicle; s: number } | null): void {
    const cars = this.cars, seen = this.seen, me = this.me;
    for (let i = 0; i < cars.length; i++) { const M = cars[i], q = seen[i]; q.s = M.A.parked ? -1e9 : M.A.s; q.o = M.o; q.v = M.V.u; }
    if (P) { locate(this.c, P.V.x, P.V.z, P.s, this.at); me.s = this.at.s; me.o = this.at.o; me.v = P.V.u; } else me.s = -1e9;
    for (let i = 0; i < cars.length; i++) { const M = cars[i]; if (M.A.parked || M.A.hold) continue; if (M.wait > 0) { M.wait -= dt; continue; } if ((this.n + i) % LOOK === 0) this.look(M, i); this.drive(M, dt); }
    this.n++;
  }
  /** The hands and feet, every step. */
  private drive(M: Rival, dt: number): void {
    const c = this.c, A = M.A, V = M.V, P = V.P, I = M.I, K = M.K;
    // whatever touched the car since its last step (another rival, the player) moved A's figures: take them into the car
    if (V.x !== A.x || V.z !== A.z) { V.x = A.x; V.z = A.z; this.find(M); }
    if (A.v !== M.v || A.sx || A.sz) { const d = A.v - M.v; V.vx += Math.sin(V.h) * d + A.sx; V.vz += Math.cos(V.h) * d + A.sz; A.sx = A.sz = 0; syncBody(V); }
    const s = A.s, o = M.o, v = Math.max(0, V.u), ease = this.opts.catchUp && this.me.s > -1e8 ? clamp((Math.abs(s - this.me.s) - 40) / 160, 0, 1) * (s > this.me.s ? 1 : -1) : 0;
    const E = A.done ? .5 : Math.min(.96, M.grip + M.chase - (ease > 0 ? .1 : .05) * ease) + (s < M.late ? .14 : 0);
    // the part of the road it may use closes (a car there) or opens no faster than the car can change lanes on the grip it has to spare
    const move = (.8 + 1.9 * M.free) * dt;
    if (M.lo > M.lo1) M.lo1 = Math.min(M.lo, Math.max(M.lo1, Math.min(o, M.lo)) + move); else M.lo1 = Math.max(M.lo, M.lo1 - move);
    if (M.hi < M.hi1) M.hi1 = Math.max(M.hi, Math.min(M.hi1, Math.max(o, M.hi)) - move); else M.hi1 = Math.min(M.hi, M.hi1 + move);
    // steer for a point on its line, or as near to it as that lets it, further ahead the faster it goes
    const sa = s + 5 + v * .42, to = clamp(sample(c, c.line, sa) * K.line, M.lo1, Math.max(M.lo1, M.hi1)), aim = this.aim; spot(c, sa, to, aim);
    const ex = aim.x - V.x, ez = aim.z - V.z; let e = Math.atan2(ex, ez) - V.h; e = Math.atan2(Math.sin(e), Math.cos(e)); const loose = clamp((Math.abs(Math.atan2(V.v - P.b * V.w, Math.max(v, 1.2))) - LOOSE) * 8, 0, 1); I.steer = M.ride.steer(V, 2 * Math.sin(e - M.ride.course(V, sample(c, c.k, s))) / Math.max(4, Math.hypot(ex, ez)), loose);
    const q = Math.min(paceAt(c, this.paces, s + v * .1, o, this.kept(M, s)) * E, M.cap * M.cap);
    const over = v - Math.sqrt(q); I.back = clamp(over * .5 - .15, 0, 1); I.fwd = I.back > 0 ? 0 : clamp(.35 - over * .8, 0, ease > 0 ? 1 - .4 * ease : 1);
    // what turning leaves of the tyres is what there is to brake or pull with
    const turn = Math.min(.98, Math.abs(V.u * V.w) / M.ride.most(V, v)), free = M.free = Math.sqrt(1 - turn * turn);
    I.back = Math.min(I.back, free + .1); I.fwd = Math.min(I.fwd, M.ride.pedal(V, free)); if (Math.abs(I.steer) >= 1 && v > 6) I.fwd = 0; // on full lock and not round yet: off the pedal, or it runs wide onto the grass
    if (Math.abs(e) > 1.2) I.fwd = Math.min(I.fwd, .4); if (Math.abs(V.beta) > .1) I.fwd *= clamp(1 - (Math.abs(V.beta) - .1) * 4, .1, 1); I.back *= 1 - loose; // turned round, or sliding: gently, and off the brakes
    if (v < 3 && I.back === 0 && M.cap > 2) I.fwd = Math.max(I.fwd, .8); // at walking pace on full lock the front tyres scrub: a light foot would not move it
    this.opts.ground?.(V); M.ride.step(V, I, dt); if ((this.opts.road ?? collideWalls)(V) > 0) M.hits++;
    // stopped with the pedal down (nose to a wall, turned round): put back on the road, as R does for the player, once nobody is coming
    M.stuck = V.u < 2 && (c.loop || !A.done) ? M.stuck + dt : 0; if (M.stuck > 2.5 && (M.stuck > 10 || !this.seen.some((b, i) => { const g = this.gap(b, s); return this.cars[i] !== M && g > -25 - b.v * 3 && g < 8; }))) { M.stuck = 0; M.resets++; M.lo1 = M.lo; M.hi1 = M.hi; spot(c, s, clamp(sample(c, c.line, s) * K.line, M.lo, Math.max(M.lo, M.hi)), aim); resetVehicle(V, aim.x, aim.z, Math.atan2(sample(c, c.tx, s), sample(c, c.tz, s))); }
    A.x = V.x; A.z = V.z; A.h = V.h; A.steer = V.delta; A.v = M.v = Math.max(0, V.u); this.find(M);
  }
  /** How far (m) the others hold a driver off their line in the bend they are at, 20 m either way. From the inside a bend is as tight as its lane, though the line touches the inside too. */
  private kept(M: Rival, s: number): number { const c = this.c; let most = 0; for (let d = -20; d <= 20; d += 20) { if (Math.abs(sample(c, c.k, s + d)) < .008) continue; const l = sample(c, c.line, s + d) * M.K.line; most = Math.max(most, M.lo1 - l, l - M.hi1); } return most; }
  /** The eyes, ten times a second: how much of the road there is to use, given everybody else, and how this stretch will go. */
  private look(M: Rival, self: number): void {
    const c = this.c, w = this.w, K = M.K, s = M.A.s, o = M.o, v = Math.max(0, M.V.u), r = M.rnd, zone = Math.floor(s / ZONE), bend = sample(c, c.k, s);
    if (zone !== M.zone) { M.zone = zone; M.grip = clamp(K.effort + (r() + r() + r() - 1.5) * K.wander, .4, .97); if (s > M.late && r() < K.slip) M.late = s + ZONE; }
    let lo = -w, hi = w, chased = false; M.cap = Infinity; M.chase = 0; const line = sample(c, c.line, s) * K.line;
    // whoever it would reach first comes first; those behind it look out for themselves
    const order = this.order; let n = 0, left = -w, right = w; for (let d = 0; d <= 36; d += 6) { const k = sample(c, c.k, s + d); if (k > 0) left = Math.max(left, TURN - 1 / k); else if (k < 0) right = Math.min(right, -1 / k - TURN); }
    for (let i = 0; i < this.seen.length; i++) {
      if (i === self) continue; const b = this.seen[i], ds = this.gap(b, s) * Math.max(.4, 1 + bend * (o + b.o) / 2), dv = Math.max(0, v - b.v), beside = Math.abs(ds) < LEN * 1.5 && Math.abs(b.o - o) > 1.2; if (ds > 0 && ds < CLOSE) M.chase = CHASE;
      if (!beside && (ds < 0 || ds > 14 + dv * 1.1 + dv * dv / 9)) { M.side[i] = 0; if (ds < 0 && ds > -25 && b.v > v + .3) chased = true; continue; }
      b.ds = ds; b.when = beside ? -1 : ds / Math.max(.1, dv); let k = n++; while (k > 0 && this.seen[order[k - 1]].when > b.when) { order[k] = order[k - 1]; k--; } order[k] = i;
    }
    for (let j = 0; j < n; j++) {
      // a side is one that those before left open, and one already taken is kept as long as they would not touch; with none it stays behind
      const i = order[j], b = this.seen[i], ds = b.ds, beside = b.when < 0; let side: number = M.side[i]; const L = b.o - WIDE >= Math.max(lo, left) - (side < 0 ? .3 : .05), R = b.o + WIDE <= Math.min(hi, right) + (side > 0 ? .3 : .05);
      if (beside) side = b.o > o ? -1 : 1;
      else { if ((side < 0 && !L) || (side > 0 && !R)) side = 0; if (!side && (L || R)) { const l = b.o - WIDE, q = b.o + WIDE; side = L && (!R || Math.abs(l - line) + Math.abs(l - o) <= Math.abs(q - line) + Math.abs(q - o)) ? -1 : 1; } }
      M.side[i] = side;
      // level with each other, each keeps to its own half of the road between them, so neither has to guess what the other will do
      const from = beside ? (o + b.o) / 2 : b.o, by = beside ? WIDE / 2 : WIDE; if (side < 0) hi = Math.min(hi, from - by); else if (side > 0) lo = Math.max(lo, from + by);
      // behind it and not yet clear to the side: no faster than lets it stop closing in time; round one that has stopped it creeps
      if (ds > 0 && (!side || Math.abs(b.o - o) < WIDE - .35)) { const room = Math.max(0, ds - LEN - 1.2); M.cap = Math.min(M.cap, room > 0 ? Math.sqrt(b.v * b.v + 2 * 5 * room) : Math.max(side && b.v < 4 ? 3 : 0, b.v - 1)); }
    }
    // cover the inside of the next bend: one move, on the straight, and only while nobody is alongside
    if (K.guard) { if (!chased || Math.abs(bend) > .008) M.cover = NaN; else if (Number.isNaN(M.cover)) { for (let d = 40; d <= 160; d += 20) { const k = c.k[wrap(c, Math.round((s + d) / c.ds))]; if (Math.abs(k) > .01) { M.cover = -Math.sign(k) * Math.min(w, 2); break; } } } if (!Number.isNaN(M.cover) && M.cover >= lo && M.cover <= hi) { if (M.cover < 0) hi = Math.min(hi, M.cover); else lo = Math.max(lo, M.cover); } }
    if (lo > hi) { lo = hi = (lo + hi) / 2; M.cap = Math.min(M.cap, v * .97); } // no way through: give way
    M.lo = clamp(lo, -w, w); M.hi = clamp(hi, -w, w);
  }
}

/** Rivals that touch: each is two discs of .98 m, 1.25 m before and behind its middle, as it is for the walls. They are moved apart, and the one that ran into the other loses most of the speed it had over it. Side by side at 2 m they do not touch. */
export function bump(list: readonly AI[]): number {
  let hit = 0;
  for (let i = 0; i < list.length; i++) { const a = list[i]; if (a.parked) continue;
    for (let j = i + 1; j < list.length; j++) { const b = list[j]; if (b.parked || Math.abs(a.x - b.x) > 5 || Math.abs(a.z - b.z) > 5) continue;
      const as = Math.sin(a.h), ac = Math.cos(a.h), bs = Math.sin(b.h), bc = Math.cos(b.h);
      for (let p = 1.25; p > -2; p -= 2.5) for (let q = 1.25; q > -2; q -= 2.5) { const dx = a.x + as * p - b.x - bs * q, dz = a.z + ac * p - b.z - bc * q, d = Math.hypot(dx, dz); if (d >= 1.96 || d < 1e-4) continue;
        const nx = dx / d, nz = dz / d, half = (1.96 - d) / 2; a.x += nx * half; a.z += nz * half; b.x -= nx * half; b.z -= nz * half;
        const close = -((as * a.v - bs * b.v) * nx + (ac * a.v - bc * b.v) * nz); if (close > 0) { hit = Math.max(hit, close); if (a.s < b.s) a.v = Math.max(0, a.v - close * .7); else b.v = Math.max(0, b.v - close * .7); } } } }
  return hit;
}

/** The pedal (0..1) the driven wheels can put down with this share of the tyres' grip free to pull with. */
export function seatedGrip(V: Vehicle, free: number): number {
  const P = V.P, m = P.mass, dyn = m * V.ax * P.h / P.L, down = P.downK * V.u * V.u, [sf, sr] = P.split, f = P.mu * Math.max(.15 * m * G9, m * G9 * P.b / P.L - dyn + down * .45), r = P.mu * 1.03 * Math.max(.15 * m * G9, m * G9 * P.a / P.L + dyn + down * .55);
  const most = torqueAt(P, V.rpm, V.boost) * P.gears[Math.max(0, V.gear - 1)] * P.fin * P.eff / P.r; return most > 1 ? clamp(.95 * free * Math.min(sf > 0 ? f / sf : Infinity, sr > 0 ? r / sr : Infinity) / most, .05, 1) : 1;
}

/** The steering (-1..1, positive to the right) that makes the car's path bend this sharply (1/m, positive to the left): the inverse of what stepVehicle does with it.
 *  `loose` 0..1: the back is sliding, so the car's own counter-steering is left to work instead of being steered out. */
export function steerFor(P: Params, V: Vehicle, bend: number, loose = 0): number {
  const spd = Math.abs(V.u), dmax = (.62 / (1 + Math.pow(spd / 11, 1.4)) + .03) * P.steerMul, fade = 1 - .6 * Math.min(1, Math.abs(V.beta) / .5), assist = clamp((spd - 3) / 5, 0, 1) * V.beta * (1 - loose);
  const yaw = spd * bend, slip = clamp(spd * yaw / (P.mu * G9), -1, 1) * .07, delta = Math.atan(P.L * bend) + slip + (yaw - V.w) * .12;
  return clamp(-(delta - assist) / (dmax * fade), -1, 1);
}
