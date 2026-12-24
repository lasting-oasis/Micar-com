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
