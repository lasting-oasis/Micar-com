import { describe, expect, it } from 'vitest';
import { getCarSpec } from '../carSpecs';
import { chassisOf, specCacheSize, specFor, type BodyStyle } from './data';
import { STEP } from './driver';
import { FIT_VERSION, MOST_LAUNCH, POWER_BAND, engineFamily, fitCar, madeFrom, nearSixty, rowOf, type VehicleRow } from './fit';
import { baselines, stock } from './lab/cars';
import { NO_INPUT, makeVehicle, stepVehicle, type Params, type VehicleSpec } from './physics';
import { MPH, predict } from './predict';
import table from './vehicles.json';

const ROWS = Object.entries(table.rows as unknown as Record<string, VehicleRow>).map(([key, row]) => { const [name, style] = key.split('|'), i = name.indexOf(' '); return { name, make: name.slice(0, i), model: name.slice(i + 1), style: style as BodyStyle, row }; });

describe('a real car on the road', () => {
  it('does its listed 0-60, reaches its listed top speed and has its listed power, or nearly', () => {
    expect(ROWS).toHaveLength(36);
    for (const { name, make, model, style } of ROWS) {
      const real = getCarSpec({ make, model }), p = predict(stock(specFor({ make, model, bodyStyle: style })));
      expect(Math.abs(p.t60! - real.zeroToSixty), `${name} 0-60`).toBeLessThanOrEqual(nearSixty(real.zeroToSixty)); expect(Math.abs(p.topMs / MPH - real.topSpeedMph), `${name} top speed`).toBeLessThanOrEqual(1);
      expect(p.hp / real.hp, `${name} power`).toBeGreaterThan(POWER_BAND[0] - .01); expect(p.hp / real.hp, `${name} power`).toBeLessThan(POWER_BAND[1] + .01);
    }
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

describe('the table of fitted cars', () => {
  it('is made from the figures, the chassis, the rules and the physics of today', () => {
    expect(table.fit).toBe(FIT_VERSION);
    for (const { name, make, model, style, row } of ROWS) expect(rowOf(chassisOf(style), getCarSpec({ make, model })), `${name}: run pnpm --filter @micar/sim vehicles --all`).toEqual(row);
  }, 30_000);
  it('is what a car drives on, at once', () => {
    const t0 = performance.now(), n = specCacheSize(); let got: VehicleSpec | null = null; for (const { make, model, style } of ROWS) got = specFor({ make, model, bodyStyle: style }); expect(got).not.toBeNull(); expect(performance.now() - t0).toBeLessThan(500); expect(specCacheSize()).toBeGreaterThanOrEqual(n);
    const m = ROWS.find(r => r.name === 'BMW M4')!; expect(specFor({ make: 'BMW', model: 'M4', bodyStyle: m.style })).toMatchObject({ ...m.row.spec, name: 'BMW M4' });
  });
  it('notices any change to what a row is made from', () => {
    const base = chassisOf('sedan'), real = getCarSpec({ make: 'Toyota', model: 'Camry' }), was = madeFrom(base, real); expect(madeFrom({ ...base, name: 'x' }, { ...real })).toBe(was);
    for (const now of [madeFrom({ ...base, h: base.h + .01 }, real), madeFrom(base, { ...real, hp: real.hp + 1 }), madeFrom(base, { ...real, engine: '2.5L I4 Hybrid' }), madeFrom(base, { ...real, drive: 'AWD' })]) expect(now).not.toBe(was);
  });
});
