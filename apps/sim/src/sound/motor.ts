/* What an electric car's motor is heard as: three notes through a low pass. The player's own is played by the audio graph's
   oscillators (world/audio.ts); a rival's is made once, as a loop (rivalLoop.ts). */
import type { Vehicle } from '../world/physics';

/** The three oscillators' shares (the first at the motor's note, the second an octave up, the third at `third` times it), and the low pass's resonance (dB). */
export const MOTOR_PARTS = [1, .5, .35] as const, MOTOR_Q = 4;
/** What an electric car's motor is heard as: its pitch from its own revs, whatever the road does (a wheel that spins hurries it), and its
 *  loudness from its work. Pulling is the loudest, giving power back to the battery is heard too, with an edge of its own, and coasting is
 *  the quietest. `third`: the third oscillator's step above the first. */
export function motorSound(V: Pick<Vehicle, 'mot' | 'rpm' | 'spinF' | 'spinR'>): { f: number; third: number; cutoff: number; gain: number } {
  const pull = Math.max(0, V.mot), regen = Math.max(0, -V.mot), f = 52 + .035 * V.rpm * (1 + .35 * Math.max(V.spinF, V.spinR));
  return { f, third: 3 + .5 * regen, cutoff: f * (2 + Math.abs(V.mot)), gain: Math.min(1, V.rpm / 1500) * (.018 + .055 * pull + .035 * regen) };
}
