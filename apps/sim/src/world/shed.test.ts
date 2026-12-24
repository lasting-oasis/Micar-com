import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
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
  it('what was found in one place is not taken for true in another: the town keeps the processor busy, a circuit the graphics card', () => {
    const s = new Shed(PHONE), gpu = (k: number) => 4 + 60 * k * k; run(s, 60, () => 60); expect(s.scale).toBe(1); run(s, 60, gpu); expect(s.scale, 'in the same place it looks no more').toBe(1);
    s.elsewhere(); expect(s.scale).toBe(1); run(s, 12, gpu); expect(Math.ceil(gpu(s.scale) * .06) / .06).toBeLessThanOrEqual(PHONE * 1.25);
  });
  it('a step smaller on a circuit does not end in a blurred town, where drawing less brings nothing', () => {
    const s = new Shed(PHONE); run(s, 30, k => 4 + 35 * k * k); expect(s.level).toBe(1); // (39 ms at full size, 29 at the next)
    s.elsewhere(); run(s, 12, () => 60); expect(s.scale).toBe(1); expect(run(s, 600, () => 60)).toBe(0);
  });
  it('a slow graphics chip does not start from the full picture again wherever it goes, and one that has less to do there comes up', () => {
    const s = new Shed(PHONE), heavy = (k: number) => 4 + 80 * k * k, light = (k: number) => 20 * k * k; run(s, 30, heavy); const low = s.level; expect(low).toBeGreaterThan(1);
    s.elsewhere(); expect(s.level).toBe(low); run(s, 6, heavy); expect(s.level).toBe(low); s.elsewhere(); run(s, 90, light); expect(s.level).toBe(0);
  });
  it('drawn smaller and still too slow in a heavier place, it is not measured by the place before', () => {
    const s = new Shed(PHONE); run(s, 30, k => 4 + 100 * k * k); expect(s.level).toBe(SCALES.length - 1); // (as small as it goes, 40 ms: it gained a lot)
    s.elsewhere(); run(s, 30, k => 4 + 330 * k * k); expect(s.level).toBe(SCALES.length - 1); // (123 ms a frame, more than the 104 of the last place at full size; at full size here it would be 334)
  });
  it('the page tells it where the car is, begins anew with another graphics setting, and forgets what was drawn ahead when that has to be built again', () => {
    const page = readFileSync(fileURLToPath(new URL('../VanillaThreeScene.tsx', import.meta.url)), 'utf8'), graphics = page.slice(page.indexOf('const applyGraphics ='), page.indexOf('applyGraphics(useGameStore'));
    expect(graphics).toMatch(/quality = q; shed = newShed\(\); share = 1;/); expect(graphics.indexOf('shed = newShed()')).toBeLessThan(graphics.indexOf('setPixelRatio')); expect(graphics).toMatch(/if \(recompile\) \{\s+forget\(renderer\);/);
    expect(page).toMatch(/strip\.zone\.kind === 'track' \? strip\.zone\.track\.id : 'hub'; if \(at !== shedAt\) \{ shedAt = at; shed\.elsewhere\(\); \}\s+if \(isDriving && !garageId\) shed\.frame/);
    expect(page).toContain("addEventListener('webglcontextrestored', () => forget(renderer))");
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
