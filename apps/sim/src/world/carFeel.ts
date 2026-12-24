import { tyreLevels, type TyreLevels } from '../sound/mix';
import { clamp, type Vehicle } from './physics';
import { SURFACES, looseShare, type Rgb } from './surface';

/* Pure visual-feel state derived from the vehicle: body roll, pitch, hydraulic lift, the shake of
   rough ground, wheel overspin, tyre smoke, dust and marks. No THREE or DOM imports. */

/** `shake` (m) and `sway` (rad) are what the ground adds to the lift and the roll this moment; `phase` is where in its swing the shake is. */
export type Feel = { roll: number; pitch: number; lift: number; phase: number; shake: number; sway: number };

export const freshFeel = (): Feel => ({ roll: 0, pitch: 0, lift: 0, phase: 0, shake: 0, sway: 0 });
/** Kerb blocks are this long (m), and that is how often a car is shaken; never quicker than this (Hz), which a screen of 60 pictures a second can still show. */
const BLOCK = 1.5, FASTEST = 8;

/** `comfort`: how much of the shake is wanted, 0..1. */
export function feelStep(V: Vehicle, dt: number, F: Feel, comfort = 1): Feel {
  if (!(dt > 0) || ![V.u, V.w, V.ax, V.hyd.f, V.hyd.r, V.hyd.l].every(Number.isFinite)) return F;
  const roll = clamp(V.u * V.w * .012 + V.hyd.l * .6, -.08, .08);
  const pitch = clamp(-V.ax * .01 + (V.hyd.f - V.hyd.r) * .45, -.06, .06);
  const lift = (V.hyd.f + V.hyd.r) / 2;
  const k = Math.min(1, dt * 6);
  F.roll += (roll - F.roll) * k;
  F.pitch += (pitch - F.pitch) * k;
  F.lift += (lift - F.lift) * k;
  // the bumps under the four wheels, and over to the side that has more of them
  const [fl, fr, rl, rr] = V.on.map(id => SURFACES[id].bump), left = fl + rl, right = fr + rr, all = left + right, spd = Math.abs(V.u);
  F.phase = (F.phase + 2 * Math.PI * Math.min(FASTEST, spd / BLOCK) * dt) % (2 * Math.PI);
  F.shake = all / 4 * Math.min(1, spd / 6) * Math.sin(F.phase) * comfort; F.sway = all > 0 ? F.shake / 3 * (left - right) / all : 0;
  return F;
}

export function wheelRollRate(V: Vehicle, front: boolean): number {
  return V.u * (1 + 1.5 * (front ? V.spinF : V.spinR));
}

export function smokeLevel(V: Vehicle): number {
  const burnout = V.spinR;
  const frontSpin = V.spinF;
  const handbrake = V.hand && Math.abs(V.u) > 3 ? 1 : 0;
  const slide = Math.abs(V.beta) > .17 && Math.abs(V.u) > 8 ? Math.min(1, (Math.abs(V.beta) - .17) / .25) : 0;
  return Math.max(burnout, frontSpin, handbrake, slide);
}

export function skidLevel(V: Vehicle): number {
  const handbrake = V.hand && Math.abs(V.u) > 3 ? 1 : 0;
  const spin = Math.max(V.spinF, V.spinR) > .5 ? 1 : 0;
  const slip = Math.abs(V.beta) > .2 && Math.abs(V.u) > 6 ? 1 : 0;
  return Math.max(handbrake, spin, slip);
}

/** What comes off the tyres: smoke where they slide on hard ground, dust where they roll over loose. `dust`: how much of it is earth. */
export function puff(V: Vehicle): { level: number; dust: number } {
  const loose = looseShare(V.on);
  return { level: Math.max(smokeLevel(V) * (1 - loose), loose * Math.min(1, Math.abs(V.u) / 15)), dust: loose };
}

/** #0b0c0e */
export const RUBBER: Rgb = [.043, .047, .055];
/** The mark one wheel (FL, FR, RL, RR) leaves this moment, or null: rubber behind a slide on hard ground, a track in the earth behind any wheel that rolls over loose. */
export function wheelMark(V: Vehicle, wheel: number): { tint: Rgb; alpha: number } | null {
  const earth = SURFACES[V.on[wheel]].mark;
  if (earth) return Math.abs(V.u) > 2 ? { tint: earth, alpha: .35 } : null;
  return wheel > 1 && skidLevel(V) > 0 ? { tint: RUBBER, alpha: .55 } : null;
}

/** A slide told in words (the sound captions): once it has lasted `SAY` seconds. One that catches for less than `CATCH` is
 *  still the same slide; and it is not told again before the tires have held for `QUIET`, or it would flash all through a drift. */
export class SlideWords {
  private static readonly SAY = .4; private static readonly CATCH = .5; private static readonly QUIET = 4;
  private slid = 0; private grip = 0; private told = false;
  /** A frame of `dt` seconds; true: say it now. `free`: nothing else is in the caption's place (captionFree, driveUi.ts): the slide waits its turn, while it lasts. */
  step(sliding: boolean, dt: number, free: boolean): boolean {
    if (sliding) { this.slid += dt; this.grip = 0; } else if ((this.grip += dt) >= SlideWords.CATCH) { this.slid = 0; if (this.grip >= SlideWords.QUIET) this.told = false; }
    return sliding && free && dt > 0 && !this.told && this.slid >= SlideWords.SAY && (this.told = true);
  }
}
/** The four things tires are heard to do (sound/mix.ts), the most pressing first: wheels locked by the brakes, a rear that steps out, a front that runs wide, wheels that spin. */
const SLIDES = [['lock', 'msg.slide.lock'], ['slide', 'msg.slide.rear'], ['scrub', 'msg.slide.front'], ['spin', 'msg.slide.spin']] as const;
/** From here on, of 0 to 1, one of them is plainly heard. */
const PLAIN = .3;
/** What the tires say, in words, for whoever cannot hear it. Each of the four is a slide of its own, told one at a time. They are silent on the spot, and on grass, gravel and earth. */
export class TireWords {
  private readonly of = SLIDES.map(() => new SlideWords()); private readonly T: TyreLevels = { scrub: 0, slide: 0, spin: 0, lock: 0 };
  /** A frame of `dt` seconds: the words to say now (a key), or null. */
  step(V: Vehicle, dt: number, free: boolean): string | null {
    const T = tyreLevels(V, this.T), hard = looseShare(V.on) <= .5; let say: string | null = null;
    SLIDES.forEach(([k, key], i) => { if (this.of[i].step(hard && T[k] > PLAIN, dt, free && !say)) say = key; }); return say;
  }
}
