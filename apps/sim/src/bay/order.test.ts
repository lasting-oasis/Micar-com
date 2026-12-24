import { describe, it, expect } from 'vitest';
import { isOrderLine, isWorkOrder, applyOrder, quoteOrder, MAX_LINES, type OrderCtx, type OrderLine } from './order';
import { PIPELINES } from './slots';
import type { RepairDef } from '../types';
import { clone, ctx, fault, fix, part } from './testing';

describe('bay order', () => {
  it('a repair costs its library price, 20% less with a Master Mechanic, nothing with the part in stock', () => { expect(quoteOrder(ctx(), [fix('f1')]).total).toBe(250); expect(quoteOrder(ctx({ hasMechanic: true }), [fix('f1')]).total).toBe(200); expect(quoteOrder(ctx({ partsInventory: { 'Brake Pad Set': 1 } }), [fix('f1')]).total).toBe(0); });
  it('a brake kit bought over worn pads replaces them', () => { const q = quoteOrder(ctx(), [part('perf.brakes', 1)]); expect(q.lines[0]).toMatchObject({ status: 'ok', price: 900, slot: 'brakes', n: 'Brakes: Street', replaces: ['Worn Brake Pads'] }); expect(q.ok).toBe(true); expect(q.total).toBe(900); expect(q.stages).toEqual(PIPELINES.mechanic); });
  it('a part cheaper than the repair waits for it, and goes on once the repair is on the order', () => { const q = quoteOrder(ctx(), [part('perf.trans', 1)]); expect(q.lines[0]).toMatchObject({ status: 'held', needs: ['Slipping Transmission'], reason: 'Fix first: Slipping Transmission' }); expect(q.ok).toBe(false); expect(q.total).toBe(0); const both = quoteOrder(ctx(), [fix('f2'), part('perf.trans', 1)]); expect(both.ok).toBe(true); expect(both.total).toBe(3900); });
  it('a dearer part of the same kind replaces the fault', () => { expect(quoteOrder(ctx({ stage: 2 }), [part('perf.trans', 2)]).lines[0]).toMatchObject({ status: 'ok', price: 3600, replaces: ['Slipping Transmission'] }); });
  it('one part renews two faults when it costs at least both repairs', () => { const q = quoteOrder(ctx({}, [fault('f4', 'Head Gasket Kit'), fault('f5', 'Spark Plugs & Coils')]), [part('perf.engine', 1)]); expect(q.lines[0]).toMatchObject({ status: 'ok', price: 1800 }); expect([...q.lines[0].replaces!].sort()).toEqual(['Blown Head Gasket', 'Misfiring Engine']); });
  it('a part that is not the failed component never replaces it, whatever it costs', () => { expect(quoteOrder(ctx({ stage: 2 }, [fault('f4', 'Head Gasket Kit')]), [part('perf.ecu', 2)]).lines[0]).toMatchObject({ status: 'held', needs: ['Blown Head Gasket'] }); });
  it('paint: a new colour waits for faded paint, a candy finish covers it', () => { expect(quoteOrder(ctx(), [part('color', '#c8102e')]).lines[0]).toMatchObject({ status: 'held', needs: ['Faded Paint'] }); expect(quoteOrder(ctx(), [part('finish', 'candy')]).lines[0]).toMatchObject({ status: 'ok', price: 1500, replaces: ['Faded Paint'] }); expect(quoteOrder(ctx(), [part('finish', 'candy')]).stages).toEqual(PIPELINES.body); });
  it('an owned part goes back on for nothing and renews nothing', () => { const c = ctx(); c.build.owned.push('perf.brakes=1'); expect(quoteOrder(c, [part('perf.brakes', 1)]).lines[0]).toMatchObject({ status: 'held', price: 0, needs: ['Worn Brake Pads'] }); });
  it('refuses what cannot be ordered, with the reason', () => { const why = (c: OrderCtx, ls: OrderLine[]) => quoteOrder(c, ls).lines.map(l => l.status === 'refused' ? l.reason : l.status); expect(why(ctx(), [part('wings', 1)])).toEqual(['Unknown part.']); expect(why(ctx(), [part('perf.susp', 2)])).toEqual(['Needs stage 2.']); expect(why(ctx(), [part('spoiler', 0)])).toEqual(['Already fitted.']); expect(why(ctx(), [part('spoiler', 1), part('spoiler', 2)])).toEqual(['ok', 'One choice per part.']); expect(why(ctx(), [fix('nope')])).toEqual(['That fault is already fixed.']); expect(why(ctx(), [fix('f1'), fix('f1')])).toEqual(['ok', 'Already on the order.']); expect(new Set(why(ctx(), Array.from({ length: MAX_LINES + 1 }, () => part('spoiler', 1))))).toEqual(new Set(['Too many lines.'])); expect(isOrderLine({ kind: 'install', key: 'spoiler', v: {} })).toBe(false); expect(isOrderLine(part('spoiler', 1))).toBe(true); });
  it('refuses a part that does nothing for an electric car, by a code the page has words for, and never fits it', () => {
    const c = ctx({ stage: 5 }); Object.assign(c.car, { make: 'Tezla', model: 'Modell 3', year: 2024, bodyStyle: 'sedan', activeRepairs: [] });
    for (const key of ['perf.turbo', 'perf.trans', 'perf.nos']) for (const v of [1, 2, 3]) expect(quoteOrder(c, [part(key, v)]).lines[0], key).toMatchObject({ status: 'refused', price: 0, code: 'part.notElectric', reason: 'That part does not fit an electric car.' });
    const q = quoteOrder(c, [part('perf.tires', 1), part('perf.nos', 1)]); expect(q.ok).toBe(false); expect(q.lines.map(l => l.status)).toEqual(['ok', 'refused']); expect(() => applyOrder(c, [part('perf.nos', 1)], () => 0.5)).toThrow(); expect(quoteOrder(c, [part('perf.engine', 1)]).ok).toBe(true);
    Object.assign(c.car, { make: 'Honda', model: 'Civic' }); expect(quoteOrder(c, [part('perf.turbo', 1)]).ok).toBe(true);
  });
  it('quoting changes nothing', () => { const c = ctx(), before = JSON.stringify(c); quoteOrder(c, [fix('f1'), part('finish', 'candy')]); expect(JSON.stringify(c)).toBe(before); });
  it('apply: a repair that takes restores its points and is charged', () => { const c = ctx(), r = applyOrder(c, [fix('f1')], () => 0.5); expect(r.lines).toEqual([{ n: 'Worn Brake Pads', slot: 'brakes', price: 250, outcome: 'done' }]); expect(r.total).toBe(250); expect([c.car.mechanicCondition, c.car.condition, c.car.recon]).toEqual([55, 70, 250]); expect(c.car.activeRepairs!.map(f => f.id)).toEqual(['f2', 'f3']); });
  it('apply: a repair that fails is charged and stays open; the part waiting on it is held and free', () => { const c = ctx(), r = applyOrder(c, [fix('f2'), part('perf.trans', 1)], () => 0.1); expect(r.lines.map(l => l.outcome)).toEqual(['failed', 'held']); expect(r.lines.map(l => l.price)).toEqual([2500, 0]); expect(r.total).toBe(2500); expect(c.build.cfg.perf.trans).toBe(0); expect(c.build.owned).toEqual([]); expect(c.car.mechanicCondition).toBe(45); });
  it('apply: a Master Mechanic never fails and takes 20% off the repair only', () => { const c = ctx({ hasMechanic: true }), r = applyOrder(c, [fix('f2'), part('perf.trans', 1)], () => 0); expect(r.lines.map(l => l.outcome)).toEqual(['done', 'done']); expect(r.total).toBe(3400); expect(c.build.cfg.perf.trans).toBe(1); expect(c.car.mechanicCondition).toBe(90); });
  it('apply: a replacing part closes the fault, restores its points and is owned', () => { const c = ctx(), r = applyOrder(c, [part('perf.brakes', 1)], () => 0.99); expect(r.lines[0]).toMatchObject({ outcome: 'done', price: 900 }); expect(c.build.cfg.perf.brakes).toBe(1); expect(c.build.owned).toContain('perf.brakes=1'); expect(c.car.activeRepairs!.some(f => f.id === 'f1')).toBe(false); expect([c.car.mechanicCondition, c.car.recon]).toEqual([55, 900]); });
  it('apply: a stocked part is used up and the repair costs nothing', () => { const c = ctx({ partsInventory: { 'Brake Pad Set': 1 } }), r = applyOrder(c, [fix('f1')], () => 0.5); expect(r.total).toBe(0); expect(c.partsInventory['Brake Pad Set']).toBe(0); });
  it('apply: an order that does not quote clean is not applied', () => { const c = ctx(), before = JSON.stringify(c); expect(() => applyOrder(c, [part('perf.trans', 1)], () => 0.5)).toThrow(); expect(JSON.stringify(c)).toBe(before); });
  it('a part key that is only on Object.prototype is refused, never thrown on', () => { for (const k of ['constructor', '__proto__']) { const q = quoteOrder(ctx(), [part(k, 1)]); expect(q.lines).toHaveLength(1); expect(q.lines[0]).toMatchObject({ status: 'refused', reason: 'Unknown part.' }); } });
  it('a Master Mechanic price is rounded down, as the server does today', () => { const c = ctx({ hasMechanic: true }); c.car.activeRepairs = [fault('f9', 'Brake Pad Set')]; c.car.activeRepairs[0].cost = 252; expect(quoteOrder(c, [fix('f9')]).total).toBe(201); });
  it('apply: a part that renews a fault is still fitted when the repair on it fails', () => { const c = ctx({ stage: 2 }), r = applyOrder(c, [fix('f2'), part('perf.trans', 2)], () => 0.1); expect(r.lines.map(l => l.outcome)).toEqual(['failed', 'done']); expect(r.total).toBe(6100); expect(c.build.cfg.perf.trans).toBe(2); expect(c.car.activeRepairs!.some(f => f.id === 'f2')).toBe(false); });
  it('the same lines quote the same in any order', () => {
    for (const ls of [[part('color', '#c8102e'), part('finish', 'candy')], [part('finish', 'candy'), part('color', '#c8102e')]]) {
      const q = quoteOrder(ctx(), ls);
      expect(q.ok).toBe(true); expect(q.total).toBe(1900);
      const byKey = (k: string) => q.lines.find(l => l.line.kind === 'install' && l.line.key === k)!;
      expect(byKey('finish').replaces).toEqual(['Faded Paint']); expect(byKey('color').replaces).toBeUndefined();
    }
    for (const ls of [[part('perf.ecu', 1), part('perf.engine', 1)], [part('perf.engine', 1), part('perf.ecu', 1)]]) {
      const q = quoteOrder(ctx({}, [fault('f5', 'Spark Plugs & Coils')]), ls);
      expect(q.ok).toBe(true); expect(q.total).toBe(2700);
      expect(q.lines.find(l => l.line.kind === 'install' && l.line.key === 'perf.engine')!.replaces).toEqual(['Misfiring Engine']);
    }
  });
  it('the same lines apply the same in any order', () => {
    for (const ls of [[fix('f3'), part('color', '#c8102e'), part('finish', 'candy')], [fix('f3'), part('finish', 'candy'), part('color', '#c8102e')]]) {
      const c = ctx(), r = applyOrder(c, ls, () => 0.1);
      expect(r.lines[0]).toMatchObject({ outcome: 'failed', price: 800 });
      expect(r.lines.slice(1).map(l => l.outcome)).toEqual(['done', 'done']);
      expect(r.total).toBe(2700);
      expect(c.car.activeRepairs!.some(f => f.id === 'f3')).toBe(false);
      expect(c.car.bodyCondition).toBe(100);
    }
  });
  it('stock goes to the dearest repair, whatever the order', () => {
    const m1: RepairDef = { id: 'm1', name: 'Misfiring Engine', partName: 'Spark Plugs & Coils', type: 'mechanic', cost: 150, conditionImpact: 5 };
    const m2: RepairDef = { ...m1, id: 'm2', cost: 60, conditionImpact: 2 };
    for (const ls of [[fix('m2'), fix('m1')], [fix('m1'), fix('m2')]]) {
      const mk = () => ctx({ partsInventory: { 'Spark Plugs & Coils': 1 } }, [clone(m1), clone(m2)]);
      expect(quoteOrder(mk(), ls).total).toBe(60);
      const c = mk(), r = applyOrder(c, ls, () => 0.5);
      expect(r.total).toBe(60); expect(c.partsInventory['Spark Plugs & Coils']).toBe(0);
      expect(c.car.activeRepairs!.some(f => f.id === 'm1' || f.id === 'm2')).toBe(false);
    }
  });
  it('stock for two equal repairs goes to the fault whose id sorts first, whatever the order', () => {
    for (const ls of [[fix('e2'), fix('e1')], [fix('e1'), fix('e2')]]) {
      const q = quoteOrder(ctx({ partsInventory: { 'Brake Pad Set': 1 } }, [fault('e2', 'Brake Pad Set'), fault('e1', 'Brake Pad Set')]), ls);
      expect(q.total).toBe(250);
      expect(q.lines.find(l => l.line.kind === 'repair' && l.line.repairId === 'e1')!.price).toBe(0);
    }
  });
  it('a stocked part is used up even when the repair fails', () => {
    const c = ctx({ partsInventory: { 'Brake Pad Set': 1 } }), r = applyOrder(c, [fix('f1')], () => 0.1);
    expect(r.lines[0]).toMatchObject({ outcome: 'failed', price: 0 }); expect(c.partsInventory['Brake Pad Set']).toBe(0); expect(c.car.activeRepairs!.some(f => f.id === 'f1')).toBe(true);
  });
  it("a part's price has to cover the faults it renews together, not one at a time", () => {
    const mk = () => ctx({}, [fault('f4', 'Head Gasket Kit'), fault('f6', 'Head Gasket Kit')]);
    expect(quoteOrder(mk(), [part('perf.engine', 1)]).lines[0]).toMatchObject({ status: 'held', reason: 'Fix first: Blown Head Gasket' });
    const q = quoteOrder(mk(), [fix('f4'), part('perf.engine', 1)]);
    expect(q.ok).toBe(true); expect(q.total).toBe(3300); expect(q.lines[1].replaces).toEqual(['Blown Head Gasket']);
  });
  it('a repair closes one fault, the one it was for, even when two share an id', () => {
    const c = ctx(); c.car.activeRepairs = [fault('d1', 'Brake Pad Set', 10), fault('d1', 'Brake Pad Set', 10)]; c.car.mechanicCondition = 80;
    applyOrder(c, [fix('d1')], () => 0.5);
    expect(c.car.activeRepairs).toHaveLength(1); expect(c.car.mechanicCondition).toBe(90);
    applyOrder(c, [fix('d1')], () => 0.5);
    expect(c.car.activeRepairs).toHaveLength(0); expect(c.car.mechanicCondition).toBe(100);
  });
  it('isWorkOrder accepts a work order and nothing else', () => {
    const wo = { id: 'wo-1', carId: 'c1', car: '2019 Toyota Camry', door: 'garage', day: 3, total: 10, lines: [], stages: [] };
    expect(isWorkOrder(wo)).toBe(true);
    for (const bad of [null, 'x', 7, [], { ...wo, id: 1 }, { ...wo, door: 'roof' }, { ...wo, total: NaN }, { ...wo, day: '3' }, { ...wo, lines: {} }, { ...wo, stages: undefined }, { ...wo, car: undefined }]) expect(isWorkOrder(bad)).toBe(false);
  });
});
