import { describe, expect, it } from 'vitest';
import { FLEET_SPECS, STOCK_CFG, TUNE_DEF } from './data';
import { Driver, STEP } from './driver';
import { baselines, stock } from './lab/cars';
import { NO_INPUT, carParams, makeVehicle, stepVehicle, type Params, type PerfCfg } from './physics';
import { MPH, Predictor, predict, predicted, predictRun, timeTo, topSpeed } from './predict';

const FULL: PerfCfg = { engine: 3, ecu: 3, turbo: 3, trans: 3, susp: 3, nos: 3, tires: 3, brakes: 3, weight: 3 };
/** The stopwatch on the road: the game's own driver, flat out, a picture `fps` times a second. */
function road(spec: (typeof FLEET_SPECS)['ronin'], fps: number): { t60: number; t100: number } {
  const D = new Driver(spec, { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 }), out = { t60: NaN, t100: NaN }; let t = 0, was = 0;
  const pass = (u: number, at: number): number => t - STEP * (u - at) / (u - was);
  const collide = (V: { u: number }): number => { t += STEP; if (Number.isNaN(out.t60) && V.u >= 60 * MPH) out.t60 = pass(V.u, 60 * MPH); if (Number.isNaN(out.t100) && V.u >= 100 / 3.6) out.t100 = pass(V.u, 100 / 3.6); was = V.u; return 0; };
  while (Number.isNaN(out.t100) && t < 30) D.stepFrame(1 / fps, { ...NO_INPUT, fwd: 1 }, { drift: false, fuel: () => 100, burn: () => {}, collide });
  return out;
}

describe('what the garage says a car does', () => {
  it('is what the road does, to a twentieth of a second, in all 41 cars', () => {
    const cars = baselines(); expect(cars).toHaveLength(41);
    for (const c of cars) { const P = stock(c.spec), r = road(c.spec, 60), p = predict(P); expect(Math.abs(p.t60! - r.t60), c.name).toBeLessThan(.001); expect(Math.abs(p.t100! - r.t100), c.name).toBeLessThan(.001); expect(timeTo(P, 60 * MPH), c.name).toBeCloseTo(p.t60!, 9); }
  });
  it('does not depend on how often the road is drawn', () => { const p = predict(stock(FLEET_SPECS.ronin)); for (const fps of [30, 60, 144]) expect(Math.abs(road(FLEET_SPECS.ronin, fps).t100 - p.t100!), String(fps)).toBeLessThan(.001); });
  it('has the top speed the car would reach', () => {
    for (const c of baselines()) for (const perf of [STOCK_CFG.perf, FULL]) {
      const P = carParams(c.spec, perf, TUNE_DEF), top = topSpeed(P), V = makeVehicle(P), flat = { ...NO_INPUT, fwd: 1 }; let most = 0;
      for (let i = 0; i < 150 / STEP; i++) { stepVehicle(V, flat, STEP, false); most = Math.max(most, V.u); } expect(Math.abs(most - top) * 3.6, c.name).toBeLessThan(.5);
    }
  });
  it('is the same worked out in slices, and each set-up is worked out once', () => {
    const P = stock(FLEET_SPECS.kanjo), Q = stock(FLEET_SPECS.kanjo), run = predictRun(P, 100); let x = run.next(), slices = 0; while (!x.done) { slices++; x = run.next(); }
    expect(slices).toBeGreaterThan(10); expect(x.value).toEqual(predict(Q)); expect(predict(Q)).toBe(predict(Q));
  });
  it('is worked out a little at a time for a page, the last question first', () => {
    const ask = (): Params => stock({ ...FLEET_SPECS.civet }), A = ask(), B = ask(), C = ask(), p = new Predictor(); let clock = 0; const now = (): number => clock++; // (each look at the clock is a millisecond)
    expect(p.pump()).toBe(false); expect(p.ask(A)).toBeNull(); expect(p.pump(2, now)).toBe(true); expect(p.ask(B)).toBeNull(); expect(p.ask(C)).toBeNull();
    let n = 0; while (p.pump(2, now) && n < 500) { n++; if (predicted(B) && !predicted(C)) throw new Error('the older question was answered first'); }
    expect(p.ask(C)).toEqual(predict(B)); expect(predicted(A)).toBeNull(); expect(n).toBeGreaterThan(5); // A was asked for before two others and is dropped
  });
  it('says when a car never gets there', () => { const P = { ...stock(FLEET_SPECS.ronin), vmax: 5 }, p = predict(P); expect(p.slip).toBeNull(); expect(p.t60).toBeNull(); expect(p.topMs).toBeCloseTo(5, 0); expect(timeTo(P, 6, 5)).toBeNull(); });
});
