import { afterEach, describe, expect, it } from 'vitest';
import { assistsChosen, assistsInAddress, coreChosen, drivingMode, modeInAddress } from './switch';
import { OPTIONS_KEY, getOption, resetOptionsCache, setOption } from '../options';
import { Driver } from '../driver';
import { corePending, driverKind, loadCore, makeDriver, physicsOf, shiftCue } from './index';
import { PHYSICS } from '../rules';
import { ARCHETYPES, specFor, STOCK_CFG, TUNE_DEF } from '../data';
import { GarageModel, type GarageCtx } from '../garage';

const g = globalThis as { localStorage?: unknown };
const memStore = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, m }; };
afterEach(() => { delete g.localStorage; resetOptionsCache(); });

const ronin = { make: 'Ronin', model: 'GT', rental: true };
const build = { cfg: STOCK_CFG, tune: TUNE_DEF };
const start = { x: 3, z: 4, h: 0.5 };

describe('the switch between the old model and the core', () => {
  it('reads ?physics=core and ?physics=classic from the address, among other parameters, and nothing else', () => {
    expect(modeInAddress('?physics=core')).toBe('core');
    expect(modeInAddress('?race=AB12&physics=core&sound=classic')).toBe('core');
    expect(modeInAddress('?physics=classic')).toBe('classic');
    expect(modeInAddress('')).toBeNull();
    expect(modeInAddress('?physics=corex')).toBeNull();
    expect(modeInAddress('?sound=classic')).toBeNull();
  });

  it('reads the assist preset from ?assists=, Standard (null here) when it names none', () => {
    expect(assistsInAddress('?physics=core&assists=casual')).toBe('casual');
    expect(assistsInAddress('?assists=pure')).toBe('pure');
    expect(assistsInAddress('?physics=core')).toBeNull();
    expect(assistsInAddress('?assists=arcade')).toBeNull();
  });

  it('is the core for everybody, whatever an older page kept: nothing but the address asks for the old one', () => {
    const m = memStore(); g.localStorage = m; expect(drivingMode('')).toBe('core'); expect(coreChosen('')).toBe(true);
    m.setItem(OPTIONS_KEY, JSON.stringify({ physics: 'classic', units: 'kmh' })); resetOptionsCache();
    expect(coreChosen('')).toBe(true); expect(getOption('units')).toBe('kmh'); expect(drivingMode('?physics=classic')).toBe('classic');
  });

  it('with the old one asked for the driver is the old one, built exactly as the scene always built it', () => {
    g.localStorage = memStore();
    const spec = specFor(ronin), d = makeDriver(ronin, spec, build, start, undefined, undefined, coreChosen('?physics=classic'));
    expect(d).toBeInstanceOf(Driver);
    expect(driverKind(d)).toBe('classic');
    expect(d.V).toEqual(new Driver(spec, build, start).V);
  });

  it('a car waits for the core, which is fetched when first asked after; one made without it drives the old model, and the next one the new', async () => {
    g.localStorage = memStore();
    const spec = specFor(ronin), early = makeDriver(ronin, spec, build, start, undefined, undefined, true);
    expect(driverKind(early)).toBe('classic'); expect(physicsOf(early)).toBe(PHYSICS); expect(shiftCue(early, true)).toBe(true); expect(shiftCue(early, false)).toBe(false);
    expect(corePending()).toBe(true); expect(await loadCore()).toBe(true); expect(corePending()).toBe(false);
    const next = makeDriver(ronin, spec, build, start); expect(driverKind(next)).toBe('core'); expect(physicsOf(next)).toMatch(/^core-/); expect(driverKind(early)).toBe('classic');
  });

  it('gives the core driver, by itself or asked for', async () => {
    await loadCore(); const { CoreDriver } = await import('./driver'), spec = specFor(ronin); g.localStorage = memStore();
    for (const q of ['', '?physics=core']) expect(makeDriver(ronin, spec, build, start, undefined, undefined, coreChosen(q))).toBeInstanceOf(CoreDriver);
  });

  it('the aids are one of the drive options: kept with them, and the address overrides them', () => {
    g.localStorage = memStore(); expect(assistsChosen('')).toBe('standard'); setOption('assists', 'casual'); resetOptionsCache();
    expect(assistsChosen('')).toBe('casual'); expect(assistsChosen('?assists=pure')).toBe('pure');
  });

  it('is no row of the Garage Options, where the aids are one', () => {
    g.localStorage = memStore();
    const ctx: GarageCtx = {
      money: () => 0, stage: () => 1, car: () => ({ id: 'c1', spec: ARCHETYPES.sedan, state: { cfg: STOCK_CFG, tune: TUNE_DEF, owned: [] } }),
      cars: () => [], buy: () => {}, equip: () => {}, tune: () => {}, toast: () => {}, sfx: () => {},
      getOpt: k => getOption(k), setOpt: (k, v) => setOption(k, v),
    };
    const m = new GarageModel(ctx);
    m.select(m.rowIds().indexOf('options')); m.activate();
    expect(m.rowIds()).not.toContain('physics'); expect(m.rowIds()).toContain('assists');
  });
});
