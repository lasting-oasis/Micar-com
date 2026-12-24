/* One driving model for the whole world: Night Tuner's vehicle (physics.ts) stepped at a fixed
   120 Hz from the render loop, with the fuel burn, and the town's collision boxes as walls. What a step does that is
   heard or shown once (a gear change, the turbo's blow-off, a crash) comes back as an event of that step, so none is
   missed or repeated whatever the frame rate.
   Physics is in metres with heading h facing +Z (forward = (sin h, cos h)); the scene is in world
   units (WORLD_PER_M per metre) and the lofted bodies face -Z, so a car's rotation.y is h + PI. */
import type * as THREE from 'three';
import { Actions } from './actions';
import { noTouch, type Touch } from './contact';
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
export type DriveEvent = { kind: 'shift' | 'refused' | 'bov' | 'nos' | 'crash'; at: number; v: number };
export type FrameResult = {
  /** the hardest impact (m/s) */ impact: number;
  /** the fastest slide along what the car leaned on (m/s) */ scrape: number;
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
  private restart(): void { this.placed = this.V.placed; this.acc = 0; this.sinceHit = CRASH_STEPS; this.actions.clear(); const E = this.edge; E.up = E.dn = E.hop = false; }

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
      stepVehicle(V, J, STEP, opts.drift);
      if (!empty) opts.burn((FUEL_PER_THR * V.thr + FUEL_PER_MS * Math.abs(V.u)) * STEP);
      const at = steps * STEP, n = ev.length;
      if (V.shift > shift) ev.push({ kind: 'shift', at, v: V.gear > gear ? 1 : -1 });
      else if (change && V.gear === gear) Q.refused++;
      if (Q.refused > refused) ev.push({ kind: 'refused', at, v: Q.refused - refused });
      if (V.bov > bov) ev.push({ kind: 'bov', at, v: boost });
      if (V.nosFires !== fires) ev.push({ kind: 'nos', at, v: 1 });
      const C = noTouch(this.touch), imp = opts.collide(V, C); if (imp > impact) impact = imp; if (C.slide > scrape) scrape = C.slide;
      if (imp > CRASH_MS) { if (this.sinceHit >= CRASH_STEPS) ev.push({ kind: 'crash', at, v: imp }); this.sinceHit = 0; } else this.sinceHit++;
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

  /** The car group's transform in world units (lofted bodies face -Z). One reused object. */
  pose(): { x: number; y: number; z: number; rotY: number } {
    const o = this.out, V = this.V;
    o.x = V.x * W; o.y = 0; o.z = V.z * W; o.rotY = V.h + Math.PI;
    return o;
  }
}

const OFFS = [1.25, -1.25] as const, R = .98;
/** above this (world units) a box is overhead: a sign, an awning (the old car's spheres reached 1.6) */
const TOP = 1.6;

/**
 * The town's walls for the physics car: the axis-aligned boxes (world units) read live each call
 * (gate barriers open and close by changing their box), with collideBlocks' response.
 */
export function townCollider(colliders: THREE.Box3[]): (V: Vehicle) => number {
  return (V: Vehicle): number => {
    let hit = 0;
    const sh = Math.sin(V.h), ch = Math.cos(V.h);
    for (const off of OFFS) {
      let cx = V.x + sh * off, cz = V.z + ch * off;
      for (let i = 0; i < colliders.length; i++) {
        const b = colliders[i], mn = b.min, mx = b.max;
        if (mn.y > TOP || mx.x < mn.x || mx.z < mn.z || mx.y < mn.y) continue; // overhead or empty
        const x0 = mn.x / W, x1 = mx.x / W, z0 = mn.z / W, z1 = mx.z / W;
        if (cx < x0 - R || cx > x1 + R || cz < z0 - R || cz > z1 + R) continue;
        const qx = Math.max(x0, Math.min(cx, x1)), qz = Math.max(z0, Math.min(cz, z1));
        const dx = cx - qx, dz = cz - qz, d = Math.hypot(dx, dz);
        if (d >= R) continue;
        let nx: number, nz: number, pen: number;
        if (d > 1e-4) { nx = dx / d; nz = dz / d; pen = R - d; }
        else {
          const l = cx - x0, r = x1 - cx, t = cz - z0, bt = z1 - cz, m = Math.min(l, r, t, bt);
          nx = m === l ? -1 : m === r ? 1 : 0; nz = nx !== 0 ? 0 : m === t ? -1 : 1; pen = m + R;
        }
        V.x += nx * pen; V.z += nz * pen; cx += nx * pen; cz += nz * pen;
        const vn = V.vx * nx + V.vz * nz;
        if (vn < 0) { V.vx -= 1.3 * vn * nx; V.vz -= 1.3 * vn * nz; V.vx *= .92; V.vz *= .92; V.w += off * (nx * ch - nz * sh) * (-vn) * .05; hit = Math.max(hit, -vn); }
      }
    }
    if (hit > 0) syncBody(V);
    return hit;
  };
}
