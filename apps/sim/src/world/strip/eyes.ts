/* The eyes of an outrun's rival (pure, metres). The road is agreed, not empty: the player is on it, and the city's traffic. Ten times a second
   the rival looks who is where, tries in its head for the next seconds what comes of keeping to the middle and of each way past whoever is
   there, and takes what gets it furthest without touching anybody. With no way past it stays behind, no faster than it can stop. All of
   this only ever holds it back (A.lane, A.cap): with nobody in its way it drives its own pace down the middle, as if it had no eyes. */
import { boxGap, type Hull } from '../contact';
import { clamp, type Vehicle } from '../physics';
import { aimFor, BACK_V, type AI } from './ai';
import { routePoint, routeProgress, type Route } from './routes';

/** s between two looks; how far it looks ahead and behind, m; how many seconds it tries out in its head, in steps of DT s, and how many below SLOW m/s; for how long it remembers where on the road the player was: this long at least, and up to twice as long; how far on it reckons with the player's moving over (s: by then it has moved over itself) */
const LOOK = .1, AHEAD = 300, BEHIND = 40, HEAD = 5, LONG = 8, SLOW = 8, DT = .2, MIND = 2.5, SOON = .8;
/** One that weaves holds it up for so many seconds. Over these it comes to want no more air beside the part of the road they use than beside anybody; from then on it goes to the edge of the road on one side, two of its wheels beside it if need be, stays there, reckons that they leave it that much, and goes by as soon as they do. */
const PATIENT = 4;
/** the air it likes beside somebody, and the least it chooses to pass with, m; how far from the middle of the road its own may be: with its wheels on the tarmac, or, where there is no other way, with two of them beside it; how fast it moves over, m/s */
const AIR = 1.1, LEAST = .5, EDGE = 4.9, VERGE = 6.4, OVER = 3.5;
/** how hard somebody ahead may brake (m/s²), how late it answers that (s), and the room it leaves behind them (m) */
const HARD = 11, LATE = .2, ROOM = 2;
/** and behind one that stands: enough to swing out from there, by this much (m); s it has in hand before it begins on their side of the road who come the other way */
const swing = (by: number): number => 4 + 2.2 * by, SPARE = 1;
/** how far left of the middle its body reaches, m; further than FOR it does not wait: there they pass who come the other way */
const left = (A: AI, q: number, e: number): number => A.hull.hw * Math.cos(e) + A.hull.hl * Math.abs(Math.sin(e)) - q, FOR = 1.6;
/** a car turns in by so much a metre at most (its wheels at their stop), radians; and so far while it backs off (as ai.ts has it): straight, or its nose to the right, or to the left */
const TURN = .18, NOSE = .6, TURNS = [0, 1, -1];
/** a lane change: this fast (m/s), and at walking pace as fast as the wheels are turned */
const over = (v: number): number => OVER + Math.max(0, 5 - v);

/** s until it is over: `by` m to its lane, the lane itself (which it follows) `lane` m from where that is to be, and there `spare` m more air than the least */
const late = (v: number, by: number, lane: number, spare: number): number => .3 + Math.abs(lane) / OVER / 2 + aimFor(v) / Math.max(1, v) * Math.log(Math.max(1, Math.abs(by) / Math.max(.2, spare + .2)));

/** What the rival has in mind. `to`: the lane it is making for, m right of the middle; `reach`: how far over whoever is beside it lets it; `turn`: which way it turns its nose while it backs off (1 to the right, -1 to the left); `still`: s it has stood where it stands, `stood`: and since it last got on; `had`: how fast it was before it was given the player's speed to begin with, m/s, until its first look; `held`: s the player ahead has held it up, `side`: on which side it means to get by them then (1 right, -1 left, 0 none yet); `lo` to `hi`: the part of the road the player has lately used (one that weaves uses more than a car's width of it), and `lo1` to `hi1` that before */
export type Eyes = { wait: number; to: number; reach: number; turn: number; still: number; stood: number; had: number; held: number; side: number; age: number; lo: number; hi: number; lo1: number; hi1: number };
export const eyes = (had = Infinity): Eyes => ({ wait: 0, to: 0, reach: NaN, turn: 0, still: 0, stood: 0, had, held: 0, side: 0, age: 0, lo: NaN, hi: NaN, lo1: NaN, hi1: NaN });
/** somebody on the road: how far ahead and how far right of the middle, m; how fast along and to the right, m/s; half of what they take of it along and across; the part of it they may use, and how much more than LEAST to keep off that; how far they have got in the rival's head; whether they go the other way */
type Seen = { faces: boolean; d: number; o: number; u: number; w: number; l: number; b: number; lo: number; hi: number; more: number; at: number };
const seen: Seen[] = [], now = { cap: 0, reach: 0 }; let n = 0, plan = 0, tight = false;
/** how far the part of the road it uses is from the middle (one that weaves over it, or is on its way across: not at all) */
const aside = (B: Seen): number => (B.lo < 0 && B.hi > 0 ? 0 : Math.min(Math.abs(B.lo), Math.abs(B.hi), Math.abs(B.o)));

/** `moves`: it is changing lanes, by so much to its own right (what the indicator of one of the traffic says) */
function see(A: AI, route: Route, x: number, z: number, h: number, vx: number, vz: number, H: Hull, moves = 0): Seen | null {
  if (Math.abs(x - A.x) > AHEAD || Math.abs(z - A.z) > AHEAD) return null;
  const q = routeProgress(route, x, z, A.s + (AHEAD - BEHIND) / 2, (AHEAD + BEHIND) / 2); if (q.d > 9) return null; // beside the road
  const p = routePoint(route, q.s), sin = Math.sin(h), cos = Math.cos(h), my = sin * p.tx + cos * p.tz, on = Math.abs(my), over = Math.abs(cos * p.tx - sin * p.tz), o = (z - p.z) * p.tx - (x - p.x) * p.tz, to = o + moves * Math.sign(my);
  const B = seen[n] ??= { faces: false, d: 0, o: 0, u: 0, w: 0, l: 0, b: 0, lo: 0, hi: 0, more: 0, at: 0 }; n++;
  B.d = q.s - A.s; B.o = o; B.faces = my < 0; B.lo = Math.min(o, to); B.hi = Math.max(o, to); B.more = Math.min(.5, Math.abs(moves)); // (turned, it takes more of the road)
  B.u = vx * p.tx + vz * p.tz; B.w = vz * p.tx - vx * p.tz; B.l = H.hl * on + H.hw * over; B.b = H.hl * over + H.hw * on; return B;
}
/** the speed from which brakes of `a` m/s² still stop it behind somebody `gap` m ahead who does u m/s, however hard those brake */
const keep = (gap: number, u: number, a: number): number => gap <= 0 ? Math.max(0, u - 2) : Math.sqrt(a * a * LATE * LATE + 2 * a * gap + Math.max(0, u) ** 2 * a / HARD) - a * LATE;

/** Where it stands once it has backed off by `back` m, its nose turned to one side meanwhile (`turn`: 1 to the right, -1 to the left): how far on, how far right, how far turned. And whether somebody comes up from behind to there meanwhile, or before it is out of their way again: them it lets by first. */
const then = { s: 0, q: 0, e: 0 };
function backed(A: AI, o: number, e: number, back: number, turn: number): boolean {
  const nose = e + clamp(turn * NOSE - e, -TURN * back, TURN * back), mid = (e + nose) / 2, on = back - Math.abs(nose - e) / TURN, s = then.s = -Math.cos(mid) * (back - on) - Math.cos(nose) * on, q = then.q = o - Math.sin(mid) * (back - on) - Math.sin(nose) * on; then.e = nose;
  for (let i = 0; i < n; i++) { const B = seen[i]; if (B.d < 0 && B.u > 1 && B.d + B.u * (back / BACK_V + 2) > s - A.hull.hl - B.l && Math.abs(B.o - q) < A.hull.hw * Math.cos(nose) + A.hull.hl * Math.abs(Math.sin(nose)) + B.b + .3) return true; }
  return false;
}
/** What comes of making for lane `to` from lane `o` until the middle is free again, the car turned by `e` to the right of the road: how far it gets in the next seconds (m; far below 0 if it touches somebody). And into `now`: how fast it may drive this moment, and how far over it may go.
 *  `back`: once it has backed off by so many metres (`backed`).
 *  A way past that ends in a stand is none, be it nose in behind one that stands, or nose to nose with somebody who has begun on the same gap from the other side: whoever waits there has no room to swing out, and is in their way. The place to wait is the middle, short of all that. Unless it is `tight`: then it noses in all the same. */
function attempt(A: AI, o: number, e: number, to: number, back: number, turn: number): number {
  const a = A.brk * .9, end = A.v < SLOW ? LONG : HEAD, first = back / BACK_V; let s = 0, v = Math.max(0, A.v), lane = A.lane, q = o;
  if (back) { if (backed(A, o, e, back, turn) || Math.abs(then.q) > EDGE) return -1e3; s = then.s; lane = q = then.q; e = then.e; v = 0; }
  for (let i = 0; i < n; i++) { const B = seen[i]; B.at = B.d > 0 ? Math.max(B.u * (first + (B.u < -1 && to && Math.abs(to - plan) > .6 ? SPARE : 0)), Math.min(0, 5 + A.hull.hl + B.l + s - B.d)) : Math.max(0, B.u) * first; } // (whoever comes the other way, or up from behind, does so meanwhile)
  for (let t = first; t < end; t += DT) {
    let cap = Infinity, aim = 0;
    if (to) for (let i = 0; i < n && !aim; i++) { const B = seen[i], d = B.d + B.at - s; if (d < 25 + 3 * Math.max(0, v - B.u) && d + B.l > (B.u < 1 ? -.3 : -A.hull.hl - 3) && aside(B) < A.hull.hw + B.b + LEAST) aim = to; } // in the middle's way still
    let reach = aim, short = Infinity;
    for (let i = 0; i < n; i++) {
      const B = seen[i], d = B.d + B.at - s, gap = Math.abs(d) - A.hull.hl - B.l, W = A.hull.hw + B.b, m = B.o + B.w * Math.min(t, 1), far = gap >= 0 && d > 0, lo = Math.min(B.lo, m), hi = Math.max(B.hi, m), least = LEAST + B.more;
      // on which side of it I am and mean to be, with how much air (below 0: it is in the way)
      const me = q > (lo + hi) / 2 ? 1 : -1, air = (me > 0 ? q - hi : lo - q) - W, there = (me > 0 ? aim - hi : lo - aim) - W, other = far ? (me > 0 ? lo - aim : aim - hi) - W : -1, clear = Math.max(there, other) > least - .01;
      const L = A.hull.hl, flank = q + Math.sin(e) * (e * (m - q) > 0 ? Math.min(L, d + B.l) : Math.max(-L, d - B.l)); if (gap < 0 && t > first && Math.abs(flank - m) < W + .1) return -1e3 + t * 50; // (where the part of my side is that is beside it)
      if (air > 0 || (d > 0 ? B.u > -1 || gap > 6 : B.u < v || gap > 3)) B.at += B.u * DT; else if (d < 0) B.at += v * DT; // (whoever comes the other way, or up from behind, does not drive into it either)
      if (far) {
        // in the way from here to there: with less than its share of air on my side of it, or on the other side. (At walking pace a hand's breadth is enough to go by; for one that comes the other way I go no faster than I can be over in time, or stop.)
        if (there < least - .01 || air < Math.min(LEAST, .15 + v * .04) - .01) {
          if (B.u < -1) { const stop = Math.sqrt(2 * a * Math.max(0, gap + B.u - B.u * B.u / 8 - 5)); short = Math.min(short, stop); cap = Math.min(cap, Math.max(stop, clear ? gap / late(v, q - aim, lane - aim, Math.max(there, other) - least) + B.u : 0)); }
          else cap = Math.min(cap, keep(gap - (!clear ? B.u < 2 ? swing(W + least) : ROOM : .4 + Math.min(.8, v * .3)), B.u, a));
        }
      }
      // beside me, or close behind to one side, and it is there that I want to go: not yet (but one that stands is no more in my way once my middle is past it: turning in takes my tail away from it); nor in behind one I am still too fast for, or over to its other side there
      if (far ? there < least - .01 && B.u > -1 && air > 0 && v > keep(gap, B.u, a) : !clear && !(B.u < 1 && d + B.l < -.3) && (gap < 0 || (air > 0 && gap < 3 + Math.max(0, v * .2 + 1.5 * (B.u - v))))) {
        const by = W + LEAST + Math.min(.6, v * .02) + Math.max(0, LEAST - air); reach = me > 0 ? Math.max(reach, Math.min(EDGE, hi + by)) : Math.min(reach, Math.max(-EDGE, lo - by)); if (d > 0 && !far) cap = Math.min(cap, Math.max(0, B.u - 3));
      }
      if (clear && d > -A.hull.hl - B.l && Math.abs(m) < W + LEAST) { const most = 4 + 30 * Math.max(0, Math.max(there, other) - .15); cap = Math.min(cap, Math.max(0, B.u) + Math.sqrt(most * most + 10 * Math.max(0, gap))); } // past it no faster than the air between them allows
    }
    if (Math.abs(reach - aim) > .3) cap = Math.min(cap, short); // held out there by somebody beside it: no telling when it will be over, so it can stop for whoever comes
    if (t === first) { now.cap = cap; now.reach = reach; }
    const move = over(v) * DT; lane += clamp(reach - lane, -move, move);
    const vT = Math.min(A.vmax, A.pace ? A.pace.at(A.s + s + v * DT) : A.vmax, cap); v = v < vT ? Math.min(vT, v + A.acc * DT) : Math.max(vT, v - A.brk * DT); const d = v * DT; s += Math.cos(e) * d; q += Math.sin(e) * d; e += clamp(Math.atan2(lane - q, aimFor(v)) - e, -TURN * d, TURN * d);
  }
  return v > .5 ? s : !to ? s * .3 - 5 * Math.max(0, left(A, q, e) - FOR) : tight ? s : -100;
}

/** One step: over to the lane it is making for, and now and then a look round. `V`: the player's car; `cars`: everybody else's. */
export function look(E: Eyes, A: AI, route: Route, V: Vehicle | null, cars: readonly AI[], dt: number): void {
  const move = over(A.v) * dt, still = Math.abs(A.v) < .6; A.lane += Number.isNaN(E.reach) ? 0 : clamp(E.reach - A.lane, -move, move); E.still = still ? E.still + dt : 0; E.stood = still ? E.stood + dt : A.v > 5 ? 0 : E.stood;
  if ((E.wait -= dt) > 0) return; E.wait += LOOK;
  const p = routePoint(route, A.s), o = (A.z - p.z) * p.tx - (A.x - p.x) * p.tz, e = Math.cos(A.h) * p.tx - Math.sin(A.h) * p.tz;
  if (A.round > 0) { A.lane = o; E.reach = NaN; A.cap = Infinity; return; } // it is at close quarters with somebody (ai.ts): that first
  n = 0; const me = V && see(A, route, V.x, V.z, V.h, V.vx, V.vz, V.P.hull); for (const B of cars) if (B !== A && !B.parked) { const T = B.trip; see(A, route, B.x, B.z, B.h, Math.sin(B.h) * B.v, Math.cos(B.h) * B.v, B.hull, T && T.at < Infinity ? T.side - T.lat : 0); }
  if (A.jam < 0) { // it backs off: that first, unless somebody stands behind it by now, or comes up, or whoever was in its way is gone
    A.lane = o; E.reach = NaN; A.cap = Infinity; if (!clear(A, V, cars, .6) || backed(A, o, e, -A.jam * BACK_V, E.turn) || attempt(A, o, e, 0, 0, 0) > 15) A.jam = 0; else { A.lane = o + 3 * E.turn; return; }
  }
  if (Number.isNaN(E.reach)) A.lane = E.reach = o; E.turn = 0;
  if (me) {
    if (Number.isNaN(E.lo) || (E.age += LOOK) > (E.side ? 3 * MIND : MIND)) { E.lo1 = Number.isNaN(E.lo) ? me.o : E.lo; E.hi1 = Number.isNaN(E.hi) ? me.o : E.hi; E.lo = E.hi = me.o; E.age = 0; }
    E.lo = Math.min(E.lo, me.o); E.hi = Math.max(E.hi, me.o); me.lo = Math.min(E.lo, E.lo1); me.hi = Math.max(E.hi, E.hi1); const wide = me.hi - me.lo;
    if (me.d < -A.hull.hl - me.l - 1.5 || me.u < 1 || wide < 1.5) E.held = E.side = 0; else if (A.pace && (A.cap ?? Infinity) < A.pace.at(A.s) - .5 && me.d < 20 + 2 * A.v && (E.held += LOOK) > PATIENT && !E.side) E.side = o > me.o ? 1 : -1;
    const on = me.o + me.w * SOON, room = E.side ? VERGE - A.hull.hw - me.b - LEAST : 99; me.more = wide / 2 * Math.max(0, 1 - E.held / PATIENT); me.lo = clamp(Math.min(me.lo, on), -room, room); me.hi = clamp(Math.max(me.hi, on), -room, room); // and where it is about to be
  } else { E.lo = E.hi = NaN; E.held = E.side = 0; }
  tight = E.stood > 4; for (let i = 0; i < n && tight; i++) { const B = seen[i]; if (B !== me && B.faces && B.d > 0 && B.d < 60) tight = B.u > -1 && E.stood > 12; } // (whoever comes the other way, or stands there waiting for the same gap: they first)
  plan = E.to; const edge = E.stood > 2.5 || E.side || Math.abs(E.to) > EDGE ? VERGE : EDGE; let best = 0, most = -Infinity, cap = Infinity, reach = 0;
  const weigh = (to: number, more: number, back: number, turn: number): void => { if (Math.abs(to) > edge) return; const far = attempt(A, o, e, to, back, turn) + more - .2 * Math.abs(to) - (Math.abs(to) > EDGE ? 4 : 0) + (Math.abs(to - E.to) < .6 ? 2 : 0) + (E.side && Math.abs(to) > 1 ? 9 * Math.sign(to) * E.side : 0); if (far > most) { most = far; best = to; cap = now.cap; reach = now.reach; } };
  const others = (back = 0, turn = 0): void => { weigh(o, 0, back, turn); for (let i = 0; i < n; i++) { const B = seen[i], W = A.hull.hw + B.b; if (B.d < -A.hull.hl - B.l || aside(B) > W + AIR) continue; for (const by of [B.lo - W - LEAST - B.more, B.hi + W + LEAST + B.more]) { weigh(by, LEAST, back, turn); const wide = clamp(by + Math.sign(by - B.o) * (AIR - LEAST), -edge, edge); if (Math.abs(wide) > Math.abs(by) + .1) weigh(wide, LEAST + Math.abs(wide - by), back, turn); } } };
  weigh(0, 0, 0, 0); if (cap < Infinity || reach !== 0 || most < 0) others();
  E.reach = reach;
  // on the inside of a bend its own speed would carry it further along the road than the middle's: it is never to gain by going round somebody
  const q = routePoint(route, A.s + 6), bend = Math.atan2(q.tx * p.tz - q.tz * p.tx, q.tx * p.tx + q.tz * p.tz) / 6, off = o - clamp(o, -LEAST, LEAST); if (off * bend < 0 && A.pace) cap = Math.min(cap, A.pace.at(A.s) * (1 + off * bend));
  A.cap = cap; if (A.v > E.had) A.v = Math.max(E.had, Math.min(A.v, cap)); E.had = Infinity; // (nobody is given a speed that he cannot stop from, or get by with: close behind a slower car it begins at its own)
  // no way on from here, because it is too close to swing out, or it stands where the others want to come through: whether there is one from further back, one thought at a look; and in the end to and fro, as out of a parking space
  if (E.still > .5 && most < 5 && (left(A, o, e) > FOR + .2 || seen.some((B, i) => i < n && B.d > 0 && Math.abs(B.u) < 1 && aside(B) < A.hull.hw + B.b + LEAST && B.d - A.hull.hl - B.l < swing(A.hull.hw + B.b + LEAST) - 3))) {
    let free = 0; while (free < 12 && clear(A, V, cars, free + 1)) free++;
    const was = most, to = best, k = Math.round(E.still / LOOK) % 9, back = 4 + 4 * (k % 3), turn = TURNS[k / 3 | 0], go = (m: number, turn: number): void => { A.jam = -m / BACK_V; E.turn = turn; };
    if (back <= free) { most = -Infinity; weigh(0, 0, back, turn); others(back, turn); if (most > was + 3) go(back, turn); else best = to; }
    if (A.jam === 0 && tight && E.still > 1.5 && free) go(Math.min(4, free), Math.sign(to - o) || 1);
  }
  E.to = best;
}
/** Whether somebody is in its way this moment: it is on its way round them, or close behind them. */
export const busy = (E: Eyes, A: AI): boolean => E.to !== 0 || E.reach !== 0 || A.cap! < A.v + 2;
/** Whether it can stand `back` metres further back, by the bodies themselves. */
const clear = (A: AI, V: Vehicle | null, cars: readonly AI[], back: number): boolean => {
  const me = { x: A.x - Math.sin(A.h) * back, z: A.z - Math.cos(A.h) * back, h: A.h, hull: A.hull }, met = (B: { x: number; z: number; h: number }, hull: Hull): boolean => Math.abs(B.x - me.x) < 8 && Math.abs(B.z - me.z) < 8 && boxGap(me, { x: B.x, z: B.z, h: B.h, hull }) < .5;
  return !(V && met(V, V.P.hull)) && !cars.some(B => B !== A && !B.parked && met(B, B.hull));
};
