// Synth audio, ported as is from Night Tuner 08-hud.js: a three-oscillator engine through a
// lowpass, turbo whine, tyre skid / nitrous hiss / wind noise beds, and the blip/burst sfx table;
// and since then two more noise beds (the ground under the wheels, a scrape along a wall), a noise for
// each end of the car's tyres in place of the one, and the nearest rivals. Everything goes through one
// of four volumes (the engine, the world outside it, the effects, the signals), then the main one,
// then, only while they are on, one speaker and the quiet room.
// The AudioContext is made lazily on resume() (call it from a user gesture); before that, and in
// node where there is no AudioContext, every call is a no-op.
// The physical model in ../sound normally voices the engine. The oscillators cover browsers without
// an AudioWorklet; ?sound=classic selects the original oscillator sound explicitly.
import { clamp, torqueAt, type Vehicle } from './physics';
import { groundSound, looseShare } from './surface';
import type { DriveEvent } from './driver';
import { getOptions, onOptions, type DriveOptions } from './options';
import type { SoundFacts } from '../sound/facts';
import { CAMERA_MIX, hear, pickVoices, tyreLevels, type CameraMix, type Ear, type Source } from '../sound/mix';
import { MOTOR_PARTS, MOTOR_Q, motorSound } from '../sound/motor';
import { LEAST_PULL, MODEL_GAIN, loopLoud, loopSpeed, type Loops, type RivalEngine } from '../sound/rivalLoop';
import { RIVAL_LOOPS, type LoopShelf } from '../sound/rivalLoops';

export { motorSound };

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
  const cut = V.shift > 0 || V.blown || V.rpm > V.P.redline + 150 ? 1 : 0, limit = V.thr > 0 && V.shift <= 0 && V.overRev > 0 && V.rpm > V.P.redline - 100 ? 1 : 0; // (the over-rev is forgotten slowly: the next gear begins far below the limiter)
  // Factory boost is already in the stock torque curve. Only aftermarket boost has a pressure
  // channel in the driving model. Estimate the factory sound target from load and shaft speed.
  const boost = factoryTurbo && !V.P.turbo ? (cut && !limit ? 0 : V.thr * clamp((V.rpm - 1700) / 3200, 0, 1)) : V.boost;
  return { rpm: V.rpm, throttle: V.thr, load: limit ? V.thr : engineLoad(V), boost, cut, limit };
}
/** The firing comes back for at least this long between two gear changes that follow each other at once, so that each is heard (s). */
const BITE = .03;

/** What the driver's options say of the sound: how loud each part is (0 to 1), a quiet room, one speaker. */
export type Volumes = Pick<DriveOptions, 'volMaster' | 'volEngine' | 'volWorld' | 'volFx' | 'volUi' | 'night' | 'mono'>;
const FULL: Volumes = { volMaster: 1, volEngine: 1, volWorld: 1, volFx: 1, volUi: 1, night: false, mono: false }, HEARD = Object.keys(FULL) as (keyof Volumes)[];
/** The quiet room's compressor makes up for more than it takes: with this after it a coasting engine comes up by 8 dB, and one flat out, over the engines of the game, comes down by 0 to 6. */
const NIGHT_TRIM = .42;
/** A rival as the sound is told of it each frame: where it is and how it moves, its engine (null: the same as the player's own), its revs, and how hard it pulls (0: coasting, to 1). */
export type Opponent = Source & { engine: RivalEngine | null; rpm: number; load: number };
/** One rival sounding: its two loops in step, pulling and coasting, then what distance takes off the top, how loud, and where between the ears. `ends`: when the last of it is out (s). */
type Playing = { id: number; L: Loops; on: AudioBufferSourceNode; off: AudioBufferSourceNode; pull: GainNode; coast: GainNode; lp: BiquadFilterNode; g: GainNode; pan: StereoPannerNode | null; at: { id: number; gain: number; pan: number; pitch: number; dull: number }; fresh: boolean; ends: number };

type Ctx = AudioContext;
type Nodes = {
  master: GainNode; /** the four volumes before it */ eng: GainNode; world: GainNode; fx: GainNode; ui: GainNode; noise: AudioBuffer;
  e1: OscillatorNode; e2: OscillatorNode; e3: OscillatorNode; ef: BiquadFilterNode; eg: GainNode;
  wh: OscillatorNode; whg: GainNode; /** the front tyres' noise and the rear's */ ftf: BiquadFilterNode; ftg: GainNode; rtf: BiquadFilterNode; rtg: GainNode; nsg: GainNode; wdg: GainNode;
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
  /** the engine a rival with the same car has: the player's own */ private own: RivalEngine | null = null;
  private vol: Volumes = FULL; private cam: CameraMix = CAMERA_MIX[0]; private readonly tyres = { scrub: 0, slide: 0, spin: 0, lock: 0 };
  /** What stands between the master and the speakers, and which modes that is for (-1: nothing is connected yet). */ private after: AudioNode[] = []; private routed = -1;
  /** The rivals heard: which car each of the two voices is for, and what it plays. */ private readonly slots = [-1, -1]; private readonly playing: (Playing | null)[] = [null, null];
  /** s: a frame's length, evened out over about five, and how long each leads the engine's continuous controls */ private even = 1 / 60; private lead = .01;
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

  constructor(private muted = false, private mode: SoundMode = 'classic', private readonly loops: Pick<LoopShelf, 'get' | 'work'> = RIVAL_LOOPS) {}

  /** The car being driven, for the engine sound model (null: no piston engine to model). Safe before resume(). */
  setCar(voice: SoundFacts | 'electric' | null): void {
    this.own = voice; this.electric = this.mode === 'model' && voice === 'electric';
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

  // The car as the Garage built it. A Garage turbo on an engine that has none from the factory still whistles, also on one with a supercharger, which keeps its whine (blowerOrder). An ECU
  // remap moves the redline the engine runs to; the exhaust keeps the bore it was sized with (a remap changes no pipe).
  // Each message builds a new model on the audio thread, so it goes only when one of these changes.
  private send(): void {
    const f = this.facts;
    let g = f;
    if (f && this.sentTurbo && f.engine.induction !== 'turbo') g = { ...f, engine: { ...f.engine, induction: 'turbo' } };
    if (g && this.sentRedline !== g.redline) g = { ...g, redline: this.sentRedline };
    this.node?.port.postMessage({ facts: g, ownVent: !this.sentTurbo });
  }

  private startModel(AC: Ctx, out: GainNode): void {
    if (this.mode !== 'model' || !AC.audioWorklet || typeof AudioWorkletNode === 'undefined') return;
    // The build bundles the worklet into one file. The dev server's worker wrapper does not run in a
    // worklet, so in development the module is loaded as the dev server serves it.
    const url = import.meta.env.DEV ? Promise.resolve('/src/sound/engine.worklet.ts') : import('../sound/engine.worklet.ts?worker&url').then(m => m.default);
    let loaded = workletLoaded.get(AC);   // a module registers its processor once per context
    if (!loaded) { loaded = url.then(u => AC.audioWorklet.addModule(u)); workletLoaded.set(AC, loaded); }
    loaded
      .then(() => {
        if (this.AC !== AC) return; // disposed while loading
        const node = new AudioWorkletNode(AC, 'micar-engine', { numberOfInputs: 0, outputChannelCount: [2], processorOptions: { facts: this.facts }, parameterData: { exhaust: this.cam.exhaust, intake: this.cam.intake, bay: this.cam.bay } });
        const g = AC.createGain(); g.gain.value = 0; node.connect(g).connect(out);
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

  private unfollow: (() => void) | null = null;
  /** From here on what the driver's options say of the sound is heard the moment it is chosen, on whatever screen; dispose() ends it. */
  follow(): void { const heed = () => { const o = getOptions(); if (o.mute !== this.muted) this.setMute(o.mute); if (HEARD.some(k => o[k] !== this.vol[k])) this.volumes(o); }; this.unfollow?.(); this.unfollow = onOptions(heed); heed(); }
  private loud(): number { return this.muted ? 0 : .55 * this.vol.volMaster ** 2; }
  setMute(m: boolean): void { this.muted = m; if (this.A) this.A.master.gain.value = this.loud(); }
  /** The volumes (squared: half way sounds like half), one speaker, the quiet room: heard at once. */
  volumes(o: Volumes): void {
    this.vol = { ...o }; const AC = this.AC, A = this.A; if (!AC || !A) return; const t = AC.currentTime;
    for (const [g, v] of [[A.master, this.loud()], [A.eng, o.volEngine ** 2], [A.world, o.volWorld ** 2], [A.fx, o.volFx ** 2], [A.ui, o.volUi ** 2]] as const) g.gain.setTargetAtTime(v, t, .05);
    this.route(AC, A.master);
  }
  /** From the master to the speakers: one speaker (both sides the same), then the quiet room (what is faint comes up, what is loud stays), each there only while it is on.
   *  A browser without a compressor keeps the sound as it is: this runs inside the tap that makes the output, and throwing here would leave none. */
  private route(AC: Ctx, master: GainNode): void {
    const { mono, night } = this.vol, want = (mono ? 1 : 0) + (night ? 2 : 0); if (want === this.routed) return; const way: AudioNode[] = [];
    if (mono) { const m = AC.createGain(); m.channelCount = 1; m.channelCountMode = 'explicit'; way.push(m); }
    if (night && AC.createDynamicsCompressor) { const c = AC.createDynamicsCompressor(), g = AC.createGain(); c.threshold.value = -40; c.ratio.value = 4; c.knee.value = 12; c.attack.value = .004; c.release.value = .18; g.gain.value = NIGHT_TRIM; way.push(c, g); }
    if (this.routed >= 0) master.disconnect(this.after[0] ?? AC.destination); for (const n of this.after) n.disconnect(); // ?audiodebug listens to the master too: only this way out goes
    let from: AudioNode = master; for (const n of [...way, AC.destination]) { from.connect(n); from = n; } this.after = way; this.routed = want;
  }
  /** Which camera listens (0 chase, 1 far, 2 hood). The chase mix is the one the game had. */
  camera(mode: number): void {
    const c = CAMERA_MIX[mode] ?? CAMERA_MIX[0]; if (c === this.cam) return; this.cam = c; const AC = this.AC, p = this.node?.parameters; if (!AC || !p) return;
    for (const k of ['exhaust', 'intake', 'bay'] as const) p.get(k)?.setTargetAtTime(c[k], AC.currentTime, .15);
  }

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

  /** Night Tuner's engineAudio, once per frame: `speed` in m/s; `on` false fades every bed out; `dt`: the frame's length (s). */
  engine(V: Vehicle, sp: number, on: boolean, dt = 1 / 60): void {
    const AC = this.AC, A = this.A; if (!AC || !A) return; const t = AC.currentTime;
    this.watch();
    if (!on) { this.silence(); return; }
    if (this.quiet) for (const g of this.beds(A)) g.cancelScheduledValues(t); // back before the fade is over: the 0 at its end is still to come, and would cut in
    this.quiet = false; this.even += (Math.min(dt, .1) - this.even) * .2;
    const lead = this.lead = clamp(.6 * this.even, .008, .03); // most of a frame: at 30 a second .01 is a stair. Evened, for a time that jumps with every dropped frame makes the pitch less even than .01 does
    const model = this.modelActive && this.node && this.nodeGain;
    const d = engineDrive(V, this.facts?.engine.induction === 'turbo');
    if (model) {
      if (!!V.P.turbo !== this.sentTurbo || V.P.redline !== this.sentRedline) { this.sentTurbo = !!V.P.turbo; this.sentRedline = V.P.redline; this.send(); }
      const p = this.node!.parameters;
      for (const k of ['rpm', 'throttle', 'load', 'boost', 'limit'] as const) p.get(k)?.setTargetAtTime(d[k], t, lead);
      p.get('cut')?.setTargetAtTime(V.blown ? 1 : 0, t, .01); // a gear change cuts by its own event, the limiter by its own beat: read here, both would follow the frame rate
      this.nodeGain!.gain.setTargetAtTime(this.muted ? 0 : MODEL_GAIN, t, .03);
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
    const T = tyreLevels(V, this.tyres), hard = .16 * (1 - looseShare(V.on)) * this.cam.road; // a tyre does not squeal on grass
    A.ftg.gain.setTargetAtTime(hard * Math.max(T.scrub, T.lock), t, .05); A.rtg.gain.setTargetAtTime(hard * Math.max(T.slide, T.spin), t, .05);
    if (T.scrub + T.lock > .01) A.ftf.frequency.setTargetAtTime(700 + 1200 * T.lock / (T.scrub + T.lock), t, .05); if (T.slide + T.spin > .01) A.rtf.frequency.setTargetAtTime(T.spin > T.slide ? 1150 : 1500, t, .05); // (one that has fallen silent keeps its note)
    const G = groundSound(V.on, sp); if (G.hz) A.gdf.frequency.setTargetAtTime(G.hz, t, .04);
    A.gdg.gain.setTargetAtTime(G.hz ? G.gain * Math.sqrt(EVEN_HZ / G.hz) * this.cam.road : 0, t, .04);
    A.nsg.gain.setTargetAtTime(V.nosOn ? .09 : 0, t, .05); A.wdg.gain.setTargetAtTime(Math.min(.12, sp * sp * .00006) * this.cam.wind, t, .1);
  }

  /** The car slides along something it leans on, this fast (m/s; 0: it does not): once per frame, after engine(). A hit is the crash's sound, not this one. */
  scrape(speed: number): void {
    const AC = this.AC, A = this.A; if (!AC || !A || this.quiet) return;
    A.scg.gain.setTargetAtTime(Math.min(.14, .006 * speed), AC.currentTime, speed > 0 ? .02 : .06);
  }

  /** Whose engine may be heard soon: an opponent's who is near, or (null) one like the player's, which a race's rivals drive. Its loops are begun. */
  soon(e: RivalEngine | null): void { const k = e ?? this.own; if (k && this.AC && !this.deaf) this.loops.get(k, this.AC.sampleRate); }
  /** Muted, or turned down to nothing: no rival is worth a loop. */
  private get deaf(): boolean { return this.muted || !this.vol.volMaster || !this.vol.volWorld; }
  /** The other racers, once per frame after engine(): the two that matter most to the ear are heard, each where it is. A loop takes a while to make: that goes on here, a little in every frame. */
  rivals(cars: readonly Opponent[], ear: Ear): void {
    const AC = this.AC, A = this.A; if (!AC || !A || this.quiet) return; const t = AC.currentTime;
    pickVoices(this.deaf ? [] : cars, ear, this.slots);
    this.slots.forEach((id, i) => {
      const car = id < 0 ? undefined : cars.find(c => c.id === id), e = car && (car.engine ?? this.own), L = e ? this.loops.get(e, AC.sampleRate) : null; let p = this.playing[i];
      if (p && (p.id !== id || p.L !== L)) this.fade(p, t); if (p && t >= p.ends) { this.unhook(p); p = null; } // the old one is out before the new one comes in: never more than two
      if (!car || !e || !L || (p && p.ends < Infinity)) return; p ??= this.playing[i] = this.voice(AC, A.world, id, L);
      const h = hear(car, ear, p.at), rate = loopSpeed(e, car.rpm) * h.pitch, pull = clamp(car.load, LEAST_PULL, 1), set = (q: AudioParam, v: number, tc: number) => { if (p!.fresh) q.value = v; else q.setTargetAtTime(v, t, tc); };
      set(p.on.playbackRate, rate, this.lead); set(p.off.playbackRate, rate, this.lead); set(p.pull.gain, pull, .03); set(p.coast.gain, 1 - pull, .03); set(p.lp.frequency, h.dull, .05); if (p.pan) set(p.pan.pan, h.pan, .05);
      p.g.gain.setTargetAtTime(h.gain * L.level * loopLoud(e, car.rpm), t, .05); p.fresh = false;
    });
    this.loops.work();
  }
  /** The rivals sounding now, each as the ear has it. */
  voices(): { id: number; gain: number; pan: number }[] { return this.playing.flatMap(p => p && p.ends === Infinity ? [{ id: p.id, gain: p.at.gain, pan: p.at.pan }] : []); }
  private voice(AC: Ctx, out: GainNode, id: number, L: Loops): Playing {
    const loop = (d: Float32Array) => { const b = AC.createBuffer(1, d.length, L.sampleRate), s = AC.createBufferSource(); b.getChannelData(0).set(d); s.buffer = b; s.loop = true; return s; }, gain = () => { const g = AC.createGain(); g.gain.value = 0; return g; };
    const on = loop(L.on), off = loop(L.off), pull = gain(), coast = gain(), lp = AC.createBiquadFilter(), g = gain(), pan = AC.createStereoPanner ? AC.createStereoPanner() : null; lp.type = 'lowpass';
    on.connect(pull).connect(lp); off.connect(coast).connect(lp); if (pan) lp.connect(g).connect(pan).connect(out); else lp.connect(g).connect(out);
    const p: Playing = { id, L, on, off, pull, coast, lp, g, pan, at: { id, gain: 0, pan: 0, pitch: 1, dull: 0 }, fresh: true, ends: Infinity }, t = AC.currentTime, from = id * .382 % 1 * L.on.length / L.sampleRate; // two of the same engine do not start on the same sample
    on.onended = () => this.unhook(p); on.start(t, from); off.start(t, from); return p;
  }
  private fade(p: Playing, t: number): void { if (p.ends < Infinity) return; p.ends = t + .12; const g = p.g.gain; g.cancelScheduledValues(t); g.setTargetAtTime(0, t, .02); g.setValueAtTime(0, p.ends); p.on.stop(p.ends); p.off.stop(p.ends); }
  private unhook(p: Playing): void { for (const n of [p.on, p.off, p.pull, p.coast, p.lp, p.g, p.pan]) n?.disconnect(); const i = this.playing.indexOf(p); if (i >= 0) this.playing[i] = null; }

  /** What sounds for as long as one drives: the engine, the turbo, the tyres, the nitrous, the wind, the ground, a scrape, the engine model. */
  private beds(A: Nodes): AudioParam[] { return [A.eg, A.whg, A.ftg, A.rtg, A.nsg, A.wdg, A.gdg, A.scg, ...(this.nodeGain ? [this.nodeGain] : [])].map(g => g.gain); }
  /** Fade every bed and every rival to silence: out of the car, paused, the Garage.
   *  A short fade, then exactly 0 from 0.4 s on. Once quiet, later calls schedule nothing. */
  silence(): void {
    const AC = this.AC, A = this.A; if (!AC || !A || this.quiet) return; const t = AC.currentTime;
    for (const g of this.beds(A)) { g.cancelScheduledValues(t); g.setTargetAtTime(0, t, .05); g.setValueAtTime(0, t + .4); }
    for (const p of this.playing) if (p) this.fade(p, t); this.slots.fill(-1);
    this.quiet = true;
  }

  /** the output's clock (s); 0 before the sound is on */
  now(): number { return this.AC?.currentTime ?? 0; }
  /** The beds' current gains (engine, turbo, tyres: the louder end, nitrous, wind, ground, scrape); [] before the context exists. */
  levels(): number[] { const A = this.A, v = (g: GainNode) => g.gain.value; return A ? [v(A.eg), v(A.whg), Math.max(v(A.ftg), v(A.rtg)), v(A.nsg), v(A.wdg), v(A.gdg), v(A.scg)] : []; }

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
    const AC = this.AC; this.unfollow?.(); this.unfollow = null;
    this.drop();
    if (AC && shared?.AC === AC) { shared.users.delete(this); if (!shared.users.size) { shared = null; void AC.close().catch(() => {}); } }
  }

  /** Take this instance's sounds off its output and let go of it. */
  private drop(): void {
    if (this.AC) {
      for (const src of this.sources) { try { src.stop(); } catch { /* never started */ } }
      for (const p of this.playing) if (p) { p.on.stop(); p.off.stop(); this.unhook(p); } for (const n of this.after) n.disconnect();
      try { this.node?.disconnect(); } catch { /* not connected */ }
      if (this.node) this.node.port.onmessage = null;
      try { this.A?.master.disconnect(); } catch { /* not connected */ }
    }
    this.slots.fill(-1); this.after = []; this.routed = -1; this.sources = []; this.AC = null; this.A = null; this.node = null; this.nodeGain = null; this.probe = null; this.quiet = true; this.forget();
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
    const master = AC.createGain(), vol = this.vol, bus = (v: number) => { const g = AC.createGain(); g.gain.value = v * v; g.connect(master); return g; }; master.gain.value = this.loud(); this.route(AC, master);
    const eng = bus(vol.volEngine), world = bus(vol.volWorld), fx = bus(vol.volFx), ui = bus(vol.volUi);
    const nb = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate), d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const noiseSrc = () => { const s = AC.createBufferSource(); s.buffer = nb; s.loop = true; s.start(); return s; };
    const e1 = AC.createOscillator(); e1.type = 'sawtooth'; const e2 = AC.createOscillator(); e2.type = 'square'; const e3 = AC.createOscillator(); e3.type = 'sawtooth';
    const ef = AC.createBiquadFilter(); ef.type = 'lowpass'; ef.Q.value = MOTOR_Q; const eg = AC.createGain(); eg.gain.value = 0;
    const m2 = AC.createGain(); m2.gain.value = MOTOR_PARTS[1]; const m3 = AC.createGain(); m3.gain.value = MOTOR_PARTS[2];
    e1.connect(ef); e2.connect(m2).connect(ef); e3.connect(m3).connect(ef); ef.connect(eg).connect(eng); e1.start(); e2.start(); e3.start();
    const wh = AC.createOscillator(); wh.type = 'sine'; const whg = AC.createGain(); whg.gain.value = 0; wh.connect(whg).connect(eng); wh.start();
    const ty = noiseSrc(), tyre = (hz: number, q: number) => { const f = AC.createBiquadFilter(), g = AC.createGain(); f.type = 'bandpass'; f.frequency.value = hz; f.Q.value = q; g.gain.value = 0; ty.connect(f).connect(g).connect(world); return [f, g] as const; }, [ftf, ftg] = tyre(700, 2.2), [rtf, rtg] = tyre(1500, 3);
    const ns = noiseSrc(); const nf = AC.createBiquadFilter(); nf.type = 'highpass'; nf.frequency.value = 1800; const nsg = AC.createGain(); nsg.gain.value = 0; ns.connect(nf).connect(nsg).connect(eng);
    const wd = noiseSrc(); const wf = AC.createBiquadFilter(); wf.type = 'lowpass'; wf.frequency.value = 600; const wdg = AC.createGain(); wdg.gain.value = 0; wd.connect(wf).connect(wdg).connect(world);
    const gd = noiseSrc(); const gdf = AC.createBiquadFilter(); gdf.type = 'bandpass'; gdf.frequency.value = 420; gdf.Q.value = .5; const gdg = AC.createGain(); gdg.gain.value = 0; gd.connect(gdf).connect(gdg).connect(world);
    const sc = noiseSrc(); const scf = AC.createBiquadFilter(); scf.type = 'bandpass'; scf.frequency.value = 2200; scf.Q.value = 1; const scg = AC.createGain(); scg.gain.value = 0; sc.connect(scf).connect(scg).connect(world);
    this.AC = AC; this.A = { master, eng, world, fx, ui, noise: nb, e1, e2, e3, ef, eg, wh, whg, ftf, ftg, rtf, rtg, nsg, wdg, gdf, gdg, scg };
    this.setOscillatorTypes(this.A);
    this.sources = [e1, e2, e3, wh, ty, ns, wd, gd, sc];
    this.startModel(AC, eng);
    return AC;
  }

  private blip(f: number, dur: number, type: OscillatorType = 'square', g = .08, when = 0, f2?: number): void {
    const AC = this.AC, A = this.A; if (!AC || !A || this.muted) return;
    const o = AC.createOscillator(), v = AC.createGain(), t0 = AC.currentTime + when; o.type = type;
    o.frequency.setValueAtTime(f, t0); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
    v.gain.setValueAtTime(g, t0); v.gain.exponentialRampToValueAtTime(.0001, t0 + dur);
    o.connect(v).connect(A.ui); o.start(t0); o.stop(t0 + dur + .05);
  }

  private burst(dur: number, freq: number, g: number, type: BiquadFilterType = 'highpass', when = 0): void {
    const AC = this.AC, A = this.A; if (!AC || !A || this.muted) return;
    const s = AC.createBufferSource(); s.buffer = A.noise; const f = AC.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const v = AC.createGain(), t0 = AC.currentTime + when; v.gain.setValueAtTime(g, t0); v.gain.exponentialRampToValueAtTime(.0001, t0 + dur);
    s.connect(f).connect(v).connect(A.fx); s.start(t0); s.stop(t0 + dur + .05);
  }
}
