/* The computer's drivers with the player's car in their way: it stands, turned round or not, comes towards them, has gone round a gate, or has not left the
   grid. On the game's own world (LabWorld); whether anybody ran into it, and how hard, is what the game's own collideCar says (V.hit), not how near the
   middles came. Used by the rivals' tests and the lab's `rivals` suite. No DOM; the tracks must be loaded. */
import { STEP } from '../driver';
import { NO_INPUT, resetVehicle, type Vehicle, type VehicleSpec } from '../physics';
import { makeAI } from '../strip/ai';
import { locate, paceAt, pacesOf, sample, spot, type Course } from '../strip/course';
import { bump, limitsOf, steerFor } from '../strip/racer';
import { eventOf, LabWorld } from './race';

export type Meet = {
  event: string; /** where it is: m along the road, m to the right of its middle, and turned so many degrees off its way */ at: number; lane?: number; turn?: number;
  /** it drives on like that, so fast (m/s) and in its lane, and where the road bends slower than they are there, so that whoever touches it has run into it; none: it stands */ v?: number;
  /** it has gone round the gate this many metres back: the race's own count of how far it is stands still there */ missed?: number; seed?: number;
  /** none: the lab's standard car */ car?: VehicleSpec;
};
/** The hardest anybody ran into it (m/s), how many of the three rivals got by, how many times one was put back on the road, and how far the car was from where it began at the end (m). */
export type Met = { hit: number; by: number; resets: number; moved: number };

const race = (event: string, seed: number, grid: number, car?: VehicleSpec) => { const w = new LabWorld({ event, seed, grid, car, stage: eventOf(event).stage, close: true }), a = w.S.runner.active!; return { w, a, V: w.D.V, pack: a.pack!, start: () => { w.play(12, STEP, () => a.state === 'race'); } }; };
/** a car on the road, going */
function put(V: Vehicle, c: Course, s: number, o: number, turn: number, u: number): void { const p = { x: 0, z: 0 }; spot(c, s, o, p); const h = Math.atan2(sample(c, c.tx, s), sample(c, c.tz, s)) + turn; resetVehicle(V, p.x, p.z, h); V.u = u; V.vx = u * Math.sin(h); V.vz = u * Math.cos(h); V.gear = 1 + Math.min(4, Math.floor(u / 11)); }

/** The player's car like that, and three rivals who come from 200 m further back at racing speed, one behind the other. */
export function meet({ event, at, lane = 0, turn = 0, v = 0, missed = 0, seed = 1, car }: Meet): Met {
  const { w, a, V, pack, start } = race(event, seed, 3, car), { c, cars } = pack, r = w.S.runner, way = Math.abs(turn) > 90 ? -1 : 1, paces = pacesOf(c, limitsOf(cars[0].V.P)), me = { s: at, o: lane }, p = { x: 0, z: 0 }; start();
  const pace = (s: number): number => { let u = v; for (let d = 0; d <= 60; d += 4) u = Math.min(u, Math.sqrt(3.5 * Math.max(3, 1 / Math.max(1e-4, Math.abs(sample(c, c.k, s + way * d))) - Math.abs(lane)) + 6 * d)); return u; };
  put(V, c, at, lane, turn * Math.PI / 180, pace(at)); a.pCp = a.route.cps.filter(g => g > 0 && g < at - missed).length + 1; a.pS = a.pMax = a.keptS = missed ? a.route.cps[a.pCp] - .001 : at;
  const was = r as unknown as { at: { x: number; z: number }; sx: number }; was.at.x = V.x; was.at.z = V.z; was.sx = at; a.clear = 0;
  cars.forEach((M, i) => { const s = at - 200 - i * 14, o = sample(c, c.line, s) * M.K.line, u = Math.min(40, .9 * Math.sqrt(paceAt(c, paces, s - 28, o) * M.grip)); put(M.V, c, s, o, 0, u); Object.assign(M.A, { x: M.V.x, z: M.V.z, h: M.V.h, v: u, s }); M.v = u; M.o = o; M.wait = 0; });
  const I = { ...NO_INPUT, hb: !v }, x = V.x, z = V.z, by = cars.map(() => false), before = cars.reduce((n, M) => n + M.resets, 0); let hit = 0;
  w.hands = () => {
    locate(c, V.x, V.z, me.s, me); if (!v) return I; spot(c, me.s + way * (4 + .3 * Math.abs(V.u)), lane, p); const ex = p.x - V.x, ez = p.z - V.z; I.steer = steerFor(V.P, V, 2 * Math.sin(Math.atan2(ex, ez) - V.h) / Math.max(4, Math.hypot(ex, ez)));
    const go = pace(me.s); I.fwd = V.u < go ? .7 : 0; I.back = V.u > go + .5 ? .6 : 0; return I;
  };
  w.play(40, STEP, () => { hit = Math.max(hit, V.hit); cars.forEach((M, i) => { if (M.A.s > me.s + 20) by[i] = true; }); return by.every(Boolean); });
  return { hit, by: by.filter(Boolean).length, resets: cars.reduce((n, M) => n + M.resets, 0) - before, moved: Math.hypot(V.x - x, V.z - z) };
}
/** The first seconds of a race from this place on the grid (0 the front) with a player who puts his foot down so long after the green (s; Infinity: never). `solid`: without the rule that they pass through him, which would hide what they do. */
export function setOff(event: string, grid: number, late: number, secs: number, solid = false, seed = 5): Met {
  const { w, a, V, pack, start } = race(event, seed, grid), x = V.x, z = V.z; let hit = 0; w.hands = () => ({ ...NO_INPUT, fwd: a.state === 'race' && a.time > late ? 1 : 0 }); start(); w.play(secs, STEP, () => { hit = Math.max(hit, V.hit); if (solid) a.clear = 0; return false; });
  return { hit, by: a.racers.filter(A => A.s > a.pS + 5).length, resets: pack.cars.reduce((n, M) => n + M.resets, 0), moved: Math.hypot(V.x - x, V.z - z) };
}
/** Places on an event's road, 60 m apart or more: its tightest bends, or stretches that are straight from 40 m before to 60 m after. */
export function places(event: string, what: 'bends' | 'straights', n: number): number[] {
  const { pack: { c } } = race(event, 1, 3), k = (s: number) => Math.abs(sample(c, c.k, s)), all: number[] = [], out: number[] = [];
  for (let s = 300; s < c.route.len - 300; s += 6) if (what === 'bends' ? k(s) > 1 / 30 && k(s) >= k(s - 6) && k(s) >= k(s + 6) : [-40, -20, 0, 20, 40, 60].every(d => k(s + d) < 1 / 400)) all.push(s);
  if (what === 'bends') all.sort((a, b) => k(b) - k(a)); for (const s of all) if (out.length < n && out.every(q => Math.abs(q - s) > 60)) out.push(s); return out;
}
/** Two rivals flank to flank for half a second, the first a hair turned towards the other and so many metres before it (or behind), and `laps` metres further on: what is left of their speeds (m/s). */
export function brush(va: number, vb: number, ahead: number, laps = 0): [number, number] {
  const a = makeAI({ kind: 'racer', x: 0, z: 0, h: .04, v: va, s: laps }), b = makeAI({ kind: 'racer', x: 1.97, z: -ahead, h: 0, v: vb, s: -ahead });
  for (let i = 0; i < 60; i++) { for (const A of [a, b]) { A.x += Math.sin(A.h) * A.v * STEP; A.z += Math.cos(A.h) * A.v * STEP; } bump([a, b]); } return [a.v, b.v];
}
