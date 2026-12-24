// Synth audio, ported as is from Night Tuner 08-hud.js: a three-oscillator engine through a
// lowpass, turbo whine, tyre skid / nitrous hiss / wind noise beds, and the blip/burst sfx table;
// and since then two more noise beds: the ground under the wheels, and a scrape along a wall.
// The AudioContext is made lazily on resume() (call it from a user gesture); before that, and in
// node where there is no AudioContext, every call is a no-op.
// The physical model in ../sound normally voices the engine. The oscillators cover browsers without
// an AudioWorklet; ?sound=classic selects the original oscillator sound explicitly.
import { clamp, torqueAt, type Vehicle } from './physics';
import { groundSound, looseShare } from './surface';
import type { DriveEvent } from './driver';
import type { SoundFacts } from '../sound/facts';

export type SoundMode = 'classic' | 'model';
/** Which engine sound the page asked for; the physical model is the default. */
export function soundMode(search: string): SoundMode { return /[?&]sound=classic(&|$)/.test(search) ? 'classic' : 'model'; }

/** How hard the engine is working: the share (0..1) of the torque it could give at these revs, spooled up, that reaches the wheels. Below 0 on the overrun.
 *  The pedal is another thing: with it down and the drive cut (a gear change, the limiter, a turbo still spooling) the engine is not loaded. */
export function engineLoad(V: Vehicle): number {
  const P = V.P; if (V.thr <= 0) return -.3 * V.rpm / P.redline; if (V.shift > 0 || V.blown) return 0;
  const total = (V.gear === -1 ? P.rev : P.gears[Math.max(0, V.gear - 1)]) * P.fin * P.eff, most = torqueAt(P, V.rpm, 1);
  return total > 0 && most > 1 ? clamp(Math.abs(V.Fdrive) * P.r / total / most, 0, 1) : 0;
}
/** What the engine sound is told about the engine each frame, read from the driving model. `cut`: nothing fires at this moment. `limit`: it is held at its limiter. */
export function engineDrive(V: Vehicle, factoryTurbo = false): { rpm: number; throttle: number; load: number; boost: number; cut: number; limit: number } {
  const cut = V.shift > 0 || V.blown || V.rpm > V.P.redline + 150 ? 1 : 0, limit = V.thr > 0 && V.shift <= 0 && V.overRev > 0 ? 1 : 0;
  // Factory boost is already in the stock torque curve. Only aftermarket boost has a pressure
  // channel in the driving model. Estimate the factory sound target from load and shaft speed.
  const boost = factoryTurbo && !V.P.turbo ? (cut && !limit ? 0 : V.thr * clamp((V.rpm - 1700) / 3200, 0, 1)) : V.boost;
  return { rpm: V.rpm, throttle: V.thr, load: limit ? V.thr : engineLoad(V), boost, cut, limit };
}
/** The firing comes back for at least this long between two gear changes that follow each other at once, so that each is heard (s). */
const BITE = .03;

/** What an electric car's motor is heard as: its pitch from its own revs, whatever the road does (a wheel that spins hurries it), and its
 *  loudness from its work. Pulling is the loudest, giving power back to the battery is heard too, with an edge of its own, and coasting is
 *  the quietest. `third`: the third oscillator's step above the first. */
export function motorSound(V: Vehicle): { f: number; third: number; cutoff: number; gain: number } {
  const pull = Math.max(0, V.mot), regen = Math.max(0, -V.mot), f = 52 + .035 * V.rpm * (1 + .35 * Math.max(V.spinF, V.spinR));
  return { f, third: 3 + .5 * regen, cutoff: f * (2 + Math.abs(V.mot)), gain: Math.min(1, V.rpm / 1500) * (.018 + .055 * pull + .035 * regen) };
}

type Ctx = AudioContext;
type Nodes = {
  master: GainNode; noise: AudioBuffer;
  e1: OscillatorNode; e2: OscillatorNode; e3: OscillatorNode; ef: BiquadFilterNode; eg: GainNode;
  wh: OscillatorNode; whg: GainNode; skg: GainNode; nsg: GainNode; wdg: GainNode;
  gdf: BiquadFilterNode; gdg: GainNode; scg: GainNode;
};
/** A low band has less of the noise in it than a high one: made up for against this one (Hz), so that a surface is as loud as its figure says. */
const EVEN_HZ = 1800;

export const SFX_NAMES = ['tick', 'buy', 'ok', 'no', 'beep', 'go', 'cp', 'finish', 'perfect', 'crash', 'horn', 'shift', 'bov', 'nosfire'] as const;

/** The page's one audio context and the Audio instances using it. */
let shared: { AC: Ctx; users: Set<Audio> } | null = null;
const workletLoaded = new WeakMap<object, Promise<void>>();

/** The sound of what a physics step did (Driver's events). A press the car could not take has none: the gear on the screen turns red. */
export const STEP_SOUND: Partial<Record<DriveEvent['kind'], string>> = { shift: 'shift', bov: 'bov', nos: 'nosfire', crash: 'crash' };

export class Audio {
  private AC: Ctx | null = null;
  private A: Nodes | null = null;
  private quiet = true;
  private facts: SoundFacts | null = null;
  private electric = false;
  private node: AudioWorkletNode | null = null;
  private nodeGain: GainNode | null = null;
  /** What the Garage changed that the model was last told: a turbo fitted, and the redline (an ECU remap raises it). */
  private sentTurbo = false; private sentRedline = 0;
  private sources: AudioScheduledSourceNode[] = [];
  // Health: an iPhone can leave the output interrupted, or 'running' with its clock stopped. Looked at each frame in the car
  // and at each tap. Only what the looks saw counts: the last look's clock, state and time (ms), and the last look that saw
  // the output fine (its clock moving while 'running') or that started afresh.
  private clock = (): number => performance.now();
  private seenTime = -1; private seenState = ''; private lookedAt = -1; private fineAt = -1; private rebuilt = 0;
  /** How often the engine processor has started the model afresh after a sample that was not a number. */
  private modelResets = 0;
  /** ms: the longest the output's clock has stood still while 'running' (kept across rebuilds); the last look that saw it
   *  move and the last that saw it still (NaN: none since the last change of state); the context's changes of state. */
  private longestFreeze = 0; private movedAt = NaN; private stillAt = NaN; private stateChanges = 0; private seenChanges = 0;
  private offState: (() => void) | null = null;
  /** ?audiodebug only: analysers on the engine model's output and on the whole output, made on the first readout. */
  private probe: { AC: Ctx; out: AnalyserNode; eng: AnalyserNode | null; engOf: AudioNode | null; buf: Float32Array<ArrayBuffer> } | null = null;

  /** 'ok', 'stalled' (its clock has not moved for over a second), 'interrupted'/'suspended' (stuck so for over a second), 'closed', or 'none' before the first tap.
   *  Judged from the looks alone: a time with nothing looking (out of the car, a hidden tab) adds nothing. */
  health(): 'ok' | 'stalled' | 'interrupted' | 'suspended' | 'closed' | 'none' {
    const AC = this.AC; if (!AC) return 'none';
    if (AC.state === 'closed') return 'closed'; // closed by something else: never coming back
    if (this.lookedAt - this.fineAt < 1000) return 'ok';
    return this.seenState === 'running' ? 'stalled' : (this.seenState as 'interrupted' | 'suspended');
  }
  /** One line for the on-screen readout (?audiodebug): the context, then where the sound is lost, if it is.
   *  "engine" is the model's own output before its gain, "out" everything on its way to the speakers. */
  debugLine(): string {
    const AC = this.AC, A = this.A; if (!AC || !A) return 'audio: not started (tap)';
    let p = this.probe;
    if (!p || p.AC !== AC) { const out = AC.createAnalyser(); out.fftSize = 2048; A.master.connect(out); p = this.probe = { AC, out, eng: null, engOf: null, buf: new Float32Array(2048) }; }
    if (this.node && p.engOf !== this.node) { const eng = AC.createAnalyser(); eng.fftSize = 2048; this.node.connect(eng); p.eng = eng; p.engOf = this.node; }
    const gain = (g: GainNode | null) => g ? g.gain.value.toFixed(2) : '-';
    return `audio: ${AC.state} t=${AC.currentTime.toFixed(1)} ${AC.sampleRate}Hz ${this.health()} model=${this.modelActive ? 'on' : 'off'} rebuilt=${this.rebuilt} froze ${(this.longestFreeze / 1000).toFixed(1)}s`
      + ` | engine ${this.level(p.eng)} x${gain(this.nodeGain)} resets=${this.modelResets} | out ${this.level(p.out)} x${gain(A.master)}`;
  }
  /** The peak an analyser sees, in dB; "NaN" if any sample is not a number. */
  private level(an: AnalyserNode | null): string {
    const b = this.probe?.buf; if (!an || !b) return '-';
    an.getFloatTimeDomainData(b);
    let peak = 0;
    for (let i = 0; i < b.length; i++) { const v = b[i]; if (v - v !== 0) return 'NaN'; const m = v < 0 ? -v : v; if (m > peak) peak = m; }
    return peak < 1e-5 ? 'silent' : `${Math.round(20 * Math.log10(peak))}dB`;
  }
  // One look. currentTime never runs backwards, so a clock that reads the same as at the last look, still 'running', stood
  // still all the time between, however long nothing looked; one that has moved was fine. A change of state starts afresh.
  private watch(): void {
    const AC = this.AC; if (!AC) return;
    const now = this.clock(), state = AC.state as string, t = AC.currentTime;
    const changed = this.stateChanges !== this.seenChanges; this.seenChanges = this.stateChanges;
    if (changed || state !== this.seenState || (state === 'running' && t !== this.seenTime)) this.fineAt = now;
    // ?audiodebug 'froze': a freeze runs from the last look that saw the clock move, while 'running', to the last look that saw
    // it still. A look between two steps of the clock followed by a long task is no freeze. A change of state (a suspend, an
    // interruption) ends a freeze, and the next one counts only once the clock has moved again: starting up is not one.
    const running = state === 'running', moved = running && t !== this.seenTime && this.seenTime >= 0;
    if (moved || !running || changed) {
      if (this.stillAt > this.movedAt) this.longestFreeze = Math.max(this.longestFreeze, this.stillAt - this.movedAt);
      this.stillAt = NaN; this.movedAt = moved ? now : NaN;
    } else this.stillAt = now;
    this.seenTime = t; this.seenState = state; this.lookedAt = now;
  }
  /** Forget what the looks saw: the output was changed on purpose (a tab shown again), so the next look starts afresh. */
  private forget(): void { this.seenTime = -1; this.seenState = ''; this.lookedAt = this.fineAt = -1; this.movedAt = this.stillAt = NaN; }

  constructor(private muted = false, private mode: SoundMode = 'classic') {}

  /** The car being driven, for the engine sound model (null: no piston engine to model). Safe before resume(). */
  setCar(voice: SoundFacts | 'electric' | null): void {
    this.electric = this.mode === 'model' && voice === 'electric';
    this.facts = voice === 'electric' ? null : voice;
    this.sentTurbo = false;
    this.sentRedline = this.facts?.redline ?? 0;
    if (this.A) this.setOscillatorTypes(this.A);
    this.send();
  }

  private setOscillatorTypes(a: Nodes): void {
    a.e1.type = this.electric ? 'sine' : 'sawtooth';
    a.e2.type = this.electric ? 'sine' : 'square';
    a.e3.type = this.electric ? 'triangle' : 'sawtooth';
  }

  /** True when the physical model is voicing the engine. */
  get modelActive(): boolean { return !!this.node && !!this.facts; }

  // The car as the Garage built it. A Garage turbo on an engine that has none from the factory still whistles. An ECU
  // remap moves the redline the engine runs to; the exhaust keeps the bore it was sized with (a remap changes no pipe).
  // Each message builds a new model on the audio thread, so it goes only when one of these changes.
  private send(): void {
    const f = this.facts;
    let g = f;
    if (f && this.sentTurbo && f.engine.induction === 'na') g = { ...f, engine: { ...f.engine, induction: 'turbo' } };
    if (g && this.sentRedline !== g.redline) g = { ...g, redline: this.sentRedline };
    this.node?.port.postMessage({ facts: g, ownVent: !this.sentTurbo });
  }

  private startModel(AC: Ctx, master: GainNode): void {
    if (this.mode !== 'model' || !AC.audioWorklet || typeof AudioWorkletNode === 'undefined') return;
    // The build bundles the worklet into one file. The dev server's worker wrapper does not run in a
    // worklet, so in development the module is loaded as the dev server serves it.
    const url = import.meta.env.DEV ? Promise.resolve('/src/sound/engine.worklet.ts') : import('../sound/engine.worklet.ts?worker&url').then(m => m.default);
    let loaded = workletLoaded.get(AC);   // a module registers its processor once per context
    if (!loaded) { loaded = url.then(u => AC.audioWorklet.addModule(u)); workletLoaded.set(AC, loaded); }
    loaded
      .then(() => {
        if (this.AC !== AC) return; // disposed while loading
        const node = new AudioWorkletNode(AC, 'micar-engine', { numberOfInputs: 0, outputChannelCount: [2], processorOptions: { facts: this.facts } });
        const g = AC.createGain(); g.gain.value = 0; node.connect(g).connect(master);
        // A processor counts its own fresh starts; the readout keeps counting across rebuilds and ignores a processor gone since.
        const before = this.modelResets;
        node.port.onmessage = (e: MessageEvent<{ resets?: number }>) => { if (this.node === node && typeof e.data?.resets === 'number') this.modelResets = before + e.data.resets; };
        this.node = node; this.nodeGain = g; this.send();
      })
      .catch(() => { /* the classic engine keeps playing */ });
  }

  get isMuted(): boolean { return this.muted; }

  /** Make (first call) and resume the context. Call from a pointerdown/keydown handler. */
  resume(): void {
    // Dead for over a second (frozen, or a phone that will not give it back): build the sound again, now, inside this tap.
    // The tap looks for itself first, so the time since the last frame in the car is judged by the clock, not guessed.
    this.watch();
    const h = this.health();
    if (h !== 'ok' && h !== 'none') this.rebuild();
    const AC = this.ctx();
    // A phone can also leave the context 'interrupted' (a call, another app, another context closing): wake that too.
    if (AC) this.wakeUp(AC);
  }
  private wakeUp(AC: Ctx): void { if (AC.state !== 'running' && AC.state !== 'closed') void AC.resume().catch(() => {}); }

  setMute(m: boolean): void { this.muted = m; if (this.A) this.A.master.gain.value = m ? 0 : .55; }

  /** What the physics steps of this frame did, each heard once and at its own moment. With the engine model playing, a gear change cuts its firing
   *  and a turbo vents through it; the oscillators have only the noise bursts. */
  steps(events: readonly DriveEvent[]): void {
    const AC = this.AC; if (!AC || !events.length) return; const p = this.modelActive ? this.node!.parameters : null;
    for (const e of events) {
      const t = AC.currentTime + e.at;
      if (p && e.kind === 'shift') { const g = p.get('gear'), n = Math.max(BITE, (e.cut ?? .12) - BITE); g?.setValueAtTime(1, t); g?.setValueAtTime(0, t + n); }
      if (p && e.kind === 'bov') { const g = p.get('vent'); g?.setValueAtTime(clamp(e.v, 0, 1), t); g?.setValueAtTime(0, t + .02); continue; }
      const n = STEP_SOUND[e.kind]; if (n) this.sfx(n, e.at);
    }
  }

  /** Play an effect, `after` seconds from now: two that happened inside one frame keep the time between them. */
  sfx(n: string, after = 0): void {
    if (!this.AC) return;
    switch (n) {
      case 'tick': this.blip(1400, .04, 'square', .025); break;
      case 'buy': this.blip(660, .1, 'triangle', .08); this.blip(990, .16, 'triangle', .08, .08); this.blip(1320, .2, 'triangle', .06, .16); break;
      case 'ok': this.blip(880, .12, 'triangle', .07); break;
      case 'no': this.blip(180, .18, 'square', .06); break;
      case 'beep': this.blip(880, .12, 'square', .07); break;
      case 'go': this.blip(1320, .35, 'square', .09); break;
      case 'cp': this.blip(1100, .08, 'triangle', .06); this.blip(1650, .12, 'triangle', .06, .07); break;
      case 'finish': [523, 659, 784, 1046].forEach((f, i) => this.blip(f, .22, 'triangle', .08, i * .1)); break;
      case 'perfect': this.blip(1760, .08, 'triangle', .07); this.blip(2200, .14, 'triangle', .06, .06); break;
      case 'crash': this.burst(.35, 180, .5, 'lowpass', after); break;
      case 'horn': this.blip(392, .3, 'square', .06); this.blip(494, .3, 'square', .05); break;
      case 'shift': if (!this.electric) this.burst(.05, 3000, .06, 'highpass', after); break;
      case 'bov': if (!this.electric) this.burst(.25, 2500, .09, 'highpass', after); break;
      case 'nosfire': if (!this.electric) this.burst(.3, 900, .08, 'bandpass', after); break;
    }
  }

  /** Night Tuner's engineAudio, once per frame: `speed` in m/s; `on` false fades every bed out. */
  engine(V: Vehicle, sp: number, on: boolean): void {
    const AC = this.AC, A = this.A; if (!AC || !A) return; const t = AC.currentTime;
    this.watch();
    if (!on) { this.silence(); return; }
    this.quiet = false;
    const model = this.modelActive && this.node && this.nodeGain;
    const d = engineDrive(V, this.facts?.engine.induction === 'turbo');
    if (model) {
      if (!!V.P.turbo !== this.sentTurbo || V.P.redline !== this.sentRedline) { this.sentTurbo = !!V.P.turbo; this.sentRedline = V.P.redline; this.send(); }
      const p = this.node!.parameters;
      for (const k of ['rpm', 'throttle', 'load', 'boost', 'limit'] as const) p.get(k)?.setTargetAtTime(d[k], t, .01);
      p.get('cut')?.setTargetAtTime(V.blown ? 1 : 0, t, .01); // a gear change cuts by its own event, the limiter by its own beat: read here, both would follow the frame rate
      this.nodeGain!.gain.setTargetAtTime(this.muted ? 0 : .9, t, .03);
    } else if (this.nodeGain) this.nodeGain.gain.setTargetAtTime(0, t, .03);
    // While the worklet loads (or on browsers without one), keep the firing pitch of this engine.
    // Explicit classic mode keeps the original three-oscillator patch.
    const engine = this.mode === 'model' ? this.facts?.engine : null;
    const motor = this.electric ? motorSound(V) : null;
    const f = motor ? motor.f
      : engine ? Math.max(16, V.rpm * engine.cylinders / (engine.layout === 'rotary' ? 60 : 120)) : 28 + V.rpm / 60 * 1.6;
    A.e1.frequency.setTargetAtTime(f, t, .02); A.e2.frequency.setTargetAtTime(f * (motor ? 2 : .5), t, .02); A.e3.frequency.setTargetAtTime(f * (motor ? motor.third : 1.51), t, .02);
    A.ef.frequency.setTargetAtTime(motor ? motor.cutoff : 300 + V.thr * 1800 + V.rpm * .25, t, .04);
    const driveGain = motor ? motor.gain
      : (.07 + V.thr * .09) * (V.shift > 0 ? .45 : 1) * (V.blown ? .2 : 1);
    A.eg.gain.setTargetAtTime(model || this.muted ? 0 : driveGain, t, .03);
    const tb = V.P.turbo;
    const fallbackBoost = !this.electric && !model && (tb || engine?.induction === 'turbo') ? d.boost : 0;
    A.whg.gain.setTargetAtTime(fallbackBoost * .014 * (1 + (tb?.gain ?? 0) * 4), t, .08);
    A.wh.frequency.setTargetAtTime(1400 + V.rpm * .5 + fallbackBoost * 800, t, .05);
    const skid = clamp((Math.abs(V.beta) - .14) * 3, 0, 1) * Math.min(1, sp / 12) + Math.max(V.spinF, V.spinR) * .6 * Math.min(1, sp / 4) + (V.hand ? .5 * Math.min(1, sp / 6) : 0);
    A.skg.gain.setTargetAtTime(Math.min(1, skid) * .16 * (1 - looseShare(V.on)), t, .05); // a tyre does not squeal on grass
    const G = groundSound(V.on, sp); if (G.hz) A.gdf.frequency.setTargetAtTime(G.hz, t, .04);
    A.gdg.gain.setTargetAtTime(G.hz ? G.gain * Math.sqrt(EVEN_HZ / G.hz) : 0, t, .04);
    A.nsg.gain.setTargetAtTime(V.nosOn ? .09 : 0, t, .05); A.wdg.gain.setTargetAtTime(Math.min(.12, sp * sp * .00006), t, .1);
  }

  /** The car slides along something it leans on, this fast (m/s; 0: it does not): once per frame, after engine(). A hit is the crash's sound, not this one. */
  scrape(speed: number): void {
    const AC = this.AC, A = this.A; if (!AC || !A || this.quiet) return;
    A.scg.gain.setTargetAtTime(Math.min(.14, .006 * speed), AC.currentTime, speed > 0 ? .02 : .06);
  }

  /** Fade every bed (engine, turbo, skid, nitrous, wind, ground, scrape) to silence: out of the car, paused, the Garage.
   *  A short fade, then exactly 0 from 0.4 s on. Once quiet, later calls schedule nothing. */
  silence(): void {
    const AC = this.AC, A = this.A; if (!AC || !A || this.quiet) return; const t = AC.currentTime;
    for (const g of [A.eg, A.whg, A.skg, A.nsg, A.wdg, A.gdg, A.scg, ...(this.nodeGain ? [this.nodeGain] : [])]) { g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, .05); g.gain.setValueAtTime(0, t + .4); }
    this.quiet = true;
  }

  /** the output's clock (s); 0 before the sound is on */
  now(): number { return this.AC?.currentTime ?? 0; }
  /** The beds' current gains (engine, turbo, skid, nitrous, wind, ground, scrape); [] before the context exists. */
  levels(): number[] { const A = this.A; return A ? [A.eg, A.whg, A.skg, A.nsg, A.wdg, A.gdg, A.scg].map(g => g.gain.value) : []; }

  /** Suspend the context (the tab is hidden); wake() picks it up again. */
  suspend(): void { const AC = this.AC; if (AC && AC.state === 'running') void AC.suspend().catch(() => {}); }
  /** Resume a context that exists (the tab is shown again); makes none and rebuilds none: this is no tap, and on an iPhone a
   *  new output made here could not start. The time hidden tells the watch nothing, so it starts afresh. */
  wake(): void { const AC = this.AC; if (!AC) return; this.forget(); this.wakeUp(AC); }

  /** Build the sound again on a new output, inside this tap, and close the old one. Every Audio on the old output moves
   *  with it at once (the Garage menu's too): left there, its sounds would play into a closed output. Each keeps its car,
   *  turbo and mute. The new output is made now, not once the old one's close() settles: that would be outside the tap,
   *  and on an iPhone an output made outside a tap does not start. */
  private rebuild(): void {
    const old = this.AC, movers = old && shared?.AC === old ? [...shared.users] : [this];
    if (old && shared?.AC === old) shared = null;
    for (const a of movers) a.drop();
    if (old) void old.close().catch(() => {});
    this.rebuilt++;
    for (const a of movers) a.ctx();   // this one first
  }

  /** Close the context (leaving the world): it closes only with its last user. */
  dispose(): void {
    const AC = this.AC;
    this.drop();
    if (AC && shared?.AC === AC) { shared.users.delete(this); if (!shared.users.size) { shared = null; void AC.close().catch(() => {}); } }
  }

  /** Take this instance's sounds off its output and let go of it. */
  private drop(): void {
    if (this.AC) {
      for (const src of this.sources) { try { src.stop(); } catch { /* never started */ } }
      try { this.node?.disconnect(); } catch { /* not connected */ }
      if (this.node) this.node.port.onmessage = null;
      try { this.A?.master.disconnect(); } catch { /* not connected */ }
    }
    this.sources = []; this.AC = null; this.A = null; this.node = null; this.nodeGain = null; this.probe = null; this.quiet = true; this.forget();
    this.offState?.(); this.offState = null;
  }

  private ctx(): Ctx | null {
    if (this.AC) return this.AC;
    const g = globalThis as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    const Ctor = g.AudioContext || g.webkitAudioContext;
    if (!Ctor) return null;
    // One context for the whole page. The Garage menu has its own Audio, and on an iPhone a second context
    // closing interrupts the first: the game's sound then stayed off after a visit to the Garage.
    let AC: Ctx;
    if (shared && shared.AC.state !== 'closed' && shared.AC instanceof Ctor) { AC = shared.AC; shared.users.add(this); }
    else { try { AC = new Ctor(); } catch { return null; } shared = { AC, users: new Set([this]) }; } // the browser can refuse (it throws): the next tap tries again
    const onState = () => { this.stateChanges++; };
    AC.addEventListener('statechange', onState); this.offState = () => AC.removeEventListener('statechange', onState);
    const master = AC.createGain(); master.gain.value = this.muted ? 0 : .55; master.connect(AC.destination);
    const nb = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate), d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const noiseSrc = () => { const s = AC.createBufferSource(); s.buffer = nb; s.loop = true; s.start(); return s; };
    const e1 = AC.createOscillator(); e1.type = 'sawtooth'; const e2 = AC.createOscillator(); e2.type = 'square'; const e3 = AC.createOscillator(); e3.type = 'sawtooth';
    const ef = AC.createBiquadFilter(); ef.type = 'lowpass'; ef.Q.value = 4; const eg = AC.createGain(); eg.gain.value = 0;
    const m2 = AC.createGain(); m2.gain.value = .5; const m3 = AC.createGain(); m3.gain.value = .35;
    e1.connect(ef); e2.connect(m2).connect(ef); e3.connect(m3).connect(ef); ef.connect(eg).connect(master); e1.start(); e2.start(); e3.start();
    const wh = AC.createOscillator(); wh.type = 'sine'; const whg = AC.createGain(); whg.gain.value = 0; wh.connect(whg).connect(master); wh.start();
    const sk = noiseSrc(); const skf = AC.createBiquadFilter(); skf.type = 'bandpass'; skf.frequency.value = 1500; skf.Q.value = 3; const skg = AC.createGain(); skg.gain.value = 0; sk.connect(skf).connect(skg).connect(master);
    const ns = noiseSrc(); const nf = AC.createBiquadFilter(); nf.type = 'highpass'; nf.frequency.value = 1800; const nsg = AC.createGain(); nsg.gain.value = 0; ns.connect(nf).connect(nsg).connect(master);
    const wd = noiseSrc(); const wf = AC.createBiquadFilter(); wf.type = 'lowpass'; wf.frequency.value = 600; const wdg = AC.createGain(); wdg.gain.value = 0; wd.connect(wf).connect(wdg).connect(master);
    const gd = noiseSrc(); const gdf = AC.createBiquadFilter(); gdf.type = 'bandpass'; gdf.frequency.value = 420; gdf.Q.value = .5; const gdg = AC.createGain(); gdg.gain.value = 0; gd.connect(gdf).connect(gdg).connect(master);
    const sc = noiseSrc(); const scf = AC.createBiquadFilter(); scf.type = 'bandpass'; scf.frequency.value = 2200; scf.Q.value = 1; const scg = AC.createGain(); scg.gain.value = 0; sc.connect(scf).connect(scg).connect(master);
    this.AC = AC; this.A = { master, noise: nb, e1, e2, e3, ef, eg, wh, whg, skg, nsg, wdg, gdf, gdg, scg };
    this.setOscillatorTypes(this.A);
    this.sources = [e1, e2, e3, wh, sk, ns, wd, gd, sc];
    this.startModel(AC, master);
    return AC;
  }

  private blip(f: number, dur: number, type: OscillatorType = 'square', g = .08, when = 0, f2?: number): void {
    const AC = this.AC, A = this.A; if (!AC || !A || this.muted) return;
    const o = AC.createOscillator(), v = AC.createGain(), t0 = AC.currentTime + when; o.type = type;
    o.frequency.setValueAtTime(f, t0); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
    v.gain.setValueAtTime(g, t0); v.gain.exponentialRampToValueAtTime(.0001, t0 + dur);
    o.connect(v).connect(A.master); o.start(t0); o.stop(t0 + dur + .05);
  }

  private burst(dur: number, freq: number, g: number, type: BiquadFilterType = 'highpass', when = 0): void {
    const AC = this.AC, A = this.A; if (!AC || !A || this.muted) return;
    const s = AC.createBufferSource(); s.buffer = A.noise; const f = AC.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const v = AC.createGain(), t0 = AC.currentTime + when; v.gain.setValueAtTime(g, t0); v.gain.exponentialRampToValueAtTime(.0001, t0 + dur);
    s.connect(f).connect(v).connect(A.master); s.start(t0); s.stop(t0 + dur + .05);
  }
}
