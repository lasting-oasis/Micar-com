import { describe, expect, it } from 'vitest';
import { resolveModel } from './resolve';
import { sheetFromIdentity, type IdentityRow } from './sheet';

const row = (o: Partial<IdentityRow> = {}): IdentityRow => ({
  year: 2015, make: 'Test', model: 'Car', bodyClass: 'sedan', engine: '2.5L I4', powertrain: 'gasoline', drive: 'FWD', transmission: 'automatic', gears: 6,
  source: { kind: 'agency', name: 'register' }, estimates: { kind: 'reference', name: 'estimate' }, ...o,
});
const model = (o: Partial<IdentityRow> = {}) => resolveModel(sheetFromIdentity(row(o))).model;

describe('a car known by its register entry alone', () => {
  it('has the gears it is said to have, over the range such boxes have; with none said, its type\'s usual number', () => {
    for (const [gears, spread] of [[4, 4], [5, 4.6], [6, 6], [8, 7], [10, 7.4]] as const) { const g = model({ gears }).driveline.gears; expect(g.length).toBe(gears); expect(g[0] / g[gears - 1]).toBeCloseTo(spread, 6); }
    expect(model({ gears: null }).driveline.gears.length).toBe(8); expect(model({ transmission: 'manual', gears: 5 }).driveline.gears.length).toBe(5);
    expect(model({ transmission: 'cvt', gears: 6 }).driveline.gears.length).toBe(2);
  });
  it('claims nothing nobody gave: register facts carry the register, estimates say so, and the rest stays blank', () => {
    const s = sheetFromIdentity(row({ curbKg: 1500, hp: undefined }));
    expect(s.displacementL?.source.kind).toBe('agency'); expect(s.curbWeightLb?.source.name).toBe('estimate'); expect(s.horsepower).toBeNull(); expect(s.redlineRpm).toBeNull(); expect(s.tests.zeroToSixtySec).toBeNull();
    expect(sheetFromIdentity(row({ curbKg: 90000, hp: 1e6 })).curbWeightLb).toBeNull();
  });
  it('an electric car is a motor and one gear whatever the register says of its box; a rotary counts for twice its size', () => {
    const e = model({ engine: 'electric', powertrain: 'electric' }); expect(e.engine.kind).toBe('electric'); expect(e.driveline.gears.length).toBe(1);
    expect(sheetFromIdentity(row({ engine: '1.3L rotary' })).displacementL?.value).toBeCloseTo(2.6, 9);
  });
});
describe('a car with an EPA test on file', () => {
  it('drives on the measured figures before the estimates, and refuses a nonsense one', () => {
    const source = { kind: 'agency' as const, name: 'test list' }, measured = { hp: 203, curbLb: 3200, axle: 2.8, rpmPerMph: 24, roadLoad: [30, 0.1, 0.018] as const, source };
    const s = sheetFromIdentity(row({ hp: 150, curbKg: 1700, measured })), m = resolveModel(s).model, d = m.driveline;
    expect([s.horsepower?.value, s.curbWeightLb?.value, s.finalDriveRatio?.value]).toEqual([203, 3200, 2.8]); expect(s.horsepower?.source.name).toBe('test list');
    expect(d.gears[5] * d.finalDrive / m.tyreFront.radius * 0.44704 * 30 / Math.PI).toBeCloseTo(24, 6);   // the engine's turns at 1 mph
    const bad = sheetFromIdentity(row({ hp: 150, measured: { hp: 1, curbLb: 99, axle: 0, rpmPerMph: 0, roadLoad: [0, 0, 0], source } }));
    expect(bad.horsepower?.value).toBe(150); expect([bad.curbWeightLb, bad.finalDriveRatio, bad.roadLoadA]).toEqual([null, null, null]); expect(bad.topGearRpmPerMph).toBeUndefined();
    expect(sheetFromIdentity(row({ transmission: 'cvt', gears: null, measured })).topGearRpmPerMph).toBeUndefined();   // where a CVT's ratio stood that day is no gearing
  });
});
