/* What a recording (trace.ts) is for: the same controls through this build's physics, the same race again from its seed, and a finished
   drive through the sound and the camera, each on its own. No DOM; the camera is THREE's, and needs no screen. */
import * as THREE from 'three';
import { EngineSound } from '../../sound/engineSound';
import type { SoundFacts } from '../../sound/facts';
import { engineDrive } from '../audio';
import { ChaseCamera } from '../cameras';
import { EVENTS, STOCK_CFG } from '../data';
import { CoreDriver } from '../core/driver';
import { STEP } from '../driver';
import { carParams, copyState, makeVehicle, stepVehicle, type Params, type Vehicle } from '../physics';
import { collideWalls, setWallZone } from '../strip/ai';
import { trackLoaded, trackOfEvent } from '../strip/district';
import { zoneGround, zoneWalls, type Zone } from '../strip/zone';
import { axlesOf, standOn } from '../surface';
import { WORLD_PER_M } from '../units';
import { LabWorld } from './race';
import { cell, driftAt, dryAt, inputAt, type Block, type Column, type Trace } from './trace';

/** How far one drive is from another of the same controls. `exact`: the same to the last bit. `first`: the first step they differ on by more than rounding, and in what; `gap`, `speed`, `turn`: the most they were ever apart (m, m/s, radians), `gapAt` the step of it.
 *  Rounding: browsers and Node do not agree on the last digit of a sine or a tanh, so a drive recorded in one and driven again in the other is some 1e-15 off, and stays so; within one of them it is exact. */
export type Difference = { steps: number; exact: boolean; first: { tick: number; what: Column; was: number; now: number } | null; gap: number; gapAt: number; speed: number; turn: number };
const ROUNDING = 1e-6; // a micrometre, a millionth of a radian or of a turn of the engine
const STATE: Column[] = ['x', 'z', 'h', 'u', 'v', 'w', 'rpm', 'gear', 'shift', 'boost', 'bov', 'nos'];
const start = (): Difference => ({ steps: 0, exact: true, first: null, gap: 0, gapAt: 0, speed: 0, turn: 0 });
function compare(d: Difference, b: Block, i: number, V: Vehicle): void {
  const tick = cell(b, i, 'tick'); d.steps++;
  if (!d.first) for (const what of STATE) { const was = cell(b, i, what), now = V[what as keyof Vehicle] as number; if (was !== now) { d.exact = false; if (!(Math.abs(was - now) <= ROUNDING)) { d.first = { tick, what, was, now }; break; } } }
  const gap = Math.hypot(cell(b, i, 'x') - V.x, cell(b, i, 'z') - V.z), dh = cell(b, i, 'h') - V.h;
  if (gap > d.gap) { d.gap = gap; d.gapAt = tick; }
  d.speed = Math.max(d.speed, Math.abs(cell(b, i, 'u') - V.u)); d.turn = Math.max(d.turn, Math.abs(Math.atan2(Math.sin(dh), Math.cos(dh))));
}
/** The recorded car on the core, new; null for one on the old model. */
const coreOf = ({ header: h }: Trace): CoreDriver | null => h.core ? new CoreDriver(h.core, h.car, { cfg: { ...STOCK_CFG, perf: h.perf }, tune: h.tune }, { x: 0, z: 0, h: 0 }, { preset: h.aids }) : null;
/** That car as it was just before a block. */
const backAt = (D: CoreDriver, b: Block): void => { Object.assign(D.V, copyState(b.from)); D.keep(b.core); };
export const paramsOf = (t: Trace): Params => coreOf(t)?.V.P ?? carParams(t.header.car, t.header.perf, t.header.tune);
const carAt = (P: Params, b: Block): Vehicle => Object.assign(makeVehicle(P), copyState(b.from));

/** The recorded controls through this build's physics (`params`: with other parts), each block from the car as it was then, on the same ground and against the same walls.
 *  Nothing else is on the road: a drive that touched another car differs from there on. Time held on the grid is left out; a drag, whose race keeps the car
 *  in its lane, can only be run again whole (rerace). */
export function redrive(t: Trace, params?: Params): Difference {
  const D = params ? null : coreOf(t), P = params ?? D?.V.P ?? paramsOf(t), d = start(), axles = axlesOf(P), home = t.header.event ? trackOfEvent(t.header.event) : null;
  for (const b of t.blocks) {
    if (b.held) continue; const id = b.track ?? home, track = id ? trackLoaded(id) : null, zone: Zone = track ? { kind: 'track', track } : { kind: 'hub' }, G = zoneGround(zone), V = D ? D.V : carAt(P, b); if (D) backAt(D, b); setWallZone(zoneWalls(zone));
    for (let i = 0; i < b.n; i++) { standOn(V, G, axles); if (D) { D.s.draft = cell(b, i, 'draft'); D.subStep(inputAt(b, i), driftAt(b, i), false); } else stepVehicle(V, inputAt(b, i), STEP, driftAt(b, i)); collideWalls(V); compare(d, b, i, V); }
  }
  return d;
}

/** Why a recording cannot be made again from its seed; null when it can. */
export function whyNot(t: Trace): string | null {
  if (!t.header.event) return 'it is not of an event';
  if (t.header.seed == null) return 'it began in the middle of the race, or the Strip was not on a seed';
  if (t.header.people) return 'other people were in it';
  if (t.dropped) return 'its beginning was not kept';
  return null;
}
/** The whole race again from its seed: the same controls (R and a drag's change of lane too), the same rivals, the same rules. The world it ends in has the results. */
export function rerace(t: Trace): { world: LabWorld; difference: Difference } {
  const why = whyNot(t); if (why) throw new Error('this race cannot be run again: ' + why);
  const h = t.header, w = new LabWorld({ event: h.event!, seed: h.seed!, car: h.car, core: h.core, aids: h.aids, cfg: { ...STOCK_CFG, perf: h.perf }, tune: h.tune, drift: h.drift, stage: h.stage, grid: h.grid, round: h.round, falseStart: h.falseStart, close: h.close }), d = start();
  for (const b of t.blocks) {
    let k = 0; const did = (before: number) => { for (; k < b.events.length && b.events[k].tick < before; k++) { const e = b.events[k]; if (e.kind === 'putBack') w.S.runner.putBack(e.v); else if (e.kind === 'lane') w.S.runner.dragLane(e.v < 0 ? -1 : 1); } };
    for (let i = 0; i < b.n; i++) { did(cell(b, i, 'tick')); const I = inputAt(b, i, true); w.hands = () => I; w.drift = driftAt(b, i); w.tank = dryAt(b, i) ? 0 : 100; w.play(STEP); compare(d, b, i, w.D.V); }
    did(Infinity);
  }
  return { world: w, difference: d };
}

/** Whether a recording comes out `same` here. A race that can be run again decides it: its controls alone (`controls`; none for a drag) leave the other cars out, so a drive that touched one differs from there on in every build. `why` it cannot be run again, else null. */
export function replayed(t: Trace): { controls: Difference | null; race: ReturnType<typeof rerace> | null; why: string | null; same: boolean } {
  const why = whyNot(t), controls = EVENTS.find(e => e.id === t.header.event)?.type === 'drag' ? null : redrive(t), race = why ? null : rerace(t);
  return { controls, race, why, same: !(race ? race.difference : controls)?.first };
}

/** The car as it was after a recorded step, as far as the sound and the camera look at it. */
function state(V: Vehicle, b: Block, i: number): Vehicle {
  V.x = cell(b, i, 'x'); V.z = cell(b, i, 'z'); V.h = cell(b, i, 'h'); V.u = cell(b, i, 'u'); V.v = cell(b, i, 'v'); V.w = cell(b, i, 'w');
  const s = Math.sin(V.h), c = Math.cos(V.h); V.vx = V.u * s + V.v * c; V.vz = V.u * c - V.v * s; V.beta = Math.atan2(V.v, Math.max(Math.abs(V.u), 1.2));
  V.rpm = cell(b, i, 'rpm'); V.gear = cell(b, i, 'gear'); V.shift = cell(b, i, 'shift'); V.thr = cell(b, i, 'thr'); V.brk = cell(b, i, 'brk'); V.Fdrive = cell(b, i, 'force'); V.boost = cell(b, i, 'boost'); V.bov = cell(b, i, 'bov'); V.nos = cell(b, i, 'nos');
  return V;
}

/** A recorded drive as the engine sounds in it (`facts`: which engine), two channels; for listening to, and for measuring. The one-off sounds (a gear change, the blow-off) are the browser's and are not in it. */
export function soundOf(t: Trace, facts: SoundFacts, rate = 48000): [Float32Array, Float32Array] {
  const n = t.blocks.reduce((a, b) => a + b.n, 0), per = Math.round(rate * STEP), L = new Float32Array(n * per), R = new Float32Array(n * per), e = new EngineSound(facts, rate), P = paramsOf(t); let at = 0;
  for (const b of t.blocks) { const V = carAt(P, b); for (let i = 0; i < b.n; i++, at += per) { Object.assign(e, engineDrive(state(V, b, i))); e.render(L.subarray(at, at + per), R.subarray(at, at + per)); } }
  return [L, R];
}

/** Where the chase camera was over a recorded drive at `hz` pictures a second (at most one a step): its place (metres) and field of view for every picture. */
export function cameraOf(t: Trace, hz: number, mode: 0 | 1 | 2 = 0): { t: number; x: number; y: number; z: number; fov: number }[] {
  const cam = new THREE.PerspectiveCamera(62, 16 / 9), c = new ChaseCamera(cam), P = paramsOf(t), out: { t: number; x: number; y: number; z: number; fov: number }[] = []; let time = 0, shown = 0, next = 0; c.mode = mode;
  for (const b of t.blocks) {
    const V = carAt(P, b); let nos = V.nos; c.reset(V);
    for (let i = 0; i < b.n; i++) {
      state(V, b, i); time += STEP; const on = V.nos < nos; nos = V.nos; if (time < next - 1e-9) continue; next += 1 / hz;
      c.update(V, time - shown, on); shown = time; out.push({ t: time, x: cam.position.x / WORLD_PER_M, y: cam.position.y / WORLD_PER_M, z: cam.position.z / WORLD_PER_M, fov: cam.fov });
    }
  }
  return out;
}
