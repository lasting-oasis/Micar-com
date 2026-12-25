import { runBench } from '@micar/physics';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { STOCK_CFG, TUNE_DEF, driveSpecFor, type CarCfg } from '../data';
import { GarageModel, type GarageCtx } from '../garage';
import { NO_INPUT, type PerfCfg, type Tune } from '../physics';
import { MPH, Predictor, dynoFor, figuresOf, peaks, predict, predicted } from '../predict';
import { CoreDriver } from './driver';
import { loadCore, worksOf, type Works } from './index';
import { coreModelFor, type CoreCar } from './model';
import { worksFor } from './works';

const STOCK = STOCK_CFG.perf as PerfCfg, FULL: PerfCfg = { engine: 3, ecu: 3, turbo: 3, trans: 3, susp: 3, nos: 3, tires: 3, brakes: 3, weight: 3 };
const of = (car: CoreCar, perf: PerfCfg = STOCK, tune: Tune = TUNE_DEF, aids: 'casual' | 'standard' | 'pure' = 'standard') => worksFor(car, driveSpecFor(car), perf, tune, aids);
// a rental, a researched car, one of the car table's, one off the register, one nobody knows
const CARS: CoreCar[] = [{ make: 'Ronin', model: 'GT', rental: true }, { make: 'Ford', model: 'Mustang', bodyStyle: 'sports' }, { make: 'Ford', model: 'F-150', bodyStyle: 'truck' }, { make: 'Tezla', model: 'Modell S', bodyStyle: 'sedan' }, { make: 'No', model: 'Such', bodyStyle: 'hatchback' }];
const NAMES = CARS.map(c => [`${c.make} ${c.model}`, c] as const);

/** The stopwatch on the road: the game's own frames, foot down, then a stop from 60. */
function road(car: CoreCar, perf: PerfCfg) {
  const D = new CoreDriver(car, driveSpecFor(car), { cfg: { ...STOCK_CFG, perf }, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 }); let t = 0, t60 = NaN, ft = 0, stopping = false, was = 0;
  const frame = (I: object) => D.stepFrame(1 / 60, { ...NO_INPUT, ...I }, { drift: false, fuel: () => 100, burn: () => {}, collide: V => { t += 1 / 120; if (Number.isNaN(t60) && V.u >= 60 * MPH) t60 = t - (V.u - 60 * MPH) / (V.u - was) / 120; if (stopping) ft += Math.max(0, V.u) / 120 / .3048; was = V.u; return 0; } });
  while (Number.isNaN(t60) && t < 40) frame({ fwd: 1 }); const from = D.V.u; stopping = true; while (D.V.u > .05 && t < 80) frame({ back: 1 }); return { t60, ft: ft * (60 * MPH / from) ** 2 };
}

describe('what the Garage says of a car on the new physics', () => {
  it.each(NAMES)('%s: is what the road does, stock and with every part', (_, car) => {
    for (const perf of [STOCK, FULL]) { const p = predict(of(car, perf)), r = road(car, perf); expect(Math.abs(p.t60! - r.t60)).toBeLessThan(.01); expect(Math.abs(p.stop60Ft - r.ft)).toBeLessThan(2); }
  });
  it.each(NAMES)('%s: agrees with the test track on top speed, power and grip', (_, car) => {
    const p = predict(of(car)), b = runBench(coreModelFor(car, STOCK, TUNE_DEF).model);
    expect(Math.abs(p.topMs / MPH - b.topSpeed)).toBeLessThan(1); expect(p.hp).toBeCloseTo(b.peakHp, 0); expect(p.hpRpm).toBeCloseTo(b.peakHpRpm, 0); expect(Math.abs(p.grip! - b.skidpad200)).toBeLessThan(.05); expect(p.slip!.card.quarter).toBeGreaterThan(b.timeslip.quarter - .1);
  });
  it('shows the most power on its dyno that it says it has', () => {
    for (const car of CARS) { const P = of(car), hp = figuresOf(P)!.power.hp, c = dynoFor(P), most = Math.max(...c.map(q => q[2])); expect(c).toHaveLength(49); expect(most).toBeLessThanOrEqual(hp + .01); expect(most).toBeGreaterThan(hp * .985); expect(c[48][0]).toBeCloseTo(P.redline, -1); }
  });
  it('gives every engine, software and turbo part something, on a drawn engine what it gives on the old model', () => {
    for (const car of CARS) if (car.make !== 'Tezla') for (const k of ['engine', 'ecu', 'turbo'] as const) expect(figuresOf(of(car, { ...STOCK, [k]: 1 }))!.power.hp, `${car.model} ${k}`).toBeGreaterThan(figuresOf(of(car))!.power.hp * 1.01);
    const car = CARS[4], spec = driveSpecFor(car), full = figuresOf(of(car, FULL))!.power.hp / figuresOf(of(car))!.power.hp; expect(spec).toBeTruthy(); expect(full).toBeGreaterThan(1.5); expect(full).toBeLessThan(2.6);
  });
  it('knows better tyres, a longer run up and the aids apart', () => {
    const a = predict(of(CARS[1])), b = predict(of(CARS[1], { ...STOCK, tires: 3 })), c = predict(of(CARS[1], { ...STOCK, susp: 3 })); expect(b.grip!).toBeGreaterThan(a.grip! + .1); expect(b.stop60Ft).toBeLessThan(a.stop60Ft - 10); expect(c.grip!).toBeGreaterThan(a.grip!);
  });
  it('comes to the same in slices', () => { const P = of(CARS[0]), Q = of(CARS[0]), w = new Predictor(); let clock = 0, n = 0; expect(w.ask(P)).toBeNull(); while (w.pump(2, () => clock++) && n < 5000) n++; expect(n).toBeGreaterThan(10); expect(predicted(P)).toEqual(predict(Q)); });
});

describe('the Garage with the new driving model', () => {
  beforeAll(async () => { expect(await loadCore()).toBe(true); });
  const garage = (car: CoreCar, works: () => Works | null) => {
    const state: { cfg: CarCfg; tune: Tune; owned: string[] } = { cfg: structuredClone(STOCK_CFG), tune: { ...TUNE_DEF }, owned: [] }, opt: Record<string, unknown> = { units: 'mph' }, spec = driveSpecFor(car);
    const ctx: GarageCtx = { money: () => 1e6, stage: () => 5, works, car: () => ({ id: 'a', spec, state }), cars: () => [], buy: () => {}, equip: () => {}, tune: () => {}, toast: () => {}, sfx: () => {}, getOpt: k => opt[k], setOpt: (k, v) => { opt[k] = v; } };
    return { g: new GarageModel(ctx), state, spec };
  };
  const chosen = (car: CoreCar): Works => ({ key: 'core|standard', source: 'researched', params: (perf, tune) => of(car, perf, tune) });
  it('reads its panel off the new physics, and off the old one when that is chosen', () => {
    const car = CARS[1]; let on = true; const { g } = garage(car, () => on ? chosen(car) : null), s = g.stats(), p = predict(s.Pn);
    expect(s.hp).toBe(480); expect(s.mass).toBe(1692); expect(s.bars.map(b => b.txt)).toEqual([`${Math.round(p.topMs / MPH)} mph`, `${p.t60!.toFixed(1)} s 0–60 mph`, `${p.grip!.toFixed(2)} g`, `${Math.round(p.stop60Ft)} ft 60–0 mph`, 'none']);
    expect(g.stats().Pn).toBe(s.Pn);
    on = false; const old = g.stats(), plain = garage(car, () => null).g.stats(); expect(figuresOf(old.Pn)).toBeNull(); expect(old.hp).toBe(Math.round(peaks(old.Pn).hp)); expect({ ...old, Pn: 0, Pp: 0 }).toEqual({ ...plain, Pn: 0, Pp: 0 }); expect(old.bars[2].txt).toBe('');
  });
  it('says … for what is still being driven, and the power at once', () => {
    const { g } = garage(CARS[0], () => chosen(CARS[0])); g.predictor = new Predictor(); const s = g.stats(); expect(s.hp).toBe(221); expect(s.bars[0].txt).toBe('… mph'); expect(s.bars[2].txt).toBe('… g'); expect(g.busy()).toBe(true);
    for (let n = 0; n < 5000 && g.busy(); n++) g.predictor.pump(50); expect(g.stats().bars[0].txt).toMatch(/^\d+ mph$/); expect(g.slipRows().every(r => r.now !== '…')).toBe(true);
  });
  it('says what a shot of nitrous gives', () => { const { g, state } = garage(CARS[1], () => chosen(CARS[1])); state.cfg.perf = { ...STOCK, nos: 1 }; expect(g.stats().bars[4].txt).toBe('+50 hp'); });
  it('is asked for unless the old model is', () => {
    expect(worksOf(CARS[1], driveSpecFor(CARS[1]))).not.toBeNull();
    vi.stubGlobal('location', { search: '?physics=classic' }); expect(worksOf(CARS[1], driveSpecFor(CARS[1]))).toBeNull(); vi.unstubAllGlobals();
  });
});
