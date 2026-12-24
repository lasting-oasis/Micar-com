import { afterEach, describe, expect, it, vi } from 'vitest';
import { Audio, SFX_NAMES, STEP_SOUND, engineDrive, motorSound, soundMode, type SoundMode } from './audio';
import { soundFactsFor } from '../sound/carSound';
import type { SoundFacts } from '../sound/facts';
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
    try { V.hand = true; V.beta = .5; a.engine(V, 20, true); const hard = heard().skid; expect(hard).toBeGreaterThan(.1); V.on.fill('grass'); a.engine(V, 20, true); expect(heard().skid).toBe(0); V.on = ['asphalt', 'grass', 'kerb', 'grass']; V.beta = .25; V.hand = false; a.engine(V, 20, true); expect(heard().skid).toBeGreaterThan(0); expect(heard().skid).toBeLessThan(hard); }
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
