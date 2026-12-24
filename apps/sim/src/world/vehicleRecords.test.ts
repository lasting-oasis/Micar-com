import { describe, expect, it } from 'vitest';
import { CAR_CATALOG } from '../carCatalog';
import { gameNameOf } from '../carModels';
import { stock } from './lab/cars';
import { torqueAt } from './physics';
import { peaks } from './predict';
import { MARKS, RECORDS, SCHEMA, checkable, engineWords, marksOf, recordFor, recordSpec, torqueCurve, type FieldKey, type Figure, type VehicleRecord } from './vehicleRecords';

const LB = .45359237, IN = .0254, LBFT = 1.3558179483314004;
const figures = (r: VehicleRecord): [FieldKey, Figure<unknown>][] => Object.entries(r.figures) as [FieldKey, Figure<unknown>][];
const byId = (id: string): VehicleRecord => RECORDS.find(r => r.id === id)!;

describe('the researched cars', () => {
  it('are five, each a car of the catalogue in the body it has there', () => {
    expect(SCHEMA).toBe(1); expect(RECORDS).toHaveLength(5); expect(new Set(RECORDS.map(r => r.id)).size).toBe(5);
    const inWorld = (r: VehicleRecord) => { const g = gameNameOf(r.make, r.model); return [r, ...(g ? [g] : [])].some(n => CAR_CATALOG[n.make]?.some(e => e.model === n.model && e.style === r.style)); };
    for (const r of RECORDS) { expect(inWorld(r), r.id).toBe(true); expect(r.version, r.id).toBeGreaterThanOrEqual(1); expect(r.years[0], r.id).toBeLessThanOrEqual(2024); expect(r.years[1], r.id).toBeGreaterThanOrEqual(2024); }
  });
  it('are found under their real name and their name in the world, and nothing else is', () => {
    expect(recordFor({ make: 'Folkswagen', model: 'Golph GTI' })?.id).toBe(recordFor({ make: 'Volkswagen', model: 'Golf GTI' })!.id); expect(recordFor({ make: 'Tezla', model: 'Modell 3' })?.power).toBe('electric');
    expect(recordFor({ make: 'Ford', model: 'Mustang' })).not.toBeNull(); for (const car of [{ make: 'Ford', model: 'Fusion' }, { make: 'Ford' }, {}]) expect(recordFor(car)).toBeNull();
  });
  it('say of every figure where it was seen, and mark none higher than that', () => {
    expect(MARKS).toEqual({ test: 'measured', agency: 'measured', maker: 'manufacturer', formula: 'derived', copy: 'estimated', listing: 'estimated', class: 'estimated' });
    for (const r of RECORDS) {
      const used = new Set<string>(), marks = marksOf(r);
      for (const [key, [v, from]] of figures(r)) {
        const s = r.sources[from]; used.add(from); expect(s, `${r.id} ${key}: ${from}`).toBeDefined(); expect(v, `${r.id} ${key}`).toBeDefined(); expect(marks[key], `${r.id} ${key}`).toBe(MARKS[s.kind]);
        if (s.kind === 'class' || s.kind === 'formula') expect(s.url, `${r.id} ${from}`).toBeUndefined(); else expect(s.url, `${r.id} ${from}`).toMatch(/^https:\/\//);
      }
      expect([...used].sort(), `${r.id}: a source nothing comes from`).toEqual(Object.keys(r.sources).sort());
    }
  });
  it('claim nothing was checked at its source while nobody has opened a page', () => {
    for (const r of RECORDS) { expect(r.read, r.id).toEqual([]); expect(checkable(r).length, r.id).toBeGreaterThan(20); for (const key of checkable(r)) expect(['class', 'formula']).not.toContain(r.sources[(r.figures as Record<string, Figure<unknown>>)[key][1]].kind); }
  });
  it('have one test each, of one car, by one tester', () => {
    for (const r of RECORDS) { const f = r.figures as Partial<Record<FieldKey, Figure<unknown>>>, froms = new Set((['sixty', 'quarter', 'trapMph', 'stop', 'skidpadG', 'testLb'] as FieldKey[]).flatMap(k => f[k] ? [f[k]![1]] : [])); expect(froms.size, r.id).toBe(1); expect(f.sixty && f.quarter && f.trapMph, r.id).toBeTruthy(); }
  });
});

describe('a record on the road', () => {
  it('makes the most torque and the most power it is listed with, at their revs, and no more anywhere', () => {
    for (const r of RECORDS) if (r.power === 'combustion') {
      const f = r.figures, P = stock(recordSpec(r)), k = peaks(P); expect(k.hp / f.hp[0], `${r.id} power`).toBeGreaterThan(.995); expect(k.hp / f.hp[0], `${r.id} power`).toBeLessThan(1.003);
      expect(Math.max(...P.tq.map(q => q[1])) / (f.lbft[0] * LBFT), `${r.id} torque`).toBeCloseTo(1, 2); expect(Math.abs(k.hpRpm - f.hpRpm[0]), `${r.id} revs`).toBeLessThan(260);
      expect(torqueAt(P, f.lbftFrom[0], 0) / (f.lbft[0] * LBFT), r.id).toBeCloseTo(1, 2); expect(torqueAt(P, f.lbftTo[0], 0) / (f.lbft[0] * LBFT), r.id).toBeCloseTo(1, 2);
    }
  });
  it('holds its power past the peak and never makes more, however far the redline is', () => {
    const tq = torqueCurve({ hp: 241, hpRpm: 5000, nm: 370, from: 1750, to: 4300, redline: 6500, turbo: true }); for (const [r, t] of tq) expect(t * r / 7121, `${r} rpm`).toBeLessThan(241.6);
    expect(tq[tq.length - 1][0]).toBe(6500); expect(tq.every(([r], i) => !i || r > tq[i - 1][0])).toBe(true);
  });
  it('turns its wheels through its own gears: two final drives where the gearbox has two', () => {
    for (const r of RECORDS) { const s = recordSpec(r), g = r.figures.gears[0], fin = r.figures.finals[0]; expect(s.gears.length, r.id).toBe(g.length); g.forEach((x, i) => expect(s.gears[i] * s.fin, `${r.id} gear ${i + 1}`).toBeCloseTo(x * (fin[i] ?? fin[0]), 3)); }
    const gti = recordSpec(byId('vw-golf-gti-2024')); expect(gti.gears[4] * gti.fin).toBeCloseTo(1.1 * 2.76, 3); expect(gti.gears[3] * gti.fin).toBeCloseTo(1.09 * 3.45, 3);
  });
  it('weighs its kerb weight and a driver, stands on its own wheelbase and rolls on its own tyres', () => {
    for (const r of RECORDS) {
      const s = recordSpec(r), f = r.figures, [, w, a, d] = /^(\d+)\/(\d+)R(\d+)$/.exec((s.drive === 'FWD' ? f.tyreFront : f.tyreRear)[0])!.map(Number);
      expect(Math.abs(s.mass - (f.curbLb[0] * LB + 75)), r.id).toBeLessThan(.06); expect(s.a + s.b, r.id).toBeCloseTo(f.wheelbaseIn[0] * IN, 3); expect(s.b / (s.a + s.b), r.id).toBeCloseTo(f.frontShare[0], 3);
      expect(s.r, r.id).toBeCloseTo((d * IN / 2 + w * a / 1e5) * .97, 3); expect(f.areaM2[0] / (.84 * f.widthIn[0] * f.heightIn[0] * IN * IN), `${r.id} frontal area`).toBeCloseTo(1, 2);
      expect(s.vmax, r.id).toBe(f.limitMph ? +(f.limitMph[0] * .44704).toFixed(3) : undefined); expect(s.hull, r.id).toBeUndefined();
    }
  });
  it('has a motor and one gear when it is electric, and an engine a listener would know when it is not', () => {
    for (const r of RECORDS) { const s = recordSpec(r); expect(!!s.motor, r.id).toBe(r.power === 'electric'); if (r.power === 'electric') expect(s.gears).toEqual([1]); }
    expect(RECORDS.map(engineWords).sort()).toEqual(['2.0L Turbo I4', '2.4L Turbo I4', '2.5L I4', '5.0L V8', 'electric']);
  });
});
