import { describe, expect, it } from 'vitest';
import { soundFactsFor } from './carSound';
import { LOOP_RPM, rivalLoop } from './rivalLoop';

const rms = (a: Float32Array) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);
describe('a rival\'s engine as a loop', () => {
  const V8 = soundFactsFor({ engine: '5.0L V8', bodyStyle: 'coupe', redline: 7000 })!;
  it('holds whole engine cycles and closes on itself with no step bigger than those inside it', () => {
    for (const sr of [44100, 48000]) { const a = rivalLoop(V8, sr, true); expect(a.length).toBe(Math.round(10 * 120 / LOOP_RPM * sr)); let most = 0; for (let i = 1; i < a.length; i++) most = Math.max(most, Math.abs(a[i] - a[i - 1])); expect(Math.abs(a[0] - a[a.length - 1])).toBeLessThanOrEqual(most); expect(a.every(Number.isFinite)).toBe(true); }
  });
  it('coasting is quieter than pulling, and the same car gives the same loop', () => { const pull = rivalLoop(V8, 48000, true); expect(rms(rivalLoop(V8, 48000, false))).toBeLessThan(rms(pull) / 2); expect(rivalLoop(V8, 48000, true)).toEqual(pull); });
});
