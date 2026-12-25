/* The computer's drivers with the player's car in their way, or beside it: it stands, turned round or not, comes towards them, has gone round a gate, has not left the
   grid, or has run off the road. On the game's own world (LabWorld); whether anybody ran into it, and how hard, is what the game's own collideCar says (V.hit), not how near the
   middles came. Used by the rivals' tests and the lab's `rivals` suite. No DOM; the tracks must be loaded. */
import { STEP } from '../driver';
import { makeVehicle, NO_INPUT, resetVehicle, type Vehicle, type VehicleSpec } from '../physics';
import { makeAI } from '../strip/ai';
import { locate, paceAt, pacesOf, sample, spot, type Course } from '../strip/course';
import { bump, limitsOf, steerFor } from '../strip/racer';
import { field, STOCK } from './field';
import { eventOf, LabWorld } from './race';

export type Meet = {
  event: string; /** where it is: m along the road, m to the right of its middle, and turned so many degrees off its way */ at: number; lane?: number; turn?: number;
  /** it drives on like that, so fast (m/s) and in its lane, and where the road bends slower than they are there, so that whoever touches it has run into it; none: it stands */ v?: number;
  /** it goes over to the other side of the road when the first of them is this near (m) */ over?: number;
  /** it has gone round the gate this many metres back: the race's own count of how far it is stands still there */ missed?: number; seed?: number;
  /** the rivals come along the other piece of road that runs over the same ground (a crossing; a sprint ends on its own start), and there it is so many metres along */ there?: number;
  /** how good they are; none: the event's own */ stage?: number; /** none: the lab's standard car */ car?: VehicleSpec;
};
/** The hardest anybody ran into it (m/s), how many of the three rivals got by, how many times one was put back on the road, and how far the car was from where it began at the end (m). */
export type Met = { hit: number; by: number; resets: number; moved: number };

const race = (event: string, seed: number, grid: number, car?: VehicleSpec, stage = eventOf(event).stage) => { const w = new LabWorld({ event, seed, grid, car, stage, close: true }), a = w.S.runner.active!; return { w, a, V: w.D.V, pack: a.pack!, start: () => { w.play(12, STEP, () => a.state === 'race'); } }; };
/** a car on the road, going, and already on its way round the bend it is put down in: `bend` its path (1/m, positive to the left), as the road's where nothing else is said */
function put(V: Vehicle, c: Course, s: number, o: number, turn: number, u: number, bend = sample(c, c.k, s) * Math.cos(turn)): void { const p = { x: 0, z: 0 }; spot(c, s, o, p); const h = Math.atan2(sample(c, c.tx, s), sample(c, c.tz, s)) + turn; resetVehicle(V, p.x, p.z, h); V.u = u; V.vx = u * Math.sin(h); V.vz = u * Math.cos(h); V.w = u * bend; V.gear = 1 + Math.min(4, Math.floor(u / 11)); }

/** The player's car like that, and three rivals who come from 200 m further back, one behind the other, on their line and as fast as they would be there (50 m/s is what the quickest of them gets to). */
export function meet({ event, at, lane = 0, turn = 0, v = 0, over = 0, missed = 0, seed = 1, there = at, stage, car }: Meet): Met {
  const { w, a, V, pack, start } = race(event, seed, 3, car, stage), { c, cars } = pack, r = w.S.runner, way = Math.abs(turn) > 90 ? -1 : 1, paces = pacesOf(c, limitsOf(cars[0].V.P)), me = { s: at, o: lane }, p = { x: 0, z: 0 }; start();
  const pace = (s: number): number => { let u = v; for (let d = 0; d <= 60; d += 4) u = Math.min(u, Math.sqrt(3.5 * Math.max(3, 1 / Math.max(1e-4, Math.abs(sample(c, c.k, s + way * d))) - Math.abs(lane)) + 6 * d)); return u; };
  if (there !== at) { put(V, c, at + 15, lane, 0, 0); w.play(STEP); } // (it has come by its own piece of road, so that is where they have it)
  put(V, c, at, lane, turn * Math.PI / 180, pace(at)); a.pCp = a.route.cps.filter(g => g > 0 && g < at - missed).length + 1; a.pS = a.pMax = a.keptS = missed ? a.route.cps[a.pCp] - .001 : at;
  const was = r as unknown as { at: { x: number; z: number }; sx: number }; was.at.x = V.x; was.at.z = V.z; was.sx = at; a.clear = 0;
  cars.forEach((M, i) => { const s = there - 200 - i * 14, k = M.K.line, on = (d: number) => sample(c, c.line, s + d) * k, o = on(0), u = Math.min(50, .9 * Math.sqrt(paceAt(c, paces, s - 28, o) * M.grip)); put(M.V, c, s, o, Math.atan((on(-4) - on(4)) / 8), u, sample(c, c.kl, s) * k + sample(c, c.k, s) * (1 - k)); Object.assign(M.A, { x: M.V.x, z: M.V.z, h: M.V.h, v: u, s }); M.v = u; M.o = o; M.wait = 0; });
  const I = { ...NO_INPUT, hb: !v }, x = V.x, z = V.z, by = cars.map(() => false), before = cars.reduce((n, M) => n + M.resets, 0); let hit = 0;
  w.hands = () => {
    locate(c, V.x, V.z, me.s, me); if (over && cars.some(M => me.s > M.A.s && me.s - M.A.s < over)) { lane = -lane; over = 0; } if (!v) return I; spot(c, me.s + way * (4 + .3 * Math.abs(V.u)), lane, p); const ex = p.x - V.x, ez = p.z - V.z; I.steer = steerFor(V.P, V, 2 * Math.sin(Math.atan2(ex, ez) - V.h) / Math.max(4, Math.hypot(ex, ez)));
    const go = pace(me.s); I.fwd = V.u < go ? .7 : 0; I.back = V.u > go + .5 ? .6 : 0; return I;
  };
  w.play(40, STEP, () => { hit = Math.max(hit, V.hit); cars.forEach((M, i) => { if (M.A.s > me.s + there - at + 20) by[i] = true; }); return by.every(Boolean); });
  return { hit, by: by.filter(Boolean).length, resets: cars.reduce((n, M) => n + M.resets, 0) - before, moved: Math.hypot(V.x - x, V.z - z) };
}
/** How much longer (s) one rival needs for a bend, from 150 m before `at` to 100 m past it, because the player's car is there beside the road: `off` metres over its edge on the outside, where one ends up. It stands askew, or is on its way back along the road, so fast (`u`, m/s). */
export function delay(event: string, at: number, off: number, stage: number, u = 0): number {
  const way = (V: Vehicle | null): number => {
    const w = field(event, stage, [{ stage, s0: at - 400, o: 0 }]), { c } = w, A = w.list[0], o = (sample(c, c.k, at) > 0 ? 1 : -1) * (c.half + off); let from = 0, t = 0, s = at - (u && 20); if (V) put(V, c, s, o, u ? 0 : .4, 0);
    for (; t < 90 && A.s < at + 100; t += STEP) { if (V && u && A.s > at - 260) put(V, c, s += u * STEP, o, 0, u); w.step(V && { V, s }); if (!from && A.s > at - 150) from = t; } return t - from;
  };
  return way(makeVehicle(STOCK)) - way(null);
}
/** The first seconds of a race from this place on the grid (0 the front) with a player whose foot goes down so long after the green (s; Infinity: never). `solid`: without the rule that they pass through that player, which would hide what they do. */
export function setOff(event: string, grid: number, late: number, secs: number, solid = false, seed = 5): Met {
  const { w, a, V, pack, start } = race(event, seed, grid), x = V.x, z = V.z; let hit = 0; w.hands = () => ({ ...NO_INPUT, fwd: a.state === 'race' && a.time > late ? 1 : 0 }); start(); w.play(secs, STEP, () => { hit = Math.max(hit, V.hit); if (solid) a.clear = 0; return false; });
  return { hit, by: a.racers.filter(A => A.s > a.pS + 5).length, resets: pack.cars.reduce((n, M) => n + M.resets, 0), moved: Math.hypot(V.x - x, V.z - z) };
}
/** Places on an event's road, 60 m apart or more: its tightest bends; fast ones, of 150 to 450 m radius, with none tighter near; or stretches that are straight from 40 m before to 60 m after. */
export function places(event: string, what: 'bends' | 'fast' | 'straights', n: number): number[] {
  const { pack: { c } } = race(event, 1, 3), k = (s: number) => Math.abs(sample(c, c.k, s)), under = (s: number, from: number, to: number, r: number) => { for (let d = from; d <= to; d += 20) if (k(s + d) >= 1 / r) return false; return true; }, all: number[] = [], out: number[] = [];
  for (let s = 300; s < c.route.len - 300; s += 6) if (what === 'bends' ? k(s) > 1 / 30 && k(s) >= k(s - 6) && k(s) >= k(s + 6) : what === 'fast' ? [-40, -20, 0, 20, 40].every(d => k(s + d) > 1 / 450) && under(s, -200, 100, 150) : under(s, -40, 60, 400)) all.push(s);
  if (what !== 'straights') all.sort((a, b) => k(b) - k(a)); for (const s of all) if (out.length < n && out.every(q => Math.abs(q - s) > 60)) out.push(s); return out;
}
/** Two rivals flank to flank for half a second, the first a hair turned towards the other and so many metres before it (or behind), and `laps` metres further on: what is left of their speeds (m/s). */
export function brush(va: number, vb: number, ahead: number, laps = 0): [number, number] {
  const a = makeAI({ kind: 'racer', x: 0, z: 0, h: .04, v: va, s: laps }), b = makeAI({ kind: 'racer', x: 1.97, z: -ahead, h: 0, v: vb, s: -ahead });
  for (let i = 0; i < 60; i++) { for (const A of [a, b]) { A.x += Math.sin(A.h) * A.v * STEP; A.z += Math.cos(A.h) * A.v * STEP; } bump([a, b]); } return [a.v, b.v];
}
