/* Two things to do on a first drive (pure, metres). The warm-up, on the empty side of the apron: away at full gas and up a
   gear, stop in a box, off again, left and right between cones, back to the ring. Then a first lap: out of the gate, once
   round the loop and in again. Neither costs or pays anything, and the server hears nothing of them. Nothing in them can be
   failed or get stuck: a missed gate is counted and passed over (nobody has to turn back for it, but whoever does has it), a car past the box backs up into it or goes on without, and
   whoever is back at the ring has done it, whatever they left out, or, if they never got as far as the brakes, may begin again. */
import { HUB, type Pt } from './district';
import { GATE, NEAR_M, segDist } from './nav';
import { nearestRoadPoint, roadRoute, routePoint } from './routes';

/** START: the ring, and how the car stands in it. LINE metres on, the brakes; the BOX to stop in; the gates, WIDE metres between their
 *  cones, driven toward -z. The west side, clear of the traffic's aisles, the rental bay and the portals' rings. The first
 *  pass's line has a point every STEP_S, and a pass's result stays up for TOLD_S. */
export const WARM = { START: { x: -95, z: 12, h: 0 }, LINE: 50, BOX: { x: -95, z: 96, w: 8, l: 16 }, GATES: [[-122, 98], [-118.5, 84], [-125.5, 70], [-118.5, 56], [-125.5, 42], [-122, 28]] as readonly Pt[], WIDE: 7, HOME: 9, STEP_S: .2, TOLD_S: 5 };
const { START, BOX, GATES, WIDE } = WARM;
/** where the cones stand: along the straight, at the box's corners, at the gates; and how close (m) a car's hull circle comes to one it knocks over */
export const CONES: readonly Pt[] = [
  ...[10, 30, 50].flatMap((d): Pt[] => [[START.x - 4, START.z + d], [START.x + 4, START.z + d]]),
  ...[-1, 1].flatMap(i => [-1, 0, 1].map((k): Pt => [BOX.x + i * BOX.w / 2, BOX.z + k * BOX.l / 2])), ...GATES.flatMap(([x, z]): Pt[] => [[x - WIDE / 2, z], [x + WIDE / 2, z]]),
];
const CONE_M = 1.15;

export type WarmStage = 'launch' | 'brake' | 'slalom' | 'home' | 'done';
/** what just happened: at the braking line, past the box, stopped in it, through (or past) the last gate, home (again: before any of it was done, so it is over without a result); or a cone went down */
export type WarmNote = 'brake' | 'over' | 'slalom' | 'home' | 'done' | 'again' | 'cone';
export type Run = { t: number; cones: number; missed: number; line: Pt[] };
export type Warmup = { stage: WarmStage; t: number; /** the next pair; those before it that were not driven through, and those that were */ gate: number; missed: number; through: Set<number>; down: Set<number>; over: boolean; line: Pt[]; z: number;
  /** the car has been out of the ring */
  out: boolean };
type Car = { x: number; z: number; h: number; u: number };

export const startWarmup = (): Warmup => ({ stage: 'launch', t: 0, gate: 0, missed: 0, through: new Set(), down: new Set(), over: false, line: [[START.x, START.z]], z: START.z, out: false });
/** halfway from the box to the pairs: whoever is further east may still be on the way round to them */
const SIDE = -107;
/** The pair whose line the car's middle has just gone over on its way back to the ring, however wide of it on that side; -1: none. Not a car that rolls back with its nose the other way. */
const passed = (V: Car, was: number): number => { if (Math.cos(V.h) < 0 && V.x < SIDE) for (let k = GATES.length - 1; k >= 0; k--) if (was > GATES[k][1] && V.z <= GATES[k][1]) return k; return -1; };
/** One step. The clock runs from the first metre. */
export function stepWarmup(w: Warmup, V: Car, dt: number): WarmNote | null {
  if (w.stage === 'done') return null; const was = w.z; w.z = V.z; let note: WarmNote | null = null;
  if (w.t > 0 || Math.hypot(V.x - START.x, V.z - START.z) > .3) w.t += dt;
  if (w.t > w.line.length * WARM.STEP_S) w.line.push([V.x, V.z]);
  const n = w.down.size; CONES.forEach((c, i) => { if (!w.down.has(i) && segDist(c[0], c[1], V.x - Math.sin(V.h) * 1.25, V.z - Math.cos(V.h) * 1.25, V.x + Math.sin(V.h) * 1.25, V.z + Math.cos(V.h) * 1.25) < CONE_M) w.down.add(i); }); if (w.down.size > n) note = 'cone';
  const lat = Math.abs(V.x - BOX.x), on = V.z - BOX.z, home = Math.hypot(V.x - START.x, V.z - START.z), k = w.stage === 'launch' ? -1 : passed(V, was), wide = k >= 0 && Math.abs(V.x - GATES[k][0]) > WIDE / 2; w.out ||= home > NEAR_M; if (k >= 0 && !wide) w.through.add(k);
  if (home < WARM.HOME && (w.out || w.stage !== 'launch')) { note = w.stage === 'launch' ? 'again' : 'done'; w.gate = GATES.length; w.stage = 'done'; } // whatever is left was left out
  else if (w.stage === 'launch') { if (V.z - START.z >= WARM.LINE) { w.stage = 'brake'; note = 'brake'; } }
  else if (k >= w.gate && (w.stage === 'slalom' || !wide)) { // whoever drives through a pair without having stopped in the box has gone on without that
    w.gate = k + 1; if (w.gate === GATES.length) { w.stage = 'home'; note = 'home'; } else if (w.stage === 'brake') { w.stage = 'slalom'; note = 'slalom'; }
  } else if (w.stage === 'brake') {
    if (Math.abs(V.u) < .5 && lat < BOX.w / 2 && Math.abs(on) < BOX.l / 2) { w.stage = 'slalom'; note = 'slalom'; }
    else if (!w.over && (on > BOX.l / 2 + .5 || lat > BOX.w)) { w.over = true; note = 'over'; } else if (on < BOX.l / 2 && lat < BOX.w) w.over = false;
  }
  if (k >= 0 || w.stage === 'done') w.missed = GATES.filter((_, i) => i < w.gate && !w.through.has(i)).length;
  return note;
}
/** round from the box to the first gate; and from the last one home */
const ROUND: readonly Pt[] = [[-95, 106], [-101, 115], [-110, 118], [-118, 113], [-122, 105]], BACK: readonly Pt[] = [[-118, 16], [-108, 10]];
/** The way from a car that has stopped in the box, or strayed since: round to the first gate, straight through those that are left, and home. From the box none of them is in sight. */
export function wayOn(w: Pick<Warmup, 'gate'>, V: { x: number; z: number }): Pt[] {
  const near = ROUND.reduce((b, p, i) => Math.hypot(p[0] - V.x, p[1] - V.z) < Math.hypot(ROUND[b][0] - V.x, ROUND[b][1] - V.z) ? i : b, 0);
  return [[V.x, V.z], ...(w.gate ? [] : ROUND.slice(near)), ...GATES.slice(w.gate).flatMap(([x, z]): Pt[] => [[x, z + 3], [x, z - 3]]), ...BACK, [START.x, START.z]];
}
export const resultOf = (w: Warmup): Run => ({ t: w.t, cones: w.down.size, missed: w.missed, line: w.line });
/** The driver has gone off to do something else. */
export const leftWarmup = (V: { x: number; z: number }): boolean => V.x > -65 || V.z < -14;

const LOOP = HUB.roads.find(r => r.id === HUB.wander)!;
/** The first lap, point to point, a quarter of the loop at a time (so the way there is the way on), and back to the ring. */
export const LAP: readonly Pt[] = (() => { const r = roadRoute(LOOP), s0 = nearestRoadPoint(GATE.x, GATE.z + 30, [LOOP]).s; return [...[.25, .5, .75, .99].map((k): Pt => { const p = routePoint(r, s0 + k * r.len); return [p.x, p.z]; }), [START.x, START.z] as Pt]; })();
