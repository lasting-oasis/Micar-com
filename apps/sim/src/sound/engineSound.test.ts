import { describe, expect, it } from 'vitest';
import { EngineSound } from './engineSound';
import { orderDb, rmsDb } from './orders';
import type { EngineFacts, ExhaustFacts, SoundFacts } from './facts';

const SR = 48000;
const engine = (o: Partial<EngineFacts>): EngineFacts => ({ cylinders: 4, layout: 'inline', crank: null, displacementL: 2, induction: 'na', ...o });
const exhaust = (o: Partial<ExhaustFacts>): ExhaustFacts => ({ layout: 'single', crossover: 0, runnerM: [0.4, 0.4], branchM: [0.6, 0.6], pipeM: 3, pipeDiaMm: 60, muffler: 'chambered', overrunPops: false, ...o });
const facts = (e: Partial<EngineFacts>, x: Partial<ExhaustFacts> = {}, more: Partial<SoundFacts> = {}): SoundFacts =>
  ({ engine: engine(e), exhaust: exhaust(x), redline: 7000, basis: { engine: 'class', exhaust: 'class' }, ...more });

type Drive = { rpm?: number; throttle?: number; load?: number; boost?: number; cut?: number; limit?: number };
type Mix = { exhaustGain: number; intakeGain: number; bayGain: number };
const EXHAUST: Mix = { exhaustGain: 1, intakeGain: 0, bayGain: 0 }, INTAKE: Mix = { exhaustGain: 0, intakeGain: 1, bayGain: 0 };
/** Render `seconds` after a one second warm-up at a steady state; returns the left and right channels. The pipe tests listen to the exhaust alone. */
function render(f: SoundFacts, d: Drive, seconds = 2, spread = 1, mix: Mix = EXHAUST): [Float32Array, Float32Array] {
  const s = new EngineSound(f, SR, { seed: 7, spread });
  Object.assign(s, { rpm: 3000, throttle: 1, load: 1, boost: 0, cut: 0, ...d, ...mix });
  const warm = new Float32Array(SR); s.render(warm, new Float32Array(SR));
  const L = new Float32Array(SR * seconds), R = new Float32Array(SR * seconds); s.render(L, R);
  return [L, R];
}
const V8 = { cylinders: 8, layout: 'v', displacementL: 5 } as const;

describe('EngineSound: what the firing pattern does', () => {
  it('an inline-four into one pipe is dominated by order 2, with no half orders', () => {
    const [L] = render(facts({}), {});
    const main = orderDb(L, SR, 3000, 2);
    for (const o of [0.5, 1, 1.5, 2.5]) expect(main - orderDb(L, SR, 3000, o)).toBeGreaterThan(20);
  });
  it('one bank pipe of a cross-plane V8 carries orders 1.5 and 2.5 near order 4, and none at 1 or 2: the burble', () => {
    const [L] = render(facts({ ...V8, crank: 'cross' }, { layout: 'dual' }), {});
    const at = (o: number) => orderDb(L, SR, 3000, o);
    expect(at(4) - Math.max(at(1.5), at(2.5))).toBeLessThan(10);
    for (const half of [1.5, 2.5]) for (const whole of [1, 2]) expect(at(half) - at(whole)).toBeGreaterThan(15);
  });
  it('merging the banks of a cross-plane V8 through equal pipes removes the burble', () => {
    const [L] = render(facts({ ...V8, crank: 'cross' }, { layout: 'merge' }), {});
    const main = orderDb(L, SR, 3000, 4);
    expect(main - orderDb(L, SR, 3000, 1.5)).toBeGreaterThan(20);
    expect(main - orderDb(L, SR, 3000, 2.5)).toBeGreaterThan(20);
  });
  it('unequal bank pipes before the join bring part of the burble back', () => {
    const eq = render(facts({ ...V8, crank: 'cross' }, { layout: 'merge' }), {})[0];
    const uneq = render(facts({ ...V8, crank: 'cross' }, { layout: 'merge', branchM: [0.5, 0.9] }), {})[0];
    expect(orderDb(uneq, SR, 3000, 2.5) - orderDb(eq, SR, 3000, 2.5)).toBeGreaterThan(10);
  });
  it('one bank pipe of a flat-plane V8 has order 2 and no half orders', () => {
    const [L] = render(facts({ ...V8, crank: 'flat' }, { layout: 'dual' }), {});
    const o2 = orderDb(L, SR, 3000, 2);
    expect(o2 - orderDb(L, SR, 3000, 1.5)).toBeGreaterThan(20);
    expect(o2 - orderDb(L, SR, 3000, 2.5)).toBeGreaterThan(20);
  });
  it('unequal runners on a flat-four raise the half orders by at least 10 dB: the rumble', () => {
    const eq = render(facts({ layout: 'flat', displacementL: 2.5 }), {})[0];
    const uneq = render(facts({ layout: 'flat', displacementL: 2.5 }, { runnerM: [0.3, 0.75] }), {})[0];
    expect(orderDb(uneq, SR, 3000, 2.5) - orderDb(eq, SR, 3000, 2.5)).toBeGreaterThan(10);
    expect(orderDb(uneq, SR, 3000, 3.5) - orderDb(eq, SR, 3000, 3.5)).toBeGreaterThan(10);
  });
  it('a stereo pair of dual pipes keeps each bank mostly on its own side', () => {
    const [L, R] = render(facts({ ...V8, crank: 'cross' }, { layout: 'dual' }), {}, 2, 0.7);
    let diff = 0; for (let i = 0; i < L.length; i++) diff += Math.abs(L[i] - R[i]);
    expect(diff / L.length).toBeGreaterThan(1e-4);
  });
});

describe('EngineSound: load, pipes and add-ons', () => {
  it('is louder at full load than at light load', () => {
    expect(rmsDb(render(facts({}), {})[0]) - rmsDb(render(facts({}), { throttle: 0.15, load: 0.1 })[0])).toBeGreaterThan(6);
  });
  it('idles with the pedal off: the engine keeps firing near idle speed', () => {
    const off = rmsDb(render(facts({}), { rpm: 800, throttle: 0, load: 0 })[0]);
    const cracked = rmsDb(render(facts({}), { rpm: 800, throttle: 0.08, load: 0.05 })[0]);
    expect(cracked - off).toBeLessThan(4);
  });
  it('on the overrun the exhaust is well down on full load but still there', () => {
    const full = rmsDb(render(facts({}), { rpm: 5000 })[0]);
    const lifted = rmsDb(render(facts({}), { rpm: 5000, throttle: 0, load: -0.5 })[0]);
    expect(full - lifted).toBeGreaterThan(12);
    expect(full - lifted).toBeLessThan(26);
  });
  it('coming down to idle with the pedal off never steps the level by more than 6 dB between 200 rpm steps', () => {
    let last = NaN;
    for (let rpm = 2600; rpm >= 800; rpm -= 200) {
      const db = rmsDb(render(facts({}), { rpm, throttle: 0, load: -0.2 }, 1)[0]);
      if (!Number.isNaN(last)) expect(Math.abs(db - last)).toBeLessThan(6);
      last = db;
    }
  });
  it('a bigger cylinder takes longer to empty, so its pulse carries less of the high orders', () => {
    const tilt = (displacementL: number) => { const [L] = render(facts({ displacementL }, { muffler: 'none' }), { rpm: 1500 }); return orderDb(L, SR, 1500, 8) - orderDb(L, SR, 1500, 40); };   // 200 Hz against 1 kHz
    expect(tilt(3.6) - tilt(1.2)).toBeGreaterThan(2);
  });
  it('a cut engine (limiter, shift) is much quieter than a firing one', () => {
    expect(rmsDb(render(facts({}), {})[0]) - rmsDb(render(facts({}), { cut: 1 })[0])).toBeGreaterThan(10);
  });
  /** how many times a second the level falls below a third of its loudest 8 ms and comes back */
  const dips = (L: Float32Array) => { const w = SR / 125, lv = Array.from({ length: Math.floor(L.length / w) }, (_, i) => rmsDb(L.subarray(i * w, (i + 1) * w))), top = Math.max(...lv); let n = 0, low = false; for (const x of lv) { if (!low && x < top - 10) { low = true; n++; } else if (low && x > top - 5) low = false; } return n; };
  it('held at its limiter it cuts and comes back by itself, about thirteen times a second', () => { const [L] = render(facts(V8), { rpm: 7000, limit: 1 }, 2); expect(dips(L) / 2).toBeGreaterThan(11); expect(dips(L) / 2).toBeLessThan(15); expect(dips(render(facts(V8), { rpm: 7000 }, 2)[0])).toBe(0); });
  it('a chambered muffler is quieter than a straight pipe', () => {
    expect(rmsDb(render(facts({}, { muffler: 'none' }), {})[0]) - rmsDb(render(facts({}, { muffler: 'chambered' }), {})[0])).toBeGreaterThan(3);
  });
  it('a packed muffler takes more from the high orders than from the low ones', () => {
    const open = render(facts({}, { muffler: 'none' }), {})[0], packed = render(facts({}, { muffler: 'straight' }), {})[0];
    const lossAt = (o: number) => orderDb(open, SR, 3000, o) - orderDb(packed, SR, 3000, o);
    expect(lossAt(40) - lossAt(2)).toBeGreaterThan(6);
  });
  it('the intake is loud with the throttle open and nearly gone with it shut', () => {
    const open = render(facts({}), {}, 2, 1, INTAKE)[0], shut = render(facts({}), { throttle: 0.05, load: 0 }, 2, 1, INTAKE)[0];
    expect(rmsDb(open) - rmsDb(shut)).toBeGreaterThan(30);
  });
  it('a supercharger adds a whine at its lobe order', () => {
    const f = facts({ ...V8, crank: 'cross', induction: 'super' }, { layout: 'dual' });
    const plain = render(f, {})[0], blown = render({ ...f, blowerOrder: 18.4 }, {})[0];
    expect(orderDb(blown, SR, 3000, 18.4) - orderDb(plain, SR, 3000, 18.4)).toBeGreaterThan(10);
  });
  it('releases stored boost as a short audible tail after the pedal closes', () => {
    const engine = new EngineSound(facts({ induction: 'turbo' }), SR);
    // Isolate induction. With the three other buses muted the release must still be audible.
    Object.assign(engine, { rpm: 4500, throttle: 1, load: 1, boost: 1, exhaustGain: 0, intakeGain: 0, bayGain: 0 });
    const left = new Float32Array(SR), right = new Float32Array(SR);
    engine.render(left, right);
    Object.assign(engine, { throttle: 0, load: -.2, boost: 0 });
    engine.render(left, right);
    const release = rmsDb(left.subarray(Math.round(SR * .04), Math.round(SR * .12)));
    const settled = rmsDb(left.subarray(Math.round(SR * .8)));
    expect(release).toBeGreaterThan(-35);
    expect(release - settled).toBeGreaterThan(12);
  });
  it('told when to vent, it vents once for each signal however long that stays up, and no longer by itself', () => {
    const run = (at: number[], own = false) => { const s = new EngineSound(facts({ induction: 'turbo' }), SR, { seed: 7, spread: 0 }); Object.assign(s, { rpm: 4000, throttle: 1, load: 1, boost: 1, ownVent: own, exhaustGain: 0, intakeGain: 1, bayGain: 0 }); s.render(new Float32Array(SR), new Float32Array(SR)); Object.assign(s, { throttle: 0, load: 0, boost: 0 }); const out = new Float32Array(SR * 2 - (SR * 2) % 128), b = new Float32Array(128); for (let i = 0; i < out.length / 128; i++) { s.vent = at.some(x => i >= x && i < x + 8) ? .8 : 0; s.render(b, new Float32Array(128)); out.set(b, i * 128); } return out; };
    const quiet = run([]), extra = (a: Float32Array) => a.reduce((e, x, i) => e + (x - quiet[i]) ** 2, 0), one = extra(run([10])); expect(one).toBeGreaterThan(0); const two = extra(run([10, 380])) / one; expect(two).toBeGreaterThan(1.6); expect(two).toBeLessThan(2.4); expect(extra(run([], true))).toBeGreaterThan(one / 4);
  });
  it('a turbo softens the exhaust at the same load', () => {
    expect(rmsDb(render(facts({}), {})[0]) - rmsDb(render(facts({ induction: 'turbo' }), {})[0])).toBeGreaterThan(2);
  });
  it('pops on the overrun only when the car leaves fuel in', () => {
    const liftOff = (pops: boolean) => {
      const s = new EngineSound(facts({ ...V8, crank: 'cross' }, { layout: 'dual', overrunPops: pops }), SR, { seed: 3, spread: 1 });
      Object.assign(s, { rpm: 5500, throttle: 1, load: 1 });
      const buf = new Float32Array(SR * 2), r = new Float32Array(SR * 2); s.render(buf, r);
      Object.assign(s, { throttle: 0, load: -0.3 }); s.render(buf, r);
      let peak = 0; for (let i = SR / 2; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i]));
      return peak;
    };
    expect(liftOff(true)).toBeGreaterThan(liftOff(false) * 2);
  });
});

describe('EngineSound: safety and cost', () => {
  it('stays finite and inside -1..1 for twenty seconds of random driving', () => {
    const s = new EngineSound(facts({ ...V8, crank: 'cross', induction: 'turbo' }, { layout: 'dual', crossover: 0.25, overrunPops: true }, { blowerOrder: 18.4 }), SR, { seed: 11 });
    const L = new Float32Array(128), R = new Float32Array(128);
    let bad = 0, x = 12345; const rnd = () => ((x = (x * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (let q = 0; q < 20 * SR / 128; q++) {
      if (q % 20 === 0) Object.assign(s, { rpm: rnd() * 9000, throttle: rnd(), load: rnd() * 2 - 1, boost: rnd(), cut: rnd() > 0.8 ? 1 : 0 });
      s.render(L, R);
      for (let i = 0; i < 128; i++) if (!(Math.abs(L[i]) <= 1 && Math.abs(R[i]) <= 1)) bad++;
    }
    expect(bad).toBe(0);
  });
  // The audio thread hands the model whatever floats it is given. Past either end of its range an input counts as that end.
  it.each([
    ['boost below 0', { boost: -0.2 }, { boost: 0 }],
    // What WebKit hands a k-rate param on the first block of a setTargetAtTime that leaves 0: currentFrame * (1 / sampleRate)
    // can round below currentTime = currentFrame / sampleRate, and the result comes out a hair under 0 (iPhone, 48 kHz).
    ['boost a hair below 0, as WebKit gives on a spool-up from rest', { boost: -1.4e-17 }, { boost: 0 }],
    ['boost above 1', { boost: 1.7 }, { boost: 1 }],
    ['throttle below 0', { throttle: -0.5 }, { throttle: 0 }],
    ['throttle above 1', { throttle: 1.5 }, { throttle: 1 }],
    ['load above 1', { load: 2 }, { load: 1 }],
    ['rpm below 0', { rpm: -500 }, { rpm: 0 }],
    // Far past anything the game sends (about 4.7 x redline at most, on a downshift), so the crank clock's cost stays bounded: millions of rpm once hung the audio thread.
    ['rpm above ten times the redline', { rpm: 3e6 }, { rpm: 70000 }],
    ['boost NaN', { boost: NaN }, { boost: 0 }],
    ['rpm NaN', { rpm: NaN }, { rpm: 0 }],
    ['throttle NaN', { throttle: NaN }, { throttle: 0 }],
    ['load NaN', { load: NaN }, { load: -1 }],
    ['cut NaN', { cut: NaN }, { cut: 0 }],
  ] as [string, Drive, Drive][])('a turbo engine told %s stays finite and sounds as at the end of the range', (_, past, end) => {
    const f = facts({ induction: 'turbo' }), all: Mix = { exhaustGain: 1, intakeGain: 1, bayGain: 1 };
    const [L, R] = render(f, past, 1, 0.5, all), [E, F] = render(f, end, 1, 0.5, all);
    expect(L.every(Number.isFinite) && R.every(Number.isFinite)).toBe(true);
    let most = 0; for (let i = 0; i < L.length; i++) most = Math.max(most, Math.abs(L[i] - E[i]), Math.abs(R[i] - F[i]));
    expect(most).toBe(0);
  });
  it('falls silent when the engine stops', () => {
    const s = new EngineSound(facts({}), SR, { seed: 1 });
    Object.assign(s, { rpm: 3000, throttle: 1, load: 1 });
    const L = new Float32Array(SR), R = new Float32Array(SR); s.render(L, R);
    s.rpm = 0; s.throttle = 0; s.load = 0; s.render(L, R); s.render(L, R);
    expect(rmsDb(L.subarray(SR / 2))).toBeLessThan(-80);
  });
  it('renders a V8 with dual pipes at least five times faster than real time', () => {
    const s = new EngineSound(facts({ ...V8, crank: 'cross' }, { layout: 'dual', crossover: 0.25 }), SR, { seed: 1 });
    Object.assign(s, { rpm: 6000, throttle: 1, load: 1 });
    const L = new Float32Array(128), R = new Float32Array(128);
    for (let q = 0; q < 2 * SR / 128; q++) s.render(L, R); // warm the JIT
    const t0 = process.cpuUsage(); // (this test's own time on the processor: what else the machine is doing is nothing to it)
    for (let q = 0; q < 10 * SR / 128; q++) s.render(L, R);
    const ms = process.cpuUsage(t0).user / 1000;
    console.log(`engine sound: 10 s of V8 audio in ${ms.toFixed(0)} ms (${(ms / 100).toFixed(2)}% of one core here)`);
    expect(ms).toBeLessThan(2000);
  });
});
