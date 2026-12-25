/* The hub's traffic (pure, metres; what is random in it comes from rnd(), so a seeded world has the same traffic): 14 cars and 3 named rivals, each on its way from one circuit's portal, out of
   the gate, round the loop and to another's. A car follows its trip's line and leaves it only to go round something: it
   keeps its distance from what is ahead, gives way where lines cross (the loop first, then who turns, then the apron; the
   player before all), goes round a car left standing in its way, and the last resort for one still stuck is to start
   afresh somewhere else, out of the player's sight. */
import { boxFree, boxGap, hashWalls, HULL_BOX, type Hull } from '../contact';
import { clamp } from '../physics';
import { rnd } from '../random';
import { HUB, type Pt } from './district';
import { buildRoute, nearestRoadPoint, roadRoute, routePoint, tidy, type Route } from './routes';
import { across, clearRun, FENCES, GATE, onApron, segDist, SOLIDS, type Solid } from './nav';
import { parkAI, shove, wallsHold, type AI } from './ai';

/** what the traffic makes way for besides itself: the player's car, a rival who is racing them, or did a moment ago; `hull`: how big it is (none: the usual size); `held`: how long something has held up that rival, s */
export type Mover = { x: number; z: number; h: number; vx: number; vz: number; hull?: Hull; held?: number };
const mover = (A: AI): Mover => ({ hull: A.hull, x: A.x, z: A.z, h: A.h, vx: Math.sin(A.h) * A.v, vz: Math.cos(A.h) * A.v });
/** a trip's way: `dirs`, which way it runs at each of its points */
export type Line = Route & { dirs: Pt[] };
export type Trip = {
  /** the portals it goes between */
  from: string; to: string;
  line: Line;
  /** the speed the line allows at each of its points (STEP metres apart) */
  lim: number[];
  /** metres along the line: where it gives way to the loop, is on the loop, leaves it, is back through the gate */
  give: number; join: number; leave: number; gate: number;
  /** metres right of the line now; and where it has to be from `at` to `till` (round something left standing), swinging out `k` metres a metre; where it waits for that */
  lat: number; side: number; at: number; till: number; k: number; hold: number;
  /** it has the right of way along its line as far as here (through the junction, round something): see `claim` */
  claim: number;
  /** the angle between car and line, the speed it may do, seconds it has stood, and until it looks for a way round again */
  slip: number; vT: number; wait: number; plan: number;
  /** the car of the traffic nearest ahead in its way; seconds left of slipping past the others (a knot nothing else undid) */
  by: AI | null; loose: number;
  /** where it was left last frame (anywhere else: something pushed it); rammed off the road, where no line holds it; how often it has looked for a way back to it in vain */
  x: number; z: number; off: boolean; tries: number;
};

/** the loop's lanes; the points of a line; a car's two hull circles, and the room they need; the apron's speed */
const LANE = 3.2, STEP = 2, HULL = 1.2, NEAR = 2.4, APRON_V = 9;
/** a car decides ten times a second, looking SEE steps of DT seconds ahead, along a point every GRID metres of its way */
const THINK = .1, SEE = 12, DT = .4, GRID = 1.5, LOOSE = 40;
/** where the hull circles lie along a car: of the traffic's own two, near the ends of the usual size; of the player's as near its own ends, with one between them if they would leave a gap */
const OWN: readonly number[] = [HULL, -HULL], ends = (H?: Hull): readonly number[] => { if (!H) return OWN; const e = H.hl - HULL_BOX.hl + HULL; return e > 1.4 ? [e, 0, -e] : [e, -e]; };
/** and how much wider than usual it is, to either side */
const wider = (H?: Hull): number => (H ? Math.max(0, H.hw - HULL_BOX.hw) : 0);
/** At one of these places the bodies themselves are closer than `air` m: their corners stick out of the circles by a hand's breadth or two, which counts beside a car that is left standing. */
const brush = (at: P[], hull: Hull, M: Mover, air: number): boolean => { const B = { x: M.x, z: M.z, h: M.h, hull: M.hull ?? HULL_BOX }; return at.some(p => boxGap({ ...p, hull }, B) < air); };
/** a place on a way round something; `nose`: where the car points while it swings over there, however short that is; `set`: how it stands where, just before, the swing ended or began to turn back */
type Step = P & { nose?: number; set?: P };
/** A car's poses on one step of a way, from `w` to `p`: turned the way it goes there, and as much less at the one and more at the other as its line bends meanwhile (in a bend it has not turned so far yet at the one, and further at the other); and swung over. */
const poses = (w: Step, p: Step): P[] => { const h = Math.atan2(p.x - w.x, p.z - w.z), turn = Math.sin(p.h - w.h) / 2, mid = { x: (w.x + p.x) / 2, z: (w.z + p.z) / 2, h }; return [{ ...w, h: h - turn }, mid, { ...p, h: h + turn }, ...(p.nose === undefined ? [] : [{ ...mid, h: p.nose }]), ...(p.set ? [p.set] : [])]; };
/** back from an outrun: how hard a rival slows down for its own speed (m/s²), how gently it moves over into its lane (m a metre), and how far on nobody may join that lane meanwhile (m) */
export const EASY = 3; const OVER = .15, JOINS = 60;
/** further than this from its line (m; more than any way round takes it) a car that somebody rams is off the road; and how long it stands there before it takes any way out there is, s */
const OFF = 8, LONG = 5;
/** ways round (metres right of the line), nearest first, and how sharply it swings out: gently, or at a crawl */
const ROUND = [-.7, .7, -1.4, 1.4, 1.65, -2.1, 2.1, -2.8, 2.8, -3.4, 3.4, -4.2, 4.2, -5, 5, -5.8, 5.8, -6.6, 6.6, -7.4, 7.4, -7.9], SWING = [.5, 1];
/** how far past the first touch it swings back, m. Who stands there may do so sooner, where the road bends or ends; and if no way round has swung out 3 m before they would touch it may begin so much later, m: beside a lamp post, or before one that stands aslant, that is often the only way. If there is still none: with two wheels over the edge of the road, so far, m */
const PAST = [8, 14, 22], SOON = [4, ...PAST], LATER = [0, 2, 4], VERGE = .7;
/** the air its body has on a way round, to the one it goes round and to what stands on the apron, m */
const AIR = .3;
const WANDER = HUB.roads.find(r => r.id === HUB.wander)!, LOOP_Z = nearestRoadPoint(GATE.x, GATE.z + 30, [WANDER]).z, PORTALS = Object.keys(HUB.portals);
/** aisles over the apron: in on the right of the spawn, out on its left (clear of it, the rental bay and the portals' rings) */
const IN: Pt[] = [GATE.in, [GATE.in[0], GATE.z - 12], [27, 92], [27, -8]], OUT: Pt[] = [[-27, -8], [-27, 92], [GATE.out[0], GATE.z - 12], GATE.out];

// ---- the lines
type P = { x: number; z: number; h: number };
/** the line `off` metres to the right of a polyline */
const beside = (p: Pt[], off: number): Pt[] => p.map((q, i) => { const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [q[0] - (b[1] - a[1]) / L * off, q[1] + (b[0] - a[0]) / L * off]; });
const lanes = new Map<number, Pt[]>();
/** The loop's lane for one way round (1: the way its points run), once round from the gate's road. */
function lane(dir: 1 | -1): Pt[] {
  let l = lanes.get(dir); if (l) return l;
  const r = roadRoute(WANDER), s0 = nearestRoadPoint(GATE.x, LOOP_Z, [WANDER]).s, n = Math.round(r.len / STEP);
  l = beside(Array.from({ length: n + 1 }, (_, k): Pt => { const p = routePoint(r, s0 + dir * k * r.len / n); return [p.x, p.z]; }), LANE); lanes.set(dir, l); return l;
}
/** how fast a line's bend lets its point `i` be taken */
function bend(q: Pt[], i: number): number {
  const a = q[Math.max(0, i - 2)], b = q[i], c = q[Math.min(q.length - 1, i + 2)], turn = Math.abs(Math.atan2((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])));
  return Math.sqrt(6.4 * STEP / Math.max(1e-3, turn));
}
/** A line with round corners (`round`: how wide), and how fast each point of it may be taken: slowly on the apron, by its bend, and in time for what follows. */
function lay(pts: Pt[], round = 3): Pick<Trip, 'line' | 'lim'> {
  const r = buildRoute(tidy(pts, false, STEP, round, 2), false), q = r.pts, n = q.length, line: Line = { ...r, dirs: q.map((_, i): Pt => { const a = q[Math.max(0, i - 1)], b = q[Math.min(n - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; }) };
  const lim = q.map((p, i) => Math.min(onApron(p[0], p[1]) ? APRON_V : 99, bend(q, i)));
  lim[n - 1] = 2; for (let i = n - 2; i >= 0; i--) lim[i] = Math.min(lim[i], Math.sqrt(lim[i + 1] ** 2 + 4.4 * STEP));
  return { line, lim };
}
/** From portal `from` out of the gate, `laps` times round the loop, in again and to portal `to`: on the right all the way. */
export function tripLine(from: string, to: string, dir: 1 | -1, laps: number): Pick<Trip, 'line' | 'lim' | 'give' | 'join' | 'leave' | 'gate'> {
  const L = lane(dir), z = L[0][1], cut = Math.round(14 / STEP), leg = (a: Pt, b: Pt) => beside(tidy(across(a, b), false, STEP, 3, 2), 2.4), pts: Pt[] = [...leg(HUB.portals[from], OUT[0]).slice(0, -4), ...OUT, [GATE.x - LANE, GATE.z + 8], [GATE.x - LANE, z]];
  for (let n = 0; n < laps; n++) pts.push(...L.slice(n ? 1 : cut, n === laps - 1 ? -cut : undefined));
  pts.push([GATE.x + LANE, z], [GATE.x + LANE, GATE.z + 8], ...IN, ...leg(IN[IN.length - 1], HUB.portals[to]).slice(4));
  const l = lay(pts), q = l.line.pts, side = (p: Pt) => p[1] > GATE.z + 20 ? Math.abs(p[0] - GATE.x) : 0, last = (f: (p: Pt) => boolean) => { let i = q.length - 1; while (i > 0 && !f(q[i])) i--; return i; };
  const at = [q.findIndex(p => p[1] > LOOP_Z - 11), q.findIndex(p => side(p) > 12), last(p => side(p) > 9), last(p => p[1] > GATE.z)].map(i => l.line.cum[i]);
  return { ...l, give: at[0], join: at[1], leave: at[2], gate: at[3] };
}
/** the last point of a line before `s` */
const before = (l: Line, s: number): number => { let lo = 0, hi = l.cum.length - 1; while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (l.cum[mid] <= s) lo = mid; else hi = mid; } return lo; };
const limitAt = (T: Trip, s: number): number => T.lim[before(T.line, s)];
/** a line at `s`, and which way it runs there; the place `off` metres to the right of that */
type Run = P & { tx: number; tz: number };
function run(l: Line, s: number): Run {
  s = clamp(s, 0, l.len); const i = before(l, s), t = (s - l.cum[i]) / (l.cum[i + 1] - l.cum[i] || 1), mix = (a: Pt, b: Pt, k: 0 | 1) => a[k] + (b[k] - a[k]) * t, tx = mix(l.dirs[i], l.dirs[i + 1], 0), tz = mix(l.dirs[i], l.dirs[i + 1], 1);
  return { x: mix(l.pts[i], l.pts[i + 1], 0), z: mix(l.pts[i], l.pts[i + 1], 1), h: Math.atan2(tx, tz), tx, tz };
}
/** how long a metre of a line is for a car `lat` m right of it: more on the outside of a bend, less on its inside */
const wide = (l: Line, s: number, lat: number): number => { const w = lat ? run(l, s + 1).h - run(l, s - 1).h : 0; return Math.max(.1, 1 + lat * Math.atan2(Math.sin(w), Math.cos(w)) / 2); };
const right = (q: Run, off: number): P => ({ x: q.x - q.tz * off, z: q.z + q.tx * off, h: q.h }), spot = (l: Line, s: number, off = 0): P => right(run(l, s), off);
/** who goes first where lines cross: on the loop 3, leaving it 2, joining it 1, on the apron 0, going round something -1 */
const rank = (A: AI): number => { const T = A.trip!, s = A.s; return T.side && T.k > OVER ? -1 : s < T.give ? 0 : s < T.join ? 1 : s < T.leave ? 3 : s < T.gate ? 2 : 0; };
/** The T where the gate's road meets the loop. Whoever is in it finishes; the others wait at its edge while their ways cross. */
const inBox = ({ x, z }: { x: number; z: number }): boolean => Math.abs(x - GATE.x) < 11 && z > GATE.z + 19;
/** A rival can be challenged while it is on the loop (or about to be; not while it finds its way back to it over the grass). */
export const onLoop = ({ s, trip: T }: AI): boolean => !!T && !T.off && s > (T.give < 0 ? T.join : T.give) - 10 && s < T.leave;
/** A car's middle may be `off` metres right of its line at `s`: on the tarmac (or no further off it than somebody has shoved it), or on the apron clear of what stands there. */
function room(T: Trip, s: number, off: number, x: number, z: number, walls: readonly Solid[], edge = 4.9): boolean {
  if (s > T.join + 12 && s < T.leave - 12) return Math.abs(LANE + off) < Math.max(4.9, Math.abs(LANE + T.lat) + .1);
  if (z > GATE.z + 4) { const u = Math.abs(x - GATE.x), w = Math.abs(z - LOOP_Z); return u < edge || w < edge || (u < 9 && w < 9 && Math.hypot(9 - u, 9 - w) > 9 - edge) || (T.give < 0 && s < T.join + 12); } // (the junction has round corners; and back to the road from beside it nothing stands in the way)
  return clear(x, z, walls);
}
/** all that stands on the apron, and its fence; whether a car's middle may be here for these */
const WALLS: readonly Solid[] = [...FENCES, ...SOLIDS], clear = (x: number, z: number, walls: readonly Solid[]): boolean => !walls.some(([ax, az, bx, bz, r]) => segDist(x, z, ax, az, bx, bz) < r + 1.3);
/** the same as boxes, and the air a car's own body has to them, m (9: plenty; below 0: it is in one): at a place, and the least of it on `len` m of a way from `s` on, `lat(s)` m right of its line (once that is not above `floor` nobody asks how little it is) */
const BLOCKS = WALLS.map(([ax, az, bx, bz, r]) => ({ x: (ax + bx) / 2, z: (az + bz) / 2, h: Math.atan2(bx - ax, bz - az), hull: { hl: Math.hypot(bx - ax, bz - az) / 2 + r, hw: r } })), NO_WALLS = hashWalls([]);
const about = (p: P, r: number, of?: number[]): number[] => (of ?? WALLS.map((_, i) => i)).filter(i => { const [ax, az, bx, bz, w] = WALLS[i]; return segDist(p.x, p.z, ax, az, bx, bz) < w + r; }); // which of them stand within `r` m
const airAt = (p: P, hull: Hull, of?: number[]): number => about(p, hull.hl + hull.hw, of).reduce((least, i) => Math.min(least, boxGap({ ...p, hull }, BLOCKS[i])), 9);
function air(l: Line, s: number, len: number, hull: Hull, floor = -Infinity, lat: (s: number) => number = () => 0): number {
  const of = about(run(l, s), len + 12); let least = 9, was = lat(s); if (of.length) for (let d = 0; d <= len && least > floor; d += .5) { const off = lat(s + d), p = spot(l, s + d, off); if (off !== was) p.h -= Math.atan2(off - was, .5 * wide(l, s + d, off)); was = off; least = Math.min(least, airAt(p, hull, of)); } // (turned as `pose` turns it)
  return least;
}

/** Where the player (or a rival who races them) will be every DT seconds, and at `m` - 1 places on the way from one to the next: on along the loop if that is where it drives, else straight on. */
function course(M: Mover, m: number): P[] {
  const r = roadRoute(WANDER), s = nearestRoadPoint(M.x, M.z, [WANDER]).s, p = routePoint(r, s), along = M.vx * p.tx + M.vz * p.tz, lat = (M.z - p.z) * p.tx - (M.x - p.x) * p.tz, on = Math.abs(lat) < 7 && Math.abs(along) > .8 * Math.hypot(M.vx, M.vz);
  return Array.from({ length: SEE * m + 1 }, (_, k): P => { const t = k * DT / m; if (!on) return { x: M.x + M.vx * t, z: M.z + M.vz * t, h: M.h }; const q = routePoint(r, s + along * t); return { x: q.x - q.tz * lat, z: q.z + q.tx * lat, h: along < 0 ? Math.atan2(-q.tx, -q.tz) : Math.atan2(q.tx, q.tz) }; });
}

/** two cars closer than r (between their hull circles; `at`: where b's lie) at these places */
export const touch = (a: P, b: P, r: number, at = OWN): boolean => { if (Math.abs(a.x - b.x) > 7 || Math.abs(a.z - b.z) > 7) return false; for (const i of OWN) for (const j of at) if (Math.hypot(a.x + Math.sin(a.h) * i - b.x - Math.sin(b.h) * j, a.z + Math.cos(a.h) * i - b.z - Math.cos(b.h) * j) < r) return true; return false; };
/** the place `t` steps along these */
const between = (Q: P[], t: number): P => { const i = Math.floor(t), a = Q[i], b = Q[i + 1]; return t === i ? a : { x: a.x + (b.x - a.x) * (t - i), z: a.z + (b.z - a.z) * (t - i), h: b.h }; };
/** the speed that still stops in time behind something doing vl m/s, `gap` metres on */
const safe = (gap: number, vl = 0): number => gap <= 0 ? 0 : Math.max(0, -1.6 + Math.sqrt(2.56 + vl * vl + 6.4 * gap));
/** the places on a line between two others, every .4 m from its beginning: the same ones however near the car has come, so that it does not think now this, now that of a tight place */
const marks = (l: Line, from: number, to: number): P[] => { const out: P[] = []; for (let k = Math.ceil(from / .4); k * .4 < to; k++) out.push(spot(l, k * .4)); return out; };
/** how far right of its line a car at s0 will be at `s`: over to `side` between `at` and `till`, else back on it */
function beam(T: Trip, s0: number, s: number, side = T.side, at = T.at, till = T.till, k = T.k): number {
  const go = (lat: number, to: number, d: number, by = SWING[0]) => lat + clamp(to - lat, -d * by, d * by);
  if (!side) return go(T.lat, 0, s - s0);
  if (s <= at) return T.lat;
  const over = go(T.lat, side, Math.max(0, Math.min(s, till) - Math.max(s0, at)), k); return s <= till ? over : go(over, 0, s - Math.max(s0, till));
}

/** A rival in an outrun has waited at the other side of this long enough: its turn, or those who come the other way would keep it there one after the other. (For a while: then theirs again, in case it cannot get by.) */
const goesFirst = (R: Mover, A: AI, M: Mover): boolean => (R.held ?? 0) % 24 > 6 && Math.cos(R.h - A.h) < 0 && Math.hypot(R.x - M.x, R.z - M.z) < 30 && (R.x - M.x) * Math.sin(A.h) + (R.z - M.z) * Math.cos(A.h) > 0;
/** what is left standing on a car's way: how far on, and whether it is one of the traffic */
type Left = { d: number; M: Mover; B: AI | null };

export class Traffic {
  /** how often a car went round something, had to start afresh, or to slip past others (the tests' and the lab's counters) */
  readonly stats = { rounds: 0, afresh: 0, slips: 0 };
  private think = 0;
  /** the rivals an outrun is driving: how long something has held each up, s */
  private held = new Map<AI, number>();
  /** `onTrip`: a car set off (its rival's sign names where to) */
  constructor(private readonly ais: AI[], private readonly onTrip?: (A: AI) => void) {}
  private get mine(): AI[] { return this.ais.filter(A => A.kind !== 'racer'); }
  private any<T>(a: readonly T[]): T { return a[Math.floor(rnd() * a.length)]; }

  /** Everyone somewhere along a new trip, clear of `V` (the hub opens, or its player is back from a circuit). */
  scatter(V: { x: number; z: number } | null = null): void {
    const cars = this.mine; for (const A of cars) this.off(A, 0);
    for (const A of cars) {
      A.hold = false;
      for (let k = 0; k < 40; k++) {
        this.setOff(A, this.any(PORTALS)); this.put(A, 10 + rnd() * (A.trip!.line.len - 40));
        if (Math.hypot(A.x - GATE.x, A.z - LOOP_Z) > 35 && (!V || Math.hypot(V.x - A.x, V.z - A.z) > 40) && !cars.some(B => B !== A && !B.parked && Math.hypot(B.x - A.x, B.z - A.z) < 16)) break;
      }
      A.v = Math.min(A.vmax, limitAt(A.trip!, A.s));
    }
  }
  /** On round the loop from where it is, the way it is going, then to a portal like the others (an outrun is done with it; it cannot get in at the gate). No jump. */
  onward(A: AI): void {
    const r = roadRoute(WANDER), p = routePoint(r, nearestRoadPoint(A.x, A.z, [WANDER]).s), { x, z, h, v } = A;
    this.setOff(A, this.any(PORTALS), Math.sin(A.h) * p.tx + Math.cos(A.h) * p.tz >= 0 ? 1 : -1, 2);
    const T = A.trip!; let s = T.join, bd = Infinity; for (let i = 0; i < T.line.pts.length; i++) { const c = T.line.cum[i], d = Math.hypot(T.line.pts[i][0] - x, T.line.pts[i][1] - z) + (2 * c > T.join + T.leave ? STEP : 0); if (c > T.join && c < T.leave && d < bd) { bd = d; s = c; } } // (the first of its two times past here: on the second it would stand before the same way in again)
    this.stay(A, s, { x, z, h }); A.v = T.vT = v;
    T.off = Math.abs(T.lat) > OFF; if (Math.abs(T.lat) > .5) Object.assign(T, { side: T.lat, at: Infinity, till: Infinity, k: OVER }); // between the lanes, perhaps still at an outrun's pace: it stays there for now (`rejoin`)
  }
  /** It cannot get out onto the loop the way it means to turn: the other way round, from where it stands. */
  private turned(A: AI): void {
    const { x, z, h, s, trip } = A, T = trip!; this.setOff(A, T.from, spot(T.line, T.join).x > GATE.x ? -1 : 1, 1); this.stay(A, A.trip!.give - (T.give - s), { x, z, h });
  }
  /** Off the road for `rest` seconds. */
  private off(A: AI, rest: number): void { parkAI(A); A.v = 0; A.rest = rest; }
  /** Somewhere to go, from portal `from`: another portal, one to three times round the loop on the way. */
  private setOff(A: AI, from: string, dir: 1 | -1 = rnd() < .5 ? 1 : -1, laps = 1 + Math.floor(rnd() * (A.kind === 'rival' ? 2 : 3))): void {
    const to = this.any(PORTALS.filter(p => p !== from));
    A.trip = { from, to, ...tripLine(from, to, dir, laps), lat: 0, side: 0, at: 0, till: 0, k: SWING[0], hold: Infinity, claim: 0, slip: 0, vT: 0, wait: 0, plan: 0, by: null, loose: 0, x: 0, z: 0, off: false, tries: 0 };
    A.parked = false; A.stun = 0; this.put(A, 1); this.onTrip?.(A);
  }
  private put(A: AI, s: number): void { A.s = s; this.pose(A); }
  /** On its line at about `s`, but where it is and turned as it is: so far beside it, and so far turned away from it. */
  private stay(A: AI, s: number, { x, z, h }: P): void {
    this.put(A, s); const T = A.trip!, dx = x - A.x, dz = z - A.z, tx = Math.sin(A.h), tz = Math.cos(A.h); A.s = s + dx * tx + dz * tz; T.lat = dz * tx - dx * tz; T.slip = Math.atan2(Math.sin(A.h - h), Math.cos(A.h - h)); Object.assign(T, { x, z }); Object.assign(A, { x, z, h });
  }
  /** The car's place, from how far along and beside its line it is. */
  private pose(A: AI): void {
    const T = A.trip!, { x, z, h } = spot(T.line, A.s, T.lat), turn = spot(T.line, A.s + 3).h - h;
    T.x = A.x = x; T.z = A.z = z; A.h = h - T.slip; A.steer = clamp(Math.atan2(Math.sin(turn), Math.cos(turn)) + T.slip * .5, -.5, .5);
  }

  /** One frame. `V`: the player's car (null: not in the hub); `lent`: the rivals an outrun is driving. */
  step(dt: number, V: Mover | null, ...lent: AI[]): void {
    if (dt <= 0) return;
    const movers: Mover[] = V ? [V] : [], cars = this.mine.filter(A => !lent.includes(A) && !A.hold);
    this.held = new Map(lent.map(A => [A, Math.max(0, (this.held.get(A) ?? 0) + (A.v > 5 ? -dt : dt))])); for (const A of lent) movers.push({ ...mover(A), held: this.held.get(A) });
    for (const A of cars) { A.cool = Math.max(0, A.cool - dt); if ((A.parked || !A.trip) && (A.rest -= dt) <= 0) this.comeOut(A, movers); }
    const out = cars.filter(A => !A.parked && A.trip);
    if ((this.think -= dt) <= 0) { this.think = Math.max(0, this.think + THINK); const late = out.filter(A => A.v > A.vmax + 1 || (A.trip!.side && A.trip!.k === OVER && A.v > 3)); this.decide(out, late.length ? [...movers, ...late.map(mover)] : movers, late); }
    for (const A of out) this.move(A, dt, movers);
    for (const A of out) if (A.sx || A.sz || A.stun > 0 || A.trip?.off) for (const B of this.ais) if (B !== A && !B.parked && Math.abs(B.x - A.x) < 7 && Math.abs(B.z - A.z) < 7) wallsHold(A, B); // rammed into another one, or before its nose
  }
  /** Out of the portal it went into, when nobody is in its ring or about to drive in; else a little later, or out of another. */
  private comeOut(A: AI, movers: Mover[]): void {
    const from = A.trip?.to ?? this.any(PORTALS), [x, z] = HUB.portals[from], near = (o: { x: number; z: number }, r: number) => Math.hypot(o.x - x, o.z - z) < r;
    if (!movers.some(M => near(M, 20.8 + ends(M.hull)[0])) && !this.ais.some(B => B !== A && !B.parked && (near(B, 14) || (B.trip?.to === from && B.trip.line.len - B.s < 60)))) { this.setOff(A, from); A.v = 0; return; }
    A.rest = 1; if (rnd() < .2) A.trip = undefined;
  }
  private move(A: AI, dt: number, movers: Mover[]): void {
    const T = A.trip!; shove(A, dt, T.off); const dx = A.x - T.x, dz = A.z - T.z;
    if (T.off) return this.astray(A, dt, movers);
    let barred = false; if (dx || dz) { // something pushed it: on from there
      const { tx, tz } = run(T.line, A.s); A.s = clamp(A.s + dx * tx + dz * tz, 0, T.line.len); T.lat += dz * tx - dx * tz;
      const lat = clamp(T.lat + (A.sz * tx - A.sx * tz) * Math.hypot(A.sx, A.sz) / 16, -OFF, OFF); barred = air(T.line, A.s, Math.abs(lat) / SWING[0] + 4, A.hull, .1, s => beam({ ...T, lat }, A.s, s)) <= .1; // from where the shove will leave it a post, or the end of the fence, is in its way back to its lane
    }
    const vT = A.stun > 0 ? Math.min(T.vT, A.v * .9) : T.vT; A.stun = Math.max(0, A.stun - dt);
    A.v = A.v < vT ? Math.min(vT, A.v + A.acc * .7 * dt) : Math.max(vT, A.v - (A.v > A.vmax || T.at === Infinity ? clamp((A.v - vT) / THINK, EASY, 8) : 8) * dt); A.s += A.v * dt; // (from an outrun's pace evenly, not in jerks)
    if (T.side && A.s > T.till) { T.side = 0; T.hold = Infinity; }
    const was = T.lat, k = T.side ? T.k : SWING[0];
    if (!T.side || A.s > T.at) T.lat += clamp(T.side - T.lat, -A.v * k * dt, A.v * k * dt);
    T.slip += ((A.v > .3 && T.lat !== was ? Math.atan2(T.lat - was, A.v * dt * wide(T.line, A.s, T.lat)) : 0) - T.slip) * Math.min(1, dt * 5);
    this.pose(A); if (barred || Math.abs(T.lat) > OFF) Object.assign(T, { off: true, wait: 0 });
    T.wait = A.v < .5 ? T.wait + dt : A.v > 2 ? 0 : T.wait;
    if (A.s > T.line.len - 2) this.off(A, (A.kind === 'rival' ? 3 : 5) + rnd() * (A.kind === 'rival' ? 4 : 15));
    else if (T.wait > 25 && !movers.some(M => Math.hypot(M.x - A.x, M.z - A.z) < 70)) { this.stats.afresh++; A.trip = undefined; this.off(A, 2); }
  }

  /** Rammed off the road: as far as the shove takes it, its driver on the brakes; then clear of what stands at its nose (backwards, if there is room), and back to its line. */
  private astray(A: AI, dt: number, movers: Mover[]): void {
    const T = A.trip!, still = !A.sx && !A.sz && A.v <= 0, others = still ? [...movers.map(M => ({ ...M, hull: M.hull ?? HULL_BOX, v: 0, sx: 0, sz: 0 })), ...this.ais.filter(B => B !== A && !B.parked)] : [];
    if (T.wait > LONG) T.tries = 9; const own = still ? airAt(A, A.hull) : 9; // (no way out between posts, or in a corner of the fence: the best there is, nobody stays there for good)
    /** whether there is `by` m of air around it `d` m on, or as much as it has now, along the fence; out of a post that a shove has left it in, only backwards */
    const free = (d: number, by: number, them = others): boolean => { const p = { x: A.x + Math.sin(A.h) * d, z: A.z + Math.cos(A.h) * d, h: A.h }; return boxFree(p.x, p.z, p.h, A.hull, NO_WALLS, them, 0, by) && ((d > 0 && T.tries > 5) || airAt(p, A.hull) > (d < 0 || own > -.05 ? Math.min(by, own) - .01 : .05)); };
    const on = still && (!T.tries || (T.plan -= dt) <= 0) && free(2, .3) && (T.wait > 1 || free(4, .3)); // (with somebody close behind it: as much room as there is)
    T.x = A.x; T.z = A.z; T.claim = 0; T.wait = still && !A.v ? T.wait + dt : 0;
    if (on && !A.v) this.back(A, free(4, .3, []) ? 4 : 2); else A.v = still && !on && free(-1, 0) ? Math.max(-2, A.v - 3 * dt) : A.v > 0 ? Math.max(0, A.v - 8 * dt) : Math.min(0, A.v + 8 * dt);
  }
  /** Come to stand off the road, `room` m free before it: a way back onto its line from there, some way on, and along it as before. */
  private back(A: AI, room: number): void {
    const T = A.trip!, l = T.line, fx = Math.sin(A.h), fz = Math.cos(A.h), on = (d: number, by = 0): Pt => [A.x + fx * d - fz * by, A.z + fz * d + fx * by], in_ = onApron(...on(room)); let i = 0, near = Infinity;
    l.pts.forEach((p, k) => { const d = Math.abs(l.cum[k] - A.s) < 120 ? Math.hypot(p[0] - A.x, p[1] - A.z) + (onApron(...p) === in_ ? 0 : 999) : Infinity; if (d < near) { near = d; i = k; } }); near %= 999; // (on this side of the fence, if it runs there)
    let last = Math.min(l.pts.length - 3, before(l, l.cum[i] + near + 14)); while (last > i && onApron(...l.pts[last]) !== in_) last--; // (short of the gate, not through the fence)
    const own = airAt(A, A.hull) - .05, corners = in_ && onApron(...l.pts[last]) ? across(on(room), l.pts[last]).slice(1, -1) : [], to = (j: number, by: number, n?: number): Pt[] => [on(0), on(room / 2, by / 2), on(room, by), ...(corners.length && clearRun(on(room, by), l.pts[j]) ? [] : corners), ...l.pts.slice(j, n)]; // (round what stands between: asked once, that is dear)
    // where that would take it through a post, or the end of the fence: onto it as much sooner as gets it past; or a little to one side first, away from a fence beside it, or round tighter corners; if nothing does, a little further back first
    let j = last, by = 0, round = 3, most = -Infinity;
    for (const r of [3, 1]) for (const b of [0, 1.2, -1.2]) if (most < Math.min(.1, own)) for (let k = last; k >= 0 && k > i - 7 && most < Math.min(.3, own); k -= Math.max(2, Math.ceil((last - i + 7) / 10))) { const w = lay(to(k, b, k + 12), r).line; let a = air(w, 0, Math.min(w.len, 20), A.hull, most); if (a > most) a = Math.min(a, air(w, Math.max(0, w.len - 36), 36, A.hull, most)); if (a > most) { most = a; j = k; by = b; round = r; } }
    if (most < Math.min(.1, own) && T.tries++ < 5) { T.plan = 1; return; }
    const L = lay(to(j, by), round), more = L.line.len - l.len;
    Object.assign(T, { ...L, give: T.give + more, join: Math.max(T.join, l.cum[j]) + more, leave: T.leave + more, gate: T.gate + more, lat: 0, side: 0, slip: 0, wait: 0, hold: Infinity, off: false, tries: 0 }); this.stay(A, 0, { x: A.x, z: A.z, h: A.h });
  }

  // ---- ten times a second: how fast each may go, and round what
  /** Where a car will be every DT seconds if it keeps its speed, or (`go`) if it drives on as fast as its line allows. */
  private ahead(A: AI, go: boolean, n = SEE): (P & { s: number })[] {
    const T = A.trip!, out: (P & { s: number })[] = []; let s = A.s, v = A.v; if (T.off) return Array(n + 1).fill({ x: A.x, z: A.z, h: A.h, s });
    for (let k = 0; k <= n; k++) { const top = limitAt(T, s) + .5; out.push({ ...spot(T.line, s, beam(T, A.s, s)), s }); v = go ? Math.min(A.vmax, top, v + A.acc * .7 * DT) : Math.min(v, top); s += v * DT; }
    return out;
  }
  /** The way a car will take: a point every GRID metres from where it is as far as `end`. */
  private way(A: AI, end: number): P[] {
    const T = A.trip!, out: P[] = []; for (let s = A.s; s <= end; s += GRID) out.push(spot(T.line, s, beam(T, A.s, s))); return out;
  }
  /** Back from an outrun, between the lanes: down to its own speed like somebody at a wheel, braking harder only for a bend; and into its lane where nobody is beside it, nor about to be, the player neither (it lets them by). How fast it may go for that. */
  private rejoin(A: AI, cars: AI[], movers: Mover[]): number {
    const T = A.trip!, q = T.line.pts, c = T.line.cum, easy = A.v - EASY * THINK; let v = Math.max(A.vmax, easy);
    for (let i = before(T.line, A.s); i < q.length && c[i] - A.s < A.v * A.v / 12; i++) v = Math.min(v, Math.sqrt(1.3 * bend(q, i) ** 2 + 12 * Math.max(0, c[i] - A.s - 3))); // (it may still be in one, as fast as an outrun takes it)
    if (A.v > A.vmax + 1 || !T.side || T.k !== OVER) return v; const begun = T.at < Infinity; if (A.v > 3 && !begun) for (let d = -10; d < JOINS; d += 5) if (inBox(spot(T.line, A.s + d))) return v; // (at the junction somebody may drive into that lane)
    // somebody on the strip of road it moves over (not one behind it on its own track, who is glad of it, nor one ahead who leaves that lane free), so near that they would meet there or have to brake
    const over = 1 + Math.abs(T.lat) / T.k / Math.max(3, A.v), them = [...cars.filter(B => B !== A).map(B => ({ x: B.x, z: B.z, v: B.v, e: 0 })), ...movers.map(M => ({ x: M.x, z: M.z, v: Math.hypot(M.vx, M.vz), e: ends(M.hull)[0] - HULL }))].filter(o => {
      const from = -(begun ? 5 : 10) - o.e - Math.max(0, o.v - A.v) * (begun ? 1 : over), to = o.e + (begun ? 5 : 6 + A.v * .4 + Math.max(0, A.v * A.v - o.v * o.v) / (2 * EASY));
      if (Math.hypot(o.x - A.x, o.z - A.z) < Math.max(-from, to) + 8) for (let d = from; d < to; d += 2) { const p = spot(T.line, A.s + d), tx = Math.sin(p.h), tz = Math.cos(p.h), dx = o.x - p.x, dz = o.z - p.z; if (Math.abs(dx * tx + dz * tz) < 1.3) { const lat = (dz * tx - dx * tz) * -Math.sign(T.lat); return lat < NEAR && lat > (d > 0 ? Math.min(-NEAR, 2.2 - Math.abs(T.lat)) : 2.2 - Math.abs(T.lat)); } }
      return false;
    });
    if (!them.length) { if (!begun) Object.assign(T, { side: 1e-3, at: A.s, till: A.s + Math.abs(T.lat) / T.k + 2 }); return v; }
    if (begun) Object.assign(T, { side: T.lat, at: Infinity, till: Infinity }); return Math.max(3, easy, Math.min(v, ...them.map(o => o.v < 6 ? v : o.v - 4))); // (past those who crawl)
  }
  /** `late`: the last of the movers, of the traffic itself: back from an outrun, still faster than the others or not in its lane yet; they make way for it as they did while it raced. */
  private decide(cars: AI[], movers: Mover[], late: AI[] = []): void {
    const tops = cars.map(A => (A.v > A.vmax + .5 || (A.trip!.side && A.trip!.k === OVER) ? this.rejoin(A, cars, movers.slice(0, movers.length - late.length)) : Math.min(A.vmax, limitAt(A.trip!, A.s + A.v * .1))));
    const keep = cars.map(A => this.ahead(A, false)), go = cars.map(A => this.ahead(A, true)), ranks = cars.map(rank);
    // where those will be whom all make way for: of one above 10 m/s every few metres of it, for it covers 16 m from one moment to the next
    const speed = movers.map(M => Math.hypot(M.vx, M.vz)), fine = speed.map(v => Math.max(1, Math.ceil(v * DT / 4))), theirs = movers.map((M, k) => course(M, fine[k]));
    // the claims in force: ways through the junction, or round something, that a car has begun
    // the knot nobody foresaw: whoever has stood longest, after LOOSE seconds, slips past the other traffic (not the player); one at a time. (Behind one that got on a moment ago it is only a queue: half as long again.)
    if (!cars.some(A => A.trip!.loose > 0)) { const A = cars.reduce<AI | null>((a, B) => { const T = B.trip!, ahead = T.by?.trip; return !T.off && T.wait > (ahead && ahead.wait < LOOSE / 2 ? 1.5 : 1) * LOOSE && T.wait > (a?.trip!.wait ?? 0) ? B : a; }, null); if (A) { A.trip!.loose = 6; this.stats.slips++; } }
    const claims = cars.map((A): P[] | null => {
      const T = A.trip!; if (T.wait > 1 && !T.side && !inBox(A)) T.claim = 0; // come to a stand short of the junction: it is somebody else's turn
      if (T.claim > A.s) return this.way(A, T.claim); T.claim = 0; return null;
    });
    const near = (a: P, b: P, r: number): boolean => Math.abs(a.x - b.x) < r && Math.abs(a.z - b.z) < r && Math.hypot(a.x - b.x, a.z - b.z) < r;
    const same = (w: P, B: P): boolean => near(w, B, 2) && Math.cos(w.h - B.h) > .5; // B is on this way, going along it
    const leads = (B: P, A: P): boolean => Math.cos(A.h - B.h) > .3 && (B.x - A.x) * (Math.sin(A.h) + Math.sin(B.h)) + (B.z - A.z) * (Math.cos(A.h) + Math.cos(B.h)) > 0; // B is the one in front of two going the same way
    for (const i of cars.map((_, k) => k).filter(k => !cars[k].trip!.off).sort((a, b) => ranks[b] - ranks[a] || a - b)) {
      const A = cars[i], T = A.trip!, me = late.includes(A) ? movers.length - late.length + late.indexOf(A) : -1, reach = 8 + A.v + A.v * A.v / 6.4, W = this.way(A, A.s + Math.max(22 + A.v * 3, reach + 54)), lead = new Set<unknown>();
      // the junction on my way, from W[a] to W[b]: I look past it before I go in
      const a = W.findIndex(inBox); let b = a; while (a >= 0 && b + 1 < W.length && inBox(W[b + 1])) b++;
      const beyond = b * GRID + 6, look = Math.min((W.length - 1) * GRID, Math.max(22 + A.v * 3, a < 0 || a * GRID > reach ? 0 : beyond + 24));
      // claims that count for this car: not of one it follows or one that follows it on the same way
      const loose = T.loose > 0, theirWays = claims.filter((Q, k): Q is P[] => !loose && k !== i && !!Q && !W.some(w => same(w, cars[k])) && !Q.some(q => same(q, A))), crosses = (them: P[][]) => (w: P): boolean => them.some(Q => Q.some(q => near(q, w, 2.8))), crossed = crosses(theirWays);
      const against = (w: P): boolean => claims.some((Q, k) => !loose && k !== i && !!Q && Q.some(q => near(q, w, 2.8) && Math.cos(q.h - w.h) < -.5)); // (somebody on my way only where it crosses theirs, and who has claimed the road I would go round something on: they come towards me there)
      let vT = tops[i], first = Infinity, parked = Infinity, slow = false, left = null as Left | null, by = null as AI | null;
      // what is ahead on my way: as fast as still stops behind it. `left`: the first of it is something left standing
      const front = (o: P, v: number, M: Mover | null, B: AI | null): void => {
        if (Math.hypot(o.x - A.x, o.z - A.z) > look + 6 || (B && loose)) return;
        const fx = Math.sin(o.h), fz = Math.cos(o.h), at = ends(M?.hull), r = NEAR + wider(M?.hull), here = !!M && v < .6, k = W.findIndex((w, j) => { let d = Infinity; if (j > 0) for (const e of at) d = Math.min(d, Math.hypot(o.x + fx * e - w.x, o.z + fz * e - w.z)); return d < r || (here && !T.side && Math.abs(T.lat) < .3 && d < r + A.hull.hl && brush(marks(T.line, A.s + (j - 1) * GRID, A.s + j * GRID), A.hull, M, .15)); }), d = k * GRID; // (beside my way: as far off as my own nose and tail reach in a turn)
        if (k < 0 || d > look) return;
        const c = Math.cos(o.h - W[k].h), along = v * c, still = here; if (B && c > .5 && T.wait > 2 && B.trip!.wait > 2 && T.by === B && B.trip!.by === A && i < cars.indexOf(B)) return; // side by side, each in the other's way: the first of us goes
        lead.add(o); if (still) parked = Math.min(parked, d);
        vT = Math.min(vT, c < -.5 && !still ? safe(along < -1 ? d / 2 - 3.2 : d - 6.4) : safe(d - (M ? still ? 10.2 : 5.2 : 3.7), Math.max(0, along)));
        if (d >= first) return; first = d; by = B; slow = !still && along < 3;
        left = still ? { d, M: M!, B } : B && c < .5 && T.wait > 2 && B.trip!.wait > 2 ? { d, M: { x: B.x, z: B.z, h: B.h, vx: 0, vz: 0, hull: B.hull }, B } : null; // or: we stand in each other's way
      };
      movers.forEach((M, k) => { if (k !== me) front(M, speed[k], M, null); }); for (const B of cars) if (B !== A) front(B, B.v, null, B);
      // whose way crosses mine in the next seconds: the lower rank waits short of it (after a while: only for the nearest)
      const giveWay = (Q: P[], M: Mover | null, B: AI | null, m = 1): void => {
        if (B && loose) return;
        const O = (M ?? B)!, h = M ? Q[0].h : B!.h, fast = m > 1, at = ends(M?.hull), more = wider(M?.hull);
        if (lead.has(O) || ((B || fast) && (A.x - O.x) * Math.sin(h) + (A.z - O.z) * Math.cos(h) > 3 && Q.some(q => touch(A, q, NEAR - .1 + more, at)))) return; // it is ahead of me; or I am in its way: clear it
        const n = T.wait > 8 ? SEE / 2 : SEE, r = more + (fast || (T.side && T.k === OVER) ? 2.6 : M ? 3.2 : B!.v < .3 ? 2.2 : 2.8), behind = (Q[0].x - A.x) * Math.sin(A.h) + (Q[0].z - A.z) * Math.cos(A.h) < -4.5 && Math.cos(Q[0].h - A.h) > .3;
        for (let k = 1; k <= n; k++) {
          let met = false; for (let j = fast ? (k - 1) * m : k; j <= (fast ? Math.min(SEE, k + 2) * m : k) && !met; j++) met = touch(go[i][k], Q[j], r, at); // (of somebody fast: all its way from a moment before to two after, or it has to brake for me)
          if (!met) continue;
          if (behind) { if (!fast) return; if (go[i][k].s < (T.side ? T.at : T.leave - 8)) continue; } // it comes from behind: its business (beside me: mine), unless it is fast and I turn off across its way
          const s = go[i][k].s - 6, gap = (A.s < T.give && s > T.give ? T.give : s) - A.s;
          if ((B || fast) && gap < A.v * THINK + A.v * A.v / 16) { // too late to stop short of it, and room enough: on, not to a stand in its way
            const f = fast ? m : 2; let hit = false; for (let t = 1; t <= SEE * f && !hit; t++) hit = touch(between(go[i], t / f), between(Q, t * m / f), 2.2 + more, at); if (!hit) return;
          }
          vT = Math.min(vT, safe(gap)); return;
        }
      };
      movers.forEach((M, k) => { if (k !== me && speed[k] > .6 && Math.hypot(M.x - A.x, M.z - A.z) < Math.max(90, speed[k] * SEE * DT + 10)) giveWay(theirs[k], M, null, fine[k]); });
      // (of two who both have a claim the one behind: they go the same way round something, but may have swung out by different widths, and come back into the lane side by side)
      const free = vT; cars.forEach((B, k) => { if (k !== i && (claims[i] ? claims[k] && leads(B, A) : claims[k] || ranks[k] > ranks[i] || (ranks[k] === ranks[i] && k < i)) && Math.hypot(B.x - A.x, B.z - A.z) < 90) { giveWay(keep[k], null, B); if (go[k][SEE].s > keep[k][SEE].s + 3) giveWay(go[k], null, B); } }); // as it drives now, and as it may once it has pulled away
      if ((T.plan -= THINK) <= 0) {
        T.plan = .6;
        if (left && (!T.side || T.wait > 2)) {
          // free: no claim crosses it, nor the way of somebody fast, or who comes the other way, nor the way anyone else needs to stop on; and nobody going my way stands on it, nor another one of those who are not the traffic's
          this.goRound(A, left, movers, a >= 0 ? beyond : 12, Q => !Q.some(q => crossed(q) || against(q)) && !movers.some((M, k) => goesFirst(M, A, left!.M) || (speed[k] < 1 ? M !== left!.M && Q.some((q, j) => touch(j ? { ...q, h: Math.atan2(q.x - Q[j - 1].x, q.z - Q[j - 1].z) } : q, M, NEAR + .1 + wider(M.hull), ends(M.hull)) || (near(q, M, 7) && brush(poses(Q[j - 1] ?? A, q), A.hull, M, .2))) : (fine[k] > 1 || Math.cos(M.h - A.h) < 0) && theirs[k].some(c => Q.some(q => near(c, q, 3.2))))) && !cars.some((B, k) => {
            if (k === i || B === left!.B || Math.hypot(B.x - A.x, B.z - A.z) > 110) return false;
            if (Q.some(q => same(q, B))) return !loose && B.v < 1;
            if (a && B.v < .5 && B.trip!.wait > Math.max(12, T.wait) && B.trip!.wait < 30 && ranks[k] === 3 && Math.abs(B.x - GATE.x) < 16 && Q.some(inBox)) return !loose; // it has stood at the junction long enough: its turn, before I claim my way through there from afar
            if (B.v < .5 && B.trip!.wait > 2) return !loose && Q.some((q, j) => near(q, B, 7) && poses(Q[j - 1] ?? A, q).some(p => boxGap({ ...p, hull: A.hull }, B) < .2)); // it waits there, perhaps for me: only its body is in the way
            const R = [spot(B.trip!.line, B.s - HULL, B.trip!.lat), ...this.way(B, Math.max(B.trip!.claim + 8, B.s + 6 + B.v + B.v * B.v / 6.4))]; return !loose && !R.some(r => same(r, A)) && R.some(r => Q.some(q => near(r, q, 3))); // (not of one who comes up behind me)
          }));
          claims[i] = T.claim > A.s ? this.way(A, T.claim) : null;
        } else if (!T.side) T.hold = Infinity;
      }
      // at the junction's edge a car claims its way through, unless that crosses a claim, or would leave it standing in there (a claim it still has from going round something short of it is none for the junction)
      if (a >= 0 && a * GRID <= reach && (!claims[i] || T.claim < A.s + a * GRID)) {
        const x = W.slice(a, b + 7).findIndex(crossed), stop = safe((a || x) * GRID - (a ? 3 : 5));
        // (one already in it, from going round something at its edge: on, unless a claim crosses its way and it can still wait for that)
        if (a === 0 ? x < 0 || T.wait > 2 || x * GRID - 5 < A.v * A.v / 15 : x < 0 && !(slow && first < b * GRID + 7) && parked - 15 > beyond && (vT > free - .1 || vT > stop + .5)) { T.claim = A.s + b * GRID + 2; claims[i] = W.slice(0, b + 2); } else vT = Math.min(vT, stop);
      }
      // elsewhere, and beyond what it has claimed itself, short of a way round that somebody has begun, if there is still room to stop (but one with a claim not for somebody it leads, who comes back into the lane behind it)
      const barred = claims[i] ? crosses(theirWays.filter(Q => !leads(A, cars[claims.indexOf(Q)]))) : crossed;
      for (let k = Math.max(1, Math.ceil((T.claim - A.s) / GRID)); k * GRID < look; k++) if (barred(W[k])) { if (k * GRID - 2 > A.v * A.v / 15) vT = Math.min(vT, safe(k * GRID - 6)); break; }
      T.by = by; T.loose = Math.max(0, T.loose - THINK);
      T.vT = Math.min(vT, safe(T.hold - A.s), loose ? 4 : 99, T.side && T.k > OVER ? Math.max(T.k > SWING[0] ? 2 : 5, safe(T.at - A.s)) : 99);
    }
  }
  /** Something left standing on a car's line with nothing between them: the nearest way round it that is wide enough, and
   *  free to claim; if only the traffic is in the way, wait where the swing would begin. In its portal's ring: to another portal. */
  private goRound(A: AI, left: Left, movers: Mover[], reach: number, free: (W: Step[]) => boolean): void {
    const T = A.trip!, M = left.M, first = A.s + left.d, them = ends(M.hull).map((j): Pt => [M.x + Math.sin(M.h) * j, M.z + Math.cos(M.h) * j]), berth = NEAR + .1 + wider(M.hull); let hold = Infinity, edge = 4.9;
    if (T.line.len - first < 12) { this.divert(A, movers); return; }
    const line: Run[] = [], walls = WALLS.filter(([ax, az, bx, bz]) => segDist(M.x, M.z, ax, az, bx, bz) < 80); // (a search looks at thousands of places: its line's own only once, and only what stands near)
    /** whether both ends of the car, turned the way it goes (to this point and on from the last one: its tail swings), are clear of the car left standing and of what stands on the apron */
    const fits = (p: Step, w: Step | undefined, s: number, off: number): boolean => {
      const L = w ? Math.hypot(p.x - w.x, p.z - w.z) : 1, ux = w ? (p.x - w.x) / L : Math.sin(p.h), uz = w ? (p.z - w.z) / L : Math.cos(p.h); if (L < .45) return false; // no turning on the spot, on the inside of a bend
      let near = Infinity; for (const q of w ? [p, w] : [p]) for (const i of OWN) {
        const x = q.x + ux * i, z = q.z + uz * i; for (const [mx, mz] of them) near = Math.min(near, Math.hypot(mx - x, mz - z));
        if (near < berth || (Math.abs(off) > .4 && !room(T, s, off, x, z, walls, edge))) return false;
      }
      return !w || near >= berth + .5 || !brush(poses(w, p), A.hull, M, AIR);
    };
    /** Where one of its corners, that stick out of the circles above, would touch the one it goes round or what stands on the apron, on a way like this up to `end`: turned as `move` turns it at `v` m/s. (Again its line only once, and at each quarter of a metre only what it could reach there.) */
    const it = { x: M.x, z: M.z, h: M.h, hull: M.hull ?? HULL_BOX }, close = Math.min(AIR, boxGap(A, it)) - .01, spare = Math.min(AIR, airAt(A, A.hull)) - .01, posts = about(A, 100), track: { q: Run; bend: number; by: number[] }[] = [], grazes = (off: (s: number) => number, end: number, v: number): number => {
      const lag = 1 - Math.exp(-5 * .25 / v); let was = T.lat, slip = 0; for (let i = 0, s = A.s; s <= end; i++, s += .25) {
        const { q, bend, by } = track[i] ??= { q: run(T.line, s), bend: wide(T.line, s, 1) - 1, by: about(run(T.line, s), 13, posts) }, o = off(s); slip += ((o !== was ? Math.atan2(o - was, .25 * Math.max(.1, 1 + o * bend)) : 0) - slip) * lag; was = o;
        const here = Math.abs(q.x - M.x) < 16 && Math.abs(q.z - M.z) < 16; if (by.length || here) { const p = right(q, o); p.h -= slip; if ((by.length && airAt(p, A.hull, by) <= spare) || (here && boxGap({ ...p, hull: A.hull }, it) <= close)) return s; }
      } return Infinity;
    };
    for (const over of [0, VERGE]) for (const late of LATER) {
      if ((late || over) && (hold < Infinity || T.wait < 2)) break; const there = first + late; edge = 4.9 + over;
      for (const k of SWING) side: for (const o of ROUND) {
        const at = Math.max(A.s, there - Math.abs(o - T.lat) / k - 3);
        next: for (const past of T.wait < 2 ? PAST : SOON) {
          const till = there + past, W: Step[] = []; let end = till + Math.abs(o) / SWING[0] + 2, was = T.lat; while (end < T.line.len && inBox(spot(T.line, end))) end += STEP; // not only halfway through the junction
          for (let s = A.s + 1, i = 0; s < end; s += 1.5, i++) {
            const off = beam(T, A.s, s, o, at, till, k), p: Step = right(line[i] ??= run(T.line, s), off), w = W[W.length - 1]; if (off !== was) p.nose = p.h - Math.atan(Math.sign(off - was) * (s <= till ? k : SWING[0])); was = off;
            for (const e of [Math.max(A.s, at) + Math.abs(o - T.lat) / k, till, till + Math.abs(o) / SWING[0]]) if (e > s - 1.5 && e <= s) p.set = spot(T.line, e, beam(T, A.s, e, o, at, till, k)); W.push(p);
            if (!fits(p, w, s, off)) { if (s <= till) continue side; continue next; } // (what is in its way out there is so however far on it comes back)
          }
          const shut = at > A.s + reach || !free(W); if (shut && at >= hold) continue; // (not its turn, and no sooner than another one)
          const post = grazes(s => beam(T, A.s, s, o, at, till, k), end, k > SWING[0] ? 2 : 5); if (post <= till) continue side; if (post < Infinity) continue;
          if (shut) { hold = at; continue; }
          T.side = o; T.at = at; T.till = till; T.k = k; T.hold = Infinity; T.claim = end; this.stats.rounds++; return;
        }
      }
    }
    T.hold = hold; if (T.side) { // the way it had begun is shut now: nobody is to wait for it, and back to its lane it goes, unless a post is in between
      T.side = T.claim = 0; if (air(T.line, A.s, Math.abs(T.lat) / SWING[0] + 4, A.hull, .1, s => beam(T, A.s, s)) <= .1) { Object.assign(T, { off: true, wait: 0 }); return; }
    }
    if (T.wait > 4 && A.s > T.leave - 14 && A.z > LOOP_Z - 5) this.onward(A);
    else if (T.wait > 4 && hold === Infinity && A.s < T.give && A.z > GATE.z + 4) this.turned(A);
    else if (T.wait > 2 && hold === Infinity && !left.B && left.d < 12) Object.assign(T, { off: true, wait: 0, tries: 1, plan: 1.5 }); // too close behind it to swing out: back a little first (`astray`)
  }
  /** Its portal's ring is taken: a new line from where it stands to another portal, over the apron. */
  private divert(A: AI, movers: Mover[]): void {
    const T = A.trip!, free = PORTALS.filter(p => p !== T.to && !movers.some(M => Math.hypot(M.x - HUB.portals[p][0], M.z - HUB.portals[p][1]) < 30)), to = this.any(free), f: Pt = [Math.sin(A.h), Math.cos(A.h)], on = (d: number): Pt => [A.x + f[0] * d, A.z + f[1] * d];
    Object.assign(T, { to, ...lay([on(-3), on(0), on(2), ...across(on(4), HUB.portals[to])]), give: 0, join: 0, leave: 0, gate: 0, lat: 0, side: 0, slip: 0, hold: Infinity, claim: 0 }); this.put(A, 3); this.onTrip?.(A);
  }
}
