/* A recording of a drive: what was asked for, what the car did with it, and what happened in it, step by step; so that one drive can
   be put through two builds of the physics, or a finished one through the sound and the camera again (lab/replay.ts). It is made only
   when asked for (`__micar.record()` in the browser, the lab in node), holds the last two minutes, stays on the machine, and has the
   car, its set-up and the controls in it: nothing about who drove, no messages and no account. */
import { STEP, type DriveTrace } from '../driver';
import { copyState, type Input, type PerfCfg, type Tune, type Vehicle, type VehicleSpec } from '../physics';
import type { CoreCar } from '../core/model';
import { corePhysics, type AssistsMode } from '../core/switch';
import { PHYSICS } from '../rules';

export const TRACE_VERSION = 2; // 2: cars on the physics core, and whose tow the car was in
export type TraceHeader = {
  /** what the run is called: a lab test's name, or 'drive' */
  test: string;
  /** the commit or build that made it, when known */
  build: string;
  /** the rules it was driven under (rules.ts): the version of the car physics, and its print, which any change to a car's driving changes */
  physics: string; hz: number;
  /** the event, its route's version (routeVersion) and the seed the Strip ran on; null: free driving */
  event: string | null; route: string | null; seed: number | null; stage: number;
  /** the player's grid place, which rivals a drift met, whether a drag called false starts and whether the rivals raced close (EventRunner.start) */
  grid?: number; round?: number; falseStart?: boolean; close?: boolean;
  /** other people in the race: such a run cannot be made again from its seed */
  people: number;
  car: VehicleSpec; perf: PerfCfg; tune: Tune;
  /** the car on the physics core (core/driver.ts), and its driving aids; none: `car` on the old model */
  core?: CoreCar; aids?: AssistsMode;
  drift: boolean; manual: boolean;
  device: 'lab' | 'keyboard' | 'gamepad' | 'touch';
};

/** The columns of a step. The controls come twice: as asked for, and as the step had them (the race's say, a dry tank). */
export const COLUMNS = ['tick', 'rawFwd', 'rawBack', 'rawSteer', 'rawKeys', 'fwd', 'back', 'steer', 'keys', 'x', 'z', 'h', 'u', 'v', 'w', 'rpm', 'gear', 'shift', 'thr', 'brk', 'force', 'boost', 'bov', 'nos', 'hit', 'draft'] as const;
export type Column = typeof COLUMNS[number];
const N = COLUMNS.length;
/** the on-off controls, in one number (bit i: KEYS[i]); after them, in the controls as asked for, the drift assist as it was for the step, and whether the tank was dry */
export const KEYS = ['nos', 'hb', 'manual', 'shiftUp', 'shiftDn', 'hyd', 'hydF', 'hydR', 'hydL', 'hydRt', 'hop'] as const;
const DRIFT = 1 << KEYS.length, DRY = DRIFT << 1;
const keysOf = (I: Input): number => { let k = 0; for (let i = 0; i < KEYS.length; i++) if (I[KEYS[i]]) k |= 1 << i; return k; };
/** The controls a recorded step had (`raw`: as asked for). */
export function inputAt(b: Block, i: number, raw = false): Input {
  const o = i * N + (raw ? 1 : 5), k = b.steps[o + 3], I = { fwd: b.steps[o], back: b.steps[o + 1], steer: b.steps[o + 2] } as Input;
  for (let j = 0; j < KEYS.length; j++) I[KEYS[j]] = !!(k & (1 << j)); return I;
}
export const driftAt = (b: Block, i: number): boolean => !!(b.steps[i * N + 4] & DRIFT);
export const dryAt = (b: Block, i: number): boolean => !!(b.steps[i * N + 4] & DRY);
export const cell = (b: Block, i: number, c: Column): number => b.steps[i * N + COLUMNS.indexOf(c)];

/** One thing that happened, once. `tick`: the step it happened on; `kind`: the driver's (shift, refused, bov, nos, crash) or the race's (light, gate, finish, …). */
export type TraceEvent = { seq: number; tick: number; who: string; kind: string; v: number; why?: string };
/** One picture: the real time it took, the steps driven in it, the time it could not drive, and, when the game says so, the camera's field of view, the sound's clock and the sounds it was given. */
export type TraceFrame = { real: number; steps: number; lost: number; fov?: number; audio?: number; sounds?: number };
/** Up to ten seconds of it: a new one begins then, when the car is put somewhere, and when the race lets it go. `from`: the whole car just before the block's first step, to start a replay from; `held`: the race held it on the grid;
 *  `track`: the circuit it was driven on, whose walls and ground a replay needs (none: the event's, else the hub). */
export type Block = { held?: boolean; track?: string; from: Omit<Vehicle, 'P'>; /** and what a car on the core has besides (CoreDriver.kept) */ core?: unknown; n: number; steps: Float64Array | number[]; events: TraceEvent[]; frames: TraceFrame[] };
export type Trace = { v: typeof TRACE_VERSION; header: TraceHeader; /** the blocks given up to keep to the size */ dropped: number; blocks: Block[] };

export const BLOCK_STEPS = Math.round(10 / STEP);
/** what a block may hold of the rest: a recording never grows past its size, whatever happens in it */
const MAX_EVENTS = 2000, MAX_FRAMES = 4000, MAX_BLOCKS = 200;

const snapshot = (V: Vehicle): Omit<Vehicle, 'P'> => { const { P: _P, ...s } = V; return copyState(s); };

/** A car on the core as a recording sees it: by its shape, so that nothing of the core comes with the lab's part of the page. */
type OnCore = { kind: 'core'; car: CoreCar; preset: AssistsMode; s: { draft: number }; kept(): unknown };
export const onCore = (D: object): OnCore | null => (D as Partial<OnCore>).kind === 'core' ? D as OnCore : null;
/** What a recording's header says of the physics a driver is on. */
export const physicsHead = (D: object): Partial<TraceHeader> => { const c = onCore(D); return c ? { physics: corePhysics(c.preset), core: c.car, aids: c.preset } : {}; };

export class Recorder implements DriveTrace {
  private blocks: Block[] = [];
  private dropped = 0;
  private seq = 0;
  private tick = 0;
  private raw: [number, number, number, number, number] = [0, 0, 0, 0, 0];
  private kept = 0;
  private held = false;
  private where: string | undefined;

  /** `seconds`: at least this much of the end of the drive is kept */
  constructor(readonly header: TraceHeader, private readonly V: Vehicle, private readonly seconds = 120, private readonly core: OnCore | null = null) {}

  private block(): Block {
    let b = this.blocks[this.blocks.length - 1];
    if (!b || b.n >= BLOCK_STEPS || b.from.placed !== this.V.placed || !!b.held !== this.held || b.track !== this.where) {
      if (b) { b.steps = b.steps.slice(0, b.n * N); this.kept += b.n; } // a short block keeps no empty room
      b = { ...(this.held ? { held: true } : {}), ...(this.where ? { track: this.where } : {}), from: snapshot(this.V), ...(this.core ? { core: this.core.kept() } : {}), n: 0, steps: new Float64Array(BLOCK_STEPS * N), events: [], frames: [] }; this.blocks.push(b);
      while (this.blocks.length > 1 && (this.kept - this.blocks[0].n >= this.seconds / STEP || this.blocks.length > MAX_BLOCKS)) { this.kept -= this.blocks.shift()!.n; this.dropped++; }
    }
    return b;
  }
  asked(raw: Input, drift: boolean, dry: boolean): void { this.block(); const r = this.raw; r[0] = raw.fwd; r[1] = raw.back; r[2] = raw.steer; r[3] = keysOf(raw) | (drift ? DRIFT : 0) | (dry ? DRY : 0); r[4] = this.core?.s.draft ?? 0; }
  step(tick: number, I: Input, V: Vehicle, impact: number): void {
    const b = this.blocks[this.blocks.length - 1], r = this.raw; this.tick = tick;
    (b.steps as Float64Array).set([tick, r[0], r[1], r[2], r[3], I.fwd, I.back, I.steer, keysOf(I), V.x, V.z, V.h, V.u, V.v, V.w, V.rpm, V.gear, V.shift, V.thr, V.brk, V.Fdrive, V.boost, V.bov, V.nos, impact, r[4]], b.n++ * N);
  }
  event(kind: string, v: number): void { this.note('me', kind, v); }
  /** something the race did on the step just run, or its driver between that and the next */
  note(who: string, kind: string, v: number, why?: string): void {
    const b = this.blocks[this.blocks.length - 1] ?? this.block(); if (b.events.length >= MAX_EVENTS) return;
    b.events.push(why ? { seq: ++this.seq, tick: this.tick, who, kind, v, why } : { seq: ++this.seq, tick: this.tick, who, kind, v });
  }
  /** the circuit the car is on from the next step on; null: on none */
  at(track: string | null): void { this.where = track ?? undefined; }
  /** the race holds the car where it is from the next step on, or lets it go */
  hold(on: boolean): void { this.held = on; }
  frame(real: number, steps: number, lost: number): void { const b = this.blocks[this.blocks.length - 1]; if (b && b.frames.length < MAX_FRAMES) b.frames.push({ real, steps, lost }); }
  /** what the picture just driven was shown and heard with */
  seen(o: { fov?: number; audio?: number; sounds?: number }): void { const b = this.blocks[this.blocks.length - 1], f = b?.frames[b.frames.length - 1]; if (f) Object.assign(f, o); }

  /** The recording so far, as plain data (JSON keeps every digit of it). */
  data(): Trace { return { v: TRACE_VERSION, header: this.header, dropped: this.dropped, blocks: this.blocks.map(b => ({ ...b, steps: Array.from(b.steps.slice(0, b.n * N)) })) }; }
}

export function headerOf(o: { test: string; car: VehicleSpec; perf: PerfCfg; tune: Tune } & Partial<TraceHeader>): TraceHeader {
  return { build: '', physics: PHYSICS, hz: Math.round(1 / STEP), event: null, route: null, seed: null, stage: 1, people: 0, drift: false, manual: false, device: 'lab', ...o };
}
/** A recording read back from a file; throws when it is not one, or is another version's. */
export function readTrace(json: string): Trace {
  const t = JSON.parse(json) as Trace;
  if (!t || !Array.isArray(t.blocks) || !t.header) throw new Error('not a recording of a drive');
  if (t.v !== TRACE_VERSION) throw new Error(`a recording of version ${t.v}; this lab reads version ${TRACE_VERSION}`);
  for (const b of t.blocks) if (b.steps.length !== b.n * N) throw new Error('a recording with steps missing');
  return t;
}
/** The steps as a table (CSV), for a spreadsheet. */
export function csv(t: Trace): string {
  const out = [COLUMNS.join(',')]; for (const b of t.blocks) for (let i = 0; i < b.n; i++) out.push(Array.from(b.steps.slice(i * N, (i + 1) * N)).join(','));
  return out.join('\n') + '\n';
}
