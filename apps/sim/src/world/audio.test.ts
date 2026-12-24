import { afterEach, describe, expect, it, vi } from 'vitest';
import { Audio, SFX_NAMES, STEP_SOUND, engineDrive, motorSound, soundMode, type Opponent, type SoundMode } from './audio';
import { soundFactsFor } from '../sound/carSound';
import type { SoundFacts } from '../sound/facts';
import { CAMERA_MIX, hear, type Ear } from '../sound/mix';
import { LEAST_PULL, type Loops, type RivalEngine } from '../sound/rivalLoop';
import { OPTION_DEFAULTS, resetOptions, setOption } from './options';
import { groupFields } from './optionRows';
import { carParams, makeVehicle, NO_INPUT, torqueAt } from './physics';
import { ARCHETYPES, STOCK_CFG, TUNE_DEF, specFor } from './data';
import { Driver } from './driver';
import { SURFACES } from './surface';

describe('Audio', () => {
  it('is a no-op before resume and where there is no AudioContext (node)', () => {
    const a = new Audio(); const V = makeVehicle(carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF));
    expect(() => { a.sfx('horn'); a.engine(V, 10, true); a.resume(); a.sfx('crash'); a.engine(V, 10, false); a.silence(); a.suspend(); a.setMute(true); a.dispose(); }).not.toThrow();
    expect(a.levels()).toEqual([]);
    expect(a.isMuted).toBe(true);
  });
});

describe('engine sound model wiring', () => {
  const car = () => makeVehicle(carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF));
  it('is the default, and ?sound=classic brings the old synth back', () => {
    expect(soundMode('?sound=model')).toBe('model');
    expect(soundMode('?physics=core&sound=model')).toBe('model');
    expect(soundMode('')).toBe('model');
    expect(soundMode('?sound=loud')).toBe('model');
    expect(soundMode('?sound=classic')).toBe('classic');
    expect(soundMode('?physics=core&sound=classic')).toBe('classic');
  });
  it('passes rpm, throttle and boost through, and reads load from the torque that reaches the wheels, not from the pedal', () => {
    const V = car(), P = V.P; V.rpm = 4200; V.thr = .6; V.boost = .4; V.gear = 2; const most = torqueAt(P, 4200, 1) * P.gears[1] * P.fin * P.eff / P.r;
    V.Fdrive = most * .45; const d = engineDrive(V); expect(d).toMatchObject({ rpm: 4200, throttle: .6, boost: .4, cut: 0, limit: 0 }); expect(d.load).toBeCloseTo(.45, 6);
    V.Fdrive = most * 1.5; expect(engineDrive(V).load).toBe(1); // the core's launch can hold more than the curve: never above 1
    V.shift = .1; expect(engineDrive(V)).toMatchObject({ load: 0, cut: 1, limit: 0 }); // the pedal down in a gear change: no load
  });
  it('knows an engine held at its limiter, which is not a cut that the frame rate happens to catch', () => {
    const d = new Driver(specFor({ make: 'Ford', model: 'Mustang', bodyStyle: 'coupe' }), { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 }), opts = { drift: false, fuel: () => 50, burn: () => {}, collide: () => 0 };
    for (let i = 0; i < 9 * 60; i++) d.stepFrame(1 / 60, { ...NO_INPUT, fwd: 1, manual: true }, opts);
    let on = 0; for (let i = 0; i < 120; i++) { d.stepFrame(1 / 60, { ...NO_INPUT, fwd: 1, manual: true }, opts); on += engineDrive(d.V).limit; } expect(on).toBe(120);
    d.stepFrame(1 / 60, NO_INPUT, opts); for (let i = 0; i < 60; i++) d.stepFrame(1 / 60, NO_INPUT, opts); expect(engineDrive(d.V).limit).toBe(0);
  });
  it('and in the next gear, far below it, is at no limiter, however long it was held there', () => {
    const d = new Driver(specFor({ make: 'Ford', model: 'Mustang', bodyStyle: 'coupe' }), { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 }), opts = { drift: false, fuel: () => 50, burn: () => {}, collide: () => 0 };
    for (let i = 0; i < 9 * 60; i++) d.stepFrame(1 / 60, { ...NO_INPUT, fwd: 1, manual: true }, opts); expect(engineDrive(d.V).limit).toBe(1);
    let on = 0, n = 0; for (let i = 0; i < 60; i++) { d.stepFrame(1 / 60, { ...NO_INPUT, fwd: 1, manual: true, shiftUp: i === 0 }, opts); if (d.V.shift <= 0) { on += engineDrive(d.V).limit; n++; } }
    expect(d.V.gear).toBe(2); expect(n).toBeGreaterThan(20); expect(on).toBe(0);
  });
  it('spools a stock turbo under load and vents on lift; installed kits use their own pressure', () => {
    const v = car(); v.rpm = 5000; v.thr = 1;
    expect(engineDrive(v, true).boost).toBe(1);
    expect(engineDrive(v, false).boost).toBe(0);
    v.thr = 0; expect(engineDrive(v, true).boost).toBe(0);
    v.rpm = 1000; v.thr = 1; expect(engineDrive(v, true).boost).toBe(0);
    const tuned = makeVehicle(carParams(ARCHETYPES.sedan, { ...STOCK_CFG.perf, turbo: 1 }, TUNE_DEF));
    tuned.boost = .35;
    expect(engineDrive(tuned, true).boost).toBe(.35);
  });
  it('reports engine braking as negative load on a closed throttle', () => {
    const V = car(); V.rpm = V.P.redline; V.thr = 0;
    expect(engineDrive(V).load).toBeLessThan(0);
  });
  it('cuts the firing during a shift, past the limiter and with a blown engine', () => {
    const a = car(); a.thr = 1; a.shift = 0.2; expect(engineDrive(a).cut).toBe(1);
    const b = car(); b.thr = 1; b.rpm = b.P.redline + 200; expect(engineDrive(b).cut).toBe(1);
    const c = car(); c.thr = 1; c.blown = true; expect(engineDrive(c).cut).toBe(1);
  });
  // The Garage swaps the car's Params and keeps its state: a boost left from the turbo it had made the
  // non-turbo model's firing and intake pulses up to 1.6 times as big.
  it('tells the sound no boost once the Garage has taken the turbo off, on the throttle or off it', () => {
    const spec = specFor({ make: 'Ford', model: 'Mustang', bodyStyle: 'coupe' });
    const maxed = { ...STOCK_CFG, perf: { engine: 3, ecu: 3, turbo: 3, trans: 3, susp: 3, nos: 3, tires: 3, brakes: 3, weight: 3 } as const };
    const d = new Driver(spec, { cfg: maxed, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 });
    const opts = { drift: false, fuel: () => 50, burn: () => {}, collide: () => 0 };
    const full = { ...NO_INPUT, fwd: 1 };
    for (let i = 0; i < 6 * 60; i++) d.stepFrame(1 / 60, full, opts);
    expect(engineDrive(d.V).boost).toBeGreaterThan(0.9);   // spooled up
    d.rebuild(spec, { cfg: { ...maxed, perf: { ...maxed.perf, turbo: 0 } }, tune: TUNE_DEF });
    const told: number[] = [];
    for (let i = 0; i < 2 * 60; i++) { d.stepFrame(1 / 60, full, opts); told.push(engineDrive(d.V).boost); }
    for (let i = 0; i < 10 * 60; i++) { d.stepFrame(1 / 60, NO_INPUT, opts); told.push(engineDrive(d.V).boost); }
    expect(Math.max(...told)).toBe(0);
  });
  it('accepts a car before the sound is switched on', () => {
    const a = new Audio();
    expect(() => { a.setCar(soundFactsFor({ engine: '5.0L V8', bodyStyle: 'coupe', redline: 7000 })); a.setCar(null); }).not.toThrow();
  });
});

describe('what a physics step did, heard at its own moment', () => {
  /** an output that keeps when each sound was started and how loud */
  const listen = (mode: SoundMode = 'classic') => {
    const started: number[] = [], voices: { frequency: { value: number } }[] = [];
    const param = () => ({ value: 0, setTargetAtTime(v: number) { this.value = v; }, setValueAtTime() {}, cancelScheduledValues() {}, exponentialRampToValueAtTime() {} });
    const mk = (extra: object = {}) => { const n = { connect: (d: unknown) => d, disconnect() {}, gain: param(), frequency: param(), Q: param(), type: '', ...extra }; return n; };
    const src = () => mk({ buffer: null, loop: false, start: (t?: number) => { if (t !== undefined) started.push(t); }, stop() {} });
    class Ctx { state = 'running'; currentTime = 10; sampleRate = 48000; destination = {}; addEventListener() {} removeEventListener() {} resume() { return Promise.resolve(); } close() { return Promise.resolve(); } createBuffer() { return { getChannelData: () => new Float32Array(8) }; } createGain() { return mk(); } createBiquadFilter() { return mk(); } createOscillator() { const o = src(); voices.push(o); return o; } createBufferSource() { return src(); } }
    (globalThis as { AudioContext?: unknown }).AudioContext = Ctx;
    const a = new Audio(false, mode); a.resume(); started.length = 0; return { a, started, voices };
  };
  afterEach(() => { delete (globalThis as { AudioContext?: unknown }).AudioContext; });
  it('each kind of event has a sound the synth knows; a refused press has none', () => {
    for (const n of Object.values(STEP_SOUND)) expect(SFX_NAMES as readonly string[]).toContain(n);
    expect(STEP_SOUND.refused).toBeUndefined(); expect(Object.keys(STEP_SOUND).sort()).toEqual(['bov', 'crash', 'nos', 'shift']);
  });
  /** the engine model playing, with what is written to each of its parameters */
  const withModel = () => { const { a, started } = listen(), wrote: Record<string, [number, number][]> = {}; const parameters = { get: (k: string) => ({ setValueAtTime: (v: number, t: number) => { (wrote[k] ??= []).push([v, +t.toFixed(4)]); }, setTargetAtTime() {} }) }; Object.assign(a, { facts: {}, node: { parameters, port: { postMessage() {} }, disconnect() {} } }); return { a, started, wrote }; };
  it('with the engine model playing, a gear change is one cut at its own moment, and two that follow at once stay two', () => {
    const { a, wrote } = withModel();
    try { a.steps([{ kind: 'shift', at: .01, v: -1, cut: .1 }, { kind: 'shift', at: .11, v: -1, cut: .1 }]); expect(wrote.gear).toEqual([[1, 10.01], [0, 10.08], [1, 10.11], [0, 10.18]]); }
    finally { a.dispose(); }
  });
  it('a turbo vents through the model once, and by the noise burst only where there is no model', () => {
    const m = withModel(); try { m.a.steps([{ kind: 'bov', at: .02, v: .8 }]); expect(m.wrote.vent).toEqual([[.8, 10.02], [0, 10.04]]); expect(m.started).toEqual([]); } finally { m.a.dispose(); }
    const o = listen(); try { o.a.steps([{ kind: 'bov', at: .02, v: .8 }]); expect(o.started).toEqual([10.02]); } finally { o.a.dispose(); }
  });
  it('two events inside one slow frame keep the time between them', () => {
    const { a, started } = listen();
    try { for (const n of Object.values(STEP_SOUND)) { started.length = 0; a.sfx(n!, .01); a.sfx(n!, .06); expect(started, n).toEqual([10.01, 10.06]); } }
    finally { a.dispose(); }
  });
  it('an electric car: its pitch is its motor\'s and its loudness what the motor does, slowing the car included', () => {
    const V = makeVehicle(carParams(specFor({ make: 'Tezla', model: 'Modell 3', bodyStyle: 'sedan', year: 2024 }), STOCK_CFG.perf, TUNE_DEF)), { a, voices } = listen('model'); a.setCar('electric');
    const hear = (rpm: number, mot: number, sp = 20) => { V.rpm = rpm; V.mot = mot; a.engine(V, sp, true); return { pitch: voices[0].frequency.value, third: voices[2].frequency.value / voices[0].frequency.value, loud: a.levels()[0] }; };
    try {
      const slow = hear(4000, .5), fast = hear(8000, .5); expect(fast.pitch).toBeGreaterThan(slow.pitch * 1.5); expect(hear(8000, .5, 40).pitch).toBe(fast.pitch); expect(fast.pitch).toBe(motorSound(V).f);
      const pull = hear(8000, 1), coast = hear(8000, 0), regen = hear(8000, -.5); expect(pull.loud).toBeGreaterThan(regen.loud * 1.3); expect(regen.loud).toBeGreaterThan(coast.loud * 1.5); expect(coast.loud).toBeGreaterThan(0); expect(regen.pitch).toBe(coast.pitch); expect(regen.third).toBeGreaterThan(coast.third + .1); expect(hear(0, 0).loud).toBe(0);
      V.spinR = 1; expect(hear(8000, 1).pitch).toBeGreaterThan(pull.pitch * 1.2);
    } finally { a.dispose(); }
  });
  it('an electric car makes no sound of an engine: no gear change, no turbo letting go, no nitrous', () => { const { a, started } = listen('model'); try { for (const n of ['shift', 'bov', 'nosfire']) { a.setCar('electric'); started.length = 0; a.sfx(n, .5); expect(started, n).toEqual([]); a.setCar(null); a.sfx(n, .5); expect(started, n).toEqual([10.5]); } } finally { a.dispose(); } });
});

describe('what the car touches is heard', () => {
  /** an output whose gains and filters take the value they are told at once */
  const listen = () => {
    const param = () => { const p = { value: 0, setTargetAtTime(v: number) { p.value = v; }, setValueAtTime(v: number) { p.value = v; }, cancelScheduledValues() {}, exponentialRampToValueAtTime() {} }; return p; };
    const filters: { type: string; frequency: { value: number }; Q: { value: number } }[] = [], mk = () => ({ connect: (d: unknown) => d, disconnect() {}, gain: param(), frequency: param(), Q: param(), type: '', buffer: null, loop: false, start() {}, stop() {} });
    class Ctx { state = 'running'; currentTime = 1; sampleRate = 48000; destination = {}; addEventListener() {} removeEventListener() {} resume() { return Promise.resolve(); } close() { return Promise.resolve(); } createBuffer() { return { getChannelData: () => new Float32Array(8) }; } createGain() { return mk(); } createBiquadFilter() { const f = mk(); filters.push(f); return f; } createOscillator() { return mk(); } createBufferSource() { return mk(); } }
    (globalThis as { AudioContext?: unknown }).AudioContext = Ctx; const a = new Audio(); a.resume();
    const V = makeVehicle(carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF)); V.u = 20; return { a, V, filters, heard: () => { const [, , skid, , , ground, scrape] = a.levels(); return { skid, ground, scrape }; } };
  };
  afterEach(() => { delete (globalThis as { AudioContext?: unknown }).AudioContext; });
  it('kerbs rumble, grass rustles and gravel hisses, each in its own band; asphalt does none of it, nor does a car that stands', () => {
    const { a, V, filters, heard } = listen();
    try {
      a.engine(V, 20, true); expect(heard()).toEqual({ skid: 0, ground: 0, scrape: 0 });
      for (const s of ['kerb', 'grass', 'gravel'] as const) { V.on.fill(s); a.engine(V, 20, true); expect(heard().ground, s).toBeGreaterThan(.03); expect(filters.some(f => f.frequency.value === SURFACES[s].hz), s).toBe(true); }
      const full = heard().ground; V.on = ['gravel', 'asphalt', 'gravel', 'asphalt']; a.engine(V, 20, true); expect(heard().ground).toBeCloseTo(full / 2, 9);
      a.engine(V, 0, true); expect(heard().ground).toBe(0);
    } finally { a.dispose(); }
  });
  it('a tyre squeals on hard ground and not on grass', () => {
    const { a, V, heard } = listen();
    try { V.hand = true; V.beta = .5; a.engine(V, 20, true); const hard = heard().skid; expect(hard).toBeGreaterThan(.1); V.on.fill('grass'); a.engine(V, 20, true); expect(heard().skid).toBe(0); V.on = ['asphalt', 'grass', 'kerb', 'grass']; V.v = 5; V.hand = false; a.engine(V, 20, true); expect(heard().skid).toBeGreaterThan(0); expect(heard().skid).toBeLessThan(hard); }
    finally { a.dispose(); }
  });
  it('a scrape is a sound of its own that lasts as long as the car slides along the wall, louder the faster it does, and never a crash', () => {
    const { a, V, heard } = listen();
    try {
      a.engine(V, 20, true); a.scrape(10); expect(heard().scrape).toBeCloseTo(.06, 9); a.scrape(20); expect(heard().scrape).toBeCloseTo(.12, 9); a.scrape(60); expect(heard().scrape).toBeCloseTo(.14, 9); a.scrape(0); expect(heard().scrape).toBe(0);
      a.scrape(20); V.on.fill('gravel'); a.engine(V, 20, true); a.engine(V, 20, false); expect(heard()).toEqual({ skid: 0, ground: 0, scrape: 0 }); // paused, or out of the car
      a.scrape(20); expect(heard().scrape).toBe(0); expect(SFX_NAMES as readonly string[]).not.toContain('scrape');
    } finally { a.dispose(); }
  });
  it('before the sound is on, a scrape is nothing', () => { expect(() => new Audio().scrape(20)).not.toThrow(); });
});

// A stand-in for the browser's audio: nodes accept anything, and the context counts what matters here.
describe('one audio output, and waking it', () => {
  const made: FakeCtx[] = [];
  const node = (): unknown => new Proxy(function () { /* callable */ } as object, {
    get: (t, k) => k === 'then' ? undefined : k === 'value' ? 0 : ((t as Record<string | symbol, unknown>)[k] ??= node()),
    set: (t, k, v) => { (t as Record<string | symbol, unknown>)[k] = v; return true; },
    apply: () => node(),
  });
  class FakeCtx {
    /** The browser refuses to make a context: the constructor throws. */
    static refusing = false;
    /** The state a new context starts in: 'suspended' when made outside a tap the browser counts. */
    static startState = 'running';
    /** Whether resume() takes effect: not inside a tap an iPhone does not count (pointerdown). */
    static counted = true;
    state = FakeCtx.startState; currentTime = 0; sampleRate = 48000; destination = node(); resumed = 0; closed = 0; oscillators = 0; masters: { disconnect: () => void; cut: number }[] = [];
    audioWorklet = { addModule: () => Promise.resolve() };
    /** Every analyser made, with the sample value it reads back. */
    analysers: { fill: number; fftSize: number; from: unknown; connect: () => void; disconnect: () => void; getFloatTimeDomainData: (b: Float32Array) => void }[] = [];
    /** 'statechange' listeners: a real context fires the event on every change of state. */
    private onState: (() => void)[] = [];
    addEventListener(type: string, f: () => void) { if (type === 'statechange') this.onState.push(f); }
    removeEventListener(type: string, f: () => void) { if (type === 'statechange') this.onState = this.onState.filter(g => g !== f); }
    setState(s: string) { this.state = s; for (const f of this.onState) f(); }
    constructor() { if (FakeCtx.refusing) throw new Error('cannot make an AudioContext'); made.push(this); }
    createAnalyser() { const a = { fill: 0, fftSize: 2048, from: null as unknown, connect() {}, disconnect() {}, getFloatTimeDomainData(b: Float32Array) { b.fill(a.fill); } }; this.analysers.push(a); return a; }
    resume() { this.resumed++; if (FakeCtx.counted) this.setState('running'); return Promise.resolve(); }
    suspend() { this.setState('suspended'); return Promise.resolve(); }
    close() { this.closed++; this.setState('closed'); return Promise.resolve(); }
    createBuffer() { return { getChannelData: () => new Float32Array(8) }; }
    createGain() { const g = node() as { disconnect: () => void; cut: number }; const m = { cut: 0, gain: { value: 0, setTargetAtTime() {}, setValueAtTime() {}, cancelScheduledValues() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: (d: unknown) => { if (this.analysers.includes(d as never)) (d as { from: unknown }).from = m; return d; }, disconnect: () => { m.cut++; } }; this.masters.push(m); void g; return m; }
    createOscillator() { this.oscillators++; return node(); } createBiquadFilter() { return node(); } createBufferSource() { return node(); }
  }
  const G = globalThis as unknown as { AudioContext?: unknown; AudioWorkletNode?: unknown };
  const withFake = () => { made.length = 0; FakeCtx.refusing = false; FakeCtx.startState = 'running'; FakeCtx.counted = true; G.AudioContext = FakeCtx; };
  afterEach(() => { delete G.AudioContext; delete G.AudioWorkletNode; });
  /** The engine model's node: its port is what the processor talks to the page through. */
  const ports: { onmessage: ((e: { data: unknown }) => void) | null }[] = [];
  /** The worklet nodes made, for telling which analyser listens to the engine. */
  const nodes: unknown[] = [];
  /** The facts each processor was built with, then every car message the page sent it, in order. */
  const told: (SoundFacts | null)[] = [];
  const withWorklet = () => {
    ports.length = 0; nodes.length = 0; told.length = 0;
    G.AudioWorkletNode = class {
      port = { onmessage: null, postMessage(m: { facts: SoundFacts | null }) { told.push(m.facts); } }; parameters = new Map();
      constructor(_ctx: unknown, _name: string, o: { processorOptions: { facts: SoundFacts | null } }) { ports.push(this.port); nodes.push(this); told.push(o.processorOptions.facts); }
      connect(d: unknown) { if (d && typeof d === 'object' && 'fill' in d) (d as unknown as { from: unknown }).from = this; return d; } disconnect() {}
    };
  };
  /** Wait until the next engine model's node is made. Loading its module takes as long as it takes: in a production build
   *  (NODE_ENV=production, as Render's build runs the tests) it is a dynamic import, longer than one tick the first time. */
  const modelStarted = (n = ports.length + 1) => vi.waitFor(() => { if (ports.length < n) throw new Error(`engine model ${n} not started yet`); });

  it('wakes a context the phone has interrupted, not only one it suspended itself', () => {
    withFake(); const a = new Audio(false, 'classic'); a.resume();
    made[0].state = 'interrupted'; a.resume();
    expect(made[0].resumed).toBe(1);
    made[0].state = 'running'; a.resume(); expect(made[0].resumed).toBe(1);
    a.dispose();
  });
  it('the Garage menu shares the game\'s audio output: opening and closing it neither starts nor closes a second one', () => {
    withFake(); const world = new Audio(false, 'classic'); world.resume();
    const garage = new Audio(false); garage.resume(); garage.sfx('buy');
    expect(made.length).toBe(1);
    garage.dispose();
    expect(made[0].closed).toBe(0);
    world.dispose();
    expect(made[0].closed).toBe(1);
  });
  it('a closed menu takes its own sounds off the shared output', () => {
    withFake(); const world = new Audio(false, 'classic'); world.resume();
    const before = made[0].masters.length; const garage = new Audio(false); garage.resume();
    const mine = made[0].masters[before];   // the first gain an Audio makes is its master
    garage.dispose();
    expect(mine.cut).toBeGreaterThan(0);
    world.dispose();
  });
  const drive = (a: Audio, clock: { t: number }, seconds: number) => {
    const V = makeVehicle(carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF));
    for (let i = 0; i < seconds * 10; i++) { clock.t += 100; a.engine(V, 10, true); }
  };
  it('rebuilds the sound on the next tap when the output has stopped moving (a phone can leave it frozen)', () => {
    withFake(); const clock = { t: 0 }, a = new Audio(false, 'classic'); (a as unknown as { clock: () => number }).clock = () => clock.t;
    a.resume(); drive(a, clock, 3);              // currentTime never moves: the output is dead
    expect(a.health()).toBe('stalled');
    a.resume();
    expect(made.length).toBe(2); expect(made[0].closed).toBe(1);
    expect(a.health()).toBe('ok');
    a.dispose();
  });
  it('rebuilds on the next tap when the output stays interrupted', () => {
    withFake(); const clock = { t: 0 }, a = new Audio(false, 'classic'); (a as unknown as { clock: () => number }).clock = () => clock.t;
    a.resume(); made[0].resume = () => Promise.resolve();   // a phone that will not let it go
    made[0].state = 'interrupted'; drive(a, clock, 3);
    expect(a.health()).toBe('interrupted');
    a.resume();
    expect(made.length).toBe(2);
    a.dispose();
  });
  it('rebuilds on the next tap when something else has closed the output', () => {
    withFake(); const clock = { t: 0 }, a = new Audio(false, 'classic'); (a as unknown as { clock: () => number }).clock = () => clock.t;
    a.resume(); made[0].state = 'closed'; drive(a, clock, 0.2);
    expect(a.health()).toBe('closed');
    a.resume();
    expect(made.length).toBe(2); expect(a.health()).toBe('ok');
    a.dispose();
  });
  it('leaves a healthy output alone, however many taps', () => {
    withFake(); const clock = { t: 0 }, a = new Audio(false, 'classic'); (a as unknown as { clock: () => number }).clock = () => clock.t;
    a.resume();
    const V = makeVehicle(carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF));
    for (let i = 0; i < 30; i++) { clock.t += 100; made[0].currentTime += 0.1; a.engine(V, 10, true); a.resume(); }
    expect(a.health()).toBe('ok'); expect(made.length).toBe(1);
    a.dispose();
  });
  it('does not call a briefly slow output dead', () => {
    withFake(); const clock = { t: 0 }, a = new Audio(false, 'classic'); (a as unknown as { clock: () => number }).clock = () => clock.t;
    a.resume(); drive(a, clock, 0.8);
    expect(a.health()).toBe('ok');
    a.dispose();
  });
  // ?audiodebug, for a phone with no console: where does the sound stop?
  it('stops the combustion processor for an EV and restores it on changing cars', async () => {
    withFake(); withWorklet();
    const a = new Audio(false, 'model');
    const petrol = soundFactsFor({ engine: '5.0L V8', bodyStyle: 'sports', redline: 7000 });
    try {
      a.setCar(petrol); a.resume(); await modelStarted();
      expect(a.modelActive).toBe(true);
      a.setCar('electric');
      expect(a.modelActive).toBe(false);
      expect(told[told.length - 1]).toBeNull();
      a.setCar(petrol);
      expect(a.modelActive).toBe(true);
      expect(told[told.length - 1]?.engine.cylinders).toBe(8);
    } finally { a.dispose(); }
  });
  it('the debug line counts the engine model starting afresh after a sample that was not a number', async () => {
    withFake(); withWorklet();
    const a = new Audio(false, 'model'); a.setCar(soundFactsFor({ engine: '2.0L I4 Turbo', bodyStyle: 'coupe', redline: 7000 })); a.resume();
    try {
      await modelStarted();
      expect(a.modelActive).toBe(true);
      expect(a.debugLine()).toContain('resets=0');
      ports[0].onmessage?.({ data: { resets: 2 } });
      expect(a.debugLine()).toContain('resets=2');
    } finally { a.dispose(); }
  });
  it('the debug line keeps counting fresh starts across a rebuild of the sound, and ignores the old processor', async () => {
    withFake(); withWorklet();
    const a = new Audio(false, 'model'); a.setCar(soundFactsFor({ engine: '2.0L I4 Turbo', bodyStyle: 'coupe', redline: 7000 })); a.resume();
    try {
      await modelStarted();
      ports[0].onmessage?.({ data: { resets: 3 } });
      made[0].state = 'closed'; a.resume();      // something closed the output: the next tap builds the sound again
      await modelStarted();
      expect(ports.length).toBe(2);
      ports[1].onmessage?.({ data: { resets: 1 } });
      expect(a.debugLine()).toContain('resets=4');
      ports[0].onmessage?.({ data: { resets: 5 } });   // a late word from the old processor
      expect(a.debugLine()).toContain('resets=4');
    } finally { a.dispose(); }
  });
  it('hears a Garage turbo let off its boost on an engine with a supercharger too, which keeps its own whine', async () => {
    withFake(); withWorklet(); const f = soundFactsFor({ engine: '5.0L Supercharged V8', bodyStyle: 'coupe', redline: 6500 })!; expect(f.engine.induction).toBe('super');
    const a = new Audio(false, 'model'); a.setCar(f); a.resume(); await modelStarted();
    try { a.engine(makeVehicle(carParams(ARCHETYPES.coupe, { ...STOCK_CFG.perf, turbo: 2 }, TUNE_DEF)), 10, true); const last = told[told.length - 1]!; expect(last.engine.induction).toBe('turbo'); expect(last.blowerOrder).toBe(f.blowerOrder); expect(f.blowerOrder).toBeGreaterThan(0); } finally { a.dispose(); }
  });
  // The Garage's ECU remap raises the redline 150 rpm a step (carParams). The limiter cut already comes from the
  // driving model's figure, so the rest of the model (its idle, pops, intake hiss, rpm guard) takes the same one.
  describe('the redline the Garage\'s ECU moved', () => {
    const coupe = ARCHETYPES.coupe, stock = coupe.redline;
    const facts = () => soundFactsFor({ engine: '5.0L V8', bodyStyle: 'coupe', redline: stock })!;
    const remapped = (ecu: 0 | 1 | 2 | 3) => makeVehicle(carParams(coupe, { ...STOCK_CFG.perf, ecu }, TUNE_DEF));
    const started = async () => {
      withFake(); withWorklet();
      const a = new Audio(false, 'model'); a.setCar(facts()); a.resume();
      await modelStarted();
      return a;
    };
    it('reaches the engine model, with the exhaust still sized for the stock engine', async () => {
      const a = await started();
      try {
        a.engine(remapped(3), 10, true);
        const last = told[told.length - 1]!;
        expect(last.redline).toBe(stock + 450);
        expect(last.exhaust).toEqual(facts().exhaust);
        expect(last.engine).toEqual(facts().engine);
      } finally { a.dispose(); }
    });
    it('is sent once when it changes, not every frame: each message builds a new model on the audio thread', async () => {
      const a = await started();
      try {
        const V = remapped(3);
        const before = told.length;
        for (let i = 0; i < 60; i++) a.engine(V, 10, true);
        expect(told.length).toBe(before + 1);
        V.P = remapped(1).P;                     // the Garage sells two steps back
        for (let i = 0; i < 60; i++) a.engine(V, 10, true);
        expect(told.length).toBe(before + 2);
        expect(told[told.length - 1]!.redline).toBe(stock + 150);
      } finally { a.dispose(); }
    });
    it('a stock ECU sends nothing more than the car itself', async () => {
      const a = await started();
      try {
        const before = told.length;
        for (let i = 0; i < 60; i++) a.engine(remapped(0), 10, true);
        expect(told.length).toBe(before);
        expect(told[told.length - 1]!.redline).toBe(stock);
      } finally { a.dispose(); }
    });
    it('is still the remapped one after the sound is rebuilt on a tap', async () => {
      const a = await started();
      try {
        a.engine(remapped(3), 10, true);
        made[0].state = 'closed'; a.resume();    // something closed the output: the next tap builds the sound again
        await modelStarted();
        expect(ports.length).toBe(2);
        expect(told[told.length - 1]!.redline).toBe(stock + 450);
      } finally { a.dispose(); }
    });
  });
  it('the debug line says NaN when what reaches the speakers is not a number', () => {
    withFake(); const a = new Audio(false, 'classic'); a.resume();
    try {
      a.debugLine();
      for (const an of made[0].analysers) an.fill = NaN;
      expect(a.debugLine()).toMatch(/out NaN/);
    } finally { a.dispose(); }
  });
  it('makes no analyser until the debug line is asked for: without ?audiodebug the graph is as before', () => {
    withFake(); const a = new Audio(false, 'classic'); a.resume();
    const V = makeVehicle(carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF));
    try {
      for (let i = 0; i < 30; i++) a.engine(V, 10, true);
      expect(made[0].analysers.length).toBe(0);
      a.debugLine();
      expect(made[0].analysers.length).toBe(1);
    } finally { a.dispose(); }
  });
  it('the debug line gives the engine\'s level and the whole output\'s level', async () => {
    withFake(); withWorklet();
    const a = new Audio(false, 'model'); a.setCar(soundFactsFor({ engine: '2.0L I4 Turbo', bodyStyle: 'coupe', redline: 7000 })); a.resume();
    try {
      await modelStarted();
      a.debugLine();
      // 'engine' listens to the model's own node, before its gain; 'out' to the master, after everything
      const eng = made[0].analysers.find(an => an.from === nodes.at(0)), out = made[0].analysers.find(an => an.from === made[0].masters.at(0));
      expect(eng).toBeDefined(); expect(out).toBeDefined();
      eng!.fill = 0.5; out!.fill = 0.125;                  // -6 dB and -18 dB
      const line = a.debugLine();
      expect(line).toMatch(/engine -6dB/);
      expect(line).toMatch(/out -18dB/);
      eng!.fill = 0; out!.fill = 0;
      expect(a.debugLine()).toMatch(/engine silent.*out silent/);
    } finally { a.dispose(); }
  });
  // On an iPhone a freeze of the output's clock of about 2 s, while it says 'running', can leave every sound silent for good
  // after the clock moves again (WebKit's hand-over to its GPU process falls behind and never catches up). The health watch
  // forgets a freeze once the clock moves; the debug line keeps the longest one.
  it('the debug line keeps the longest freeze of the output\'s clock while running, once the clock has started', () => {
    withFake(); const clock = { t: 0 }, a = new Audio(false, 'classic'); (a as unknown as { clock: () => number }).clock = () => clock.t;
    a.resume();
    const V = makeVehicle(carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF));
    const frames = (n: number, moving: boolean) => { for (let i = 0; i < n; i++) { clock.t += 100; if (moving) made[0].currentTime += 0.1; a.engine(V, 10, true); } };
    try {
      frames(15, false);                         // starting up: 1.5 s before the clock first moves, not a freeze
      frames(10, true);
      expect(a.debugLine()).toContain('froze 0.0s');
      frames(24, false);                         // 2.4 s standing still while 'running'
      frames(10, true);                          // and moving again: the watch says ok
      expect(a.health()).toBe('ok');
      frames(5, false); frames(10, true);        // a shorter one later does not replace it
      expect(a.debugLine()).toContain('froze 2.4s');
      made[0].state = 'suspended'; frames(40, false); made[0].state = 'running'; frames(10, true);   // suspended is not a freeze
      expect(a.debugLine()).toContain('froze 2.4s');
    } finally { a.dispose(); }
  });
  it('time when nothing watches (out of the car, a hidden tab) is not counted as a freeze', () => {
    withFake(); const clock = { t: 0 }, a = new Audio(false, 'classic'); (a as unknown as { clock: () => number }).clock = () => clock.t;
    a.resume();
    const V = makeVehicle(carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF));
    const frames = (n: number, moving: boolean) => { for (let i = 0; i < n; i++) { clock.t += 16; if (moving) made[0].currentTime += 0.016; a.engine(V, 10, true); } };
    try {
      frames(30, true);
      frames(1, false);                          // the last frame in the car happens to see the clock between steps
      clock.t += 5000; made[0].currentTime += 5; // five seconds on foot: the clock runs, nothing watches it
      frames(30, true);
      expect(a.debugLine()).toContain('froze 0.0s');
    } finally { a.dispose(); }
  });
  // A freeze runs from the last look that saw the clock move to the last look that saw it still: currentTime never runs
  // backwards, so a clock that reads the same across a pause in frames stood still through it. A change of state ends it.
  describe('how long a freeze lasted', () => {
    const setup = () => {
      withFake(); const clock = { t: 0 }, a = new Audio(false, 'classic'); (a as unknown as { clock: () => number }).clock = () => clock.t;
      a.resume();
      const V = makeVehicle(carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF));
      const frames = (n: number, moving: boolean, ms = 16) => { for (let i = 0; i < n; i++) { clock.t += ms; if (moving) made[0].currentTime += ms / 1000; a.engine(V, 10, true); } };
      frames(30, true);
      return { a, clock, frames };
    };
    it('counts the whole freeze when the frames also pause in the middle of it, the clock still where it was', () => {
      const { a, clock, frames } = setup();
      try {
        frames(40, false); clock.t += 600; frames(45, false); frames(5, true);   // 1.96 s standing still, 0.6 s of it with no frames
        expect(a.debugLine()).toContain('froze 2.0s');
      } finally { a.dispose(); }
    });
    it('does not count a long task on the page while the sound plays on', () => {
      const { a, clock, frames } = setup();
      try {
        frames(1, false); clock.t += 450; made[0].currentTime += 0.45; frames(5, true);   // one look between clock steps, then 450 ms of work
        expect(a.debugLine()).toContain('froze 0.0s');
      } finally { a.dispose(); }
    });
    it('does not count a hidden tab: suspended, then running again with the clock where it stopped', () => {
      const { a, clock, frames } = setup();
      try {
        frames(1, false);                                                       // the last look before hiding sees the clock between steps
        made[0].setState('suspended'); clock.t += 30000; made[0].setState('running');
        frames(10, false); frames(5, true);                                    // 160 ms to get going again
        expect(a.debugLine()).toContain('froze 0.0s');
      } finally { a.dispose(); }
    });
    it('counts a freeze that ends with the phone interrupting the sound, up to the last look', () => {
      const { a, frames } = setup();
      try {
        frames(125, false); made[0].setState('interrupted'); frames(5, false);   // 2 s standing still while 'running'
        expect(a.debugLine()).toContain('froze 2.0s');
      } finally { a.dispose(); }
    });
  });
  // The watch looks at the output each frame in the car, and at each tap. Time with no look tells it nothing: getting out
  // of the car, the lobby, the rental counter, a hidden tab, a long task on the page.
  describe('time with nothing watching', () => {
    const setup = () => {
      withFake(); const clock = { t: 0 }, a = new Audio(false, 'classic'); (a as unknown as { clock: () => number }).clock = () => clock.t;
      a.resume();
      const V = makeVehicle(carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF));
      const frames = (n: number, moving: boolean) => { for (let i = 0; i < n; i++) { clock.t += 16; if (moving) made[0].currentTime += 0.016; a.engine(V, 10, true); } };
      frames(30, true);
      frames(1, false);                            // the last frame in the car sees the clock between two of its steps
      return { a, clock, frames };
    };
    it('a tap after it leaves a working output alone', () => {
      const { a, clock } = setup();
      try {
        clock.t += 5000; made[0].currentTime += 5;   // five seconds on foot: the clock runs, nothing looks at it
        a.resume();
        expect(made.length).toBe(1); expect(made[0].closed).toBe(0); expect(a.health()).toBe('ok');
      } finally { a.dispose(); }
    });
    it('a tap still catches an output whose clock stood still all that time', () => {
      const { a, clock, frames } = setup();
      try {
        frames(1, true);                            // the last frame in the car sees the clock move
        clock.t += 5000;                            // five seconds on foot, and the clock has not moved since
        a.resume();
        expect(made.length).toBe(2); expect(made[0].closed).toBe(1);
      } finally { a.dispose(); }
    });
    it('a hidden tab shown again: the frames before its clock gets going are not a stall', () => {
      const { a, clock, frames } = setup();
      try {
        a.suspend(); clock.t += 30000; a.wake();    // the clock stood still while suspended, as it should
        frames(3, false);                           // 48 ms to get going again
        a.resume();
        expect(made.length).toBe(1); expect(made[0].closed).toBe(0);
      } finally { a.dispose(); }
    });
    it('a tab shown again does not rebuild the sound (no tap: a new output could not start on an iPhone); a tap later does', () => {
      const { a, frames } = setup();
      try {
        made[0].resume = () => Promise.resolve();   // a phone that will not let it go
        made[0].state = 'interrupted'; frames(100, false);
        expect(a.health()).toBe('interrupted');
        a.suspend(); a.wake();
        expect(made.length).toBe(1);
        frames(70, false);                          // still interrupted, 1.1 s after the tab came back
        a.resume();
        expect(made.length).toBe(2);
      } finally { a.dispose(); }
    });
  });
  it('a tab shown again does not rebuild an output something else closed either; the next tap does', () => {
    withFake(); const a = new Audio(false, 'classic'); a.resume();
    try {
      made[0].state = 'closed'; a.suspend(); a.wake();
      expect(made.length).toBe(1);
      a.resume();
      expect(made.length).toBe(2);
    } finally { a.dispose(); }
  });
  it('the tap after a rebuild wakes the new output rather than building another (an iPhone counts touchend, not pointerdown)', () => {
    withFake(); const clock = { t: 0 }, a = new Audio(false, 'classic'); (a as unknown as { clock: () => number }).clock = () => clock.t;
    a.resume(); drive(a, clock, 3);
    try {
      FakeCtx.startState = 'suspended'; FakeCtx.counted = false;
      a.resume();                                      // pointerdown: the new output is made, but cannot start
      expect(made.length).toBe(2); expect(made[1].state).toBe('suspended');
      FakeCtx.counted = true; clock.t += 80;
      a.resume();                                      // touchend, a moment later
      expect(made.length).toBe(2); expect(made[1].state).toBe('running');
    } finally { a.dispose(); }
  });
  it('an output woken from an interruption is not called stalled while its clock gets going', () => {
    withFake(); const clock = { t: 0 }, a = new Audio(false, 'classic'); (a as unknown as { clock: () => number }).clock = () => clock.t;
    a.resume(); made[0].currentTime = 1;
    try {
      made[0].state = 'interrupted'; drive(a, clock, 0.9);   // a call comes in, nearly a second
      made[0].state = 'running'; drive(a, clock, 0.3);       // back, and the clock has yet to move
      a.resume();
      expect(made.length).toBe(1);
    } finally { a.dispose(); }
  });
  it('a rebuild takes the Garage\'s sounds to the new output, not left on the closed one', () => {
    withFake(); const clock = { t: 0 }, world = new Audio(false, 'classic'); (world as unknown as { clock: () => number }).clock = () => clock.t;
    world.resume(); const garage = new Audio(false); garage.resume();
    try {
      drive(world, clock, 3);                       // the output froze
      world.resume();                               // the next tap builds it again
      expect(made.length).toBe(2); expect(made[0].closed).toBe(1);
      expect(garage.health()).toBe('ok');
      const before = made[1].oscillators; garage.sfx('buy');
      expect(made[1].oscillators).toBe(before + 3); // its three notes play on the new output
      garage.dispose(); expect(made[1].closed).toBe(0);   // leaving the Garage leaves the game's output open
      world.dispose(); expect(made[1].closed).toBe(1);
    } finally { garage.dispose(); world.dispose(); }
  });
  it('an output the browser would not make is tried again on the next tap', () => {
    withFake(); const clock = { t: 0 }, a = new Audio(false, 'classic'); (a as unknown as { clock: () => number }).clock = () => clock.t;
    a.resume(); drive(a, clock, 3);
    try {
      FakeCtx.refusing = true; a.resume();         // the rebuild's new output throws
      expect(a.health()).toBe('none');
      FakeCtx.refusing = false; a.resume();
      expect(made.length).toBe(2); expect(a.health()).toBe('ok');
    } finally { a.dispose(); }
  });
  it('after everything is closed, the next Audio starts a fresh output', () => {
    withFake(); const a = new Audio(false, 'classic'); a.resume(); a.dispose();
    const b = new Audio(false, 'classic'); b.resume();
    expect(made.length).toBe(2); b.dispose();
  });
});

// Everything the sound is made of, kept: who feeds whom, and what each gain, filter and rate was told. A parameter stands at once where it is told to go.
describe('what reaches the speakers', () => {
  type Par = { value: number; told: number[][] }; type Rec = { kind: string; type: string; outs: Set<Rec>; gain: Par; frequency: Par; Q: Par; pan: Par; playbackRate: Par; started: number | null; ends: number; onended: (() => void) | null; channelCount: number; channelCountMode: string; parameters: Map<string, Par>; [k: string]: unknown };
  const G = globalThis as unknown as { AudioContext?: unknown; AudioWorkletNode?: unknown }, open: Audio[] = [];
  const par = (value = 0): Par => { const p = { value, told: [] as number[][], setTargetAtTime(v: number, t: number, c: number) { p.told.push([v, t, c]); p.value = v; }, setValueAtTime(v: number, t: number) { p.told.push([v, t]); p.value = v; }, cancelScheduledValues(t: number) { p.told = p.told.filter(x => x[1] < t); }, exponentialRampToValueAtTime() {} }; return p; };
  const L: Loops = { on: new Float32Array(8), off: new Float32Array(8), sampleRate: 48000, level: 2 };
  const graph = (mode: SoundMode = 'classic', o: { loops?: { get: (e: RivalEngine, sr: number) => Loops | null; work: () => void }; panner?: boolean; press?: boolean; rate?: number } = {}) => {
    const clock = { t: 10 }, all: Rec[] = [];
    const node = (kind: string, more: object = {}): Rec => { const n = { kind, type: '', outs: new Set<Rec>(), connect(d: Rec) { n.outs.add(d); return d; }, disconnect(d?: Rec) { if (d) n.outs.delete(d); else n.outs.clear(); }, gain: par(1), frequency: par(), Q: par(), pan: par(), playbackRate: par(1), started: null as number | null, ends: Infinity, onended: null, start(t = clock.t) { n.started = t; }, stop(t = clock.t) { n.ends = t; }, channelCount: 2, channelCountMode: 'max', ...more } as unknown as Rec; all.push(n); return n; };
    const speakers = node('speakers');
    class Ctx { state = 'running'; get currentTime() { return clock.t; } sampleRate = o.rate ?? 48000; destination = speakers; audioWorklet = { addModule: () => Promise.resolve() }; addEventListener() {} removeEventListener() {} resume() { return Promise.resolve(); } close() { return Promise.resolve(); } createBuffer(_: number, __: number, sampleRate: number) { return { sampleRate, getChannelData: () => new Float32Array(8) }; }
      createGain() { return node('gain'); } createBiquadFilter() { return node('filter'); } createOscillator() { return node('osc'); } createBufferSource() { return node('noise'); } createDynamicsCompressor = o.press === false ? undefined : () => node('press', { threshold: par(), knee: par(), ratio: par(), attack: par(), release: par() }); createStereoPanner = o.panner === false ? undefined : () => node('pan'); }
    G.AudioContext = Ctx; G.AudioWorkletNode = class { constructor(_: unknown, __: string, q: { parameterData?: Record<string, number> }) { const m = node('model', { port: { postMessage() {} }, parameters: new Map(['rpm', 'throttle', 'load', 'boost', 'cut', 'gear', 'limit', 'vent', 'exhaust', 'intake', 'bay'].map(k => [k, par(q.parameterData?.[k] ?? 0)])) }); return m as never; } };
    const a = new Audio(false, mode, o.loops ?? { get: () => L, work() {} }); a.resume(); open.push(a); return { a, all, clock, speakers };
  };
  afterEach(() => { for (const a of open.splice(0)) a.dispose(); delete G.AudioContext; delete G.AudioWorkletNode; });
  const playing = async (all: Rec[]): Promise<Rec> => vi.waitFor(() => { const m = all.find(n => n.kind === 'model'); if (!m) throw new Error('no engine model yet'); return m; });
  const I4 = soundFactsFor({ engine: '2.0L I4', bodyStyle: 'coupe', redline: 7000 })!;
  /** flat out over gravel on nitrous, a turbo at half its boost */
  const driving = () => { const V = makeVehicle(carParams(ARCHETYPES.sedan, { ...STOCK_CFG.perf, turbo: 1 }, TUNE_DEF)); V.u = 30; V.rpm = 4200; V.thr = .6; V.boost = .5; V.gear = 3; V.nosOn = true; V.on.fill('gravel'); return V; };
  /** every way from a source to the speakers: the source, its filters, the gain it arrives with; the tyres (one noise, two filters) apart */
  const ways = (all: Rec[], tyres = false): string[] => all.filter(n => ['osc', 'noise', 'model'].includes(n.kind) && (n.outs.size > 1) === tyres).flatMap(s => { const out: string[] = []; const walk = (n: Rec, g: number, by: string) => { if (n.kind === 'speakers') { out.push(`${s.kind}${s.kind === 'osc' ? ` ${s.type} ${+s.frequency.value.toFixed(3)}` : ''}${by} x${+g.toFixed(9)}`); return; } for (const o of n.outs) walk(o, o.kind === 'gain' ? g * o.gain.value : g, o.kind === 'filter' ? `${by} ${o.type} ${+o.frequency.value.toFixed(3)} Q${o.Q.value}` : by); }; walk(s, 1, ''); return out; }).sort();
  // printed by the code as it was before the volumes, the cameras and the rivals (646d915)
  const BEDS = ['noise highpass 1800 Q0 x0.0495', 'noise lowpass 600 Q0 x0.0297', 'noise bandpass 1800 Q0.5 x0.066', 'noise bandpass 2200 Q1 x0.033'];
  const WAS = {
    classic: ['osc sawtooth 140 lowpass 2430 Q4 x0.0682', 'osc square 70 lowpass 2430 Q4 x0.0341', 'osc sawtooth 211.4 lowpass 2430 Q4 x0.02387', 'osc sine 3900 x0.00693', ...BEDS],
    model: ['osc sawtooth 140 lowpass 2430 Q4 x0', 'osc square 70 lowpass 2430 Q4 x0', 'osc sawtooth 211.4 lowpass 2430 Q4 x0', 'osc sine 3500 x0', ...BEDS, 'model x0.495'],
    sfx: { tick: ['osc square 1400 x0.01375'], buy: ['osc triangle 660 x0.044', 'osc triangle 990 x0.044', 'osc triangle 1320 x0.033'], ok: ['osc triangle 880 x0.0385'], no: ['osc square 180 x0.033'], beep: ['osc square 880 x0.0385'], go: ['osc square 1320 x0.0495'], cp: ['osc triangle 1100 x0.033', 'osc triangle 1650 x0.033'], finish: ['osc triangle 523 x0.044', 'osc triangle 659 x0.044', 'osc triangle 784 x0.044', 'osc triangle 1046 x0.044'], perfect: ['osc triangle 1760 x0.0385', 'osc triangle 2200 x0.033'], crash: ['noise lowpass 180 Q0 x0.275'], horn: ['osc square 392 x0.033', 'osc square 494 x0.0275'], shift: ['noise highpass 3000 Q0 x0.033'], bov: ['noise highpass 2500 Q0 x0.0495'], nosfire: ['noise bandpass 900 Q0 x0.044'] } as Record<string, string[]>,
  };
  /** what stands between a master and the speakers, them included: one thing after the other, and nothing beside */
  const wayOut = (master: Rec, speakers: Rec): Rec[] => { const out: Rec[] = []; for (let x = master; x !== speakers;) { expect(x.outs.size).toBe(1); [x] = x.outs; out.push(x); } return out; };
  const FULL = { ...OPTION_DEFAULTS, volMaster: 1, volEngine: 1, volWorld: 1, volFx: 1, volUi: 1, night: false, mono: false };
  it('every volume up, behind the car, alone, with no mode on: the sound the game had, but for the tyres', async () => {
    for (const mode of ['classic', 'model'] as const) {
      const { a, all, clock } = graph(mode); if (mode === 'model') a.setCar(I4); a.volumes(FULL); a.camera(0); const m = mode === 'model' ? await playing(all) : null;
      a.engine(driving(), 30, true); a.scrape(10); a.rivals([], { x: 0, z: 0, h: 0, vx: 0, vz: 0 }); expect(ways(all)).toEqual([...WAS[mode]].sort()); expect(ways(all, true).every(w => w.endsWith(' x0'))).toBe(true);
      if (m) expect(['exhaust', 'intake', 'bay'].map(k => m.parameters.get(k)!.value)).toEqual([1, .5, .3]); // what the model stands at by itself
      const made = all.length; for (const n of SFX_NAMES) { const was = all.length; a.sfx(n); expect(ways(all.slice(was)), n).toEqual([...WAS.sfx[n]].sort()); } expect(all.length).toBeGreaterThan(made); expect(clock.t).toBe(10);
    }
  });
  it('each part has a volume of its own, squared (half way sounds like half), and the main one turns them all', async () => {
    const { a, all } = graph('model'); a.setCar(I4); await playing(all); const V = driving(); V.hand = true; V.on.fill('asphalt'); const every = (o: Partial<typeof FULL>) => { a.volumes({ ...FULL, ...o }); a.engine(V, 30, true); a.scrape(10); const was = all.length; a.sfx('crash'); a.sfx('beep'); const w = [...ways(all.slice(0, was)), ...ways(all, true), ...ways(all.slice(was))]; for (const n of all.splice(was)) n.outs.clear(); return w; };
    const part = (w: string): string => /crash|lowpass 180 /.test(w) ? 'volFx' : /osc square 880/.test(w) ? 'volUi' : /^osc|^model|highpass 1800/.test(w) ? 'volEngine' : 'volWorld', at = (w: string) => +w.split(' x')[1], full = every({}); expect(full.filter(w => at(w) > 0).map(part)).toEqual(expect.arrayContaining(['volEngine', 'volWorld', 'volFx', 'volUi']));
    for (const k of ['volEngine', 'volWorld', 'volFx', 'volUi', 'volMaster'] as const) every({ [k]: .5 }).forEach((w, i) => expect(at(w), `${k}: ${w}`).toBeCloseTo(at(full[i]) * (k === 'volMaster' || part(w) === k ? .25 : 1), 6));
    expect(every({ volMaster: 0 }).every(w => at(w) === 0)).toBe(true); expect(every({})).toEqual(full);
  });
  it('a volume glides (no click), holds for an output made later, and mute is mute at any volume', () => {
    const { a, all } = graph(), [, master] = all; a.volumes({ ...FULL, volMaster: .6 }); expect(master.gain.told.at(-1)).toEqual([.55 * .36, 10, .05]);
    a.setMute(true); expect(master.gain.value).toBe(0); a.volumes({ ...FULL, volMaster: .8 }); expect(master.gain.value).toBe(0); a.setMute(false); expect(master.gain.value).toBeCloseTo(.55 * .64, 12);
    const late = graph(); late.a.dispose(); const n = late.all.length, b = new Audio(); open.push(b); b.volumes({ ...FULL, volMaster: .4, volUi: .2, mono: true }); b.resume(); b.sfx('beep'); const mine = late.all.slice(n); expect(ways(mine).filter(w => w.includes(' 880 '))).toEqual([`osc square 880 x${+(.07 * .04 * .16 * .55).toFixed(9)}`]); expect(mine.some(x => x.channelCountMode === 'explicit')).toBe(true);
  });
  it('keeps to the driver\'s options: what they are when it is made, and every change at once, whoever makes it, until it is disposed of', () => {
    setOption('volFx', .4); const { a, all } = graph(), [, master, eng, , fx] = all, n = all.length; expect([eng, fx].map(g => g.gain.value)).toEqual([1, 1]); a.follow(); expect(fx.gain.value).toBeCloseTo(.16, 12);
    setOption('volEngine', .6); expect(eng.gain.value).toBeCloseTo(.36, 12); setOption('volMaster', .2); expect(master.gain.value).toBeCloseTo(.55 * .04, 12); setOption('mute', true); expect([a.isMuted, master.gain.value]).toEqual([true, 0]); setOption('mute', false); expect(master.gain.value).toBeCloseTo(.55 * .04, 12);
    setOption('night', true); expect(all.slice(n).map(x => x.kind)).toEqual(['press', 'gain']); setOption('mono', true); expect(all.at(-3)).toMatchObject({ channelCount: 1, channelCountMode: 'explicit' });
    const told = () => all.reduce((s, x) => s + x.gain.told.length, 0), was = told(), made = all.length; setOption('units', 'kmh'); expect([told(), all.length]).toEqual([was, made]); // an option that is not heard
    resetOptions(groupFields('sound')); expect([master, eng, fx].map(g => g.gain.value)).toEqual([.55, 1, 1]); expect(master.outs.size).toBe(1); a.dispose(); const last = eng.gain.told.length; setOption('volEngine', 0); expect(eng.gain.told.length).toBe(last); setOption('mute', true); expect(a.isMuted).toBe(false); resetOptions();
  });
  it('one speaker and the quiet room stand after the master, each only while it is on', () => {
    const { a, all, speakers } = graph(), [, master] = all, n = all.length, chain = () => wayOut(master, speakers);
    expect(chain()).toEqual([speakers]); a.volumes({ ...FULL, mono: true }); let c = chain(); expect(c.map(x => x.kind)).toEqual(['gain', 'speakers']); expect(c[0]).toMatchObject({ channelCount: 1, channelCountMode: 'explicit' }); expect(c[0].gain.value).toBe(1); const one = c[0];
    a.volumes({ ...FULL, mono: true }); expect(chain()[0]).toBe(one); expect(all.length).toBe(n + 1); // the same again makes nothing
    a.volumes({ ...FULL, mono: true, night: true }); c = chain(); expect(c.map(x => x.kind)).toEqual(['gain', 'press', 'gain', 'speakers']); expect(c[0].channelCount).toBe(1); expect(['threshold', 'ratio', 'knee', 'attack', 'release'].map(k => (c[1][k] as Par).value)).toEqual([-40, 4, 12, .004, .18]); expect(c[2].gain.value).toBe(.42); expect(one.outs.size).toBe(0);
    a.volumes({ ...FULL, night: true }); expect(chain().map(x => x.kind)).toEqual(['press', 'gain', 'speakers']); a.volumes(FULL); expect(chain()).toEqual([speakers]); for (const x of all.slice(n)) expect(x.outs.size).toBe(0);
  });
  it('built again on a tap, after a call or on an output that has frozen, it finds its way to the speakers, by the modes that are on, and the old one has none left', () => {
    for (const [o, kinds] of [[{}, []], [{ mono: true }, ['gain']], [{ mono: true, night: true }, ['gain', 'press', 'gain']]] as const) {
      const { a, all, speakers } = graph(); a.volumes({ ...FULL, ...o }); const n = all.length; (a as unknown as { AC: { state: string } }).AC.state = 'closed'; a.resume(); expect(a.health()).toBe('ok'); expect(all.length).toBeGreaterThan(n);
      expect(wayOut(all[n], speakers).map(x => x.kind)).toEqual([...kinds, 'speakers']); expect(all.slice(0, n).filter(x => x.outs.has(speakers))).toEqual([]); a.volumes(FULL); expect(wayOut(all[n], speakers)).toEqual([speakers]);
    }
  });
  it('in a browser without a compressor the quiet room changes nothing, chosen on the way or on from the first tap: it does not take the sound away', () => {
    const { a, all, speakers } = graph('classic', { press: false }), way = (from: number) => wayOut(all[from], speakers).map(x => x.kind); a.volumes({ ...FULL, night: true }); expect(way(1)).toEqual(['speakers']); a.volumes({ ...FULL, night: true, mono: true }); expect(way(1)).toEqual(['gain', 'speakers']); a.volumes(FULL); expect(way(1)).toEqual(['speakers']);
    a.dispose(); const b = new Audio(), n = all.length; open.push(b); b.volumes({ ...FULL, night: true, mono: true }); b.resume(); expect(b.health()).toBe('ok'); expect(way(n)).toEqual(['gain', 'speakers']); expect(b.levels().length).toBeGreaterThan(0);
  });
  it('a camera writes the three gains of the engine model, once, and nothing else; the wind and the road follow with the next frame', async () => {
    const { a, all } = graph('model'); a.setCar(I4); const m = await playing(all), V = driving(); a.engine(V, 30, true); const told = () => all.flatMap(n => [n.gain, n.frequency, n.Q, ...(n.parameters?.values() ?? [])]).reduce((s, p) => s + p.told.length, 0), at = (f: number) => +ways(all).find(w => w.includes(` ${f} Q`))!.split(' x')[1], wind = at(600), ground = at(1800), before = told(), made = all.length;
    a.camera(2); expect(told() - before).toBe(3); expect(['exhaust', 'intake', 'bay'].map(k => m.parameters.get(k)!.told.at(-1))).toEqual([[.5, 10, .15], [1, 10, .15], [.7, 10, .15]]); a.camera(2); expect(told() - before).toBe(3); expect(at(600)).toBe(wind);
    a.engine(V, 30, true); expect(at(600)).toBeCloseTo(wind * CAMERA_MIX[2].wind, 8); expect(ways(all).filter(w => w.includes('bandpass 1800 Q0.5'))).toEqual([`noise bandpass 1800 Q0.5 x${+(ground * CAMERA_MIX[2].road).toFixed(9)}`]); expect(all.length).toBe(made); a.camera(0); a.engine(V, 30, true); expect(at(600)).toBe(wind);
  });
  it('a model that starts later starts in the camera that is on', async () => { const { a, all } = graph('model'); a.setCar(I4); a.camera(2); const m = await playing(all); expect(['exhaust', 'intake', 'bay'].map(k => m.parameters.get(k)!.value)).toEqual([.5, 1, .7]); });
  it('the front tyres and the rear have a noise each, low for a front that runs wide and high for one that is locked', () => {
    const { a, all } = graph(), V = driving(); V.nosOn = false; V.on.fill('asphalt'); V.thr = 0;
    const heard = (o: object) => { Object.assign(V, { delta: 0, v: 0, w: 0, hand: false, thr: 0, brk: 0, spinF: 0, spinR: 0 }, o); a.engine(V, 30, true); return ways(all, true).map(w => { const [, f, q, g] = /bandpass (\S+) Q(\S+) x(\S+)/.exec(w)!; return { f: +f, q: +q, g: +g / .55 }; }).sort((p, q) => p.q - q.q); };
    let [front, rear] = heard({ delta: .5 }); expect([front.f, front.q, rear.g]).toEqual([700, 2.2, 0]); expect(front.g).toBeCloseTo(.16, 6);
    [front, rear] = heard({ hand: true }); expect([rear.f, rear.q, front.g]).toEqual([1500, 3, 0]); expect(rear.g).toBeCloseTo(.16 * .7, 6);
    [front, rear] = heard({ thr: 1, spinR: 1 }); expect([rear.f, front.g]).toEqual([1150, 0]); expect(rear.g).toBeCloseTo(.16, 6);
    [front, rear] = heard({ brk: 1, spinF: 1 }); expect([front.f, rear.g]).toEqual([1900, 0]); expect(front.g).toBeCloseTo(.16, 6); [front] = heard({ brk: 1, spinF: 1, delta: .5 }); expect(front.f).toBeGreaterThan(1000); expect(front.f).toBeLessThan(1600);
    expect(a.levels()[2]).toBeCloseTo(.16, 6); V.on = ['asphalt', 'grass', 'asphalt', 'grass']; expect(heard({ hand: true })[1].g).toBeCloseTo(.16 * .7 / 2, 6); V.on.fill('grass'); expect(heard({ hand: true, delta: .5 }).map(t => t.g)).toEqual([0, 0]);
    V.on.fill('asphalt'); a.camera(1); expect(heard({ hand: true })[1].g).toBeCloseTo(.16 * .7 * CAMERA_MIX[1].road, 6);
  });
  it('the engine\'s controls are led over most of a frame, whatever its length: at 30 frames a second they do not step', async () => {
    const { a, all } = graph('model'); a.setCar(I4); const m = await playing(all), V = driving(), lead = (...dts: (number | undefined)[]) => { for (const dt of dts) a.engine(V, 30, true, dt); const l = ['rpm', 'throttle', 'load', 'boost', 'limit'].map(k => m.parameters.get(k)!.told.at(-1)![2]); expect(new Set(l).size).toBe(1); return l[0]; }, many = (dt: number) => lead(...Array(60).fill(dt));
    expect(lead(undefined)).toBeCloseTo(.01, 9); expect(many(1 / 60)).toBeCloseTo(.01, 6); expect(many(1 / 30)).toBeCloseTo(.02, 6); expect(many(1 / 144)).toBe(.008); expect(many(.1)).toBe(.03); expect(many(5)).toBe(.03); expect(m.parameters.get('cut')!.told.at(-1)![2]).toBe(.01);
    many(1 / 60); expect(lead(1 / 30)).toBeLessThan(.0125); expect(lead(1 / 60)).toBeLessThan(.0125); // one dropped frame does not jerk what follows it: each frame's own length made the pitch less even, not more
  });

  it('back within the .4 s of its fade nothing is cut: the 0 that was to end it is called off with it', async () => {
    const { a, all, clock } = graph('model'); a.setCar(I4); await playing(all); const V = driving(), frame = () => { a.engine(V, 30, true); a.scrape(10); }, ahead = () => all.filter(n => n.gain.told.some(x => x[1] > clock.t));
    for (const secs of [.02, .1, .39, .4, 3]) { frame(); clock.t += 1; a.silence(); const beds = ahead(); expect(beds.length).toBe(9); for (const g of beds) expect(g.gain.told.at(-1)).toEqual([0, clock.t + .4]); clock.t += secs; frame(); expect(ahead(), `after ${secs} s`).toEqual([]); for (const g of beds) expect(g.gain.told.at(-1)![1]).toBe(clock.t); clock.t += 1; }
  });

  describe('the rivals', () => {
    const ear: Ear = { x: 0, z: 0, h: 0, vx: 0, vz: 30 }, car = (id: number, x: number, z: number, more: Partial<Opponent> = {}): Opponent => ({ id, x, z, vx: 0, vz: 30, engine: I4, rpm: 4500, load: 1, ...more });
    const on = (o: Parameters<typeof graph>[1] = {}) => { const g = graph('model', o); g.a.setCar(I4); const V = driving(); g.a.engine(V, 30, true); const n = g.all.length, mine = () => g.all.slice(n).filter(x => x.kind !== 'model' && !(x.kind === 'gain' && [...x.outs].some(d => d.kind === 'gain' && g.all.indexOf(d) < n) && g.all.some(m => m.kind === 'model' && m.outs.has(x))));
      const step = (cars: Opponent[], dt = 1 / 60) => { g.clock.t += dt; for (const x of mine()) if (x.started !== null && g.clock.t >= x.ends) { const f = x.onended; x.onended = null; x.started = null; f?.(); } g.a.engine(V, 30, true, dt); g.a.rivals(cars, ear); }; return { ...g, V, mine, step, sounding: () => mine().filter(x => x.kind === 'noise' && x.started !== null && g.clock.t < x.ends).length / 2 }; };
    it('two at most, the ones that matter most; one that is out of earshot has no nodes at all', () => {
      const { a, step, mine, sounding } = on(); step([car(4, 0, 120)]); expect(mine().length).toBe(0); step([car(1, -3, 10), car(2, 3, 14), car(3, 0, 50), car(4, 0, 120)]); expect(a.voices().map(v => v.id).sort()).toEqual([1, 2]); expect(sounding()).toBe(2); expect(mine().length).toBe(14); for (let i = 0; i < 30; i++) step([car(1, -3, 10), car(2, 3, 14), car(3, 0, 50)]); expect(mine().length).toBe(14);
    });
    it('each where it is: left or right, as loud as it is near, its two loops in step at the pace of its engine and its approach', () => {
      const { a, all, step, mine } = on(); const c = car(1, -6, 4, { vz: 45, rpm: 6000, load: .75 }), h = hear(c, ear, { id: 0, gain: 0, pan: 0, pitch: 1, dull: 0 }); step([c]); const [pull, coast] = mine().filter(x => x.kind === 'noise'), kinds: string[] = []; let x = pull, g = 1; while (x.kind !== 'speakers') { [x] = x.outs; kinds.push(x.kind); if (x.kind === 'gain') g *= x.gain.value; if (x.kind === 'filter') expect(x.frequency.value).toBeCloseTo(h.dull, 6); if (x.kind === 'pan') expect(x.pan.value).toBeCloseTo(h.pan, 9); }
      expect(kinds).toEqual(['gain', 'filter', 'gain', 'pan', 'gain', 'gain', 'speakers']); expect(g).toBeCloseTo(.75 * h.gain * L.level * .55, 9); expect([...coast.outs][0].gain.value).toBeCloseTo(.25, 9); expect(h.pan).toBeGreaterThan(.5); expect(pull.playbackRate.value).toBeCloseTo(6000 / 4500 * h.pitch, 9); expect(coast.playbackRate.told).toEqual(pull.playbackRate.told); expect(coast.started).toBe(pull.started); expect(pull.loop).toBe(true);
      expect(a.voices()).toEqual([{ id: 1, gain: h.gain, pan: h.pan }]); const at = () => +ways(all.filter(n => !mine().includes(n) || n === pull)).filter(w => w.startsWith('noise lowpass') && !w.includes(' 600 '))[0].split(' x')[1], was = at(); a.volumes({ ...FULL, volWorld: .5 }); expect(at()).toBeCloseTo(was / 4, 8);
    });
    it('the more it pulls the more of the pulling loop there is; off its throttle some of it stays', () => {
      const { step, mine } = on(), parts = (load: number) => { step([car(1, -3, 10, { load })]); return mine().filter(x => x.kind === 'noise').map(x => +[...x.outs][0].gain.value.toFixed(9)); }; expect(LEAST_PULL).toBeGreaterThan(0);
      expect(parts(0)).toEqual([LEAST_PULL, 1 - LEAST_PULL]); expect(parts(1)).toEqual([1, 0]); expect(parts(.5)).toEqual([.5, .5]); expect(parts(LEAST_PULL / 2)).toEqual([LEAST_PULL, 1 - LEAST_PULL]);
    });
    it('a loop keeps the rate it was made at: the loops outlive an output, and the next one may run at another', () => { const { step, mine } = on({ rate: 44100 }); step([car(1, -3, 10)]); expect(mine().filter(x => x.kind === 'noise').map(x => (x.buffer as AudioBuffer).sampleRate)).toEqual([L.sampleRate, L.sampleRate]); expect(L.sampleRate).toBe(48000); });
    it('a slot that changes its car lets the old one fade before the new one starts: never three', () => {
      const { a, step, sounding, mine } = on(); step([car(1, -3, 10), car(2, 3, 14), car(3, 0, 60)]); expect(a.voices().length).toBe(2); const old = mine().filter(x => x.kind === 'noise' && x.started !== null); let most = 0, start = NaN; const from = 10 + 1 / 60;
      for (let i = 0; i < 20; i++) { step([car(1, -3, 10), car(2, 3, 80), car(3, 0, 6)]); most = Math.max(most, sounding()); if (Number.isNaN(start) && a.voices().some(v => v.id === 3)) start = a.now(); }
      expect(most).toBe(2); expect(a.voices().map(v => v.id).sort()).toEqual([1, 3]); expect(start - from).toBeGreaterThanOrEqual(.12); expect(start - from).toBeLessThan(.2); const gone = old.filter(x => x.ends < Infinity); expect(gone.length).toBe(2); const [fade] = [...[...gone[0].outs][0]?.outs ?? []]; expect(fade).toBeUndefined(); // taken off the graph once it has ended
      expect(mine().filter(x => x.outs.size).length).toBe(14);
    });
    it('none after silence(): paused, in a menu, out of the car; and none begins while it is quiet', () => {
      const { a, step, sounding, mine, clock } = on(), cars = [car(1, -3, 10), car(2, 3, 14)]; step(cars); a.silence(); expect(a.voices()).toEqual([]); const ends = mine().filter(x => x.kind === 'noise').map(x => x.ends); for (const e of ends) expect(e).toBeLessThanOrEqual(clock.t + .4); const n = mine().length; a.rivals(cars, ear); expect(mine().length).toBe(n);
      clock.t += .5; expect(sounding()).toBe(0); for (const x of mine()) { const f = x.onended; x.onended = null; f?.(); } expect(mine().every(x => x.outs.size === 0)).toBe(true); step(cars); expect(a.voices().length).toBe(2); expect(sounding()).toBe(2);
    });
    it('quiet again and again leaves nothing behind, also where the browser never says that a loop has ended', () => { const { a, step, mine } = on(), cars = [car(1, -3, 10), car(2, 3, 14)]; for (let i = 0; i < 10; i++) { for (let k = 0; k < 40; k++) step(cars); a.silence(); } for (const x of mine()) x.onended = null; for (let k = 0; k < 40; k++) step([]); expect(a.voices()).toEqual([]); expect(mine().filter(x => x.outs.size).length).toBe(0); });
    it('nobody listens: muted or turned down, no loop is asked for and no voice made', () => {
      let asked = 0; const { a, step, mine } = on({ loops: { get: () => { asked++; return L; }, work() {} } }), cars = [car(1, -3, 10)]; a.setMute(true); step(cars); a.soon('electric'); a.setMute(false); for (const o of [{ volMaster: 0 }, { volWorld: 0 }]) { a.volumes({ ...FULL, ...o }); step(cars); a.soon('electric'); } expect(asked).toBe(0); expect(mine().length).toBe(0); a.volumes(FULL); step(cars); expect(a.voices().length).toBe(1); a.volumes({ ...FULL, volWorld: 0 }); step(cars); expect(a.voices()).toEqual([]);
    });
    it('its loops are made a little in every frame, and it is heard once they are there; an opponent that is only expected has them made too', () => {
      let ready = false, work = 0; const asked: RivalEngine[] = [], { a, step } = on({ loops: { get: e => { asked.push(e); return ready ? L : null; }, work() { work++; } } }); step([car(1, -3, 10, { engine: null })]); expect(asked).toEqual([I4]); expect(work).toBe(1); expect(a.voices()).toEqual([]); step([car(1, -3, 10)]); expect(work).toBe(2); ready = true; step([car(1, -3, 10)]); expect(a.voices().length).toBe(1);
      asked.length = 0; a.soon('electric'); expect(asked).toEqual(['electric']);
    });
    it('with nobody near the player\'s own engine is the one expected: a race\'s rivals drive it, so they are heard from the grid on, however slow the page', () => {
      const asked: RivalEngine[] = [], { a, step } = on({ loops: { get: e => { asked.push(e); return null; }, work() {} } }); a.setCar(I4); step([]); expect(asked).toEqual([]); a.soon(null); expect(asked).toEqual([I4]);
      a.setCar(null); a.soon(null); expect(asked).toEqual([I4]); // nothing to make of a car without one
    });
    it('no engine of its own: the player\'s; a player whose car has none to model has silent rivals', () => { const asked: RivalEngine[] = [], { a, step } = on({ loops: { get: e => { asked.push(e); return L; }, work() {} } }); a.setCar('electric'); step([car(1, -3, 10, { engine: null, rpm: 0 })]); expect(asked).toEqual(['electric']); a.setCar(null); step([car(1, -3, 10, { engine: null })]); expect(a.voices()).toEqual([]); });
    it('a browser without a panner plays them in the middle', () => { const { a, step, mine } = on({ panner: false }); step([car(1, -3, 10)]); expect(a.voices().length).toBe(1); expect(mine().length).toBe(6); expect(ways(mine()).length).toBe(2); });
    it('leaving the world takes them along', () => { const { a, step, mine } = on(); step([car(1, -3, 10), car(2, 3, 14)]); a.dispose(); expect(mine().every(x => x.outs.size === 0)).toBe(true); expect(mine().filter(x => x.kind === 'noise').every(x => x.ends < Infinity)).toBe(true); });
  });
});
