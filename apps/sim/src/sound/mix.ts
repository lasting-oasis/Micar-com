/* What the ear is given, as plain numbers: how loud each part of the car is from each camera, what the tyres are saying, and
   which rivals are near enough to hear. The audio graph (world/audio.ts) plays what these say. No browser calls. */
import { clamp, type Vehicle } from '../world/physics';

/** Gains by camera: the three sources of the engine model, then the wind and the road. The chase camera is the mix the game had. */
export type CameraMix = { exhaust: number; intake: number; bay: number; wind: number; road: number };
export const CAMERA_MIX: readonly CameraMix[] = [
  { exhaust: 1, intake: .5, bay: .3, wind: 1, road: 1 },        // 0 chase
  { exhaust: .8, intake: .25, bay: .12, wind: .7, road: .8 },   // 1 far chase
  { exhaust: .5, intake: 1, bay: .7, wind: 1.3, road: 1.1 },    // 2 hood: over the engine, the pipe behind
];

/** Slip angle (rad) at which a tyre of this stiffness grips most: past it the tyre is letting go (tireCurve's peak is at B·angle = 2.9). */
export const peakSlip = (B: number): number => 2.9 / B;
/** How much of each tyre noise there is, 0..1. */
export type TyreLevels = { scrub: number; slide: number; spin: number; lock: number };
/** `scrub`: the front lets go (the car runs wide); `slide`: the rear steps out; `spin`: more power than the tyres can put down; `lock`: more brake than they can. */
export function tyreLevels(V: Vehicle, out: TyreLevels): TyreLevels {
  const P = V.P, sp = Math.abs(V.u), ux = Math.max(sp, 1.2), slow = Math.min(1, sp / 9), dz = -V.ax * P.h / P.L * 2 / 9.81;
  // against the way the tyre is rolling, as physics.ts has it: backwards, the steering counts the other way round
  const af = Math.abs((V.u < 0 ? -V.delta : V.delta) - Math.atan2(V.v + P.a * V.w, ux)) / peakSlip(P.B), ar = Math.abs(Math.atan2(V.v - P.b * V.w, ux)) / peakSlip(P.B * 1.05);
  out.scrub = clamp((af - .58) / .5, 0, 1) * slow * clamp(1 + dz, .5, 1.5); out.slide = Math.max(clamp((ar - .6) / .7, 0, 1), V.hand ? .7 : 0) * slow * clamp(1 - dz, .5, 1.5);
  const over = Math.max(V.spinF, V.spinR); out.spin = V.brk > .05 || V.hand || V.thr < .05 ? 0 : over * Math.min(1, sp / 3 + .2); out.lock = V.brk > .05 ? over * Math.min(1, sp / 6) : 0;
  out.scrub = Math.min(1, out.scrub); out.slide = Math.min(1, out.slide); return out;
}

/** A rival as the ear finds it: `gain` 0..1, `pan` -1 (left) to 1, `pitch`: how much its approach raises its note, `dull`: Hz above which distance has taken the sound. */
export type Voice = { id: number; gain: number; pan: number; pitch: number; dull: number };
export type Source = { id: number; x: number; z: number; vx: number; vz: number };
export type Ear = { x: number; z: number; /** where it faces */ h: number; vx: number; vz: number };
const FAR = 90, KEEP = 1.35;
/** How much a car matters to the ear: near, and coming nearer. */
export function weight(s: Source, e: Ear): number {
  const dx = s.x - e.x, dz = s.z - e.z, d = Math.hypot(dx, dz) || 1e-3; if (d > FAR) return 0;
  const closing = -((s.vx - e.vx) * dx + (s.vz - e.vz) * dz) / d; return (1 + clamp(closing / 25, -.3, .6)) / (d + 5);
}
/** The rivals to voice, one a slot: a slot keeps its car until another matters a third more, so two cars level with each other do not swap back and forth. */
export function pickVoices(cars: readonly Source[], e: Ear, slots: number[]): void {
  const w = new Map(cars.map(c => [c.id, weight(c, e)]));
  for (let i = 0; i < slots.length; i++) if (!((w.get(slots[i]) ?? 0) > 0)) slots[i] = -1;
  for (const [id, x] of [...w].sort((a, b) => b[1] - a[1] || a[0] - b[0])) { if (!(x > 0) || slots.includes(id)) continue;
    let j = slots.indexOf(-1); if (j < 0) { j = 0; for (let i = 1; i < slots.length; i++) if (w.get(slots[i])! < w.get(slots[j])!) j = i; if (x < w.get(slots[j])! * KEEP) return; } slots[j] = id; }
}
export function hear(s: Source, e: Ear, out: Voice): Voice {
  const dx = s.x - e.x, dz = s.z - e.z, d = Math.hypot(dx, dz) || 1e-3, right = -dx * Math.cos(e.h) + dz * Math.sin(e.h), away = ((s.vx - e.vx) * dx + (s.vz - e.vz) * dz) / d;
  out.id = s.id; out.gain = clamp(1 - d / FAR, 0, 1) * 6 / (d + 6); out.pan = clamp(right / Math.max(4, d) , -1, 1) * .85; out.pitch = 343 / (343 + clamp(away, -120, 120)); out.dull = 1200 + 14000 * Math.exp(-d / 28); return out;
}
