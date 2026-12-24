/* A rival's engine for almost nothing: a short loop of the engine model at a steady speed, made once, then played faster or
   slower. Two loops, pulling and coasting, are enough for a car heard from outside for a few seconds as it goes by. */
import { EngineSound } from './engineSound';
import type { SoundFacts } from './facts';

export const LOOP_RPM = 4500;
/** `cycles` whole engine cycles at LOOP_RPM, one channel, its end faded into its beginning so that it loops without a click. */
export function rivalLoop(facts: SoundFacts, sampleRate: number, pulling: boolean, cycles = 10): Float32Array {
  const m = new EngineSound(facts, sampleRate, { seed: 11, spread: 0 }), n = Math.round(cycles * 120 / LOOP_RPM * sampleRate), x = Math.round(.012 * sampleRate);
  Object.assign(m, { rpm: LOOP_RPM, throttle: pulling ? 1 : 0, load: pulling ? 1 : -.2, boost: 0, intakeGain: .25, bayGain: .1 });
  const warm = new Float32Array(Math.round(.25 * sampleRate)); m.render(warm, new Float32Array(warm.length));
  const L = new Float32Array(n + x), R = new Float32Array(n + x); m.render(L, R); const out = L.slice(0, n);
  for (let i = 0; i < x; i++) { const t = i / x; out[i] = L[n + i] * Math.sqrt(1 - t) + L[i] * Math.sqrt(t); }
  return out;
}
