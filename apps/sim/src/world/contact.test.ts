import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { CAR_MU, WALL_MU, answer, boxFree, boxPair, hashWalls, hitWalls, noTouch, slideCar, type Box, type Hull, type Touch } from './contact';
import { FLEET_SPECS, STOCK_CFG, TUNE_DEF, specFor } from './data';
import hulls from './hulls.json';
import { baselines, stock } from './lab/cars';
import { NO_INPUT, carParams, copyState, makeVehicle, resetVehicle, stepVehicle, syncBody, type Params, type Vehicle } from './physics';
import { seededRandom } from './random';
import { makeAI } from './strip/ai';
import { bends } from './strip/bends';
import { courseOf, spot } from './strip/course';
import { TRACKS, routeFor } from './strip/district';
import { readTrackSync, setTrackDir } from './strip/districtNode';
import { Pack, seat, steerFor, type Rival } from './strip/racer';
import { roadRoute, routePoint, routeProgress } from './strip/routes';
import { zoneGround, zoneRoads, zoneWalls } from './strip/zone';
import { axlesOf, standOn, type GroundMap } from './surface';

const D = 1 / 120, STD: Hull = { hl: 2.23, hw: .98 }, CAMRY = carParams(specFor({ make: 'Toyota', model: 'Camry', bodyStyle: 'sedan' }), STOCK_CFG.perf, TUNE_DEF);
type Pt = [number, number];
const launch = (x: number, z: number, h: number, u: number, P: Params = CAMRY): Vehicle => { const V = makeVehicle(P); resetVehicle(V, x, z, h); V.u = u; V.vx = Math.sin(h) * u; V.vz = Math.cos(h) * u; V.gear = 4; return V; };
const box = (o: Partial<Box> = {}): Box => ({ x: 0, z: 0, h: 0, v: 0, hull: { hl: 2.4, hw: .95 }, sx: 0, sz: 0, ...o });
const speed = (V: Vehicle) => Math.hypot(V.vx, V.vz);
/** The sizes and weights of the cars there are, at random. */
const anyCar = (r: () => number): { P: Params; H: Hull } => { const mass = 900 + r() * 1900, L = 2.3 + r() * 1.5; return { P: { ...CAMRY, mass, L, Iz: .16 * mass * L * L }, H: { hl: 1.36 + r() * 1.69, hw: .76 + r() * .39 } }; };
/** A wall along z at x = 0 in pieces `piece` m long, written down from one end or from the other. */
const straight = (piece: number, back = false): Pt[][] => { const n = Math.ceil(900 / piece), l = Array.from({ length: n + 1 }, (_, i): Pt => [0, -300 + i * piece]); return [back ? l.reverse() : l]; };
const inWall = (V: Vehicle, H: Hull): number => { let deep = 0; for (const f of [H.hl, -H.hl]) for (const s of [H.hw, -H.hw]) deep = Math.max(deep, -(V.x + Math.sin(V.h) * f + Math.cos(V.h) * s)); return deep; };

describe('a car against a wall', () => {
  it('a contact never adds energy', () => {
    const r = seededRandom(3), T = noTouch(), E = (V: Vehicle) => .5 * V.P.mass * (V.vx ** 2 + V.vz ** 2) + .5 * V.P.Iz * V.w ** 2; let hits = 0, rubbed = 0;
    for (let k = 0; k < 5000; k++) {
      const { P, H } = anyCar(r), V = launch(r() * 3, r() * 20 - 10, r() * 6.283, r() * 60, P); V.w = r() * 6 - 3; V.vx += r() * 20 - 10;
      // the plain wall, and a join, an end and a corner of one
      const W = hashWalls(k % 2 ? straight(9) : [[[0, -40], [0, r() * 8 - 4], [r() * 4 - 2, 6]]]), e0 = E(V); if (hitWalls(V, H, W, noTouch(T)) > 0) hits++; if (T.slide > 0) rubbed++;
      expect(E(V)).toBeLessThanOrEqual(e0 * (1 + 1e-9));
    }
    expect(hits).toBeGreaterThan(1500); expect(rubbed).toBe(hits);
  });
  it('leaning on it is a scrape: it costs a little speed, whatever the wall is made of', () => {
    for (const [piece, back] of [[600, false], [9, false], [3, false], [3, true], [.7, true]] as const) for (const [steer, keeps] of [[.05, 30], [.1, 30], [.3, 27], [1, 25]] as const) {
      const W = hashWalls(straight(piece, back)), V = launch(STD.hw + .02, 0, 0, 30), T = noTouch(), name = `${steer} on pieces of ${piece} m${back ? ', the other way' : ''}`; let touched = 0, silent = 0, later = 0;
      for (let i = 0; i < 360; i++) { stepVehicle(V, { ...NO_INPUT, fwd: 1, steer }, D, false); const hit = hitWalls(V, STD, W, noTouch(T)); syncBody(V); if (hit <= 0) continue; if (touched++) later = Math.max(later, hit); if (!(T.slide > 5)) silent++; }
      expect(speed(V), name).toBeGreaterThan(keeps); expect(speed(V), name).toBeLessThan(35.6); expect(later, name).toBeLessThan(.5); expect(touched, name).toBeGreaterThan(100); expect(silent, name).toBe(0);
    }
  });
  it('holds nobody: a car stopped with its nose in it steers off with the gas, or backs off, whatever it stands on', () => {
    const W = hashWalls(straight(9)), T = noTouch();
    for (const c of baselines().filter((_, i) => i % 3 === 0)) for (const s of ['asphalt', 'grass', 'gravel'] as const) for (const [deg, back] of [[0, false], [15, false], [30, false], [15, true], [45, true], [90, true]] as const) {
      const P = stock(c.spec), H = P.hull, V = makeVehicle(P), G: GroundMap = { at: () => s, edge: () => 0 }, reach = () => H.hw * Math.abs(Math.cos(V.h)) + H.hl * Math.abs(Math.sin(V.h)); let t = 0;
      resetVehicle(V, 0, 0, -deg * Math.PI / 180); V.x = reach() + .001;
      while (V.x - reach() < 1 && t < 10) { standOn(V, G, axlesOf(P)); stepVehicle(V, back ? { ...NO_INPUT, back: 1 } : { ...NO_INPUT, fwd: 1, steer: -1 }, D, false); if (hitWalls(V, H, W, noTouch(T)) > 0) syncBody(V); t += D; }
      expect(t, `${c.name} on ${s}, ${deg} degrees into it, ${back ? 'backing' : 'steering'} off`).toBeLessThan(6);
    }
  });
  it('round a bend, on either side of the wall, a joint is felt as its own few degrees and never as a wall across the road', () => {
    for (const [R, piece, inside, keeps] of [[100, 3, true, .7], [100, 3, false, .7], [60, 3, true, .7], [60, 3, false, .7], [25, 3, true, .7], [12, 1, true, .5], [12, 1, false, .2]] as const) for (const back of [false, true]) {
      const n = Math.round(2 * Math.PI * R / piece), ring = Array.from({ length: n + 1 }, (_, i): Pt => [Math.cos(i % n / n * 2 * Math.PI) * R, Math.sin(i % n / n * 2 * Math.PI) * R]), W = hashWalls([back ? ring.reverse() : ring]), T = noTouch(), u = Math.min(25, Math.sqrt(R * 6));
      // inside the ring its own speed presses it on the wall; outside it steers into it
      const V = launch(R + (inside ? -1 : 1) * (STD.hw + .15), 0, 0, u), name = `${inside ? 'inside' : 'outside'} a radius of ${R} m${back ? ', the other way' : ''}`; let touched = 0, later = 0;
      for (let i = 0; i < 360; i++) { stepVehicle(V, { ...NO_INPUT, fwd: .5, steer: inside ? -.03 : .9 }, D, false); const hit = hitWalls(V, STD, W, noTouch(T)); syncBody(V); if (hit > 0 && touched++ > 5) later = Math.max(later, hit); }
      expect(touched, name).toBeGreaterThan(20); expect(later, name).toBeLessThan(u * Math.sin(2 * Math.PI / n) + .5); expect(speed(V), name).toBeGreaterThan(u * keeps); expect(Math.hypot(V.x, V.z) < R, name).toBe(inside);
    }
  });
  it('the last digit of where the car is decides nothing: another browser\'s sine puts it a hair away, and the drive must be the same', () => {
    const X = 15996.7, Z = -364.7, r = seededRandom(5), T = noTouch(), hair = () => (r() - .5) * 8e-12, line = straight(9)[0].map(([, z]): Pt => [X, Z + z]), ring = Array.from({ length: 200 }, (_, i): Pt => [X + Math.cos(i % 199 / 199 * 2 * Math.PI) * 100, Z + Math.sin(i % 199 / 199 * 2 * Math.PI) * 100]);
    for (const [name, wall, x, u, steer] of [['straight', line, 0, 30, .05], ['straight', line, 0, 30, 1], ['inside a bend', ring, -100, 20, .05], ['inside a bend', ring, -100, 20, 1], ['outside a bend', ring, 100, 20, .9]] as const) {
      const W = hashWalls([wall]), V = launch(X + x + STD.hw + .02, Z, 0, u); let touched = 0, apart = 0;
      for (let i = 0; i < 3 / D; i++) {
        stepVehicle(V, { ...NO_INPUT, fwd: 1, steer }, D, false); const q: Vehicle = { ...V, x: V.x + hair(), z: V.z + hair() }; if (hitWalls(V, STD, W, noTouch(T)) > 0) touched++; hitWalls(q, STD, W, noTouch(T));
        if (Math.max(Math.abs(q.vx - V.vx), Math.abs(q.vz - V.vz), Math.abs(q.w - V.w)) > 1e-7) apart++; syncBody(V);
      }
      expect(touched, `${name}, ${steer}`).toBeGreaterThan(30); expect(apart, `${name}, ${steer}: ${touched} touches`).toBe(0);
    }
  });
  it('a glancing hit turns the car along the wall, and a steeper one costs more: at ten degrees a quarter of the speed, at twenty a little over half, from thirty on most of it', () => {
    for (const v of [30, 36]) { let last = v; for (const [deg, least, most] of [[5, .9, 1], [10, .65, .85], [15, .5, .7], [20, .35, .55], [30, .05, .25], [45, 0, .15]]) {
      const a = deg * Math.PI / 180, V = launch(STD.hl * Math.sin(a) + STD.hw * Math.cos(a) + .3, 0, -a, v), W = hashWalls(straight(3)), T = noTouch(), name = `${v} m/s at ${deg} degrees`; let first = 0;
      for (let i = 0, since = 0; i < 240 && since < 48; i++) { stepVehicle(V, { ...NO_INPUT, fwd: 1 }, D, false); const hit = hitWalls(V, STD, W, noTouch(T)); syncBody(V); first ||= hit; if (first) since++; } // .4 s: its nose, and then its tail
      expect(first, name).toBeCloseTo(v * Math.sin(a), 0); expect(speed(V), name).toBeLessThan(last); expect(speed(V) / v, name).toBeGreaterThan(least); expect(speed(V) / v, name).toBeLessThan(most); expect(V.x, name).toBeGreaterThan(.9); last = speed(V);
    } }
  });
  // by its closing speed alone the tail that slaps the wall after the nose took the car's speed a second time: at 36 m/s fifteen degrees left 16 m/s and twenty 7
  it('a tail that swings into it takes far less off the car\'s way than the whole car does that goes into it as hard', () => {
    const lost = (vx: number, w: number, z: number) => { const V = launch(STD.hw, 0, 0, 25), T = noTouch(); V.vx = vx; V.w = w; answer(V, -STD.hw, z, 1, 0, WALL_MU, T); expect(T.hit).toBeCloseTo(14, 6); return 25 - V.vz; };
    const tail = lost(0, 14 / STD.hl, -STD.hl), whole = lost(-14, 0, 0); expect(tail).toBeGreaterThan(3); expect(tail).toBeLessThan(7); expect(whole).toBeGreaterThan(15);
  });
  it('the drawn car stays outside it, whatever its size', () => {
    const W = hashWalls(straight(3)), T = noTouch(); let deep = 0;
    for (const [length, half] of Object.values(hulls as unknown as Record<string, number[]>)) { const H = { hl: length / 200, hw: half / 100 }; for (let deg = 0; deg <= 90; deg += 5) { const V = launch(1, 0, -deg * Math.PI / 180, 10); hitWalls(V, H, W, noTouch(T)); deep = Math.max(deep, inWall(V, H)); } }
    expect(deep).toBeLessThan(.001);
  });
  it('nothing goes through: at 130 m/s from any side, facing any way', () => {
    const W = hashWalls(straight(3)), T = noTouch();
    for (let k = 0; k < 21; k++) for (const [way, turn] of [[0, 0], [0, Math.PI / 2], [0, .8], [.6, 0], [1.2, 0]]) for (const H of [STD, { hl: 1.36, hw: .76 }]) {
      const V = launch(14 + k / 21 * 130 * D, 0, -Math.PI / 2 + way + turn, 0); V.vx = -Math.cos(way) * 130; V.vz = Math.sin(way) * 130;
      for (let i = 0; i < 90; i++) { V.x += V.vx * D; V.z += V.vz * D; hitWalls(V, H, W, noTouch(T)); expect(V.x).toBeGreaterThan(0); }
    }
  });
  it('a post that catches less than a hand of the car\'s corner pushes it aside; the middle of the nose stops it', () => {
    const run = (catches: number) => { const V = launch(STD.hw - catches, -8, 0, 30), W = hashWalls([[[0, 0], [-20, 0]]]), T = noTouch(); let hit = 0; for (let i = 0; i < 60; i++) { V.x += V.vx * D; V.z += V.vz * D; hit = Math.max(hit, hitWalls(V, STD, W, noTouch(T))); } return { V, hit }; };
    for (const c of [.01, .05, .09]) { const { V, hit } = run(c); expect(hit, String(c)).toBeLessThan(1); expect(V.vz, String(c)).toBeGreaterThan(29); expect(V.x).toBeGreaterThan(STD.hw - 1e-6); }
    const { V, hit } = run(.9); expect(hit).toBeGreaterThan(25); expect(V.z).toBeLessThan(0);
  });
});

describe('a car along the walls of the circuits', () => {
  beforeAll(() => { setTrackDir(path.resolve(process.cwd(), 'public/strip/tracks')); });
  const cross = (ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number): boolean => { const o = (px: number, pz: number, qx: number, qz: number, rx: number, rz: number) => (qx - px) * (rz - pz) - (qz - pz) * (rx - px); return o(ax, az, bx, bz, cx, cz) * o(ax, az, bx, bz, dx, dz) < 0 && o(cx, cz, dx, dz, ax, az) * o(cx, cz, dx, dz, bx, bz) < 0; };
  it('nobody ends up behind them, thrown about at up to 130 m/s', () => {
    const r = seededRandom(11), T = noTouch(); let hits = 0;
    for (const t of TRACKS) {
      const track = readTrackSync(t.id), walls = zoneWalls({ kind: 'track', track }), W = hashWalls(walls), [ox, oz] = track.offset, pts = track.centre.pts;
      for (let k = 0; k < 60; k++) {
        const p = pts[Math.floor(r() * pts.length)], { P, H } = anyCar(r), way = r() * 6.283, u = 20 + r() * 110, V = launch(p[0] + ox, p[1] + oz, r() * 6.283, 0, P); V.vx = Math.sin(way) * u; V.vz = Math.cos(way) * u; V.w = r() * 8 - 4;
        for (let i = 0; i < 90; i++) {
          const x0 = V.x, z0 = V.z; V.x += V.vx * D; V.z += V.vz * D; V.h += V.w * D; if (hitWalls(V, H, W, noTouch(T)) > 0) hits++;
          for (const w of walls) for (let j = 1; j < w.length; j++) { const a = w[j - 1], b = w[j]; if (Math.abs(a[0] - V.x) > 40 && Math.abs(b[0] - V.x) > 40 && (a[0] - V.x) * (b[0] - V.x) > 0) continue; if (cross(x0, z0, V.x, V.z, a[0], a[1], b[0], b[1])) throw new Error(`${t.id} run ${k} step ${i}: through ${a} to ${b} at ${speed(V).toFixed(0)} m/s`); }
        }
      }
    }
    expect(hits).toBeGreaterThan(300);
  }, 60000);
  // on the inside of a bend tighter than the wall stands off the road the wall's line folded over itself, and where two roads cross or a hairpin's legs part two ends ran over each other: 21 m/s came down to 4 at the Nurburgring, to .5 at Spa (tools/tracks/walls.py)
  it('a car that leans on the wall is not caught at a corner of it', () => {
    const P = stock(FLEET_SPECS.ronin), T = noTouch(), caught: string[] = []; let leant = 0;
    const L = -1, X = 1, left = [['nurburgring', 1003, 60], ['nurburgring', 871, 60], ['monaco', 1826, 60], ['spa', 6695, 60], ['suzuka', 318, 16]] as const, ends = [['silverstone', X, 1646], ['suzuka', L, 840], ['suzuka', X, 851], ['suzuka', X, 3220], ['suzuka', L, 3231], ['monaco', X, 1921], ['monaco', L, 1142], ['nurburgring', X, 1370]] as const;
    for (const [id, side, at, from] of [...left.map(([id, at, from]) => [id, L, at, from] as const), ...ends.map(([id, side, at]) => [id, side, at, 60] as const)]) {
      const zone = { kind: 'track', track: readTrackSync(id) } as const, R = zoneRoads(zone)[0], route = roadRoute(R), G = zoneGround(zone), W = hashWalls(zoneWalls(zone)), aim = { x: 0, z: 0 }, wide = side * R.width / 2;
      for (const v of [12, 16, 20]) for (let s0 = at - from; s0 < at - from / 2; s0 += from / 10) {
        const p = routePoint(route, s0), V = launch(p.x - p.tz * (wide + side * 2.2), p.z + p.tx * (wide + side * 2.2), Math.atan2(p.tx, p.tz), v, P), I = { ...NO_INPUT }; let s = s0, was = v, since = 99; V.gear = 3;
        for (let i = 0; i < 120 * 8 && s < at + 9; i++) {
          s = routeProgress(route, V.x, V.z, s, 40).s; const c = routePoint(route, s + 5 + speed(V) * .35), on = s > at - 9; aim.x = c.x - c.tz * (wide + side * 6); aim.z = c.z + c.tx * (wide + side * 6); // the wheel towards a place behind the wall
          I.steer = Math.max(-1, Math.min(1, steerFor(P, V, 2 * Math.sin(Math.atan2(aim.x - V.x, aim.z - V.z) - V.h) / Math.max(4, Math.hypot(aim.x - V.x, aim.z - V.z))))); I.fwd = V.u < v ? .6 : .1;
          standOn(V, G, axlesOf(P)); stepVehicle(V, I, D, false); const hit = hitWalls(V, P.hull, W, noTouch(T)) > 0; if (hit) { syncBody(V); if (on) leant++; }
          if (on && since < 12 && was > 8 && speed(V) < was / 2) caught.push(`${id} ${side < 0 ? 'left' : 'right'} at ${s.toFixed(0)} m: ${was.toFixed(1)} to ${speed(V).toFixed(1)} m/s`); since = hit ? 0 : since + 1; was = speed(V);
        }
      }
    }
    expect(leant).toBeGreaterThan(1000); expect(caught).toEqual([]);
  }, 60000);
  // flat out, wide over the grass and along the outside wall, was 1.27 and 1.32 s quicker here than the best clean way, from 200 m before the bend to 260 m after it
  it('the outside wall takes nobody round a bend quicker than the brakes do', () => {
    const P = stock(FLEET_SPECS.ronin), K = { effort: .96, wander: 0, slip: 0, line: 1, react: 0, guard: false }, T = noTouch(), aim = { x: 0, z: 0 }; type Ride = { a: number; b: number; o: number; cap: number; slow: number; push: number };
    for (const [ev, near] of [['drylagoon_x', 3108], ['harbour_gp', 3007]] as const) {
      const track = readTrackSync(ev === 'harbour_gp' ? 'monaco' : 'laguna'), zone = { kind: 'track', track } as const, route = routeFor(ev), half = track.centre.width / 2, c = courseOf(route, half * 2), G = zoneGround(zone), W = hashWalls(zoneWalls(zone)), B = bends(route).find(b => Math.abs(b.a - near) < 2)!;
      // the best of the computer's drivers, alone; on a ride another hand has the wheel: at the wall, `o` m right of the middle of the road, and the gas down but for a touch of the brakes (`cap`) before the bend
      const drive = (from: Vehicle | null, s: number, to: number, w?: Ride) => {
        const A = makeAI({ s }), M: Rival = { ...seat(A, P, 5), K, grip: 1, wait: 0, V: { ...(from ?? makeVehicle(P)) } }, V = M.V; if (from) Object.assign(V, copyState(from)); else { spot(c, s, 0, aim); resetVehicle(V, aim.x, aim.z, Math.atan2(c.tx[Math.round(s / c.ds)], c.tz[Math.round(s / c.ds)])); } A.x = V.x; A.z = V.z; A.v = M.v = V.u; let t = 0;
        const pack = new Pack(c, [M], {
          ground: () => { if (w && A.s >= w.a && A.s < w.b) { const v = Math.max(0, V.u), over = A.s < w.slow && v > w.cap; spot(c, A.s + 5 + v * .42, w.o, aim); M.I.steer = Math.max(-1, Math.min(1, steerFor(P, V, 2 * Math.sin(Math.atan2(aim.x - V.x, aim.z - V.z) - V.h) / Math.max(4, Math.hypot(aim.x - V.x, aim.z - V.z))) + (V.hit > 0 ? Math.sign(w.o) * w.push : 0))); M.I.fwd = over ? 0 : 1; M.I.back = over ? 1 : 0; } standOn(V, G, axlesOf(P)); },
          road: () => { V.hit = hitWalls(V, P.hull, W, noTouch(T)); if (V.hit > 0) syncBody(V); return V.hit; } });
        for (; A.s < to && t < 60; t += D) pack.step(D, null); return { t, V };
      };
      const len = B.b - B.a, from = B.a - 200, to = B.b + 260, { V } = drive(null, from - 600, from), clean = drive(V, from, to).t; let wall = Infinity;
      for (const cap of [28, 36, 80]) for (const lead of [90, 50]) for (const tail of [0, 35]) for (const over of [2.6, 4.5]) for (const push of [0, .2]) wall = Math.min(wall, drive(V, from, to, { a: B.a - lead, b: B.b + tail, o: -Math.sign(B.turn) * (half + over), cap, slow: B.a + len * .3, push }).t);
      expect(clean, ev).toBeLessThan(30); expect(wall - clean, `${ev}: ${clean.toFixed(2)} s on the road, ${wall.toFixed(2)} s along the wall`).toBeGreaterThan(.1);
    }
  }, 60000);
});

describe('a car against another', () => {
  it('no hit adds energy, and none is lost track of: momentum is kept', () => {
    const r = seededRandom(5), T = noTouch(); let hits = 0;
    for (let k = 0; k < 5000; k++) {
      const { P, H } = anyCar(r), o = anyCar(r), m2 = o.P.mass, V = launch(r() * 5 - 2.5, r() * 9 - 4.5, r() * 6.283, r() * 60, P), A = box({ h: r() * 6.283, v: r() * 60 - 5, hull: o.H, sx: r() * 4 - 2, sz: r() * 4 - 2 }); V.vx += r() * 10 - 5; V.w = r() * 6 - 3;
      const ax = () => Math.sin(A.h) * A.v + A.sx, az = () => Math.cos(A.h) * A.v + A.sz, E = () => .5 * P.mass * (V.vx ** 2 + V.vz ** 2) + .5 * P.Iz * V.w ** 2 + .5 * m2 * (ax() ** 2 + az() ** 2);
      const e0 = E(), px = P.mass * V.vx + m2 * ax(), pz = P.mass * V.vz + m2 * az(), size = Math.hypot(px, pz) + 1; if (!(boxPair(V, H, A, 1 / m2, CAR_MU, noTouch(T)) > 0)) continue; hits++;
      expect(E()).toBeLessThanOrEqual(e0 * (1 + 1e-9)); expect(Math.hypot(P.mass * V.vx + m2 * ax() - px, P.mass * V.vz + m2 * az() - pz) / size).toBeLessThan(1e-9);
    }
    expect(hits).toBeGreaterThan(1500);
  });
  it('met head on a car is stopped and shoved back: the speed it drives at never turns round', () => {
    for (const [u, v, off] of [[15, 5, 0], [30, 12, .4], [50, 20, -.8], [90, 5, 0], [20, 0, .3]] as const) {
      const V = launch(off, 0, 0, u), A = box({ z: 4.5, h: Math.PI, v }), T = noTouch(), hit = boxPair(V, STD, A, 1 / 1500, CAR_MU, T);
      expect(hit, String(u)).toBeCloseTo(u + v, 6); expect(A.v, String(u)).toBe(0); expect(A.sz, String(u)).toBeCloseTo(-T.jz / 1500 - v, 6); expect(A.sz, String(u)).toBeGreaterThan(5);
    }
    // where the push is less than its own speed it only slows, and from behind it is driven on
    for (const [z, h, v, more] of [[4.5, Math.PI, 40, false], [4.5, 0, 10, true]] as const) { const V = launch(0, 0, 0, 20), A = box({ z, h, v }), T = noTouch(); boxPair(V, STD, A, 1 / 1500, CAR_MU, T); expect(A.v > v).toBe(more); expect(A.v).toBeGreaterThan(0); expect(Math.hypot(A.sx, A.sz)).toBeLessThan(1e-9); }
    const r = seededRandom(9), T = noTouch(); let hits = 0;
    for (let k = 0; k < 3000; k++) { const { P, H } = anyCar(r), o = anyCar(r), V = launch(r() * 5 - 2.5, r() * 9 - 4.5, r() * 6.283, r() * 60, P), A = box({ h: r() * 6.283, v: r() * 40, hull: o.H }); if (boxPair(V, H, A, 1 / o.P.mass, CAR_MU, noTouch(T)) > 0) hits++; expect(A.v).toBeGreaterThanOrEqual(0); }
    expect(hits).toBeGreaterThan(700);
  });
  it('a heavy car pushes harder than a light one', () => {
    const rear = [1000, 1500, 2600].map(mass => { const V = launch(0, 0, 0, 30, { ...CAMRY, mass }), A = box({ x: .2, z: 5.2, v: 10 }), T = noTouch(); for (let i = 0; i < 40; i++) { V.x += V.vx * D; V.z += V.vz * D; boxPair(V, STD, A, 1 / 1500, CAR_MU, T); A.z += A.v * D; } expect(T.hit).toBeCloseTo(20, 0); expect(A.v).toBeGreaterThan(V.vz); return V.vz; });
    expect(rear[0]).toBeLessThan(rear[1] - 1); expect(rear[1]).toBeLessThan(rear[2] - 1);
    // side-on into a car standing across the road: it is shoved along, and the heavier the car the less it is slowed
    const side = [1000, 1500, 2600].map(mass => { const V = launch(0, 0, 0, 10, { ...CAMRY, mass, Iz: CAMRY.Iz * mass / CAMRY.mass }), A = box({ z: 4, h: Math.PI / 2 }), T = noTouch(); let u = 0; for (let i = 0; i < 240; i++) { stepVehicle(V, NO_INPUT, D, false); slideCar(A, D); boxPair(V, STD, A, 1 / 1500, CAR_MU, noTouch(T)); syncBody(V); if (i === 14) u = V.u; } expect(A.z).toBeGreaterThan(4.2); return u; });
    expect(side[0]).toBeGreaterThan(0); expect(side[1]).toBeGreaterThan(side[0] + .5); expect(side[2]).toBeGreaterThan(side[1] + .5);
  });
  it('two cars side by side rub and do not crash, and one that catches a bumper by a hand slides past it', () => {
    for (const lean of [.02, .06]) { const V = launch(0, 0, 0, 20), A = box({ x: 2.1, z: -2, h: -lean, v: 20 }), T = noTouch(); let rubs = 0, hard = 0; for (let i = 0; i < 240; i++) { stepVehicle(V, { ...NO_INPUT, fwd: .6 }, D, false); A.x += Math.sin(A.h) * A.v * D; A.z += Math.cos(A.h) * A.v * D; slideCar(A, D); const hit = boxPair(V, STD, A, 1 / 1500, CAR_MU, noTouch(T)); syncBody(V); if (hit > 0) rubs++; hard = Math.max(hard, hit); } expect(rubs, String(lean)).toBeGreaterThan(20); expect(hard, String(lean)).toBeLessThan(2); expect(V.u).toBeGreaterThan(19); }
    const V = launch(0, 0, 0, 30), A = box({ x: STD.hw + .95 - .05, z: 8, v: 10 }), T = noTouch(); let hit = 0; for (let i = 0; i < 120; i++) { V.x += V.vx * D; V.z += V.vz * D; A.z += A.v * D; hit = Math.max(hit, boxPair(V, STD, A, 1 / 1500, CAR_MU, noTouch(T))); } expect(hit).toBeLessThan(1); expect(V.vz).toBeGreaterThan(29);
  });
  it('two that meet head on at 190 m/s stay on their own sides', () => {
    for (let k = 0; k < 21; k++) for (const off of [0, .5, 1.2]) { const V = launch(off, 0, 0, 100), A = box({ z: 20 + k / 21 * 190 * D, h: Math.PI, v: 90 }), T = noTouch(); let hit = 0; for (let i = 0; i < 40; i++) { V.x += V.vx * D; V.z += V.vz * D; A.x += (Math.sin(A.h) * A.v + A.sx) * D; A.z += (Math.cos(A.h) * A.v + A.sz) * D; hit = Math.max(hit, boxPair(V, STD, A, 1 / 1500, CAR_MU, noTouch(T))); if (off === 0) expect(V.z).toBeLessThan(A.z); } expect(hit).toBeGreaterThan(150); }
  });
  it('a car shoved sideways scrubs to a stop on its tyres, the same in one long step as in many', () => {
    const many = box({ sx: 3, sz: -4 }), once = box({ sx: 3, sz: -4 }), quick = box({ sx: 1 }); for (let i = 0; i < 30; i++) slideCar(many, D); slideCar(once, 30 * D); expect(once.x).toBeCloseTo(many.x, 9); expect(once.sz).toBeCloseTo(many.sz, 9); expect(Math.hypot(once.sx, once.sz)).toBeCloseTo(5 - 8 * .25, 9);
    slideCar(quick, 10); expect([quick.sx, quick.sz]).toEqual([0, 0]); expect(quick.x).toBeCloseTo(1 / 16, 9);
  });
  it('a thing that cannot move (a house in the town) takes the whole of the blow', () => {
    const V = launch(0, 0, 0, 20), A = box({ z: 15, hull: { hl: 5, hw: 5 } }), T = noTouch(); for (let i = 0; i < 120; i++) { V.x += V.vx * D; V.z += V.vz * D; boxPair(V, STD, A, 0, WALL_MU, noTouch(T)); } expect([A.x, A.z, A.v, A.sx, A.sz]).toEqual([0, 15, 0, 0, 0]); expect(V.z).toBeLessThan(10 - STD.hl + 1e-6); expect(V.vz).toBeLessThanOrEqual(0);
    // a row of houses is one wall: the next one's near corner does not catch a car leaning on the last
    for (const step of [1, -1]) { const V2 = launch(5 + STD.hw + .01, 0, 0, 30), row = Array.from({ length: 30 }, (_, i) => box({ z: i * 8, hull: { hl: 4, hw: 5 } })); if (step < 0) row.reverse(); let hard = 0, rubs = 0; for (let i = 0; i < 360; i++) { stepVehicle(V2, { ...NO_INPUT, fwd: 1, steer: .1 }, D, false); let hit = 0; for (const b of row) hit = Math.max(hit, boxPair(V2, STD, b, 0, WALL_MU, noTouch(T))); syncBody(V2); if (hit > 0 && rubs++) hard = Math.max(hard, hit); } expect(rubs).toBeGreaterThan(100); expect(hard).toBeLessThan(.5); expect(V2.u).toBeGreaterThan(30); }
  });
});

describe('a place to stand', () => {
  const W = hashWalls([[[0, -50], [0, 50]]]);
  it('is free with room to the walls and to other cars, and not without', () => {
    expect(boxFree(STD.hw + .31, 0, 0, STD, W, [])).toBe(true); expect(boxFree(STD.hw + .29, 0, 0, STD, W, [])).toBe(false); expect(boxFree(STD.hl + .29, 0, Math.PI / 2, STD, W, [])).toBe(false); expect(boxFree(0, 60, Math.PI / 2, STD, W, [])).toBe(true); expect(boxFree(0, 0, 0, STD, W, [])).toBe(false);
    const A = box({ x: 20 }); expect(boxFree(20, STD.hl + 2.4 + 2.01, 0, STD, W, [A])).toBe(true); expect(boxFree(20, STD.hl + 2.4 + 1.9, 0, STD, W, [A])).toBe(false); expect(boxFree(20, 0, 0, STD, W, [A], 0, 0)).toBe(false);
  });
  it('is not free in the way of a car that is coming', () => {
    const A = box({ x: 20, z: -30, v: 20 }); expect(boxFree(20, 0, 0, STD, W, [A])).toBe(false); expect(boxFree(20, 12, 0, STD, W, [A])).toBe(true); expect(boxFree(20, -40, 0, STD, W, [A])).toBe(true); expect(boxFree(24, -15, 0, STD, W, [A])).toBe(true);
    expect(boxFree(20, 0, 0, STD, W, [{ ...A, h: Math.PI }])).toBe(true);
  });
});

it('a touch is empty again when asked for', () => { const T: Touch = { hit: 3, slide: 2, x: 1, z: 1, jx: 5, jz: 5 }; expect(noTouch(T)).toBe(T); expect(T).toEqual({ hit: 0, slide: 0, x: 0, z: 0, jx: 0, jz: 0 }); });
