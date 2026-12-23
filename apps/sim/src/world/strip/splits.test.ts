import { describe, expect, it } from 'vitest';
import { CUE_S, Splits, compareSecs, cutsOf, diffText, isGain, splitCue } from './splits';
import { buildRoute, type Pt } from './routes';

const line: Pt[] = [[0, 0], [0, 900]], ring: Pt[] = Array.from({ length: 60 }, (_, i) => [100 * Math.sin(i / 60 * 2 * Math.PI), 100 * Math.cos(i / 60 * 2 * Math.PI)]);
const open = buildRoute(line, false, [0, 450, 900]), loop = buildRoute(ring, true, [0, 200, 400]);

describe('splits', () => {
  it('cut an open route at its checkpoints and thirds, and a loop so on every lap', () => {
    expect(cutsOf(open).map(c => [Math.round(c.s), c.sec])).toEqual([[300, 0], [450, null], [600, 1], [900, 2]]);
    const c = cutsOf(loop, 3); expect(c).toHaveLength(15); expect(c[14].s).toBeCloseTo(3 * loop.len, 6); expect(c.filter(x => x.sec === 2)).toHaveLength(3);
  });
  it('read the time at a cut between two steps, the same at any frame rate', () => {
    const go = (dt: number) => { const S = new Splits(cutsOf(open)); for (let t = 0; 37 * t < 900; t += dt) S.step(37 * t, t); S.home(900 / 37); return S; };
    for (const dt of [1 / 144, 1 / 60, .05]) { const S = go(dt); [300, 450, 600, 900].forEach((s, i) => expect(S.at[i]).toBeCloseTo(s / 37, 6)); expect(S.secs()!.reduce((a, b) => a + b)).toBeCloseTo(900 / 37, 9); }
  });
  it('sum a sector over the laps, and say nothing before the run is home', () => {
    const S = new Splits(cutsOf(loop, 2)), L = loop.len, v = [20, 25, 30]; let t = 0; for (let n = 0; n < 2; n++) for (let k = 0; k < 3; k++) { expect(S.secs()).toBeNull(); t += L / 3 / v[k]; S.step(n * L + (k + 1) * L / 3 + 1e-6, t); }
    S.home(t); S.secs()!.forEach((x, k) => expect(x).toBeCloseTo(2 * L / 3 / v[k], 4));
  });
  it('a run that goes back does not pass a cut twice', () => { const S = new Splits(cutsOf(open)); expect(S.step(310, 10)).toBe(1); S.step(290, 11); expect(S.step(310, 12)).toBe(0); expect(S.at).toHaveLength(1); });
  it('say which sector gained and which lost the most', () => {
    expect(compareSecs([30, 40, 35], [31, 39.5, 35], false)).toEqual({ diff: [-1, .5, 0], total: -.5, gained: 0, lost: 1 });
    expect(compareSecs([900, 1500, 700], [1000, 1200, 700], true)).toEqual({ diff: [-100, 300, 0], total: 200, gained: 1, lost: 0 });
    expect(compareSecs([30, 40, 35], [30.002, 40, 35], false)).toMatchObject({ gained: null, lost: null });
  });
  it('are written with a sign, and shown for a while after a cut', () => {
    expect([diffText(-.1234, false), diffText(.5, false), diffText(.001, false), diffText(-1234.4, true)]).toEqual(['−0.12', '+0.50', '0.00', '−1,234']); expect([isGain(-.1, false), isGain(-1, true)]).toEqual([true, false]);
    expect(splitCue([10, 21], [10.5, 20], .1, false)).toEqual({ txt: '+1.00', good: false }); expect(splitCue([10, 21], [10.5, 20], CUE_S + .1, false)).toBeNull(); expect(splitCue([], [1], 0, false)).toBeNull(); expect(splitCue([1], undefined, 0, false)).toBeNull();
  });
});
