/* One driving model for the whole world: Night Tuner's vehicle (physics.ts) stepped at a fixed
   120 Hz from the render loop, with the fuel burn, and the town's collision boxes as walls. What a step does that is
   heard or shown once (a gear change, the turbo's blow-off, a crash) comes back as an event of that step, so none is
   missed or repeated whatever the frame rate.
   Physics is in metres with heading h facing +Z (forward = (sin h, cos h)); the scene is in world
   units (WORLD_PER_M per metre) and the lofted bodies face -Z, so a car's rotation.y is h + PI. */
import type * as THREE from 'three';
import { Actions } from './actions';
import { WALL_MU, boxPair, noTouch, type Box, type Touch } from './contact';
import { carParams, makeVehicle, resetVehicle, stepVehicle, syncBody, type Input, type Tune, type Vehicle, type VehicleSpec } from './physics';
import type { CarCfg } from './data';
import { WORLD_PER_M } from './units';

const W = WORLD_PER_M;
export const STEP = 1 / 120;
/** The most time one frame can drive, in seconds. A frame up to this long is driven in full, so the game keeps real time
 *  down to 10 frames a second; the rest of a longer one is not driven, and is counted as lost. Alone, the race clock and
 *  the rivals stop with it. */
export const MAX_FRAME = 0.1;
/** The same in a race of people, whose clock is the room's and does not stop: a stall this long is caught up on. */
export const MAX_FRAME_NET = 0.25;
/** An impact below this (m/s into the wall) is a touch, not a crash. */
export const CRASH_MS = 3;
/** One crash is a few steps of hitting, or a long scrape: the next is told apart from it only this many steps (0.15 s) after its last hit. */
export const CRASH_STEPS = 18;
/** A circuit's wall is made of straight pieces and a car leaning on it comes off it at every joint: this many steps (0.3 s) after the last touch it still counts as on it, so that a scrape is one sound; and once it has been on it for as long, only a knock this hard (m/s) is a crash. */
export const LEAN_STEPS = 36, LEAN_CRASH_MS = 6;
/** Fuel: 0.0009 of the 100-unit tank per second at full throttle, plus 0.00004 units per second per m/s. */
export const FUEL_PER_THR = 0.0009 * 100, FUEL_PER_MS = 0.00004;

/** What is in the tank as a race starts. Your own car starts on what it has (what a run burns stays burnt; a restart takes the run
 *  back, and so its fuel). A rented, lent or test car starts every race full: its driver has nowhere to fill it. */
export const startFuel = (tank: number, lent: boolean): number => (lent ? 100 : tank);
/** What a restart gives back when fuel was bought on the way (the tank went from `was` to `now`): what the run began with, and what was paid for. */
export const refuelled = (start: number, was: number, now: number): number => Math.min(100, start + Math.max(0, now - was));

export type DriveState = { cfg: CarCfg; tune: Tune };
export type DriveOpts = {
  drift: boolean;
  /** the tank now (0..100); at 0 the car gets no throttle and coasts */
  fuel: () => number;
  /** fuel used by one sub-step */
  burn: (f: number) => void;
  /** the race holds the car on its line (the count): the core keeps the brakes and the clutch down; the old model needs no telling */
  held?: () => boolean;
  /** what the wheels stand on, written into the car (V.on, V.ground) before each sub-step; without one, asphalt */
  ground?: (V: Vehicle) => void;
  /** collisions after each sub-step; returns the impact (m/s into the wall), and writes the contact into T (empty when it is called) for what it leans on */
  collide: (V: Vehicle, T: Touch) => number;
  /** the input the car gets for a sub-step (the Strip's EventRunner.input); default: as given */
  map?: (I: Input, dt: number) => Input;
  /** after each sub-step and its collisions (V.hit is that step's impact): the rules of the race. `behind`: how long before the frame's own moment the step ended (s) */
  after?: (V: Vehicle, dt: number, behind: number) => void;
  /** the most time this frame may drive (s); default MAX_FRAME */
  maxFrame?: number;
};
/** What records a drive (lab/trace.ts), called in this order: what was asked for, then what the step did with it, then what happened in it; and once a frame. */
export type DriveTrace = {
  asked(raw: Input, drift: boolean, dry: boolean): void;
  step(tick: number, applied: Input, V: Vehicle, impact: number): void;
  event(kind: string, v: number): void;
  frame(real: number, steps: number, lost: number): void;
};

/** One thing that happened in one step. `at`: seconds from the frame's first step; `v`: a gear change's direction (1 up,
 *  -1 down), a crash's speed into the wall (m/s), a blow-off's boost (0..1), else 1. */
export type DriveEvent = { kind: 'shift' | 'refused' | 'bov' | 'nos' | 'crash'; at: number; v: number; /** a gear change: seconds without drive */ cut?: number };
export type FrameResult = {
  /** the hardest impact (m/s) */ impact: number;
  /** the fastest slide along what the car leaned on (m/s); the last one goes on for LEAN_STEPS after it */ scrape: number;
  steps: number;
  /** time this frame was longer than it could drive (s) */ lost: number;
  events: readonly DriveEvent[];
};

export class Driver {
  V: Vehicle;
  /** steps run since the car was got into */
  ticks = 0;
  /** seconds of frames too long to drive, since then */
  lost = 0;
  private acc = 0;
  private placed: number;
  /** steps since the last hard hit */
  private sinceHit = CRASH_STEPS;
  /** steps since it last touched anything, and since it first did (0: off it for LEAN_STEPS); how fast it slid along it at the last touch (m/s) */
  private sinceTouch = LEAN_STEPS;
  private leant = 0;
  private slide = 0;
  /** a recording of the drive, when one is being made (lab/trace.ts) */
  trace: DriveTrace | null = null;
  private readonly I = {} as Input;
  private readonly edge = { up: false, dn: false, hop: false };
  private readonly events: DriveEvent[] = [];
  private readonly touch = noTouch();
  private readonly res = { impact: 0, scrape: 0, steps: 0, lost: 0, events: this.events };
  private readonly out = { x: 0, y: 0, z: 0, rotY: 0 };

  /** `actions`: the presses waiting for a step (the InputMap's, in the game) */
  constructor(spec: VehicleSpec, state: DriveState, start: { x: number; z: number; h: number }, readonly actions = new Actions()) {
    this.V = makeVehicle(carParams(spec, state.cfg.perf, state.tune));
    resetVehicle(this.V, start.x, start.z, start.h);
    this.placed = this.V.placed; actions.clear();
  }

  /** New parts or tune (or another spec): the car keeps its place and speed. */
  rebuild(spec: VehicleSpec, state: DriveState): void {
    const P = carParams(spec, state.cfg.perf, state.tune), V = this.V;
    V.P = P; V.nos = Math.min(V.nos, P.nos.cap); if (V.rpm < P.idle) V.rpm = P.idle;
  }

  /** Put the car at (x, z) metres facing h, stopped. */
  place(x: number, z: number, h: number): void { resetVehicle(this.V, x, z, h); this.restart(); }

  /** The car has been put somewhere (here, or by whoever holds it): nothing pressed before that reaches it. */
  private restart(): void { this.placed = this.V.placed; this.acc = 0; this.sinceHit = CRASH_STEPS; this.sinceTouch = LEAN_STEPS; this.leant = 0; this.actions.clear(); const E = this.edge; E.up = E.dn = E.hop = false; }

  /** Step the frame's worth of fixed 1/120 s sub-steps. The result is one reused object. */
  stepFrame(dtFrame: number, input: Input, opts: DriveOpts): FrameResult {
    const V = this.V, I = Object.assign(this.I, input), Q = this.actions, E = this.edge, ev = this.events, T = this.trace;
    if (V.P.motor) I.manual = false; // one gear: a press has nothing to change, and nothing is refused
    if (V.placed !== this.placed) this.restart();
    // a caller without an InputMap asks through the input itself; asked again before a step has run, it is still the one press
    if (input.shiftUp) E.up = true; if (input.shiftDn) E.dn = true; if (input.hop) E.hop = true;
    const most = opts.maxFrame ?? MAX_FRAME, dt = Math.max(0, dtFrame), lost = Math.max(0, dt - most);
    this.acc += dt - lost; this.lost += lost;
    let steps = 0, impact = 0, scrape = 0; ev.length = 0;
    while (this.acc >= STEP - 1e-9) {
      this.acc -= STEP;
      if (E.up) { E.up = false; Q.shift(1); } if (E.dn) { E.dn = false; Q.shift(-1); } if (E.hop) { E.hop = false; Q.hop(); }
      const refused = Q.refused, gear = V.gear, shift = V.shift, bov = V.bov, boost = V.boost, fires = V.nosFires;
      Q.take(I, shift > 0); I.hb = Q.takePull() || input.hb;
      const empty = opts.fuel() <= 0;
      T?.asked(I, opts.drift, empty);
      const J = opts.map ? opts.map(I, STEP) : I;
      if (empty) { if (V.gear === -1) J.back = 0; else J.fwd = 0; }
      const change = J.shiftUp || J.shiftDn;
      opts.ground?.(V);
      this.advance(J, opts);
      if (!empty) opts.burn((FUEL_PER_THR * this.thirst * V.thr + FUEL_PER_MS * Math.abs(V.u)) * STEP);
      const at = steps * STEP, n = ev.length;
      if (V.shift > shift) ev.push({ kind: 'shift', at, v: V.gear > gear ? 1 : -1, cut: V.shift });
      else if (change && V.gear === gear) Q.refused++;
      if (Q.refused > refused) ev.push({ kind: 'refused', at, v: Q.refused - refused });
      if (V.bov > bov) ev.push({ kind: 'bov', at, v: boost });
      if (V.nosFires !== fires) ev.push({ kind: 'nos', at, v: 1 });
      const C = noTouch(this.touch), most = this.leant - this.sinceTouch < LEAN_STEPS ? CRASH_MS : LEAN_CRASH_MS, imp = opts.collide(V, C); if (imp > impact) impact = imp;
      if (imp > 0 || C.slide > 0) { this.sinceTouch = 0; this.slide = C.slide; } else this.sinceTouch++;
      if (this.sinceTouch < LEAN_STEPS) { this.leant++; if (this.slide > scrape) scrape = this.slide; } else this.leant = 0;
      if (imp > most) { if (this.sinceHit >= CRASH_STEPS) ev.push({ kind: 'crash', at, v: imp }); this.sinceHit = 0; } else this.sinceHit++;
      V.hit = imp; steps++; this.ticks++;
      if (T) { T.step(this.ticks, J, V, imp); for (let i = n; i < ev.length; i++) T.event(ev[i].kind, ev[i].v); }
      opts.after?.(V, STEP, this.acc);
      if (V.placed !== this.placed) { this.restart(); break; } // the rules put the car somewhere: what is left of the frame is not driven
    }
    V.hit = impact;
    const r = this.res; r.impact = impact; r.scrape = scrape; r.steps = steps; r.lost = lost;
    T?.frame(dt, steps, lost);
    return r;
  }

  /** One step of the car itself. The physics core's driver (core/driver.ts) has its own; everything around it is this one's. */
  protected advance(J: Input, opts: DriveOpts): void { stepVehicle(this.V, J, STEP, opts.drift); }
  /** The fuel the throttle draws, over FUEL_PER_THR. */
  protected get thirst(): number { return 1; }

  /** The car group's transform in world units (lofted bodies face -Z). One reused object. */
  pose(): { x: number; y: number; z: number; rotY: number } {
    const o = this.out, V = this.V;
    o.x = V.x * W; o.y = 0; o.z = V.z * W; o.rotY = V.h + Math.PI;
    return o;
  }
}

/** above this (world units) a box is overhead: a sign, an awning (the old car's spheres reached 1.6) */
const TOP = 1.6;

/**
 * The town's walls for the physics car: the axis-aligned boxes (world units) read live each call (gate barriers open and
 * close by changing their box). Each is a box that gives way to nothing, answered as another car is.
 */
export function townCollider(colliders: THREE.Box3[]): (V: Vehicle, T?: Touch) => number {
  const B: Box = { x: 0, z: 0, h: 0, v: 0, sx: 0, sz: 0, hull: { hl: 0, hw: 0 } }, spare = noTouch();
  return (V: Vehicle, T: Touch = noTouch(spare)): number => {
    let hit = 0;
    for (let i = 0; i < colliders.length; i++) {
      const { min: mn, max: mx } = colliders[i];
      if (mn.y > TOP || mx.x < mn.x || mx.z < mn.z || mx.y < mn.y) continue; // overhead or empty
      B.x = (mn.x + mx.x) / 2 / W; B.z = (mn.z + mx.z) / 2 / W; B.hull.hw = (mx.x - mn.x) / 2 / W; B.hull.hl = (mx.z - mn.z) / 2 / W;
      hit = Math.max(hit, boxPair(V, V.P.hull, B, 0, WALL_MU, T));
    }
    if (hit > 0) syncBody(V);
    return hit;
  };
}
