import { describe, expect, it } from 'vitest';
import { CAR_CATALOG } from '../carCatalog';
import { gameNameOf } from '../carModels';
import { getCarSpec } from '../carSpecs';
import { drivingSoundFacts } from '../sound/drivingSoundFacts';
import { CATS, FLEET_NAMES, FLEET_SPECS, STYLES, TUNES, chassisOf, specCacheSize, specFor } from './data';
import { hullFor } from './hull';
import { stock } from './lab/cars';
import type { VehicleSpec } from './physics';
import { MPH, predict } from './predict';
import { ELECTRIC_TOP, FLEET_VERSION, KEEP, NOT_ELECTRIC, TUNE_NOT_ELECTRIC, electricStandIn, knownVehicles, panelSpecOf, partFits, resolveVehicle, tuneFits, type CarRef, type Kind } from './vehicle';
import { RECORDS, checkable, marksOf, type VehicleRecord } from './vehicleRecords';

const CARS = Object.entries(CAR_CATALOG).flatMap(([make, list]) => list.map(e => ({ make, model: e.model, bodyStyle: e.style })));
/** a researched car as the world names it */
const inWorld = (r: VehicleRecord, year?: number) => ({ ...(CAR_CATALOG[r.make]?.some(e => e.model === r.model) ? { make: r.make, model: r.model } : gameNameOf(r.make, r.model)!), year, bodyStyle: r.style as string });
const finite = (s: VehicleSpec): boolean => [s.mass, s.a, s.b, s.h, s.cd, s.area, s.redline, s.r, s.fin, s.gripMul ?? 1, s.launch ?? 1, s.stop ?? 1, s.vmax ?? 1, ...s.gears, ...s.tq.flat(), ...(s.motor ? Object.values(s.motor) : [])].every(n => Number.isFinite(n) && n >= 0) && s.mass > 500 && s.gears.length > 0;
const off = (a: number, b: number): number => Math.abs(a / b - 1);

describe('one car, asked from every side', () => {
  it('the five researched cars are the same car on the road, on the panel and to the ear', () => {
    for (const r of RECORDS) {
      const car = inWorld(r, 2024), v = resolveVehicle(car), s = specFor(car), panel = panelSpecOf(car), p = predict(stock(s)), sound = drivingSoundFacts(car, r.style, s.redline), f = r.figures;
      expect(v, r.id).toMatchObject({ kind: 'record', recordId: r.id, version: r.version, power: r.power }); expect(s, r.id).toEqual(JSON.parse(JSON.stringify(v.spec))); expect(s.name).toBe(`${car.make} ${car.model}`);
      expect(Math.abs(s.mass - v.driverKg - f.curbLb[0] * .45359237), `${r.id} weight`).toBeLessThan(1); expect(v.driverKg).toBe(75); expect(panel.weightLb, `${r.id} weight on the panel`).toBe(f.curbLb[0]); expect(s.gears.length, `${r.id} gears`).toBe(f.gears[0].length);
      expect([s.drive, panel.drive], `${r.id} driven wheels`).toEqual([f.drive[0], f.drive[0]]); expect(off(panel.hp, p.hp), `${r.id} power`).toBeLessThan(.02); expect(Math.abs(panel.zeroToSixty - p.t60!), `${r.id} 0-60`).toBeLessThan(.05); expect(Math.abs(panel.topSpeedMph - p.topMs / MPH), `${r.id} top speed`).toBeLessThan(1);
      if (r.power === 'electric') { expect(sound).toBe('electric'); expect(panel.engine).toBe('electric'); expect(s.motor).toBeDefined(); }
      else { const e = r.figures; expect(s.motor).toBeUndefined(); if (!sound || sound === 'electric') throw new Error(r.id + ' has no engine to hear'); expect(sound.engine, r.id).toMatchObject({ cylinders: e.cylinders[0], induction: e.induction[0], displacementL: e.displacementL[0] }); expect(panel.engine).toBe(v.engine); expect(off(panel.hp, e.hp[0]), `${r.id} listed power`).toBeLessThan(.025); }
    }
  });
  it('a record keeps to its years, and stands in only where there is nothing better', () => {
    const kind = (make: string, model: string, bodyStyle: string, year?: number): Kind => resolveVehicle({ make, model, bodyStyle, year }).kind;
    expect([2015, 2023, undefined].map(y => kind('Ford', 'Mustang', 'sports', y))).toEqual(['table', 'table', 'table']); expect([2024, 2026].map(y => kind('Ford', 'Mustang', 'sports', y))).toEqual(['record', 'record']);
    expect([2018, 2019, 2024].map(y => kind('Toyota', 'RAV4', 'suv', y))).toEqual(['table', 'record', 'record']); expect([2023, 2024].map(y => kind('Toyota', 'Tacoma', 'truck', y))).toEqual(['table', 'record']);
    for (const year of [undefined, 1990, ...Array.from({ length: 13 }, (_, i) => 2012 + i)]) for (const [make, model, style] of [['Folkswagen', 'Golph GTI', 'hatchback'], ['Tezla', 'Modell 3', 'sedan']]) {
      const v = resolveVehicle({ make, model, bodyStyle: style, year }), own = year === 2024; expect(v.kind, `${model} ${year}`).toBe('record');
      expect(Object.values(v.marks).every(m => m === 'estimated'), `${model} ${year}`).toBe(!own); if (own) expect(v.marks).toEqual(marksOf(RECORDS.find(r => r.id === v.recordId)!));
    }
  });
  it('the year reaches the road: a 2024 Mustang weighs what the record says, an older one what the table does', () => {
    expect(specFor({ make: 'Ford', model: 'Mustang', bodyStyle: 'sports', year: 2024 }).mass).toBeCloseTo(3866 * .45359237 + 75, 0); expect(specFor({ make: 'Ford', model: 'Mustang', bodyStyle: 'sports', year: 2015 })).toEqual(specFor({ make: 'Ford', model: 'Mustang', bodyStyle: 'sports' }));
    expect(resolveVehicle({ make: 'Ford', model: 'Mustang', bodyStyle: 'sports', year: 2015 }).driverKg).toBe(0); expect(resolveVehicle({ make: 'Toyota', model: 'Tacoma', bodyStyle: 'truck', year: 2015 }).engine).toBe('3.5L V6'); expect(resolveVehicle({ make: 'Toyota', model: 'Tacoma', bodyStyle: 'truck', year: 2024 }).engine).toBe('2.4L Turbo I4');
  });
  it('every car of the catalogue, of any year, is one finite car, and the engine it is heard with is the engine it has', () => {
    expect(CARS).toHaveLength(375); const kinds: Record<string, number> = {};
    for (const year of [1990, 2005, 2015, 2024]) for (const c of CARS) {
      const car = { ...c, year }, v = resolveVehicle(car), s = specFor(car), name = `${year} ${c.make} ${c.model}`; expect(finite(s), name).toBe(true); expect(v.hull, name).toEqual(hullFor(car)); expect(v.power === 'electric', name).toBe(!!s.motor);
      const sound = drivingSoundFacts(car, c.bodyStyle, s.redline); expect(sound === 'electric', name).toBe(v.power === 'electric'); expect(sound, name).not.toBeNull(); if (year === 2024) kinds[v.kind] = (kinds[v.kind] ?? 0) + 1;
    }
    expect(kinds).toEqual({ record: 5, table: 33, style: 337 });
  });
  it('a rental and a tester\'s fleet car are the fleet\'s, with a version of their own and never a record', () => {
    for (const [name, key] of Object.entries(FLEET_NAMES)) for (const flag of [{ rental: true }, { testCar: true }]) {
      const [make, model] = name.split(' '), v = resolveVehicle({ make, model, year: 2024, bodyStyle: 'sports', ...flag }); expect(v, name).toMatchObject({ kind: 'fleet', recordId: null, version: FLEET_VERSION, power: 'combustion' }); expect(v.spec).toEqual(FLEET_SPECS[key]); expect(v.hull).toEqual(hullFor({ make, model })); expect(v.unread).toEqual([]);
      expect(panelSpecOf({ make, model, bodyStyle: 'sports', ...flag })).toMatchObject(getCarSpec({ make, model }));
    }
    expect(resolveVehicle({ make: 'Ford', model: 'Mustang', bodyStyle: 'sports', year: 2024, rental: true }).kind).toBe('record');
  });
  it('a car saved without a body style has its model\'s, wherever it is asked for', () => { for (const [make, model, bodyStyle] of [['Ford', 'Mustang', 'sports'], ['Toyota', 'Tacoma', 'truck'], ['Honda', 'Odyssey', 'van']]) for (const none of [undefined, '']) { expect(resolveVehicle({ make, model, bodyStyle: none, year: 2024 }).style).toBe(bodyStyle); expect(specFor({ make, model, bodyStyle: none, year: 2024 })).toEqual(specFor({ make, model, bodyStyle, year: 2024 })); } });
  it('is worked out once for each kind of car, and handed out so that nobody can change another\'s', () => {
    const car = { make: 'Honda', model: 'Pilot', bodyStyle: 'suv', year: 2019 }, a = specFor(car), n = specCacheSize(); a.mass = 1; a.gears.length = 0; expect(specFor(car).mass).toBeGreaterThan(1500); expect(specFor(car).gears.length).toBe(6); expect(specCacheSize()).toBe(n); expect(resolveVehicle(car)).toBe(resolveVehicle({ ...car }));
  });
  it('a car traded in is named by the page that sent it: whatever that says, it is some car, and the list of them never outgrows its room', () => {
    const junk: unknown[] = [undefined, null, 7, NaN, true, {}, [], { toString: 1, valueOf: 1 }, '', ' ', '__proto__', 'constructor', 'toString', 'x'.repeat(5000)];
    for (const j of junk) for (const car of [{ make: j, model: j, bodyStyle: j, year: j }, { make: j, model: 'Civic', bodyStyle: 'sedan', year: 2015 }, { make: 'Honda', model: j, bodyStyle: 'sedan', year: 2015 }, { make: 'Honda', model: 'Civic', bodyStyle: j, year: 2015 }, { make: 'Honda', model: 'Civic', bodyStyle: 'sedan', year: j }]) { const v = resolveVehicle(car as unknown as CarRef); expect(finite(v.spec)).toBe(true); expect(v.panel.engine).toBeTruthy(); }
    expect(resolveVehicle({ make: 'Tezla', model: 'Modell 3', bodyStyle: 'sedan', year: '2024' as unknown as number }).ofYears).toBeNull(); // a year in words is still that year
    for (let i = 0; i < KEEP * 1.5; i++) resolveVehicle({ make: 'Zork', model: `Blat ${i}`, bodyStyle: 'sedan', year: 2015 }); expect(knownVehicles()).toBeLessThanOrEqual(KEEP); expect(resolveVehicle({ make: 'Ford', model: 'Mustang', bodyStyle: 'sports', year: 2024 }).kind).toBe('record');
  });
});

describe('what a panel says of a car', () => {
  it('for the cars without figures: what their body style does on the road', () => {
    for (const style of STYLES) for (const [power, make, model, year] of [['combustion', 'Zork', 'Blat', 2024], ...CARS.filter(c => c.bodyStyle === style && resolveVehicle({ ...c, year: 2024 }).power === 'electric' && resolveVehicle({ ...c, year: 2024 }).kind === 'style').slice(0, 1).map(c => ['electric', c.make, c.model, 2024])] as [string, string, string, number][]) {
      const car = { make, model, year, bodyStyle: style }, panel = panelSpecOf(car), p = predict(stock(specFor(car))); expect(panel, style).toMatchObject({ kind: 'style', style, power, unread: 0, figures: 0 });
      expect(Math.abs(panel.zeroToSixty - p.t60!), `${power} ${style} 0-60`).toBeLessThanOrEqual(.05); expect(off(panel.hp, p.hp), `${power} ${style} power`).toBeLessThan(.01); expect(Math.abs(panel.topSpeedMph - p.topMs / MPH), `${power} ${style} top speed`).toBeLessThanOrEqual(1); expect(panel.drive).toBe(specFor(car).drive);
    }
  });
  it('for the cars of the table: what they do too, close to what they are listed with', () => {
    for (const c of CARS) { const v = resolveVehicle(c); if (v.kind !== 'table') continue; const panel = panelSpecOf(c), p = predict(stock(specFor(c))); expect(off(panel.hp, p.hp), c.model).toBeLessThan(.01); expect(Math.abs(panel.zeroToSixty - p.t60!), c.model).toBeLessThanOrEqual(.05); expect(panel.engine).toBe(getCarSpec(c).engine); }
  });
  it('and the same power, 0-60 and top speed as the Garage, to the last digit either of them shows', () => {
    const garage = new Map<string, string>(), apart: string[] = [], show = (hp: number, sixty: number, mph: number): string => `${Math.round(hp)} hp ${sixty.toFixed(1)} s ${Math.round(mph)} mph`; for (const c of CARS) for (const year of [2024, 2010]) {
      const car = { ...c, year }, s = specFor(car), key = JSON.stringify({ ...s, id: '', name: '', hull: null }), panel = panelSpecOf(car), said = show(panel.hp, panel.zeroToSixty, panel.topSpeedMph);
      if (!garage.has(key)) { const p = predict(stock(s)); garage.set(key, show(p.hp, p.t60!, p.topMs / MPH)); } if (said !== garage.get(key)) apart.push(`${c.make} ${c.model} ${year}: ${said}, in the Garage ${garage.get(key)}`);
    }
    expect(apart).toEqual([]);
  });
  it('for a researched car: how many of its figures somebody has found at their source', () => {
    for (const r of RECORDS) { const v = resolveVehicle(inWorld(r, 2024)), panel = panelSpecOf(inWorld(r, 2024)); expect(v.unread).toEqual(checkable(r).filter(k => !r.read.includes(k))); expect(panel.figures, r.id).toBe(checkable(r).length); expect(panel.unread, r.id).toBe(panel.figures - r.read.length); }
  });
});

describe('an electric car', () => {
  const electric = CARS.filter(c => resolveVehicle({ ...c, year: 2024 }).power === 'electric');
  it('is one of 40 in the 2024 catalogue, each with a motor and one gear', () => {
    expect(electric).toHaveLength(40); for (const c of electric) { const s = specFor({ ...c, year: 2024 }); expect(s.gears, c.model).toHaveLength(1); expect(s.motor!.kW, c.model).toBeGreaterThan(100); expect(s.name).toBe(`${c.make} ${c.model}`); }
    expect(electric.filter(c => resolveVehicle({ ...c, year: 2024 }).kind === 'record').map(c => c.model)).toEqual(['Modell 3']);
  });
  it('without figures has its body style\'s power, a battery\'s weight, one gear and an ordinary limiter', () => {
    for (const style of STYLES) {
      const base = chassisOf(style), s = electricStandIn(base, ELECTRIC_TOP[style]), was = predict(stock(base)), now = predict(stock(s)); expect(s.mass / base.mass, style).toBeCloseTo(1.15, 2); expect(off(now.hp, was.hp), style).toBeLessThan(.03); expect(Math.abs(now.topMs / MPH - ELECTRIC_TOP[style]), style).toBeLessThan(1);
      expect(s, style).toMatchObject({ drive: base.drive, gears: [1], redline: s.motor!.maxRpm, gripMul: base.gripMul }); expect(s.id).not.toBe(base.id);
    }
  });
  it('was an ordinary car before it was electric: the year decides', () => { const zdx = { make: 'Acura', model: 'ZDX', bodyStyle: 'suv' }, name = CARS.some(c => c.make === 'Acura' && c.model === 'ZDX') ? zdx : { ...zdx, ...gameNameOf('Acura', 'ZDX')! }; expect(resolveVehicle({ ...name, year: 2013 }).power).toBe('combustion'); expect(resolveVehicle({ ...name, year: 2024 }).power).toBe('electric'); expect(specFor({ ...name, year: 2013 }).id).not.toBe(specFor({ ...name, year: 2024 }).id); });
  it('takes every part but the ones that need an engine, a gearbox or a bottle, and always the factory one', () => {
    for (const key of Object.keys(CATS)) for (const { v } of CATS[key].items) { expect(partFits('combustion', key, v)).toBe(true); expect(partFits('electric', key, v), `${key} ${v}`).toBe(v === 0 || !['perf.turbo', 'perf.trans', 'perf.nos'].includes(key)); }
    expect(NOT_ELECTRIC.every(k => k in CATS)).toBe(true); expect(TUNES.filter(t => !tuneFits('electric', t.k)).map(t => t.k).sort()).toEqual([...TUNE_NOT_ELECTRIC].sort()); expect(TUNES.every(t => tuneFits('combustion', t.k))).toBe(true); expect([...TUNE_NOT_ELECTRIC].sort()).toEqual(['gears', 'nitrous', 'turbo']);
  });
});
