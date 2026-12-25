/* The rivals of a race. Each drives a car on the player's own physics (stepVehicle) with the player's own controls (Input),
   one physics step at a time, so none can corner, brake or pull harder than its tyres and engine let it. What differs from
   one to another is the person at the wheel: how much of the grip they use, how much of the good line, how steady they are.
   Every choice comes from the world's seeded random numbers. Metres, seconds; no THREE, no DOM. */
import { carParams, clamp, makeVehicle, NO_INPUT, resetVehicle, startVehicle, stepVehicle, syncBody, torqueAt, type Input, type Params, type Vehicle } from '../physics';
import { rnd, seededRandom } from '../random';
import { STOCK_CFG, TUNE_DEF } from '../data';
import { collideWalls, type AI } from './ai';
import { EDGE, elsewhere, locate, nearest, paceAt, pacesOf, sample, spot, wrap, type Course, type Limits, type Paces } from './course';
import { boxGap, HULL_BOX, type Box } from '../contact';

const G9 = 9.81;
/** a car's length; how far apart the middles of two cars are as one passes the other; and half a car's width */
const LEN = 4.6, WIDE = 2.45, BODY = .98;
/** they look round every so many steps; a stretch of road over which one keeps one mind (m) */
const LOOK = 12, ZONE = 90;
/** a car that goes this close ahead (m) draws them on: they use this much more of the grip until they are past it. There is no slipstream, and hardly more power: without it one a stage better often sits behind for the whole race. */
const CLOSE = 25, CHASE = .04;
/** the tightest a car turns at racing effort (m): the inside of a bend that leaves less is no way round anybody */
const TURN = 7;
/** bends with no room for two (m): into one tighter than the first nobody goes side by side, the one further back drops behind (in a wider one that would cost the quicker their chance to get by); into one tighter than the second nobody goes while somebody comes through it the other way */
const HAIRPIN = 12, NARROW = 16;
/** beside somebody who stands or comes the other way: the air it likes to leave (m), how far over the road's edge it goes when there is no other way, the tightest it turns there (m), and the share of the grip it uses with half that air or less (with one and a half times it, all of its own) */
const AIR = 1.3, VERGE = 1.5, TIGHT = 5.5, WARY = .35;
/** a car that goes across their road faster than this (m/s) is over it before they are there */
const ACROSS = 8;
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

/** How far ahead (m) the point lies that it steers for: nearer where it has to keep to a lane, for the way there cuts the bend. */
const ahead = (v: number, near: boolean): number => near ? 3 + v * .36 : 5 + v * .42;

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
  /** no faster than this (m/s): somebody is in the way */ cap: number; /** and no more of the grip than this */ wary: number; /** in its lane within so many metres */ by: number; /** what it brakes for is to have room: somebody who stands or comes the other way */ gives: boolean;
  /** CHASE while somebody is close ahead */ chase: number;
  /** on which side it goes round each of the others (-1 left, 1 right) */ side: Int8Array;
  /** where it holds to cover the inside; NaN: nowhere */ cover: number;
  wait: number; stuck: number; free: number; v: number;
  /** for the tests and the lab */ resets: number; hits: number;
};
/** Somebody at the wheel of a car standing where A stands. */
export function seat(A: AI, P: Params, stage: number, rides: Rides | null = null): Rival {
  const r = seededRandom(Math.floor(rnd() * 0x7fffffff)), ride = rides ? rides.rival(powerOf(stage, r)) : oldRide(rivalParams(P, stage, r)), V = ride.V, K = skillOf(stage, r); V.P = { ...V.P, hull: A.hull }; startVehicle(V, A.x, A.z, A.h); // the player's car, in a body of its own
  return { A, V, ride, K, I: { ...NO_INPUT }, rnd: r, o: 0, grip: K.effort, zone: -1, late: -1, lo: 0, hi: 0, lo1: 0, hi1: 0, cap: Infinity, wary: 1, by: Infinity, gives: false, chase: 0, side: new Int8Array(0), cover: NaN, wait: K.react, stuck: 0, free: 1, v: 0, resets: 0, hits: 0 };
}

export type PackOpts = {
  /** close racing: a rival far ahead of the player eases off and one far behind tries harder, within what its car can do. Off in anything measured. */ catchUp?: boolean;
  /** what its wheels stand on, before each step, and what the walls do to it after: the player's own rules; the second returns how hard it hit */ ground?: (V: Vehicle) => void; road?: (V: Vehicle) => number;
};
/** somebody on the road: how fast along it (below 0: towards the others) and across it, to the right, and how much more of its width they take than a car that stands along it (m); and, for whoever is looking, how far ahead they are and how soon it would reach them (-1: level with it) */
type Seen = { s: number; o: number; v: number; u: number; w: number; /** how long it has been at walking pace (s) */ still: number; ds: number; when: number; box: Pick<Box, 'x' | 'z' | 'h' | 'hull'> };
const seen = (box: Seen['box']): Seen => ({ s: 0, o: 0, v: 0, u: 0, w: 0, still: 0, ds: 0, when: 0, box });

export class Pack {
  private readonly paces: Paces; private readonly w: number; private readonly seen: Seen[]; private readonly order: number[] = [];
  /** the player's car, and the same car where it is on another piece of road as well */ private readonly me = seen({ x: 0, z: 0, h: 0, hull: HULL_BOX }); private readonly there = seen(this.me.box);
  private readonly at = { s: 0, o: 0 }; private readonly aim = { x: 0, z: 0 }; private n = 0; private far = 0;
  constructor(readonly c: Course, readonly cars: Rival[], readonly opts: PackOpts = {}) {
    this.w = c.half - EDGE; this.paces = pacesOf(c, cars[0].ride.limits); // the rivals of a race are on the same tyres
    this.seen = [...cars.map(M => seen(M.A)), this.me, this.there];
    for (const M of cars) { this.find(M); M.lo = M.lo1 = -this.w; M.hi = M.hi1 = this.w; M.side = new Int8Array(this.seen.length); }
  }
  private find(M: Rival): void { locate(this.c, M.V.x, M.V.z, M.A.s, this.at); M.A.s = this.at.s; M.o = this.at.o; }
  /** How far ahead of s somebody is (m), the short way round a circuit: a car a lap down is in the way like any other. */
  private gap(b: Seen, s: number): number { const d = b.s - s, L = this.c.end; return this.c.loop && b.s > -1e8 ? d - L * Math.round(d / L) : d; }
  /** One physics step for every rival. `P`: the player's car and how far along the route it is; null: the rivals are alone. */
  step(dt: number, P: { V: Vehicle; s: number } | null): void {
    const cars = this.cars, seen = this.seen, me = this.me;
    for (let i = 0; i < cars.length; i++) { const M = cars[i], q = seen[i]; q.s = M.A.parked ? -1e9 : M.A.s; q.o = M.o; this.show(q, M.V, dt); }
    // the player is where their car is, whatever gate it went round: the race's own count of how far they are stands still there
    this.far = P ? P.s : -1e9; if (P) this.seek(P.V, P.s, dt); else me.s = this.there.s = -1e9;
    for (let i = 0; i < cars.length; i++) { const M = cars[i]; if (M.A.parked || M.A.hold) continue; if (M.wait > 0) { M.wait -= dt; continue; } if ((this.n + i) % LOOK === 0) this.look(M, i); this.drive(M, dt); }
    this.n++;
  }
  /** The player's car on the road: on from where it was last seen, or, off the road there, on the piece nearest to it. More than 30 m from any it is in nobody's way. */
  private seek(V: Vehicle, s: number, dt: number): void {
    const { c, me, at } = this; locate(c, V.x, V.z, me.s > -1e8 ? me.s : s, at); if (Math.abs(at.o) > c.half + 1) locate(c, V.x, V.z, nearest(c, V.x, V.z, at.s), at);
    me.s = Math.abs(at.o) < 30 ? at.s : -1e9; me.o = at.o; const b = me.box; b.x = V.x; b.z = V.z; b.h = V.h; b.hull = V.P.hull; this.show(me, V, dt);
    // where the road comes by twice (it crosses itself; a sprint ends on its own start) the car is in the way on the other piece too. One that drives across is gone before anybody is there
    const q = this.there; if (this.n % LOOK === 0) { const two = elsewhere(c, V.x, V.z, me.s); q.s = Number.isNaN(two) ? -1e9 : two; } if (q.s < -1e8) { q.still = 0; return; }
    locate(c, V.x, V.z, q.s, at); q.s = at.s; q.o = at.o; this.show(q, V, dt); if (Math.abs(q.u) > ACROSS) q.s = -1e9;
  }
  private show(q: Seen, V: Vehicle, dt: number): void { const c = this.c, H = q.box.hull, tx = sample(c, c.tx, q.s), tz = sample(c, c.tz, q.s), x = Math.sin(V.h), z = Math.cos(V.h); q.v = V.vx * tx + V.vz * tz; q.u = V.vz * tx - V.vx * tz; q.w = Math.max(0, H.hl * Math.abs(z * tx - x * tz) + H.hw * Math.abs(x * tx + z * tz) - BODY); q.still = Math.abs(q.v) < 4 ? q.still + dt : 0; }
  /** The hands and feet, every step. */
  private drive(M: Rival, dt: number): void {
    const c = this.c, A = M.A, V = M.V, P = V.P, I = M.I, K = M.K;
    // whatever touched the car since its last step (another rival, the player) moved A's figures: take them into the car
    if (V.x !== A.x || V.z !== A.z) { V.x = A.x; V.z = A.z; this.find(M); }
    if (A.v !== M.v || A.sx || A.sz) { const d = A.v - M.v; V.vx += Math.sin(V.h) * d + A.sx; V.vz += Math.cos(V.h) * d + A.sz; A.sx = A.sz = 0; syncBody(V); }
    const s = A.s, o = M.o, v = Math.max(0, V.u), ease = this.opts.catchUp && this.far > -1e8 ? clamp((Math.abs(s - this.far) - 40) / 160, 0, 1) * (s > this.far ? 1 : -1) : 0;
    const own = A.done ? .5 : Math.min(.96, M.grip + M.chase - (ease > 0 ? .1 : .05) * ease) + (s < M.late ? .14 : 0), E = Math.min(M.wary, own);
    // the part of the road it may use closes (a car there) or opens no faster than the car can change lanes on the grip it has to spare; at walking pace, right behind somebody who stands, on full lock
    const wary = M.wary < 1, move = (wary && v < 5 ? 8 : .8 + 1.9 * M.free) * dt;
    if (M.lo > M.lo1) M.lo1 = Math.min(M.lo, Math.max(M.lo1, Math.min(o, M.lo)) + move); else M.lo1 = Math.max(M.lo, M.lo1 - move);
    if (M.hi < M.hi1) M.hi1 = Math.max(M.hi, Math.min(M.hi1, Math.max(o, M.hi)) - move); else M.hi1 = Math.min(M.hi, M.hi1 + move);
    // steer for a point on its line, or as near to it as that lets it, further ahead the faster it goes
    const la = Math.min(ahead(v, wary), Math.max(M.by, v * .36)), sa = s + (wary ? la / clamp(1 + sample(c, c.k, s + la) * o, .5, 1) : la), to = clamp(sample(c, c.line, sa) * K.line, M.lo1, Math.max(M.lo1, M.hi1)), aim = this.aim; spot(c, sa, to, aim);
    const ex = aim.x - V.x, ez = aim.z - V.z; let e = Math.atan2(ex, ez) - V.h; e = Math.atan2(Math.sin(e), Math.cos(e)); const arc = 2 * Math.sin(e - M.ride.course(V, sample(c, c.k, s))) / Math.max(4, Math.hypot(ex, ez)), tail = Math.abs(Math.atan2(V.v - P.b * V.w, Math.max(v, 1.2))), loose = clamp((tail - LOOSE) * 8, 0, 1); I.steer = M.ride.steer(V, arc, loose);
    const pace = paceAt(c, this.paces, s + v * .1, o, this.kept(M, s)), over = v - Math.min(Math.sqrt(pace * E), M.cap); I.back = clamp(over * .5 - .15, 0, 1); I.fwd = I.back > 0 ? 0 : clamp(.35 - over * .8, 0, ease > 0 ? 1 - .4 * ease : 1);
    // what turning leaves of the tyres is what there is to brake or pull with
    const turn = Math.min(.98, Math.abs(V.u * V.w) / M.ride.most(V, v)), free = M.free = Math.sqrt(1 - turn * turn);
    I.back = Math.min(I.back, free + .1); I.fwd = Math.min(I.fwd, M.ride.pedal(V, free)); if (Math.abs(I.steer) >= 1 && v > 6) I.fwd = 0; // on full lock and not round yet: off the pedal, or it runs wide onto the grass
    // making room, the bend comes first (what the tyres can do, not what it would like for caution), then the steering, and only then the brakes: tyres that brake with all they have do not steer, and with its tail out (from .08 rad) a car points at its lane but goes on along the road
    if (M.gives) { const asks = Math.min(1, v * v * Math.abs(arc) / M.ride.most(V, 0)); I.back = Math.min(I.back, Math.max(clamp((v - Math.sqrt(pace * own)) * .5 - .15, 0, 1), Math.max(.3, Math.sqrt(1 - asks * asks)) * (1 - clamp((tail - .08) * 8, 0, 1)))); }
    if (Math.abs(e) > 1.2) I.fwd = Math.min(I.fwd, .4); if (Math.abs(V.beta) > .1) I.fwd *= clamp(1 - (Math.abs(V.beta) - .1) * 4, .1, 1); I.back *= 1 - loose; // turned round, or sliding: gently, and off the brakes
    if (v < 3 && I.back === 0) I.fwd = M.cap > 2 ? Math.max(I.fwd, .8) : M.cap > 0 ? I.fwd : 0; // at walking pace on full lock the front tyres scrub: a light foot would not move it
    this.opts.ground?.(V); M.ride.step(V, I, dt); if ((this.opts.road ?? collideWalls)(V) > 0) M.hits++;
    // stopped with the pedal down (nose to a wall, turned round): put back on the road, as R does for the player, once nobody is coming
    M.stuck = V.u < 2 && (c.loop || !A.done) ? M.stuck + dt : 0; if (M.stuck > 2.5) { const x = clamp(sample(c, c.line, s) * K.line, M.lo, Math.max(M.lo, M.hi)); if (M.stuck > 10 || !this.seen.some((b, i) => { const g = this.gap(b, s); return this.cars[i] !== M && g > -25 - Math.max(0, b.v) * 3 && g < 8 - Math.min(0, b.v) * 3 && !(b.still > 2 && Math.abs(b.o - x) > 2 * BODY + b.w); })) { M.stuck = 0; M.resets++; M.lo1 = M.lo; M.hi1 = M.hi; spot(c, s, x, aim); resetVehicle(V, aim.x, aim.z, Math.atan2(sample(c, c.tx, s), sample(c, c.tz, s))); } }
    A.x = V.x; A.z = V.z; A.h = V.h; A.steer = V.delta; A.v = M.v = Math.max(0, V.u); this.find(M);
  }
  /** How far (m) the others hold a driver off their line in the bend they are at, 20 m either way. From the inside a bend is as tight as its lane, though the line touches the inside too. */
  private kept(M: Rival, s: number): number { const c = this.c; let most = 0; for (let d = -20; d <= 20; d += 20) { if (Math.abs(sample(c, c.k, s + d)) < .008) continue; const l = sample(c, c.line, s + d) * M.K.line; most = Math.max(most, M.lo1 - l, l - M.hi1); } return most; }
  /** Whether it would touch somebody before its nose within the way it needs to stop. */
  private runsInto(M: Rival, b: Seen): boolean { const V = M.V, v = Math.max(0, V.u), d = .3 + v * .2 + v * v / 12, h = V.h + V.w / Math.max(1, v) * d / 2; return v < 8 && (b.box.x - V.x) * Math.sin(V.h) + (b.box.z - V.z) * Math.cos(V.h) > 0 && boxGap({ x: V.x + Math.sin(h) * d, z: V.z + Math.cos(h) * d, h: 2 * h - V.h, hull: M.A.hull }, b.box) < 0; }
  /** How far ahead (m) a bend begins that has no room for two and that it would be in together with somebody `ds` ahead who comes at `u` m/s; 0: none, or it is through it with 3 s to spare, or in it already. */
  private meetsIn(s: number, ds: number, v: number, u: number): number {
    let from = -1, to = 0; for (let d = 0; d < Math.min(120, ds) && (from < 0 || d <= to + 12); d += 3) if (Math.abs(sample(this.c, this.c.k, s + d)) > 1 / NARROW) { if (from < 0) from = d; to = d; }
    return from > 3 && (to + LEN) / Math.max(6, v) + 3 > (ds - to - LEN) / u ? from : 0;
  }
  /** The eyes, ten times a second: how much of the road there is to use, given everybody else, and how this stretch will go. */
  private look(M: Rival, self: number): void {
    const c = this.c, w = this.w, K = M.K, s = M.A.s, o = M.o, v = Math.max(0, M.V.u), r = M.rnd, zone = Math.floor(s / ZONE), bend = sample(c, c.k, s);
    if (zone !== M.zone) { M.zone = zone; M.grip = clamp(K.effort + (r() + r() + r() - 1.5) * K.wander, .4, .97); if (s > M.late && r() < K.slip) M.late = s + ZONE; }
    let loA = -w, hiA = w, lo = -w, hi = w, out = 0, chased = false, front = Infinity, file = 0, past = 0; M.cap = Infinity; M.wary = 1; M.by = Infinity; M.gives = false; M.chase = 0; const line = sample(c, c.line, s) * K.line;
    // whoever comes the other way comes first, and stays in mind until they are past; then whoever it would reach first; those behind it look out for themselves. loA, hiA: what those level with it leave
    const order = this.order; let n = 0, left = -w, right = w, tight = 0; for (let d = 0; d <= 60; d += 6) { const k = sample(c, c.k, s + d); tight = Math.max(tight, Math.abs(k)); if (d > 36) continue; if (k > 0) left = Math.max(left, TURN - 1 / k); else if (k < 0) right = Math.min(right, -1 / k - TURN); }
    for (let i = 0; i < this.seen.length; i++) {
      if (i === self) continue; const b = this.seen[i], ds = this.gap(b, s) * Math.max(.4, 1 + bend * (o + b.o) / 2), dv = Math.max(0, v - b.v), beside = Math.abs(ds) < LEN * 1.5 && Math.abs(b.o - o) > 1.2; if (ds > 0 && ds < CLOSE && b.v > -1 && b.still <= 2) M.chase = CHASE;
      if (!beside && (ds < 0 || (ds > 14 + dv * 1.1 + dv * dv / 9 && !(b.v < -1 && M.side[i])))) { M.side[i] = 0; if (ds < 0 && ds > -25 && b.v > v + .3) chased = true; continue; }
      b.ds = ds; b.when = beside ? -1 : b.v < -1 ? -2 : ds / Math.max(.1, dv); let k = n++; while (k > 0 && this.seen[order[k - 1]].when > b.when) { order[k] = order[k - 1]; k--; } order[k] = i;
    }
    /** no faster than this behind another rival; for that it brakes as ever, whoever else is to have room */ const behind = (most: number): void => { if (most < M.cap) { M.cap = most; M.gives = false; } };
    for (let j = 0; j < n; j++) {
      // a side is one that those before left open, and one already taken is kept as long as they would not touch; with none it stays behind
      const i = order[j], b = this.seen[i], ds = b.ds, filed = file !== 0 && (b.o - past) * file > -.5, beside = b.when === -1 && !(filed && Math.abs(ds) > LEN + .4); let side: number = M.side[i];
      // one that stands, crawls or comes the other way is not raced: it is given room, as much as there is
      if (b.v < -1 || b.still > 2 || (b.v < v / 2 && b.v * b.v < .3 * paceAt(c, this.paces, b.s, b.o))) {
        M.gives = true; const T = 2 * BODY + b.w, la = ahead(v, true), come = b.v < -1, most = come ? 9 : AIR, waits = b.v < -3 ? this.meetsIn(s, ds, v, -b.v) : 0;
        let kl = 0, kr = 0; for (let d = 0, end = waits ? waits - 1 : Math.min(120, Math.max(0, ds) + 12); d <= end; d += 6) { const k = sample(c, c.k, s + d); if (k > kl) kl = k; else if (-k > kr) kr = -k; }
        if (waits) { M.cap = Math.min(M.cap, Math.sqrt(10 * Math.max(waits > 12 ? 1.6 : 0, waits - 15))); M.by = Math.min(M.by, Math.max(2.4, waits - 12)); M.stuck = 0; } // before the bend, in its lane by then and with room for them to swing out of it, until they are through
        // the room on that side of it (m): on the road, or over its edge where that leaves none
        const room = (d: number, e: number): number => { const R = e ? TIGHT : TURN, k = d < 0 ? kl : kr, end = Math.min(w + e, k > .01 ? 1 / k - R : 99), own = d < 0 ? -loA : hiA; return (own < w ? own : end) - d * b.o - T; };
        const at = (d: number): number => { let q = room(d, 0), e = 0; if (q < .25) { q = room(d, VERGE); e = 3; } const x = b.o + d * (T + clamp(q, 0, AIR)); return q < .25 && !come ? 1e9 : Math.abs(x - line) + Math.abs(x - o) + 6 * Math.max(0, .8 - q) + e + (d * (b.o + d * T - o) > 2.2 * soon ? 20 : 0); };
        // whoever comes the other way is there in this many seconds: over to its other side only if there is time to be clear of it by then, and some side it must be
        const soon = come ? (ds - LEN) / (v - b.v) - .6 : 99;
        if (beside && Math.abs(o - b.o) > T - .5) side = b.o > o ? -1 : 1;
        else { if (side && room(side, VERGE) < .1) side = 0; if (!side) { const l = at(-1), r = at(1); if (Math.min(l, r) < 1e8) side = l <= r ? -1 : 1; } }
        const kept = come && side !== 0 && M.side[i] === side; M.side[i] = side; const e = side && room(side, 0) < .25 || kept && (side < 0 ? M.lo < -w : M.hi > w) ? VERGE : 0, q = side ? room(side, e) : 0; if (e) out = e; if (come && side && q < 2 * BODY + .6) { file = side; past = b.o; }
        const wide = T + clamp(q, 0, most + (side < 0 ? kr : kl) * la * la / 8);
        if (side < 0) { hi = Math.min(hi, b.o - wide); lo = Math.min(lo, hi); hiA = Math.min(hiA, hi); } else if (side > 0) { lo = Math.max(lo, b.o + wide); hi = Math.max(hi, lo); loA = Math.max(loA, lo); }
        // past it no faster than the air between them allows, and that is what there will be when it gets there; until there is any, no faster than lets it stop with room to swing out
        const mine = this.seen[self], gap = side * (o - b.o) - T, air = side ? Math.min(gap, gap + side * (mine.u - b.u) * clamp((ds - LEN) / Math.max(1, v - b.v), 0, 1)) : -1, pass = air > .15 ? 4 + 30 * (air - .15) : 0;
        if (ds > -LEN) M.cap = Math.min(M.cap, Math.max(side ? come ? 5 : 3 : 0, b.v + Math.sqrt(pass * pass + 10 * Math.max(0, ds - LEN - 3))));
        // one that stands there, or goes along beside the road, asks for no more care than the air between them does; one that moves on the road, or comes, may be elsewhere by then
        if (ds < 14 + 1.5 * (v - b.v)) M.wary = Math.min(M.wary, !come && (Math.abs(b.o) > c.half || b.still > 2 && b.v < 1) ? WARY + (1 - WARY) * clamp(air / AIR - .5, 0, 1) : WARY);
        // in the lane before it gets there; and where the next metre would touch it stops, then feels its way
        if (!come && ds > 0) { if (air < .15) M.by = Math.min(M.by, Math.max(2.4, ds - LEN + 1)); if (this.runsInto(M, b)) M.cap = M.stuck > 1 ? 1 : 0; }
        continue;
      }
      // where two abreast do not fit past somebody who comes they go in single file: whoever is further back drops behind and pulls in as soon as they do not overlap, or it would be left between the two
      if (filed) { if (ds < -LEN - .4) continue; if (ds > 0 && ds < LEN * 1.5) behind(Math.max(0, b.v - 2.5)); }
      const L = b.o - WIDE >= Math.max(lo, left) - (side < 0 ? .3 : .05), R = b.o + WIDE <= Math.min(hi, right) + (side > 0 ? .3 : .05);
      if (beside) { side = b.o > o ? -1 : 1; if (ds > 0) front = Math.min(front, b.v); }
      else { if ((side < 0 && !L) || (side > 0 && !R)) side = 0; if (!side && (L || R)) { const l = b.o - WIDE, q = b.o + WIDE; side = L && (!R || Math.abs(l - line) + Math.abs(l - o) <= Math.abs(q - line) + Math.abs(q - o)) ? -1 : 1; } }
      M.side[i] = side;
      // level with each other, each keeps to its own half of the road between them, so neither has to guess what the other will do
      const from = beside ? (o + b.o) / 2 : b.o, by = beside ? WIDE / 2 : WIDE; if (side < 0) hi = Math.min(hi, from - by); else if (side > 0) lo = Math.max(lo, from + by); if (beside && ds > -LEN / 2 && ds < LEN) { if (side < 0) hiA = Math.min(hiA, from - by); else if (side > 0) loA = Math.max(loA, from + by); }
      // behind it and not yet clear to the side: no faster than lets it stop closing in time; round one that has stopped it creeps
      if (ds > 0 && (!side || Math.abs(b.o - o) < WIDE - .35)) { const room = Math.max(0, ds - LEN - 1.2); behind(room > 0 ? Math.sqrt(b.v * b.v + 2 * 5 * room) : Math.max(side && b.v < 4 ? 3 : 0, b.v - 1)); }
    }
    // cover the inside of the next bend: one move, on the straight, and only while nobody is alongside
    if (K.guard) { if (!chased || Math.abs(bend) > .008) M.cover = NaN; else if (Number.isNaN(M.cover)) { for (let d = 40; d <= 160; d += 20) { const k = c.k[wrap(c, Math.round((s + d) / c.ds))]; if (Math.abs(k) > .01) { M.cover = -Math.sign(k) * Math.min(w, 2); break; } } } if (!Number.isNaN(M.cover) && M.cover >= lo && M.cover <= hi) { if (M.cover < 0) hi = Math.min(hi, M.cover); else lo = Math.max(lo, M.cover); } }
    // no way through, or side by side towards a hairpin: give way, and behind whoever is ahead beside it, or they lean on each other all the way round
    const none = lo > hi; if (none) lo = hi = (lo + hi) / 2; if (none || (front < Infinity && tight > 1 / HAIRPIN)) M.cap = Math.min(M.cap, v * .97, Math.max(3, front - 2.5));
    M.lo = clamp(lo, -w - out, w + out); M.hi = clamp(hi, -w - out, w + out);
  }
}

/** What a car that has run into another keeps of its speed: most of what it had over it is gone, and nothing below that, for however many steps they touch. */
const slowed = (v: number, other: number, close: number): number => Math.max(0, Math.min(v, Math.max(other, v - close * .7)));
/** Rivals that touch: each is two discs of .98 m, 1.25 m before and behind its middle, as it is for the walls. They are moved apart, and the one that ran into the other, which has that other before its nose, is slowed; of two that meet at an angle only the one further back, or each would slow the other to a stop. Side by side at 2 m they do not touch. */
export function bump(list: readonly AI[]): number {
  let hit = 0;
  for (let i = 0; i < list.length; i++) { const a = list[i]; if (a.parked) continue;
    for (let j = i + 1; j < list.length; j++) { const b = list[j]; if (b.parked || Math.abs(a.x - b.x) > 5 || Math.abs(a.z - b.z) > 5) continue;
      const as = Math.sin(a.h), ac = Math.cos(a.h), bs = Math.sin(b.h), bc = Math.cos(b.h);
      for (let p = 1.25; p > -2; p -= 2.5) for (let q = 1.25; q > -2; q -= 2.5) { const dx = a.x + as * p - b.x - bs * q, dz = a.z + ac * p - b.z - bc * q, d = Math.hypot(dx, dz); if (d >= 1.96 || d < 1e-4) continue;
        const nx = dx / d, nz = dz / d, half = (1.96 - d) / 2; a.x += nx * half; a.z += nz * half; b.x -= nx * half; b.z -= nz * half;
        const close = -((as * a.v - bs * b.v) * nx + (ac * a.v - bc * b.v) * nz), on = as * bs + ac * bc; if (!(close > 0)) continue; hit = Math.max(hit, close);
        const fa = (b.x - a.x) * as + (b.z - a.z) * ac, fb = (a.x - b.x) * bs + (a.z - b.z) * bc, first = fa > fb - .5; if (fa > 0 && (first || on < 0)) a.v = slowed(a.v, b.v * on, close); if (fb > 0 && (!first || on < 0)) b.v = slowed(b.v, a.v * on, close); } } }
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
