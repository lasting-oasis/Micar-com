/* A rival's engine for almost nothing: a short loop of the engine model at a steady speed, made once, then played faster or
   slower. Two loops, pulling and coasting, are enough for a car heard from outside for a few seconds as it goes by. An electric
   car's are made of the three notes its motor is heard as. */
import { EngineSound } from './engineSound';
import type { SoundFacts } from './facts';
import { CAMERA_MIX } from './mix';
import { MOTOR_PARTS, MOTOR_Q, motorSound } from './motor';

export const LOOP_RPM = 4500, MOTOR_RPM = 8000;
/** What the audio graph turns the player's own engine model to. */
export const MODEL_GAIN = .9;
export type RivalEngine = SoundFacts | 'electric';
/** `on` pulling and `off` coasting, in step with each other; `level` brings them to what the player hears of the same engine in their own car at the same work. */
export type Loops = { on: Float32Array; off: Float32Array; sampleRate: number; level: number };
/** Work done a little at a time: whoever runs it can stop after any step, of STEP samples at most. */
export type Steps<T> = Generator<void, T>;
const STEP = 32;

/** The blocks grow from none: the browser compiles the model as it first runs, and so meets one part of it at a time. */
function* run(m: EngineSound, n: number): Steps<Float32Array> { const L = new Float32Array(n), R = new Float32Array(n); for (let i = 0, k = 0; i < n; i += k, k = Math.min(STEP, 2 * k || 1)) { m.render(L.subarray(i, i + k), R.subarray(i, i + k)); yield; } return L; }
/** `cycles` whole engine cycles at LOOP_RPM, one channel, its end faded into its beginning so that it loops without a click. */
function* engineLoop(m: EngineSound, sampleRate: number, pulling: boolean, cycles: number): Steps<Float32Array> {
  const n = Math.round(cycles * 120 / LOOP_RPM * sampleRate), x = Math.round(.012 * sampleRate);
  Object.assign(m, { rpm: LOOP_RPM, throttle: pulling ? 1 : 0, load: pulling ? 1 : -.2, boost: 0, intakeGain: .25, bayGain: .1 });
  yield* run(m, Math.round(.25 * sampleRate)); const L = yield* run(m, n + x), out = L.slice(0, n);
  for (let i = 0; i < x; i++) { const t = i / x; out[i] = L[n + i] * Math.sqrt(1 - t) + L[i] * Math.sqrt(t); }
  return out;
}
/** It turns from the start: from a stand its first pulse is 80 ms long, and writing that takes 4 to 5 ms of one frame here, before the browser has compiled the code. */
const seat = (facts: SoundFacts, sampleRate: number) => new EngineSound(facts, sampleRate, { seed: 11, spread: 0, rpm: LOOP_RPM });
/** One loop, in one go. */
export function rivalLoop(facts: SoundFacts, sampleRate: number, pulling: boolean, cycles = 10): Float32Array { const g = engineLoop(seat(facts, sampleRate), sampleRate, pulling, cycles); for (;;) { const r = g.next(); if (r.done) return r.value; } }

/** A motor's loop: whole turns of all three notes, so its end meets its beginning by itself (88: also of a third one that stands 3.25 above the first). */
function* motorLoop(sampleRate: number, mot: number, turns = 88): Steps<Float32Array> {
  const s = motorSound({ mot, rpm: MOTOR_RPM, spinF: 0, spinR: 0 }), n = Math.round(turns * sampleRate / s.f), out = new Float32Array(n), [one, two, three] = MOTOR_PARTS;
  // the browser's own low pass (Web Audio's, its resonance in dB)
  const w = 2 * Math.PI * s.cutoff / sampleRate, al = Math.sin(w) / (2 * 10 ** (MOTOR_Q / 20)), a0 = 1 + al, b = (1 - Math.cos(w)) / 2 / a0, a1 = -2 * Math.cos(w) / a0, a2 = (1 - al) / a0; let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = -(n >> 2); i < n; i++) { // a quarter turn of the loop ahead, for the filter to settle
    const p = 2 * Math.PI * turns * i / n, x = one * Math.sin(p) + two * Math.sin(2 * p) + three * 2 / Math.PI * Math.asin(Math.sin(s.third * p)), y = b * (x + 2 * x1 + x2) - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y; if (i >= 0) out[i] = y * s.gain; if (i % STEP === 0) yield;
  }
  return out;
}

const rms = (a: Float32Array): number => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * a[i]; return Math.sqrt(s / a.length); };
/** A turbo at work makes the engine model this much louder (2.7 to 3.6 dB over 38 engines); the loops are made without. */
const BOOSTED = 1.46;
/** Both loops of an engine and their level. How far a loop is from the model depends on the engine (-1 to 10 dB), so it is measured: the pulling one's
 *  run goes on as the chase camera hears it, three cycles for the model's own filter to take the new mix and three to listen to. */
export function* loopsOf(engine: RivalEngine, sampleRate: number): Steps<Loops> {
  if (engine === 'electric') return { on: yield* motorLoop(sampleRate, 1), off: yield* motorLoop(sampleRate, -.5), sampleRate, level: 1 }; // slowing, a motor gives power back
  const m = seat(engine, sampleRate); yield; const on = yield* engineLoop(m, sampleRate, true, 10), c = CAMERA_MIX[0], n = Math.round(3 * 120 / LOOP_RPM * sampleRate);
  m.intakeGain = c.intake; m.bayGain = c.bay; yield* run(m, n); const own = rms(yield* run(m, n)); yield; const idle = seat(engine, sampleRate); yield;
  return { on, off: yield* engineLoop(idle, sampleRate, false, 10), sampleRate, level: MODEL_GAIN * own / rms(on) * (engine.engine.induction === 'turbo' ? BOOSTED : 1) };
}

/** The least of the pulling loop a rival is played with. In the coasting one the fuel is cut: 22 to 36 dB under the other, for most engines under the wind of one's
 *  own speed, and of the rivals that are near two in five are off their throttle. With this much of its pull left a rival falls by about 13 dB, and even a V8 as
 *  quiet as a 5.0 coupe's, 2.5 m away, stays above the wind at 30 m/s. */
export const LEAST_PULL = .2;
const motorAt = (rpm: number) => motorSound({ mot: 1, rpm, spinF: 0, spinR: 0 }), MADE = motorAt(MOTOR_RPM);
/** How fast the loops are played for an engine at these revs (1: as they were made): a motor's by its note, which starts above nothing. */
export const loopSpeed = (engine: RivalEngine, rpm: number): number => engine === 'electric' ? motorAt(rpm).f / MADE.f : rpm / LOOP_RPM;
/** How loud: a motor falls silent as it comes to a stand, an engine idles. */
export const loopLoud = (engine: RivalEngine, rpm: number): number => engine === 'electric' ? motorAt(rpm).gain / MADE.gain : 1;
