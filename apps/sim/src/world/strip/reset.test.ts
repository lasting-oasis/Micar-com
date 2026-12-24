import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { boxFree, hashWalls, type Box, type WallHash } from '../contact';
import { ARCHETYPES, EVENTS, STOCK_CFG, TUNE_DEF } from '../data';
import { LabWorld } from '../lab/race';
import { NO_INPUT, carParams, makeVehicle, resetVehicle, stepVehicle, type Vehicle } from '../physics';
import { axlesOf, standOn, type GroundMap } from '../surface';
import { HUB, TRACKS, routeFor, trackOfEvent, type TrackData } from './district';
import { readTrackSync, setTrackDir } from './districtNode';
import { clearOf, safePose, snapToRoad, snapToRoute } from './reset';
import { nearestRoadPoint, roadRoute, routePoint, routeProgress, type Pt, type RoadData, type Route } from './routes';
import { zoneGround, zoneRoads, zoneWalls } from './zone';

type Circuit = { track: TrackData; roads: RoadData[]; walls: WallHash; ground: GroundMap };
const circuits: Circuit[] = [];
beforeAll(() => { setTrackDir(path.resolve(process.cwd(), 'public/strip/tracks')); for (const { id } of TRACKS) { const track = readTrackSync(id), z = { kind: 'track', track } as const; circuits.push({ track, roads: zoneRoads(z), walls: hashWalls(zoneWalls(z)), ground: zoneGround(z)! }); } });
// the widest and longest of the fleet's classes: where it fits, the others do
const truck = (): Vehicle => makeVehicle(carParams(ARCHETYPES.truck, STOCK_CFG.perf, TUNE_DEF));
/** somewhere beside a route: `right` metres to the right of its line, turned by `turn` from the way it runs */
const beside = (V: Vehicle, r: Route, s: number, right: number, turn: number): void => { const p = routePoint(r, s); resetVehicle(V, p.x - p.tz * right, p.z + p.tx * right, Math.atan2(p.tx, p.tz) + turn); V.u = V.vx = 12; };
const parked = (r: Route, s: number, lane: number, v = 0): Box => { const p = routePoint(r, s), h = Math.atan2(p.tx, p.tz); return { x: p.x - p.tz * lane, z: p.z + p.tx * lane, h, v, hull: { hl: 2.4, hw: .95 }, sx: 0, sz: 0 }; };
const onAsphalt = (V: Vehicle, G: GroundMap): boolean => { standOn(V, G, axlesOf(V.P)); return V.on.every(s => s === 'asphalt'); };

describe('putting a car back on the road', () => {
  it('on a circuit it faces the way the circuit runs, whichever way it was going, on the asphalt and clear of the walls', () => {
    const V = truck();
    for (const c of circuits) { const r = roadRoute(c.roads[0]); for (let i = 0; i < 60; i++) for (let k = 0; k < 4; k++) {
      const s = r.len * i / 60; beside(V, r, s, (i % 7 - 3) * 3, k * Math.PI / 2); const { x, z } = V, was = nearestRoadPoint(x, z, c.roads); snapToRoad(V, c.roads, clearOf(V.P.hull, c.walls, []));
      const now = nearestRoadPoint(V.x, V.z, c.roads), where = `${c.track.id} ${i} ${k}`; expect(Math.sin(V.h) * now.tx + Math.cos(V.h) * now.tz, where).toBeGreaterThan(.99);
      if (k % 2) expect(Math.hypot(V.x - x, V.z - z) - Math.hypot(was.x - x, was.z - z), where).toBeLessThan(9); else expect(routeProgress(r, V.x, V.z, s, 40).d, where).toBeLessThan(1e-6); expect(V.u, where).toBe(0); expect(onAsphalt(V, c.ground), where).toBe(true); expect(boxFree(V.x, V.z, V.h, V.P.hull, c.walls, []), where).toBe(true);
    } }
  });
  it('where a circuit crosses itself or runs beside itself, it goes back to the leg it was on and not to the nearest: from anywhere between the walls when it faces about along it, and from the tarmac when it has spun right round', () => {
    const V = truck(), wrong: string[] = []; let near = 0;
    for (const c of circuits) { const r = roadRoute(c.roads[0]), half = c.roads[0].width / 2, own = (x: number, z: number, at: number): boolean => routeProgress(r, x, z, at, 40).d < .01;
      for (let at = 0; at < r.len; at += ['suzuka', 'monaco', 'silverstone'].includes(c.track.id) ? 8 : 48) for (const right of [-half - 2.5, -half + 1, 0, half - 1, half + 2.5]) for (const turn of Math.abs(right) < half ? [0, at % 16 ? .25 : -.25, Math.PI] : [0, at % 16 ? .25 : -.25]) {
        beside(V, r, at, right, turn); const was = nearestRoadPoint(V.x, V.z, c.roads); if (!own(was.x, was.z, at)) near++;
        snapToRoad(V, c.roads, () => true); if (!own(V.x, V.z, at)) wrong.push(`${c.track.id} at ${at} m, ${right} m right of the middle, turned ${turn}`);
      } }
    expect(near).toBeGreaterThan(50); expect(wrong).toEqual([]); // the nearest road alone was the other leg that often
  });
  // the way it faces is a guess: spun by 60 to 120 degrees it faced along the other road at every second place about Suzuka's crossing, where the two cross at 60
  it('driving free, R puts it back on the leg it came by, whichever way it has spun there; on the other one only once it has driven on along that', () => {
    const wrong: string[] = []; let asked = 0; for (const [id, places] of [['suzuka', [[840, 885], [3210, 3265]]], ['monaco', [[1910, 1960], [2045, 2095]]]] as const) {
      const w = new LabWorld({ circuit: id }), V = w.D.V, R = w.S.runner, r = roadRoute(zoneRoads(w.zone)[0]), at = (s: number, right: number, turn = 0): void => { const p = routePoint(r, s); V.x = p.x - p.tz * right; V.z = p.z + p.tx * right; V.h = Math.atan2(p.tx, p.tz) + turn; };
      const come = (from: number, to: number, right: number): void => { const p = routePoint(r, from); resetVehicle(V, p.x, p.z, Math.atan2(p.tx, p.tz)); for (let s = from; s <= to; s += .5) { at(s, right); R.postStep(1 / 120); } };
      const back = (s: number, what: string): void => { R.postStep(1 / 120); R.toRoad(); asked++; const q = routeProgress(r, V.x, V.z, s, 40), p = routePoint(r, q.s); if (q.d > .01 && q.d > 3.01 || Math.sin(V.h) * p.tx + Math.cos(V.h) * p.tz < .99) wrong.push(`${id} at ${s} m, ${what}`); };
      for (const [a, b] of places) for (let s = a; s <= b; s += 5) for (const right of [-7, 0, 7]) for (let turn = -150; turn <= 180; turn += 30) { come(s - 40, s, right); at(s, right, turn / 57.29578); back(s, `${right} m right of the middle, turned ${turn}`); }
    }
    // at the crossing it turns into the other road and spins 30 m on: that is the road it is on now
    const w = new LabWorld({ circuit: 'suzuka' }), V = w.D.V, R = w.S.runner, r = roadRoute(zoneRoads(w.zone)[0]); let p = routePoint(r, 820); resetVehicle(V, p.x, p.z, Math.atan2(p.tx, p.tz));
    for (const [a, b] of [[820, 860], [3240, 3270]]) for (let s = a; s <= b; s += .5) { p = routePoint(r, s); V.x = p.x; V.z = p.z; V.h = Math.atan2(p.tx, p.tz); R.postStep(1 / 120); }
    V.h += Math.PI / 2; R.toRoad(); expect(routeProgress(r, V.x, V.z, 3270, 40).d).toBeLessThan(3.01);
    expect(asked).toBeGreaterThan(1000); expect(wrong).toEqual([]);
  });
  it('in every race it goes back to the route, no further on than it had come, facing the way the race runs', () => {
    const V = truck(); for (const e of EVENTS) {
      const c = circuits.find(q => q.track.id === trackOfEvent(e.id))!, r = routeFor(e.id);
      for (let i = 0; i < 60; i++) { const at = r.len * i / 60; beside(V, r, at, i % 2 ? 9 : -9, i); const s = snapToRoute(V, r, at, clearOf(V.P.hull, c.walls, [])), p = routePoint(r, at); expect(s).toBe(at); expect(V.h).toBeCloseTo(Math.atan2(p.tx, p.tz), 9); expect(onAsphalt(V, c.ground), `${e.id} ${i}`).toBe(true); }
    }
  });
  it('never on another car or in a wall, and never ahead: beside the place, then further and further back, on asphalt', () => {
    const V = truck(); for (const c of circuits) {
      const r = roadRoute(c.roads[0]); for (let i = 0; i < 60; i++) {
        const at = r.len * i / 60, others = [0, 3, -3].map(l => parked(r, at, l)), free = clearOf(V.P.hull, c.walls, others), s = snapToRoute(V, r, at, free), where = `${c.track.id} ${i}`;
        expect(at - s, where).toBeGreaterThanOrEqual(6); expect(at - s, where).toBeLessThanOrEqual(18); expect(boxFree(V.x, V.z, V.h, V.P.hull, c.walls, others), where).toBe(true); expect(onAsphalt(V, c.ground), where).toBe(true);
        expect(snapToRoute(V, r, at, clearOf(V.P.hull, c.walls, [others[1]])), where).toBe(at); expect(boxFree(V.x, V.z, V.h, V.P.hull, c.walls, [others[1]]), where).toBe(true); expect(onAsphalt(V, c.ground), where).toBe(true); // one car alone, on the right: there is room on the left of it
      }
    }
  });
  it('out of the way of a car that comes from behind', () => {
    const c = circuits.find(q => q.track.id === 'monza')!, r = roadRoute(c.roads[0]), at = 300, V = truck(), rival = parked(r, at - 40, 2.7, 45), pose = safePose({ route: r, s: at, dir: 1, lanes: [0, 3, -3], free: clearOf(V.P.hull, c.walls, [rival]) });
    const p = routePoint(r, at); expect(pose.s).toBe(at); expect((pose.x - p.x) * -p.tz + (pose.z - p.z) * p.tx).toBeCloseTo(-3, 6);
  });
  it('with no room anywhere it is the place itself, so that asking always does something; and behind the start there is nothing on a sprint, and the end of the lap before on a circuit', () => {
    const line: Route = { pts: [[0, 0], [0, 300]], cum: [0, 300], len: 300, loop: false, cps: [0, 300] }, asked: number[] = [], full = (_x: number, z: number): boolean => { asked.push(z); return false; };
    expect(safePose({ route: line, s: 200, dir: 1, lanes: [0, 3], free: full })).toEqual({ x: 0, z: 200, h: 0, s: 200 }); expect(asked[0]).toBe(200); expect(Math.min(...asked)).toBe(140); expect(Math.max(...asked)).toBe(200);
    expect(safePose({ route: line, s: 10, dir: 1, lanes: [0], free: (_x, z) => z < 5 }).s).toBe(4); expect(safePose({ route: line, s: 4, dir: 1, lanes: [0], free: (_x, z) => z < 1 })).toEqual({ x: 0, z: 0, h: 0, s: 0 });
    const c = circuits[0], r = roadRoute(c.roads[0]), p = routePoint(r, r.len - 2), q = safePose({ route: r, s: 4, dir: 1, lanes: [0], free: (x, z) => Math.hypot(x - p.x, z - p.z) < 1 }); expect(q.s).toBe(-2);
  });
  it('on a road that is driven both ways, in the lane on the right of the way it faces, all round the paddock', () => {
    const V = truck(), W = hashWalls(HUB.walls), road = HUB.roads.find(q => q.loop)!, r = roadRoute(road), run = (s: number): Pt => { const a = routePoint(r, s - 8), b = routePoint(r, s + 8), L = Math.hypot(b.x - a.x, b.z - a.z); return [(b.x - a.x) / L, (b.z - a.z) / L]; };
    for (let at = 0; at < r.len; at += 2) for (const turn of [.4, Math.PI - .4]) {
      const p = routePoint(r, at), [tx, tz] = run(at); resetVehicle(V, p.x, p.z, Math.atan2(tx, tz) + turn); snapToRoad(V, [road], clearOf(V.P.hull, W, []));
      const dir = turn < 1 ? 1 : -1, right = (V.x - p.x) * -tz * dir + (V.z - p.z) * tx * dir; expect(dir * (Math.sin(V.h) * tx + Math.cos(V.h) * tz), `${at} m`).toBeGreaterThan(.85); expect(right, `${at} m`).toBeGreaterThan(2.8); expect(right, `${at} m`).toBeLessThan(3.21);
    }
  });
  it('there it goes back, too, for a car in its place, away from where it was heading', () => {
    const road: RoadData = { id: 'r', pts: [[0, 0], [0, 400]], loop: false, width: 12 }, r = roadRoute(road), V = truck(), W = hashWalls([]);
    for (const [turn, z] of [[0, 188], [Math.PI, 212]] as const) { const lane = turn ? -3.2 : 3.2; beside(V, r, 200, lane, turn); const there = parked(r, 200, lane); snapToRoad(V, [road], clearOf(V.P.hull, W, [there])); expect(V.z).toBeCloseTo(z, 6); expect(V.x).toBeCloseTo(-lane, 6); }
  });
});

describe('a car put back is a car at rest', () => {
  const SQ: Pt[] = [[0, 0], [100, 0], [100, 100], [0, 100]], open = (): boolean => true;
  it('stopped on the road, facing along it', () => {
    const roads: RoadData[] = [{ id: 'ring', pts: SQ, loop: true, width: 12 }];
    const p = routePoint(roadRoute(roads[0]), 150);
    const V = makeVehicle(carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF));
    resetVehicle(V, p.x - p.tz * 5, p.z + p.tx * 5, Math.atan2(p.tx, p.tz) + 0.1); V.u = 10;
    snapToRoad(V, roads, open);
    const q = nearestRoadPoint(V.x, V.z, roads);
    expect(V.u).toBe(0); expect(Math.hypot(V.x - q.x, V.z - q.z)).toBeCloseTo(3.2, 6);
    expect(Math.abs(Math.cos(V.h - Math.atan2(q.tx, q.tz)))).toBeGreaterThan(0.99);
  });
  it('leaves nothing of the old drive under way: only what the bottle has left, and the counts of the run', () => {
    const roads: RoadData[] = [{ id: 'ring', pts: SQ, loop: true, width: 12 }], P = carParams(ARCHETYPES.sports, { ...STOCK_CFG.perf, turbo: 2, nos: 1 }, TUNE_DEF), V = makeVehicle(P);
    let seen = 0; for (let i = 0; i < 900 && seen < 1; i++) { stepVehicle(V, { ...NO_INPUT, fwd: 1, steer: .4, nos: true }, 1 / 120, false); if (V.shift > 0 && V.bov > .1 && V.nosFires) seen++; }
    expect(seen).toBe(1); expect(V.shift).toBeGreaterThan(0); expect(V.u).toBeGreaterThan(5); const nos = V.nos; // half way through a gear change, blowing off, some of the bottle gone
    snapToRoad(V, roads, open);
    const fresh = makeVehicle(P); resetVehicle(fresh, V.x, V.z, V.h);
    const kept = { nos, odo: V.odo, nosFires: V.nosFires, perfectN: V.perfectN, top: V.top, placed: V.placed, nosDry: V.nosDry, nosFree: V.nosFree };
    expect(V).toEqual({ ...fresh, ...kept }); expect(V.nos).toBeLessThan(P.nos.cap);
  });
});
