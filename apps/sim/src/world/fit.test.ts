import { describe, expect, it } from 'vitest';
import { getCarSpec } from '../carSpecs';
import { chassisOf, specCacheSize, specFor, type BodyStyle } from './data';
import { STEP } from './driver';
import { FIT_VERSION, MOST_LAUNCH, MOST_STOP, NEAR_PAD, POWER_BAND, engineFamily, fitCar, fitRecord, madeFrom, nearSixty, nearStop, recordFrom, rowOf, skidpad, stopFt, type RecordRow, type VehicleRow } from './fit';
import { baselines, stock } from './lab/cars';
import { coastDowns, heldBack } from './lab/coastDowns';
import { NO_INPUT, makeVehicle, stepVehicle, type Params, type VehicleSpec } from './physics';
import { MPH, predict, topSpeed } from './predict';
import { RECORDS, recordSpec, type VehicleRecord } from './vehicleRecords';
import table from './vehicles.json';

const ROWS = Object.entries(table.rows as unknown as Record<string, VehicleRow>).map(([key, row]) => { const [name, style] = key.split('|'), i = name.indexOf(' '); return { name, make: name.slice(0, i), model: name.slice(i + 1), style: style as BodyStyle, row }; });
const RECORD_ROWS = table.records as unknown as Record<string, RecordRow>;

describe('a real car on the road', () => {
  it('does its listed 0-60, reaches its listed top speed and has its listed power, or nearly', () => {
    expect(ROWS).toHaveLength(36);
    for (const { name, make, model, style } of ROWS) {
      const real = getCarSpec({ make, model }), p = predict(stock(specFor({ make, model, bodyStyle: style })));
      expect(Math.abs(p.t60! - real.zeroToSixty), `${name} 0-60`).toBeLessThanOrEqual(nearSixty(real.zeroToSixty)); expect(Math.abs(p.topMs / MPH - real.topSpeedMph), `${name} top speed`).toBeLessThanOrEqual(1);
      expect(p.hp / real.hp, `${name} power`).toBeGreaterThan(POWER_BAND[0] - .01); expect(p.hp / real.hp, `${name} power`).toBeLessThan(POWER_BAND[1] + .01);
    }
  });
  it('is held back at 70 mph as the middle one of the cars like it in the EPA\'s lists, and near that at speeds nothing was fitted to', () => {
    expect([...coastDowns().keys()].sort()).toEqual(ROWS.map(r => r.name).sort()); const less: string[] = [], off: Record<number, number> = { 50: 0, 100: 0 };
    for (const { name, make, model, style } of ROWS) {
      const real = getCarSpec({ make, model }), P = stock(specFor({ make, model, bodyStyle: style })), at = (mph: number): number => (P.cdA * (mph * MPH) ** 2 + P.roll) / 4.4482216;
      expect(coastDowns().get(name)!.length, `${name}: tested cars`).toBeGreaterThanOrEqual(2); expect(Math.abs(heldBack(name, 70) - real.heldAt70!), `${name}: carSpecs.ts against coastDowns.tsv`).toBeLessThanOrEqual(.51);
      if (at(70) < real.heldAt70! * .99) less.push(name); expect(at(70) / real.heldAt70! - 1, name).toBeLessThan(.01); expect(at(70) / real.heldAt70! - 1, name).toBeGreaterThan(-.06); for (const mph of [50, 100]) off[mph] += Math.abs(at(mph) / heldBack(name, mph) - 1) / ROWS.length;
    }
    expect(less).toEqual(['BMW Z4']); expect(off[50]).toBeLessThan(.07); expect(off[100]).toBeLessThan(.07); // the Z4's power would not reach its listed 155 mph against all of it
    const z4 = stock(specFor({ make: 'BMW', model: 'Z4', bodyStyle: 'sports' })), top = topSpeed({ ...z4, vmax: Infinity }) / MPH; expect(top).toBeGreaterThan(154.9); expect(top).toBeLessThan(155.4); // it is given as much of it as its power can take there, and no less
  });
  it('has the power it is listed with, exactly, when its launch is what was missing', () => { const f = fitCar(chassisOf('sports'), getCarSpec({ make: 'Ford', model: 'Mustang' })); expect(f.power).toBe(1); expect(f.launch).toBeGreaterThan(1.2); expect(f.launch).toBeLessThan(MOST_LAUNCH); expect(f.got.hp).toBe(460); });
  it('changes when its figures do: 15 hp more is a faster quarter mile, 0.2 s less another launch, and what does not fit is said', () => {
    const base = chassisOf('sports'), real = getCarSpec({ make: 'Ford', model: 'Mustang' }), was = fitCar(base, real), more = fitCar(base, { ...real, hp: real.hp + 15 }), quick = fitCar(base, { ...real, zeroToSixty: real.zeroToSixty - .2 });
    expect(more.got.hp).toBe(475); expect(more.got.trapMph).toBeGreaterThan(was.got.trapMph + .5); expect(quick.launch).toBeGreaterThan(was.launch); expect(quick.got.hp).toBe(460);
    expect(fitCar(base, { ...real, zeroToSixty: 2 }).misses).toEqual(['0-60']); expect(was.misses).toEqual([]);
  });
  it('knows an engine by its name', () => { expect(['2.5L I4', '3.5L V6', '5.0L V8', '3.0L Twin-Turbo I6', '1.5L EcoBoost I3', '1.8L I4 Hybrid', 'Dual electric motors', '3.0L I6'].map(engineFamily)).toEqual(['four', 'six', 'eight', 'turbo', 'turbo', 'hybrid', 'electric', 'six']); });
  /** seconds above 12 degrees of slip in four, with the drift switch on: a pull on the hand brake into a corner, then the wheel answering the slide */
  const slid = (P: Params): number => {
    const V = makeVehicle(P); V.u = V.vz = 18; V.gear = 2; let t = 0;
    for (let i = 0; i < 480; i++) { const hb = i > 24 && i < 66; stepVehicle(V, { ...NO_INPUT, fwd: hb ? 0 : .8, steer: i < 66 ? .8 : Math.max(-1, Math.min(1, .8 - Math.abs(V.beta) * 1.2)), hb }, STEP, true); if (Math.abs(V.beta) * 57.3 > 12 && V.u > 4) t += STEP; }
    return t;
  };
  it('slides as easily as without its launch grip', () => { for (const c of baselines()) { const P = stock(c.spec); if (P.launch > 1.2 && P.drive === 'RWD') expect(slid(P), c.name).toBeGreaterThan(slid({ ...P, launch: 1 }) - .15); } });
});

describe('a researched car in its own published test', () => {
  /** the car of the test, with what the table says was found for it */
  const tested = (r: VehicleRecord): Params => stock(recordSpec(r, RECORD_ROWS[r.id].fit, r.figures.testLb?.[0]));
  it('does the 0-60, the stop and the skidpad it was given, or nearly', () => {
    expect(RECORDS.filter(r => r.figures.stop)).toHaveLength(3); expect(RECORDS.filter(r => r.figures.skidpadG)).toHaveLength(4);
    for (const r of RECORDS) {
      const f = r.figures, P = tested(r), p = predict(P); expect(Math.abs(p.t60! - f.sixty[0]), `${r.id} 0-60`).toBeLessThanOrEqual(nearSixty(f.sixty[0])); expect(RECORD_ROWS[r.id].misses, r.id).toEqual([]);
      if (f.stop) { const [from, ft] = f.stop[0]; expect(Math.abs(stopFt(P, from) - ft), `${r.id} stop`).toBeLessThanOrEqual(nearStop(ft)); expect(nearStop(ft)).toBeCloseTo(ft * .07, 9); }
      if (f.skidpadG) expect(Math.abs(skidpad(P) - f.skidpadG[0]), `${r.id} skidpad`).toBeLessThanOrEqual(NEAR_PAD);
    }
  });
  it('proves the rest of itself on the quarter mile, which nothing was fitted to: within 4%, whether or not the first foot was counted', () => {
    for (const r of RECORDS) { const s = predict(tested(r)).slip!, q = r.figures.quarter[0]; expect(Math.abs((s.rollout + s.quarter) / q - 1), r.id).toBeLessThan(.04); expect(Math.abs(s.quarter / q - 1), `${r.id} after the first foot`).toBeLessThan(.04); expect(Math.abs(s.trapMph / r.figures.trapMph[0] - 1), `${r.id} at the line`).toBeLessThan(.04); }
  });
  it('keeps its listed power, unless grip alone cannot meet the 0-60', () => {
    for (const r of RECORDS) { const { launch, power, stop } = RECORD_ROWS[r.id].fit; expect(power, r.id).toBeGreaterThanOrEqual(POWER_BAND[0]); expect(power, r.id).toBeLessThanOrEqual(POWER_BAND[1]); expect(launch, r.id).toBeLessThanOrEqual(MOST_LAUNCH); expect(stop, r.id).toBeLessThanOrEqual(MOST_STOP); }
    for (const id of ['vw-golf-gti-2024', 'ford-mustang-gt-2024']) { expect(RECORD_ROWS[id].fit.power, id).toBe(1); expect(RECORD_ROWS[id].fit.launch, id).toBeGreaterThan(1.05); }
    expect(RECORD_ROWS['tesla-model-3-long-range-2024'].fit.power).toBeGreaterThan(1); expect(RECORD_ROWS['toyota-tacoma-trd-off-road-2024'].fit.power).toBeGreaterThan(1);
  });
  it('stops shorter and holds more of a corner the more its tyres grip', () => { const s = recordSpec(RECORDS[0]); expect(stopFt(stock({ ...s, stop: 1.3 }), 60)).toBeLessThan(stopFt(stock(s), 60) - 3); expect(skidpad(stock({ ...s, gripMul: 1.1 }))).toBeGreaterThan(skidpad(stock({ ...s, gripMul: .9 })) + .1); });
});

describe('the table of fitted cars', () => {
  it('is made from the figures, the chassis, the rules and the physics of today', () => {
    expect(table.fit).toBe(FIT_VERSION);
    for (const { name, make, model, style, row } of ROWS) expect(rowOf(chassisOf(style), getCarSpec({ make, model })), `${name}: run pnpm --filter @micar/sim vehicles --all`).toEqual(row);
  }, 30_000);
  it('has the researched cars beside the rows, made from their records of today', () => {
    expect(Object.keys(RECORD_ROWS).sort()).toEqual(RECORDS.map(r => r.id).sort());
    for (const r of RECORDS) expect(fitRecord(r), `${r.id}: run pnpm --filter @micar/sim vehicles --all`).toEqual(RECORD_ROWS[r.id]);
  }, 30_000);
  it('is what a car drives on, at once', () => {
    const t0 = performance.now(), n = specCacheSize(); let got: VehicleSpec | null = null; for (const { make, model, style } of ROWS) got = specFor({ make, model, bodyStyle: style }); expect(got).not.toBeNull(); expect(performance.now() - t0).toBeLessThan(500); expect(specCacheSize()).toBeGreaterThanOrEqual(n);
    const m = ROWS.find(r => r.name === 'BMW M4')!; expect(specFor({ make: 'BMW', model: 'M4', bodyStyle: m.style })).toMatchObject({ ...m.row.spec, name: 'BMW M4' });
  });
  it('notices any change to what a row is made from', () => {
    const base = chassisOf('sedan'), real = getCarSpec({ make: 'Toyota', model: 'Camry' }), was = madeFrom(base, real); expect(madeFrom({ ...base, name: 'x' }, { ...real })).toBe(was);
    for (const now of [madeFrom({ ...base, h: base.h + .01 }, real), madeFrom(base, { ...real, hp: real.hp + 1 }), madeFrom(base, { ...real, engine: '2.5L I4 Hybrid' }), madeFrom(base, { ...real, drive: 'AWD' }), madeFrom(base, { ...real, heldAt70: real.heldAt70! + 1 })]) expect(now).not.toBe(was);
    const gti = RECORDS[0], f = gti.figures, print = recordFrom(gti); expect(recordFrom({ ...gti })).toBe(print);
    for (const now of [{ ...gti, figures: { ...f, curbLb: [f.curbLb[0] + 1, 'sheet'] } }, { ...gti, figures: { ...f, sixty: [6, 'test'] } }, { ...gti, figures: { ...f, tyreFront: ['225/40R18', 'sheet'] } }] as VehicleRecord[]) expect(recordFrom(now)).not.toBe(print);
  });
});
