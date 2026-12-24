import { describe, expect, it } from 'vitest';
import { soundFactsFor } from './carSound';
import type { SoundFacts } from './facts';
import type { Loops, RivalEngine } from './rivalLoop';
import { COLD, COLD_MS, KEEP, LoopShelf, WORK_MS } from './rivalLoops';

const car = (l: number): SoundFacts => ({ ...soundFactsFor({ engine: '2.0L I4', bodyStyle: 'coupe', redline: 7000 })!, redline: 6000 + l });
/** a shelf whose loops take `steps` steps of `each` ms to make, on a clock that only they move; its code is compiled already unless `cold` */
const shelf = (steps = 10, each = 1, cold = 0) => {
  let at = 0; const begun: string[] = [], one = (e: RivalEngine): Loops => ({ on: new Float32Array(2), off: new Float32Array(2), sampleRate: 48000, level: e === 'electric' ? 0 : e.redline });
  const s = new LoopShelf(function* (e) { begun.push(e === 'electric' ? e : String(e.redline)); for (let i = 0; i < steps; i++) { at += each; yield; } return one(e); }, () => at, cold);
  return { s, begun, time: () => at, done: (e: RivalEngine) => { for (let i = 0; i < 500; i++) { const l = s.get(e, 48000); if (l) return l; s.work(); } throw new Error('never made'); } };
};
describe('the loops of the engines met on a visit', () => {
  it('are made a few milliseconds a frame, one engine after the other, and kept', () => {
    const { s, begun, time } = shelf(20, .5); expect(s.get(car(1), 48000)).toBeNull(); expect(s.get(car(2), 48000)).toBeNull(); expect(begun).toEqual([]); // asking makes nothing by itself
    let frames = 0; for (let was = time(); s.busy; was = time()) { s.work(); expect(time() - was).toBeLessThanOrEqual(WORK_MS); frames++; }
    expect(begun).toEqual(['6001', '6002']); const least = Math.ceil(20 / WORK_MS); expect(frames).toBeGreaterThanOrEqual(least); expect(frames).toBeLessThanOrEqual(least + 1); /* no frame wasted */ expect(s.get(car(1), 48000)!.level).toBe(6001); expect(s.get(car(1), 48000)).toBe(s.get(car(1), 48000));
    const t = time(); s.work(); expect(time()).toBe(t); expect(begun.length).toBe(2); // nothing left to do costs nothing
  });
  it('the first steps of a visit run before the browser has compiled them, now and then a long one: a frame that met one stops, short ones share it', () => {
    for (const [each, a] of [[.9, 1], [.1, COLD_MS / .1]]) { const { s, time } = shelf(400, each, COLD), took: number[] = []; s.get('electric', 48000); while (s.busy) { const was = time(); s.work(); took.push(Math.round((time() - was) / each)); }
      const first = took.findIndex(n => n > a + 1); expect(took.slice(0, first).reduce((x, n) => x + n, 0), String(each)).toBeGreaterThanOrEqual(COLD); expect(took[first]).toBeGreaterThanOrEqual(Math.floor(WORK_MS / each)); } // then the whole budget
  });
  it('a step longer than it should be ends the frame\'s share at once: never two of them', () => { const { s, time } = shelf(4, 9); s.get('electric', 48000); s.work(); expect(time()).toBe(9); });
  it('the budget leaves room for the last step within the 4 ms a frame may give', () => { expect(WORK_MS + 4 * .5).toBeLessThanOrEqual(4); });
  it('the same engine in two records is one engine; an electric car another', () => { const { begun, done } = shelf(); const l = done(car(1)); expect(done({ ...car(1) })).toBe(l); expect(done('electric')).not.toBe(l); expect(begun).toEqual(['6001', 'electric']); });
  it('past its limit it lets go of the one asked for longest ago', () => {
    const { s, begun, done } = shelf(1, 1); for (let i = 0; i < KEEP; i++) done(car(i)); expect(s.get(car(0), 48000)).toBeTruthy(); done(car(KEEP)); // 0 was asked for since, 1 was not
    begun.length = 0; expect(s.get(car(0), 48000)).toBeTruthy(); expect(s.get(car(1), 48000)).toBeNull(); s.work(); expect(begun).toEqual(['6001']);
  });
});
