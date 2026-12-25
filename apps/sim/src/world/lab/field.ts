/* A field of the computer's drivers on a route with nobody else there, and what it is measured against: the hardest second of
   cornering the same car has in it. Used by racer.test.ts and the lab's `rivals` suite. No DOM; the tracks must be loaded. */
import { carParams, makeVehicle, NO_INPUT, stepVehicle, type Params } from '../physics';
import { FLEET_SPECS, STOCK_CFG, TUNE_DEF } from '../data';
import { seedWorld } from '../random';
import { makeAI, setWallZone } from '../strip/ai';
import { routeFor, trackLoaded, trackOfEvent } from '../strip/district';
import { courseOf, sample, spot } from '../strip/course';
import { bump, Pack, seat, type PackOpts, type Rides, type Rival } from '../strip/racer';
import { roadRoute } from '../strip/routes';
import { zoneGround, zoneRoads, zoneWalls, type Zone } from '../strip/zone';
import { axlesOf, standOn } from '../surface';

export const H = 1 / 120, STOCK: Params = carParams(FLEET_SPECS.ronin, STOCK_CFG.perf, TUNE_DEF);

/** The hardest second of cornering this car has in it at about each speed (m/s²): round a circle with the steering wound on slowly, and turning in hard off the brakes, on the gas or rolling (which is how a car gets most out of a hairpin). */
export function envelope(P: Params): (v: number) => number {
  const best = new Map<number, number>(), put = (v: number, a: number) => { const k = Math.round(v / 2.5) * 2.5; best.set(k, Math.max(best.get(k) ?? 0, a / (P.mu * (9.81 + P.downK * v * v / P.mass)))); };
  const run = (v: number, secs: number, input: (t: number, u: number) => Partial<typeof NO_INPUT>) => { const V = makeVehicle(P), w = new Float64Array(120); V.u = V.vz = v; V.gear = v > 45 ? 5 : v > 30 ? 4 : v > 17 ? 3 : 2; let sum = 0, px = 0, pz = v; for (let i = 0; i < secs * 120; i++) { stepVehicle(V, { ...NO_INPUT, ...input(i * H, V.u) }, H, false); const hv = Math.hypot(V.vx, V.vz) || 1, a = Math.abs((V.vx - px) * V.vz - (V.vz - pz) * V.vx) * 120 / hv; px = V.vx; pz = V.vz; sum += a - w[i % 120]; w[i % 120] = a; if (i >= 119 && hv > 7) put(hv, sum / 120); } };
  for (let v = 7.5; v <= 57.5; v += 2.5) run(v, 15, (t, u) => ({ steer: Math.min(1, t / 14), fwd: Math.max(0, Math.min(1, (v - u) * .8 + .15)) }));
  for (const v of [9, 11, 13, 15, 17, 20, 23, 26, 30, 35, 40, 45, 50, 55, 60]) for (const back of [0, .3, 1]) for (const steer of [.5, .8, 1]) for (const gas of [0, .35]) run(v, 3, t => ({ steer: Math.min(steer, t * 4), back: t < .5 ? back : 0, fwd: t > .5 ? gas : 0 }));
  return v => { const q = Math.min(55, Math.max(7.5, v)) / 2.5, i = Math.floor(q), t = q - i, at = (j: number) => Math.max(...[j - 1, j, j + 1].map(k => best.get(k * 2.5) ?? 0)); return (at(i) + (at(i + 1) - at(i)) * t) * P.mu * (9.81 + P.downK * v * v / P.mass); };
}
export type Seat = { stage: number; s0: number; o: number; P?: Params };
export function field(id: string, seed: number, who: Seat[], opts?: PackOpts, rides: Rides | null = null) {
  const t = trackLoaded(trackOfEvent(id))!, zone: Zone = { kind: 'track', track: t }, ground = zoneGround(zone), route = routeFor(id), c = courseOf(route, t.centre.width, roadRoute(zoneRoads(zone)[0])); setWallZone(zoneWalls(zone)); seedWorld(seed);
  const cars = who.map((w, i) => { const s = w.s0, p = { x: 0, z: 0 }; spot(c, s, w.o, p); const A = makeAI({ kind: 'racer', route, name: 'r' + i, ...p, h: Math.atan2(sample(c, c.tx, s), sample(c, c.tz, s)) }); A.s = s; return seat(A, w.P ?? STOCK, w.stage, rides); });
  const pack = new Pack(c, cars, { ground: V => standOn(V, ground, axlesOf(V.P)), ...opts }), list = cars.map(M => M.A); return { c, route, cars, list, pack, step: (me: Parameters<Pack['step']>[1] = null) => { pack.step(H, me); const hit = bump(list); rides?.tow(); return hit; } };
}
export const grid = (stage: number): Seat[] => [{ stage, s0: 0, o: -3 }, { stage, s0: 0, o: 3 }, { stage, s0: -8, o: -3 }];
/** steps until every one of them is `to` metres along; s */
export const until = (w: ReturnType<typeof field>, to: number, most: number, each?: (M: Rival, i: number, hit: number) => void): number[] => { const at = w.list.map(() => 0); let t = 0; while (t < most && at.some(x => !x)) { const hit = w.step(); t += H; w.cars.forEach((M, i) => { each?.(M, i, hit); if (!at[i] && M.A.s >= to) at[i] = t; }); } return at; };
/** Watches a field: how hard each car corners over any second, as a share of `top`, leaving out the second after a touch or a step against a wall (whose push is not the tyres'; those are counted by themselves), and so is a car that a touch has brought from racing speed to a stop; and how long any of them is beyond the road's edge. */
export class Meter {
  worst = 0; off = 0; hardest = 0; touches = 0; stops = 0; private cool = 0;
  private q: { a: Float64Array; n: number; sum: number; x: number; z: number; quiet: number; walls: number; v0: number; last: number }[] = [];
  constructor(private w: ReturnType<typeof field>, private top: (v: number) => number) { this.q = w.cars.map(() => ({ a: new Float64Array(120), n: 0, sum: 0, x: 0, z: 0, quiet: 360, walls: 0, v0: 0, last: 0 })); }
  see(hit: number): void {
    if (hit > this.hardest) this.hardest = hit; if (hit > 1 && this.cool <= 0) { this.touches++; this.cool = .5; } this.cool -= H;
    this.w.cars.forEach((M, i) => { const q = this.q[i], V = M.V, v = Math.hypot(V.vx, V.vz) || 1, a = Math.abs((V.vx - q.x) * V.vz - (V.vz - q.z) * V.vx) * 120 / v / this.top(v); q.x = V.vx; q.z = V.vz; q.sum += a - q.a[q.n % 120]; q.a[q.n++ % 120] = a; if (hit > 0 || V.hit || M.hits > q.walls) { q.quiet = 130; q.walls = M.hits; } if (--q.quiet <= 0) this.worst = Math.max(this.worst, q.sum / 120); if (Math.abs(M.o) > this.w.c.half) this.off += H;
      if (M.A.v < M.v) { if (q.last <= 0) q.v0 = M.v; q.last = 60; if (q.v0 > 6 && M.A.v < q.v0 * .3) { this.stops++; q.v0 = 0; } } else q.last--; }); // (a touch goes on until half a second has gone without one)
  }
}
