import { describe, it, expect } from 'vitest';
import { SCALES, Shed } from './shed';

/** `secs` of frames on a device that needs `ms(scale)` for one, shown at `hz` pictures a second; how often the scale changed */
function run(s: Shed, secs: number, ms: (scale: number) => number, hz = 60): number {
  let n = 0; for (let t = 0; t < secs * 1000;) { const f = Math.max(1, Math.ceil(ms(s.scale) * hz / 1000 - 1e-6)) * 1000 / hz; t += f; if (s.frame(f)) n++; } return n;
}
const PHONE = 100 / 3, DESK = 50 / 3;

describe('drawing fewer pixels when a device cannot keep up', () => {
  it('leaves a device alone that keeps up, on any screen', () => { for (const [target, hz, ms] of [[PHONE, 60, 25], [PHONE, 60, 12], [DESK, 60, 14], [DESK, 144, 9]]) { const s = new Shed(target); expect(run(s, 600, () => ms, hz)).toBe(0); expect(s.level).toBe(0); } });
  it('a slow graphics chip gets down to its target and stays there', () => {
    for (const full of [40, 60, 80]) { const s = new Shed(PHONE), gpu = (k: number) => 4 + full * k * k; run(s, 12, gpu); expect(Math.ceil(gpu(s.scale) * .06) / .06).toBeLessThanOrEqual(PHONE * 1.25); expect(run(s, 600, gpu)).toBeLessThanOrEqual(12); expect(gpu(s.scale)).toBeLessThanOrEqual(PHONE * 1.25); }
  });
  it('is not made blurred for nothing: a slow processor, or a screen of thirty pictures a second', () => {
    for (const [target, hz, ms] of [[PHONE, 60, 60], [DESK, 30, 8]]) { const s = new Shed(target); expect(run(s, 600, () => ms, hz)).toBe(SCALES.length); expect(s.scale).toBe(1); }
  });
  it('a hitch is not a pace: loading, or another tab, changes nothing', () => { const s = new Shed(PHONE); for (let i = 0; i < 300; i++) { run(s, 1, () => 15); expect(s.frame(600)).toBe(false); } expect(s.level).toBe(0); });
  it('comes back up where there is less to draw, after a calm of twenty seconds', () => {
    const s = new Shed(PHONE), heavy = (k: number) => 60 * k * k, light = (k: number) => 20 * k * k; run(s, 4.5, heavy); const low = s.level; expect(low).toBeGreaterThan(0);
    run(s, 15, light); expect(s.level).toBe(low); run(s, 60, light); expect(s.level).toBe(0);
  });
  it('coming back up too early makes it wait longer each time', () => {
    const s = new Shed(PHONE), gpu = (k: number) => 60 * k * k, ups: number[] = []; let t = 0; for (let was = 0; t < 900_000;) { const f = Math.ceil(gpu(s.scale) * .06) / .06; t += f; if (s.frame(f)) { if (s.level < was) ups.push(t / 1000); was = s.level; } }
    const gaps = ups.slice(1).map((x, i) => x - ups[i]); expect(gaps.length).toBeGreaterThan(2); for (let i = 1; i < gaps.length; i++) expect(gaps[i]).toBeGreaterThan(gaps[i - 1] * 1.6);
  });
});
