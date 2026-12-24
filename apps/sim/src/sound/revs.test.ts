import { describe, expect, it } from 'vitest';
import { STOCK_CFG, TUNE_DEF, FLEET_SPECS, specFor } from '../world/data';
import { NO_INPUT, carParams, makeVehicle, stepVehicle } from '../world/physics';
import { noRevs, revsAt } from './revs';

const P = carParams(FLEET_SPECS.ronin, STOCK_CFG.perf, TUNE_DEF);
describe('the engine of a car known only by its speed', () => {
  it('turns as the game\'s own car does at that speed, gear for gear', () => {
    const V = makeVehicle(P), r = noRevs(); let off = 0, n = 0, most = 0;
    for (let i = 0; i < 20 * 120; i++) { stepVehicle(V, { ...NO_INPUT, fwd: 1 }, 1 / 120, false); if (i % 2) continue; revsAt(P, V.u, 1 / 60, r); if (i < 240 || V.shift > 0) continue; n++; most = Math.max(most, r.gear); if (r.gear !== V.gear || Math.abs(r.rpm - V.rpm) > 400) off++; }
    expect(most).toBeGreaterThan(3); expect(off / n).toBeLessThan(.08); // around a change the two do it a moment apart
  });
  it('idles at a stand, never turns past its limiter, and does not hunt between two gears', () => {
    const r = noRevs(); revsAt(P, 0, 1 / 60, r); expect(r.rpm).toBe(P.idle); expect(r.load).toBe(0); revsAt(P, 200, 1 / 60, r); expect(r.rpm).toBe(P.redline);
    for (let v = 8; v < 70; v += .5) { const q = noRevs(); for (let i = 0; i < 60; i++) revsAt(P, v, 1 / 60, q); const g = q.gear; let changes = 0, was = g; for (let i = 0; i < 300; i++) { revsAt(P, v + Math.sin(i / 5) * .4, 1 / 60, q); if (q.gear !== was) { changes++; was = q.gear; } } expect(changes, String(v)).toBeLessThanOrEqual(1); }
  });
  it('pulls while it gains or holds its speed and coasts while it slows, whatever the noise of a pose', () => {
    const r = noRevs(), run = (from: number, a: number, secs: number, fps = 60) => { let low = 1, high = 0; for (let i = 0; i < secs * fps; i++) { revsAt(P, from + a * i / fps + (i % 2 ? .02 : -.02), 1 / fps, r); if (i > .6 * fps) { low = Math.min(low, r.load); high = Math.max(high, r.load); } } return [low, high]; };
    expect(run(20, 3, 2)[0]).toBeGreaterThan(.9); expect(run(26, 0, 2)[0]).toBeGreaterThan(.9); expect(run(26, -7, 2)[1]).toBeLessThan(.1); expect(run(20, 3, 2, 144)[0]).toBeGreaterThan(.9);
  });
  it('an electric one has its one gear and no idle', () => { const E = carParams(specFor({ make: 'Tezla', model: 'Modell 3', bodyStyle: 'sedan', year: 2024 }), STOCK_CFG.perf, TUNE_DEF), r = noRevs(); revsAt(E, 0, 1 / 60, r); expect(r.rpm).toBe(0); revsAt(E, 20, 1 / 60, r); expect(r.gear).toBe(1); expect(r.rpm).toBeCloseTo(20 / E.r * 60 / (2 * Math.PI) * E.gears[0] * E.fin, 6); });
});
