import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { readTrackSync, setTrackDir } from './districtNode';
import { TRACKS } from './district';
import { field, grid } from '../lab/field';
import { seedWorld } from '../random';
import { FLEET_SPECS, STOCK_CFG, TUNE_DEF } from '../data';
import { carParams, makeVehicle, resetVehicle, syncBody } from '../physics';
import { collideCar } from './ai';
beforeAll(() => { setTrackDir(path.resolve(process.cwd(), 'public/strip/tracks')); for (const t of TRACKS) readTrackSync(t.id); }); afterEach(() => seedWorld(null));
describe('a rival that is run into', () => {
  it('takes the push as its car does: momentum is kept, it moves, and it is driving again a moment later', () => {
    const w = field('harbour_gp', 7, grid(3)); for (let i = 0; i < 120 * 12; i++) w.step(); const M = w.cars[0], A = M.A, V = makeVehicle(carParams(FLEET_SPECS.ronin, STOCK_CFG.perf, TUNE_DEF));
    const side = { x: Math.cos(A.h), z: -Math.sin(A.h) }; resetVehicle(V, A.x - side.x * 1.9, A.z - side.z * 1.9, A.h); V.vx = M.V.vx + side.x * 6; V.vz = M.V.vz + side.z * 6; syncBody(V);
    const m1 = V.P.mass, m2 = A.mass, f = [Math.sin(A.h), Math.cos(A.h)], seen = () => [f[0] * A.v + A.sx, f[1] * A.v + A.sz], was = seen(), own = [M.V.vx, M.V.vz], before = [m1 * V.vx + m2 * was[0], m1 * V.vz + m2 * was[1]], hit = collideCar(V, A), now = seen();
    const got = [now[0] - was[0], now[1] - was[1]], lat = got[0] * side.x + got[1] * side.z; expect(hit).toBeGreaterThan(1); expect(lat).toBeGreaterThan(.5);
    expect(m1 * V.vx + m2 * now[0]).toBeCloseTo(before[0], 3); expect(m1 * V.vz + m2 * now[1]).toBeCloseTo(before[1], 3);
    w.step(); expect((M.V.vx - own[0]) * side.x + (M.V.vz - own[1]) * side.z).toBeGreaterThan(lat * .6); expect([A.sx, A.sz]).toEqual([0, 0]);
    const s = A.s; for (let i = 0; i < 360; i++) w.step(); expect(A.s - s).toBeGreaterThan(30); expect(Math.abs(M.o)).toBeLessThan(w.c.half);
  });
});
