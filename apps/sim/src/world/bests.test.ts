import { describe, expect, it } from 'vitest';
import { UNSTAMPED, bestsFor, cleanBests, keepBest, readSecs, type EventBest } from './bests';
import { EVENTS, freshStrip } from './data';

const drift = EVENTS.find(e => e.type === 'drift')!, gp = EVENTS.find(e => e.type === 'circuit')!;
describe('bests', () => {
  it('a drift keeps its most points, a race its least time', () => {
    const rec = freshStrip(); expect([5000, 7000, 6000].map(p => keepBest(rec, drift, { r: 'a', p }))).toEqual([true, true, false]); expect(bestsFor(rec, drift, 'a').now!.p).toBe(7000);
    expect([90, 80, 85].map(t => keepBest(rec, gp, { r: 'a', t }))).toEqual([true, true, false]); expect(bestsFor(rec, gp, 'a').now!.t).toBe(80); expect(rec.best).toEqual({});
  });
  it('new rules start a new entry, and the old ones stay, the latest first', () => {
    const rec = freshStrip(); rec.best[gp.id] = 70; keepBest(rec, gp, { r: 'a', t: 80 }); keepBest(rec, gp, { r: 'b', t: 95 });
    expect(bestsFor(rec, gp, 'b')).toEqual({ now: { r: 'b', t: 95 }, earlier: [{ r: 'a', t: 80 }, { r: UNSTAMPED, t: 70 }] }); expect(bestsFor(rec, gp, 'c').now).toBeNull(); expect(bestsFor(rec, gp, 'c').earlier).toHaveLength(3); expect(rec.best[gp.id]).toBe(70);
  });
  it('an old time over the race\'s cap was a car that had only sat there: it stays in the save and is read as none', () => {
    const rec = freshStrip(), drag = EVENTS.find(e => e.type === 'drag')!; rec.best = { [gp.id]: 883.17, [drag.id]: 700, [drift.id]: 700 }; // Harbour's cap: 883.157 s; a drag and a drift had none
    expect(bestsFor(rec, gp, 'a')).toEqual({ now: null, earlier: [] }); expect(bestsFor(rec, drag, 'a').earlier).toEqual([{ r: UNSTAMPED, t: 700 }]); expect(bestsFor(rec, drift, 'a').earlier).toHaveLength(1);
    expect(rec.best[gp.id]).toBe(883.17); rec.best[gp.id] = 880; expect(bestsFor(rec, gp, 'a').earlier).toEqual([{ r: UNSTAMPED, t: 880 }]);
  });
  it('a drift\'s old time is never read as points', () => { const rec = freshStrip(); rec.best[drift.id] = 52.4; keepBest(rec, drift, { r: 'a', p: 40 }); const b = bestsFor(rec, drift, 'a'); expect(b.now).toEqual({ r: 'a', p: 40 }); expect(b.earlier).toEqual([{ r: UNSTAMPED, t: 52.4 }]); });
  it('a stamp whose road is not known yet stands for any road', () => { const rec = freshStrip(); keepBest(rec, gp, { r: 'v1-x.r1x3', t: 80 }); keepBest(rec, gp, { r: 'v2-y.r1x3', t: 90 }); expect(bestsFor(rec, gp, 'v2-y.').now!.t).toBe(90); expect(bestsFor(rec, gp, 'v1-x.').now!.t).toBe(80); });
  it('nothing, a zero or a number that is none is not a best', () => { const rec = freshStrip(); for (const b of [{ r: 'a' }, { r: 'a', p: 0 }, { r: 'a', p: NaN }, { r: 'a', t: 40 }] as EventBest[]) expect(keepBest(rec, drift, b)).toBe(false); expect(rec.bests).toBeUndefined(); });
  it('sectors count when they add up', () => { expect(readSecs([30.0004, 40, 35.02], 105, false)).toEqual([30, 40, 35.02]); expect(readSecs([30, 40, 36], 105, false)).toBeUndefined(); expect(readSecs([1000.4, 2000, 1500], 4500, true)).toEqual([1000, 2000, 1500]); for (const x of [null, [1, 2], [1, 2, NaN], [1, 2, -3], 'abc']) expect(readSecs(x, 3, false)).toBeUndefined(); });
  it('a save\'s junk is dropped, its entries are not', () => { expect(cleanBests({ a: [{ r: 'x', t: 1 }, { t: 2 }, null], b: 'no', c: [] })).toEqual({ a: [{ r: 'x', t: 1 }] }); expect(cleanBests('x')).toBeUndefined(); expect(cleanBests({})).toBeUndefined(); });
});
