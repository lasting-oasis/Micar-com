import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { bodyOf, makeAI, sendOn, stepAI, separateAIs, setWallZone, zoneWallHash, collideWalls, collideCar } from './ai';
import { buildRoute, nearestRoadPoint, roadRoute, routePoint, type Pt, type Route } from './routes';
import { HUB } from './district';
import { setTrackDir, readTrackSync } from './districtNode';
import { zoneRoads, zoneWalls } from './zone';
import { NO_INPUT, makeVehicle, carParams, resetVehicle, stepVehicle } from '../physics';
import { ARCHETYPES, STOCK_CFG, TUNE_DEF } from '../data';
import { boxFree, noTouch } from '../contact';

const car = () => makeVehicle(carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF));
const roadDist = (x: number, z: number) => { const q = nearestRoadPoint(x, z, HUB.roads); return Math.hypot(q.x - x, q.z - z); };
const WALL: Pt[][] = [[[0, -50], [0, 50]]];
setTrackDir(path.resolve(process.cwd(), 'public/strip/tracks'));

describe('strip AI and collisions', () => {
  it('separateAIs pushes two overlapping cars apart', () => { const a = makeAI({ x: 0, z: 0 }), b = makeAI({ x: 1, z: 0 }); separateAIs([a, b]); expect(b.x - a.x).toBeGreaterThan(3.7); });
  it('collideWalls pushes a car out of a wall and bounces it', () => {
    const V = car(); resetVehicle(V, 0.5, 0, 0); V.vx = -10; V.vz = 0; V.u = 0;
    const hit = collideWalls(V, WALL); expect(hit).toBeGreaterThan(0); expect(V.x).toBeGreaterThan(.98 - 1e-6); expect(V.vx).toBeGreaterThan(0);
  });
  it('no hit on open tarmac', () => { const V = car(); resetVehicle(V, 20, 0, 0); V.vx = -10; expect(collideWalls(V, WALL)).toBe(0); });
  it('the circuit cells are fenced', () => {
    const track = readTrackSync('bathurst'), b = track.bounds, [ox, oz] = track.offset;
    const V = car(); resetVehicle(V, b.minX + ox + 0.5, (b.minZ + b.maxZ) / 2 + oz, 0); V.vx = -10; V.vz = 0;
    expect(collideWalls(V, zoneWalls({ kind: 'track', track }))).toBeGreaterThan(0);
  });
  it("Suzuka's crossing has no wall", () => {
    const track = readTrackSync('suzuka'), pts = track.centre.pts, [ox, oz] = track.offset, n = pts.length;
    let bi = 0, bj = 0, bd = Infinity;
    for (let i = 0; i < n; i++) for (let j = i + 16; j < n; j++) { const d = Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]); if (n - (j - i) > 15 && d < bd) { bd = d; bi = i; bj = j; } }
    expect(bd).toBeLessThan(3); expect(bj - bi).toBeGreaterThan(15);
    const walls = zoneWalls({ kind: 'track', track });
    for (const sg of [1, -1]) {
      const V = car(); resetVehicle(V, pts[bi][0] + ox, pts[bi][1] + oz, 0); V.vx = 0.1 * sg; V.vz = 0.1 * sg;
      const x0 = V.x, z0 = V.z; expect(collideWalls(V, walls)).toBe(0); expect(V.x).toBe(x0); expect(V.z).toBe(z0);
    }
  });
  it('collideCar stuns the AI and bounces the player', () => { const V = car(); resetVehicle(V, 0, 0, 0); V.vz = 15; V.u = 15; const A = makeAI({ x: 0, z: 2.5, h: 0, v: 0 }); const imp = collideCar(V, A); expect(imp).toBeGreaterThan(0); expect(A.stun).toBeGreaterThan(0); expect(V.vz).toBeLessThan(15); });
  it("collideCar feels the other car's own size and weight, and says how fast it slides along it", () => {
    const hit = (o: Partial<Parameters<typeof makeAI>[0]>) => { const V = car(), A = makeAI({ z: 4.4, ...o }); resetVehicle(V, 0, 0, 0); V.vz = V.u = 20; const r = collideCar(V, A); return { r, vz: V.vz, v: A.v }; };
    const light = hit({ mass: 900 }), heavy = hit({ mass: 2600 }); expect(light.vz).toBeGreaterThan(heavy.vz + 4); expect(light.v).toBeGreaterThan(heavy.v + 4); expect(hit({ hull: { hl: 1.36, hw: .8 } }).r).toBe(0); expect(hit({ hull: { hl: 3, hw: 1 } }).r).toBeCloseTo(20, 6);
    const V = car(), A = makeAI({ x: 1.95, z: 0, v: 20 }), T = noTouch(); resetVehicle(V, 0, 0, 0); V.vz = V.u = 30; V.vx = .3; expect(collideCar(V, A, T)).toBeCloseTo(.3, 6); expect(T.slide).toBeCloseTo(10, 6); expect(A.stun).toBe(0);
  });
  it('a shoved car slides, scrubs to rest, and goes no further than a wall; and neither does the one that shoves it', () => {
    const far = (wall: number) => { setWallZone([[[wall, -50], [wall, 50]]]); const A = makeAI({ hold: true, sx: 6 }); for (let i = 0; i < 240; i++) stepAI(A, 1 / 120, null, 1); return A; };
    expect(far(40).x).toBeCloseTo(36 / 16, 6); expect(far(40).sx).toBe(0); const at = far(2.5); expect(at.x).toBeGreaterThan(1.4); expect(at.x).toBeLessThanOrEqual(2.5 - .98); expect(Math.abs(at.sx)).toBe(0);
    for (const h of [0, Math.PI / 2]) { setWallZone([[[-50, 10], [50, 10]]]); const V = car(), A = makeAI({ z: 6, h, hold: true }); resetVehicle(V, 0, 0, 0); for (let i = 0; i < 600; i++) { stepVehicle(V, { ...NO_INPUT, fwd: 1 }, 1 / 120, false); collideWalls(V); collideCar(V, A); stepAI(A, 1 / 120, null, 1); } const half = h ? A.hull.hw : A.hull.hl; expect(A.z + half).toBeLessThan(10 + 1e-6); expect(A.z + half).toBeGreaterThan(9.7); expect(V.z + V.P.hull.hl).toBeLessThan(A.z - half + .02); }
    setWallZone([]);
  });
  it('hit head on, a car is shoved back and then drives on the way it was going: it never drives off backwards and never turns round', () => {
    const loop = roadRoute(HUB.roads[0]);
    for (const u of [0, 15, 30, 50]) for (const at of [40, 300, 560]) for (const off of [0, .9]) {
      const A = makeAI({ vmax: 13, route: loop, s: at, ...bodyOf('sedan') }), p0 = routePoint(loop, at), name = `${u} m/s at ${at} m, ${off} m off its middle`; A.x = p0.x - p0.tz * A.lane; A.z = p0.z + p0.tx * A.lane; A.h = Math.atan2(p0.tx, p0.tz); for (let i = 0; i < 360; i++) stepAI(A, 1 / 120, null, 1);
      if (u) { const V = car(), dx = Math.sin(A.h), dz = Math.cos(A.h), ahead = A.hull.hl + V.P.hull.hl - .02; resetVehicle(V, A.x + dx * ahead - dz * off, A.z + dz * ahead + dx * off, A.h + Math.PI); V.u = u; V.vx = -dx * u; V.vz = -dz * u; expect(collideCar(V, A), name).toBeGreaterThan(u); }
      let turned = 0, slowest = Infinity, back = 0; const s0 = A.s;
      for (let i = 0; i < 120 * 12; i++) { stepAI(A, 1 / 120, null, 1); const p = routePoint(loop, A.s + 14), d = Math.hypot(p.x - A.x, p.z - A.z); turned = Math.max(turned, Math.acos(Math.min(1, (Math.sin(A.h) * (p.x - A.x) + Math.cos(A.h) * (p.z - A.z)) / d))); slowest = Math.min(slowest, A.v); back = Math.max(back, s0 - A.s); }
      expect(slowest, name).toBeGreaterThanOrEqual(0); expect(turned, name).toBeLessThan(1.1); expect(back, name).toBeLessThanOrEqual(u * u / 16); expect(A.v, name).toBeGreaterThan(8); expect(A.s - s0, name).toBeGreaterThan(50); expect(roadDist(A.x, A.z), name).toBeLessThan(5);
    }
  });
  it('a racer thrown on from behind faster than the bend takes stays inside the walls of the circuit, and drives on', () => {
    let held = 0;
    for (const id of ['monaco', 'cota', 'nurburgring', 'spa'] as const) {
      const zone = { kind: 'track', track: readTrackSync(id) } as const, line = roadRoute(zoneRoads(zone)[0]); setWallZone(zoneWalls(zone));
      for (let s = 0; s < line.len; s += 230) for (const v of [60, 75]) {
        const p = routePoint(line, s), A = makeAI({ kind: 'racer', route: line, s, lane: 0, x: p.x, z: p.z, h: Math.atan2(p.tx, p.tz), v, vmax: 45, acc: 5, brk: 10, ...bodyOf('coupe') }), name = `${id} at ${s} m, thrown to ${v} m/s`; let far = 0, stood = 0;
        for (let i = 0; i < 120 * 8; i++) { stepAI(A, 1 / 120, null, 1); const q = nearestRoadPoint(A.x, A.z, zoneRoads(zone)), d = Math.hypot(q.x - A.x, q.z - A.z); far = Math.max(far, d); stood = Math.abs(A.v) < 3 ? stood + 1 : 0; expect(boxFree(A.x, A.z, A.h, A.hull, zoneWallHash(), [], -.01), name).toBe(true); }
        if (far > zoneRoads(zone)[0].width / 2 + 1) held++; expect(far, name).toBeLessThan(12); expect(stood, name).toBeLessThan(360); expect(A.s - s, name).toBeGreaterThan(60);
      }
    }
    expect(held).toBeGreaterThan(5); setWallZone([]);
  });
  it('gets off a wall it stands against with its nose, and back to its lane', () => {
    setWallZone([[[8, -400], [8, 400]]]); const line = buildRoute([[0, -400], [0, 400]], false);
    for (const deg of [20, 60, 90, 120]) { const h = deg * Math.PI / 180, A = makeAI({ route: line, s: 200, lane: -3, x: 8 - 2.4 * Math.abs(Math.sin(h)) - Math.abs(Math.cos(h)), z: -200, h, vmax: 13 }); let t = 0; while ((Math.abs(A.x - 3) > .5 || A.v < 8) && t < 20) { stepAI(A, 1 / 120, null, 1); t += 1 / 120; expect(boxFree(A.x, A.z, A.h, A.hull, zoneWallHash(), [], -.01)).toBe(true); } expect(t, `${deg} degrees into it`).toBeLessThan(8); }
    setWallZone([]);
  });
  it('goes round a car that stands in its way: it leans on it for a moment, backs off and passes on the side with room', () => {
    setWallZone([[[9, -400], [9, 400]], [[-9, -400], [-9, 400]]]); const line = buildRoute([[0, -400], [0, 400]], false);
    for (const [spec, mass] of [[ARCHETYPES.sedan, 1500], [ARCHETYPES.truck, 2600]] as const) for (const lane of [-2.7, 0, 3.2]) for (const turn of [0, 30, 60, 90, 120, 180]) for (const off of [0, 1]) {
      const V = makeVehicle({ ...carParams(spec, STOCK_CFG.perf, TUNE_DEF), mass }), A = makeAI({ route: line, s: 360, lane, x: -lane, z: -40, vmax: 13, ...bodyOf('sedan') }), name = `${mass} kg at ${turn} degrees, ${off} m off the lane at ${lane}`; resetVehicle(V, -lane + off, 0, turn * Math.PI / 180); let met = -1, past = -1, wide = 0;
      for (let i = 0; i < 120 * 30 && past < 0; i++) { stepVehicle(V, { ...NO_INPUT, hb: true, back: 0 }, 1 / 120, false); collideWalls(V); if (collideCar(V, A) > 0 && met < 0) met = i; stepAI(A, 1 / 120, null, 1); if (met >= 0) wide = Math.max(wide, Math.abs(A.x)); if (met >= 0 && Math.hypot(A.x - V.x, A.z - V.z) > 15 && A.z > V.z) past = i; }
      expect(met, name).toBeGreaterThan(0); expect(past, name).toBeGreaterThan(0); expect((past - met) / 120, name).toBeLessThan(12); expect(wide, name).toBeLessThan(8.1);
      for (let i = 0; i < 480; i++) stepAI(A, 1 / 120, null, 1); expect(Math.abs(A.x + lane), name).toBeLessThan(.3); expect(A.v, name).toBeCloseTo(13, 3);
    }
    setWallZone([]);
  });
  it('is done with what it was going round once it is sent another way', () => {
    setWallZone([]); const line = roadRoute(HUB.roads[0]), p = routePoint(line, 300), V = car(), A = makeAI({ kind: 'traffic', route: line, s: 280, vmax: 13 }); resetVehicle(V, p.x - p.tz * 3.2, p.z + p.tx * 3.2, Math.atan2(p.tx, p.tz) + 1.5);
    const q = routePoint(line, 280); A.x = q.x - q.tz * 3.2; A.z = q.z + q.tx * 3.2; A.h = Math.atan2(q.tx, q.tz); let met = false; for (let i = 0; i < 120 * 4; i++) { stepVehicle(V, { ...NO_INPUT, hb: true }, 1 / 120, false); if (collideCar(V, A) > 0) met = true; stepAI(A, 1 / 120, null, 1); } expect(met).toBe(true); expect(A.v).toBeLessThan(6);
    const away = buildRoute([[A.x, A.z], [A.x + Math.sin(A.h) * 300, A.z + Math.cos(A.h) * 300]], false); sendOn(A, away, 0); A.lane = A.v = 0; const B = makeAI({ kind: 'traffic', route: away, lane: 0, vmax: 13, x: A.x, z: A.z, h: A.h }); for (let i = 0; i < 120 * 5; i++) { stepAI(A, 1 / 120, null, 1); stepAI(B, 1 / 120, null, 1); } expect(A.v).toBeCloseTo(B.v, 6); expect(Math.hypot(A.x - B.x, A.z - B.z)).toBeLessThan(.5); expect(A.s).toBeGreaterThan(30);
  });
  it('in the corners of the paddock too; and in a corner with an edge to it, where it tries again with more room when it did not get past', () => {
    const passes = (line: Route, corner: number, name: string) => {
      let met = 0, again = 0;
      for (const [spec, mass] of [[ARCHETYPES.sedan, 1500], [ARCHETYPES.truck, 2600]] as const) for (const lane of [-3, 0, 3]) for (const turn of [0, 45, 90, 135]) for (const back of [-6, 0, 6]) {
        const V = makeVehicle({ ...carParams(spec, STOCK_CFG.perf, TUNE_DEF), mass }), at = corner - back, p = routePoint(line, at), q = routePoint(line, at - 60), A = makeAI({ route: line, s: at - 60, x: q.x - q.tz * 3.2, z: q.z + q.tx * 3.2, h: Math.atan2(q.tx, q.tz), v: 10, vmax: 13, ...bodyOf('sedan') }), here = `${name}: ${mass} kg, ${lane} m from the middle, turned ${turn}, ${back} m before it`;
        resetVehicle(V, p.x - p.tz * lane, p.z + p.tx * lane, Math.atan2(p.tx, p.tz) + turn * Math.PI / 180); let hit = -1, past = -1, tries = 0;
        for (let i = 0; i < 120 * 70 && past < 0; i++) { stepVehicle(V, { ...NO_INPUT, hb: true }, 1 / 120, false); collideWalls(V); if (collideCar(V, A) > 0 && hit < 0) hit = i; const was = A.jam; stepAI(A, 1 / 120, null, 1); if (A.jam < 0 && was >= 0) tries++; if (A.s > at + 40) past = i; }
        if (hit >= 0) { met++; expect(past, here).toBeGreaterThan(0); expect((past - hit) / 120, here).toBeLessThan(30); if (tries > 1) again++; }
      }
      return { met, again };
    };
    setWallZone(HUB.walls); const loop = roadRoute(HUB.roads[0]); for (const [x, z] of [[263, 157], [-263, -157]]) expect(passes(loop, nearestRoadPoint(x, z, [HUB.roads[0]]).s, `${x}, ${z}`).met).toBeGreaterThan(20);
    setWallZone([[[9, -200], [9, 9], [-200, 9]], [[-9, -200], [-9, -9], [-200, -9]]]); const edge = buildRoute([[0, -200], [0, -4], [-4, 0], [-200, 0]], false); expect(passes(edge, edge.cum[1], 'an edge').again).toBeGreaterThan(2);
    setWallZone([]);
  });
  it("setWallZone then collideWalls without an argument uses the zone's walls", () => {
    setWallZone(WALL); const V = car(); resetVehicle(V, 0.5, 0, 0); V.vx = -10; expect(collideWalls(V)).toBeGreaterThan(0);
    setWallZone([]); const W = car(); resetVehicle(W, 0.5, 0, 0); W.vx = -10; expect(collideWalls(W)).toBe(0);
  });
});
