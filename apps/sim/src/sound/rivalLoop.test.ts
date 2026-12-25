import { describe, expect, it } from 'vitest';
import { STYLES, specFor } from '../world/data';
import { RENTAL_FLEET } from '../world/rental';
import { soundFactsFor } from './carSound';
import { drivingSoundFacts } from './drivingSoundFacts';
import { EngineSound } from './engineSound';
import type { SoundFacts } from './facts';
import { hear } from './mix';
import { MOTOR_PARTS, MOTOR_Q, motorSound } from './motor';
import { LEAST_PULL, LOOP_RPM, MODEL_GAIN, MOTOR_RPM, loopLoud, loopSpeed, loopsOf, rivalLoop, type Loops, type RivalEngine } from './rivalLoop';

const rms = (a: Float32Array) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);
describe('a rival\'s engine as a loop', () => {
  const V8 = soundFactsFor({ engine: '5.0L V8', bodyStyle: 'coupe', redline: 7000 })!;
  it('holds whole engine cycles and closes on itself with no step bigger than those inside it', () => {
    for (const sr of [44100, 48000]) { const a = rivalLoop(V8, sr, true); expect(a.length).toBe(Math.round(10 * 120 / LOOP_RPM * sr)); let most = 0; for (let i = 1; i < a.length; i++) most = Math.max(most, Math.abs(a[i] - a[i - 1])); expect(Math.abs(a[0] - a[a.length - 1])).toBeLessThanOrEqual(most); expect(a.every(Number.isFinite)).toBe(true); }
  });
  it('coasting is quieter than pulling, and the same car gives the same loop', () => { const pull = rivalLoop(V8, 48000, true); expect(rms(rivalLoop(V8, 48000, false))).toBeLessThan(rms(pull) / 2); expect(rivalLoop(V8, 48000, true)).toEqual(pull); });
});

/** the petrol engines of the game: every body style's and the rental fleet's */
const CARS: SoundFacts[] = [...STYLES.map(st => drivingSoundFacts({ bodyStyle: st }, st, specFor({ bodyStyle: st }).redline)), ...RENTAL_FLEET.map(r => drivingSoundFacts({ ...r, rental: true }, r.bodyStyle, specFor({ ...r, rental: true }).redline))].filter((f): f is SoundFacts => !!f && f !== 'electric');
const all = (engine: RivalEngine, sr = 48000): Loops => { const g = loopsOf(engine, sr); for (;;) { const r = g.next(); if (r.done) return r.value; } }, dB = (x: number) => 20 * Math.log10(x);
describe('both loops of an engine, a little at a time', () => {
  const V8 = soundFactsFor({ engine: '5.0L V8', bodyStyle: 'coupe', redline: 7000 })!;
  it('are the loops made in one go, in steps too short to be noticed in a frame', () => {
    const l = all(V8); expect(l.on).toEqual(rivalLoop(V8, 48000, true)); expect(l.off).toEqual(rivalLoop(V8, 48000, false));
    let steps = 0; for (const g = loopsOf(V8, 48000); !g.next().done;) steps++; expect(steps).toBeGreaterThan(400);
  });
  it('and no step has much more to do than another: the engine turns from the start, for from a stand its first pulse is 80 ms long', () => {
    const f = (engine: string) => soundFactsFor({ engine, bodyStyle: 'coupe', redline: 7000 })!, sin = Math.sin; let n = 0, most = 0; Math.sin = x => { n++; return sin(x); }; // a sine for every sample of a pulse: work counted, not timed
    try { for (const e of [V8, f('2.0L Turbo I4'), f('6.5L V12'), 'electric'] as RivalEngine[]) for (const g = loopsOf(e, 48000); ;) { n = 0; const r = g.next(); most = Math.max(most, n); if (r.done) break; } } finally { Math.sin = sin; }
    expect(most).toBeLessThan(700); // one firing's two pulses are 512
  });
  it('the first blocks grow from nothing: what the browser compiles on the way is met one thing at a time', () => {
    const render = EngineSound.prototype.render, n: number[] = []; EngineSound.prototype.render = function (l, r, k = l.length) { n.push(k); render.call(this, l, r, k); };
    try { const g = loopsOf(V8, 48000); g.next(); expect(n).toEqual([]); /* building the engine is a step of its own */ for (let i = 0; i < 9; i++) g.next(); expect(n).toEqual([0, 1, 2, 4, 8, 16, 32, 32, 32]); } finally { EngineSound.prototype.render = render; }
  });
  it('their level brings them to what the player hears of the same engine at the same work, whatever the engine', () => {
    expect(CARS.length).toBe(12); const raw: number[] = [];
    for (const f of CARS) {
      const m = new EngineSound(f, 48000), n = 24000, L = new Float32Array(n), R = new Float32Array(n); Object.assign(m, { rpm: LOOP_RPM, throttle: 1, load: 1, boost: f.engine.induction === 'turbo' ? 1 : 0 }); for (let i = 0; i < 2; i++) m.render(L, R);
      const own = Math.sqrt((rms(L) ** 2 + rms(R) ** 2) / 2) * MODEL_GAIN, l = all(f); raw.push(dB(own / rms(l.on))); expect(Math.abs(dB(own / (rms(l.on) * l.level))), JSON.stringify(f.engine)).toBeLessThan(1.2);
    }
    expect(Math.max(...raw) - Math.min(...raw)).toBeGreaterThan(5); // one figure for all would be that far out
  });
});

describe('an electric rival hums', () => {
  const S = { spinF: 0, spinR: 0 }, sr = 48000;
  /** how much of the note `hz` there is, looking at whole turns of the loop */
  const note = (a: Float32Array, hz: number) => { let re = 0, im = 0; for (let i = 0; i < a.length; i++) { const p = 2 * Math.PI * hz * i / sr; re += a[i] * Math.cos(p); im += a[i] * Math.sin(p); } return 2 * Math.hypot(re, im) / a.length; };
  it('with the three notes of the player\'s own motor, through the same filter and as loud', () => {
    const l = all('electric');
    for (const [loop, mot] of [[l.on, 1], [l.off, -.5]] as const) {
      const m = motorSound({ ...S, mot, rpm: MOTOR_RPM }), w0 = 2 * Math.PI * m.cutoff, q = 10 ** (MOTOR_Q / 20), through = (hz: number) => { const x = 2 * Math.PI * hz / w0; return 1 / Math.hypot(1 - x * x, x / q); };
      const want = [MOTOR_PARTS[0] * through(m.f), MOTOR_PARTS[1] * through(2 * m.f), MOTOR_PARTS[2] * 8 / Math.PI ** 2 * through(m.third * m.f)].map(x => x * m.gain), got = [note(loop, m.f), note(loop, 2 * m.f), note(loop, m.third * m.f)];
      want.forEach((x, i) => expect(Math.abs(dB(got[i] * l.level / x)), `${mot} note ${i}`).toBeLessThan(.3));
      expect(note(loop, 1.5 * m.f)).toBeLessThan(got[0] / 500);
    }
    expect(rms(l.off)).toBeLessThan(rms(l.on) * .7); expect(rms(l.off)).toBeGreaterThan(rms(l.on) * .2);
  });
  it('and closes on itself: the step over the seam is one of those inside it', () => {
    for (const rate of [44100, 48000]) { const l = all('electric', rate); for (const a of [l.on, l.off]) { let most = 0; for (let i = 1; i < a.length; i++) most = Math.max(most, Math.abs(a[i] - a[i - 1])); expect(Math.abs(a[0] - a[a.length - 1])).toBeLessThanOrEqual(most * 1.001); expect(a.every(Number.isFinite)).toBe(true); expect(Math.abs(a.reduce((s, x) => s + x, 0) / a.length)).toBeLessThan(1e-4); } expect(l.on.length).toBeGreaterThan(rate / 5); }
  });
});

describe('how fast and how loud a loop is played', () => {
  const V8 = soundFactsFor({ engine: '5.0L V8', bodyStyle: 'coupe', redline: 7000 })!, S = { mot: 1, spinF: 0, spinR: 0 };
  it('an engine by its revs; a motor by its note, which starts above nothing, and silent once it stands', () => {
    expect(loopSpeed(V8, LOOP_RPM)).toBe(1); expect(loopSpeed(V8, 900)).toBeCloseTo(.2, 9); expect(loopLoud(V8, 0)).toBe(1);
    expect(loopSpeed('electric', MOTOR_RPM)).toBe(1); for (const rpm of [500, 3000, 15000]) expect(loopSpeed('electric', rpm)).toBeCloseTo(motorSound({ ...S, rpm }).f / motorSound({ ...S, rpm: MOTOR_RPM }).f, 9);
    expect(loopLoud('electric', 0)).toBe(0); expect(loopLoud('electric', 750)).toBeCloseTo(.5, 9); expect(loopLoud('electric', 9000)).toBe(1);
  });
  it('off its throttle, 2.5 m beside, a rival is louder than the wind at 30 m/s, whatever its engine, by the pulling loop it keeps: with the coasting one alone most are not', () => {
    const wind = Math.sqrt(1 / 3 * Math.PI / 2 * 600 / 24000) * 30 ** 2 * .00006, beside = hear({ id: 1, x: 2.5, z: 0, vx: 0, vz: 0 }, { x: 0, z: 0, h: 0, vx: 0, vz: 0 }, { id: 0, gain: 0, pan: 0, pitch: 1, dull: 0 }).gain; // audio.ts: noise from -1 to 1, what a low pass at 600 Hz leaves of it, its gain
    let under = 0; for (const f of [...CARS, V8]) { const l = all(f), over = (pull: number) => dB(rms(l.on.map((x, i) => pull * x + (1 - pull) * l.off[i])) * l.level * beside / wind), who = JSON.stringify(f.engine); if (over(0) < 0) under++; expect(over(LEAST_PULL), who).toBeGreaterThan(3); expect(over(1), who).toBeGreaterThan(over(LEAST_PULL) + 12); } expect(under).toBeGreaterThan(CARS.length / 2);
  });
});
