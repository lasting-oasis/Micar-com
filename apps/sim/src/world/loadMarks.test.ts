import { describe, expect, it } from 'vitest';
import { LoadMarks, waits } from './loadMarks';

describe('what a visitor waits for', () => {
  const kit = () => { let t = 1000; const m = new LoadMarks(() => t); return { m, on: (ms: number) => { t += ms; } }; };
  it('times each milestone from the start of its own load, once', () => {
    const { m, on } = kit(), l = m.begin('spa'); on(200); m.mark(l, 'data'); m.mark(l, 'drivable'); on(900); m.mark(l, 'model'); on(50); m.mark(l, 'model'); on(400); m.mark(l, 'dressed'); on(10); m.mark(l, 'dressed');
    expect(l).toMatchObject({ at: { data: 200, drivable: 200, model: 1100, dressed: 1550 }, open: false, warm: false, failed: [] });
  });
  it('is cold until it has once been all there, then warm', () => {
    const { m } = kit(), a = m.begin('spa'); m.leave(a); const b = m.begin('spa'); expect(b.warm).toBe(false); m.fail(b, 'texture'); m.mark(b, 'dressed'); const c = m.begin('spa'); expect(c.warm).toBe(false); m.mark(c, 'dressed'); expect(m.begin('spa').warm).toBe(true); expect(m.begin('monza').warm).toBe(false);
  });
  it('without its data it is over; without its model there is still a road, and it goes on', () => {
    const { m } = kit(), a = m.begin('spa'); m.fail(a, 'data'); expect(a.open).toBe(false); const b = m.begin('spa'); m.mark(b, 'drivable'); m.fail(b, 'model'); m.fail(b, 'model'); expect(b).toMatchObject({ open: true, failed: ['model'] });
  });
  it('keeps the longest frame of the loads under way only', () => { const { m } = kit(), a = m.begin('spa'); m.frame(40); m.frame(300); m.frame(20); m.mark(a, 'dressed'); m.frame(900); expect(a.longest).toBe(300); });
  it('sums up cold and warm waits apart, and says so when there are none', () => {
    const { m, on } = kit(); for (const ms of [900, 300, 200]) { const l = m.begin('spa'); on(ms); m.mark(l, 'dressed'); } expect(waits(m.list, 'dressed')).toEqual({ cold: { n: 1, p50: 900, p95: 900 }, warm: { n: 2, p50: 200, p95: 300 } }); expect(waits(m.list, 'model')).toEqual({ cold: null, warm: null });
  });
});
