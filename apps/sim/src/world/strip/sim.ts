/* The Strip without its drawing: the cars the computer drives, the event and the outrun, moved on one physics step at a
   time by the step of the player's car (`drive`). So nothing here depends on the frame rate: a race of the same presses
   ends on the same step at 30 frames a second and at 240. StripScene wraps it and draws what it finds; the driving lab
   (world/lab) runs it with no scene at all. Metres; no THREE, no DOM. */
import { boxGap, HULL_BOX, type Touch } from '../contact';
import type { Input, Params, Vehicle } from '../physics';
import { STEP, type DriveOpts } from '../driver';
import { axlesOf, standOn, type GroundMap } from '../surface';
import type { RoadData } from './routes';
import { collideCar, collideWalls, parkAI, separateAIs, stepAI, type AI } from './ai';
import { busy, look } from './eyes';
import type { Rides } from './racer';
import { EASY, touch, Traffic } from './traffic';
import { EventRunner, updateOutrun, type ActiveEvent, type EventFx, type EventResults, type Outrun, type Racer } from './events';

export type StripSimOpts = {
  fx: EventFx;
  params: () => Params;
  /** the roads of the zone the player is in */
  roads: () => RoadData[];
  /** what the wheels stand on in that zone; null or none: asphalt all over */
  ground?: () => GroundMap | null;
  /** the cars of a race's rivals, when the player's own is not on the old model (core/rivals.ts) */
  rides?: () => Rides | null;
  /** the zone is the hub, with its traffic; else a circuit, where it is parked */
  hub: () => boolean;
  /** the player's car is in the Strip */
  entered: () => boolean;
  /** the event's standings froze (once per event) */
  onResults?(r: EventResults): void;
  /** an outrun was decided (once per outrun) */
  onOutrun?(won: boolean, rival: AI): void;
  /** the outrun is gone: its wind-down ended, or something ended it early */
  onOutrunOver?(): void;
  /** a near miss: past a car of the traffic above 22 m/s, NEAR_MISS.IN metres or less from it, and away again without touching it */
  onNearMiss?(): void;
};

/** middle to middle, m: closer than IN is a close pass; it is over at OUT. Then none with that car for REST seconds, nor after a touch. */
export const NEAR_MISS = { IN: 3.4, OUT: 4.2, V: 22, REST: 3 };
/** What the Strip does in every step of the player's car. Whoever drives there passes on all of it: without one of them the car still drives, and nobody sees what is missing. */
export type StripDrive = Required<Pick<DriveOpts, 'map' | 'ground' | 'collide' | 'after'>>;

export class StripSim {
  readonly ais: AI[] = [];
  /** the hub's traffic: it drives every car of `ais` that is not a racer, but not the rival of an outrun */
  readonly traffic = new Traffic(this.ais);
  readonly runner: EventRunner;
  outrun: Outrun | null = null;
  /** Outruns that are over for the player, whose rival still has somebody in its way: it slows down, but it needs its eyes until they are out of it, for the traffic could not stop it from such a speed. The player is free meanwhile, also for the next one. */
  private readonly over: Outrun[] = [];
  /** the event whose results were reported */
  reported: ActiveEvent | null = null;
  private acc = 0;
  private readonly pair: AI[] = [];

  constructor(PV: Vehicle, private readonly opts: StripSimOpts) { this.runner = new EventRunner(PV, this.ais, opts.fx, opts.params, opts.roads, opts.ground, opts.rides); }

  /** How the player's car is driven here (Driver.stepFrame): the event has its say on the input, each wheel finds the ground it stands on, then
   *  come the walls and the cars, then everything else moves on by the same step. A drag strip is asphalt from edge to edge: its outer lanes run
   *  along the edge of the tarmac, and a lane drawn by lot must not decide the race. */
  readonly drive: StripDrive = {
    map: (I: Input, dt: number) => this.runner.input(I, dt),
    ground: V => { standOn(V, this.runner.active?.type === 'drag' ? null : this.opts.ground?.() ?? null, axlesOf(V.P)); },
    collide: (V, T) => { const hit = this.collide(V, T); this.runner.postStep(STEP, hit); return hit; },
    after: (_V, dt, behind) => this.tick(dt, behind),
  };

  /** The player's collisions in one step (the zone's walls, then the AI cars except in a drag race), written into T; returns the impact. */
  collide(V: Vehicle, T?: Touch): number {
    let imp = collideWalls(V, undefined, T), shoved = false; const a = this.runner.active;
    // people in a challenge pass through each other: each is a moment out of date on the other screens, so a touch would be decided by lag
    // and the computer's cars pass through one that has just been put back on the road (EventRunner.putBack) or is still on the grid when the others are gone (stepPack)
    if (!(a && (a.type === 'drag' || a.time < a.clear))) for (const A of this.ais) {
      if ((A as Racer).remote) continue; const x = V.x, z = V.z, r = collideCar(V, A, T); if (V.x === x && V.z === z) continue;
      shoved = true; imp = Math.max(imp, r); if (A.kind === 'traffic') { A.nm = NEAR_MISS.REST; A.pass = false; } // a touch of any kind is no near miss
    }
    if (shoved) imp = Math.max(imp, collideWalls(V, undefined, T)); // a car can shove it against a wall and not into one
    return imp;
  }

  /** One step of the traffic, the event and the outrun. `behind`: how long before now the step ended (s), which a race on the room's clock needs. */
  tick(dt: number, behind = 0): void {
    const o = this.opts, run = this.runner, PV = run.PV, a = run.active, hub = o.hub();
    // the hub's traffic stays parked on a circuit (back in the hub it is scattered anew)
    if (!hub) { if (!(a && a.type === 'drag')) for (const A of this.ais) if (A.kind !== 'racer' && !A.parked) { A.hold = true; parkAI(A); } }
    else {
      const own = this.outrun ? [...this.over, this.outrun] : this.over; if (this.outrun) this.outrun.A.cool = Math.max(0, this.outrun.A.cool - dt);
      for (const { A, eyes, route } of own) { look(eyes, A, route, o.entered() ? PV : null, this.ais, dt); stepAI(A, dt); for (const B of this.ais) if (B !== A && B.kind !== 'racer' && touch(A, B, 2.1)) { this.pair[0] = A; this.pair[1] = B; separateAIs(this.pair); } }
      this.traffic.step(dt, o.entered() ? { x: PV.x, z: PV.z, h: PV.h, vx: PV.vx, vz: PV.vz, hull: PV.P.hull } : null, ...own.map(O => O.A));
      if (!a && o.entered()) this.nearMiss(PV, dt);
    }
    run.update(dt, behind);
    if (o.entered()) o.rides?.()?.wake(this.ais);
    this.report();
    if (this.outrun) {
      const O = this.outrun, r = updateOutrun(O, PV, dt, o.fx);
      if (r === 'won' || r === 'lost') o.onOutrun?.(r === 'won', O.A);
      else if (r === 'done') { this.over.push(O); O.A.cool = 20; this.outrun = null; o.onOutrunOver?.(); }
    }
    for (let i = this.over.length; i--;) { const { A, eyes, route } = this.over[i]; if (A.v > 3 && A.s < route.len - 40 && busy(eyes, A)) A.vmax = Math.max(16, Math.min(A.vmax, A.v) - EASY * dt); else { this.over.splice(i, 1); this.handBack(A); } }
  }

  /** The standings froze: told once an event. */
  private report(): void { const b = this.runner.active; if (!b || !b.results || this.reported === b) return; this.reported = b; const r = this.runner.results(); if (r) this.opts.onResults?.(r); }
  /** The page is going away. A car that is over the line has a moment to roll out before its results: they come now, or a run that was won might never be told to anyone. */
  settle(): void { const a = this.runner.active; if (!a || a.state !== 'done' || a.net) return; this.runner.results(); this.report(); }
  /** A close pass at speed counts when it is over, and only if the two never touched (`collide`). */
  private nearMiss(PV: Vehicle, dt: number): void {
    const me = { x: PV.x, z: PV.z, h: PV.h, hull: PV.P.hull }, fx = Math.sin(PV.h), fz = Math.cos(PV.h);
    for (const A of this.ais) {
      if (A.kind !== 'traffic' || A.parked) continue; A.nm = Math.max(0, A.nm - dt); const dx = A.x - PV.x, dz = A.z - PV.z, d = Math.abs(dx) > 12 || Math.abs(dz) > 12 ? Infinity : boxGap(me, A) + 2 * HULL_BOX.hw; // from middle to middle of two of the usual width, side by side
      if (A.pass) { if (d > NEAR_MISS.OUT) { A.pass = false; A.nm = NEAR_MISS.REST; this.opts.onNearMiss?.(); this.opts.fx.sfx('cp'); } }
      else if (A.nm <= 0 && d < NEAR_MISS.IN && Math.abs(dx * fx + dz * fz) < me.hull.hl && Math.abs(PV.u) > NEAR_MISS.V) A.pass = true;
    }
  }

  /** Time for the Strip where no car of the player's is stepping it (the rental lobby): the whole steps in `dt`, the rest kept for the next call. */
  run(dt: number): void { this.acc += dt; while (this.acc >= STEP - 1e-9) { this.acc -= STEP; this.tick(STEP, this.acc); } }

  /** The rival of an outrun is one of the traffic again: it gets its pace back and a rest, and drives on from where it is. */
  private handBack(A: AI): void { A.vmax = 16; A.acc = 6; A.brk = 8; A.cool = 20; A.pace = A.cap = undefined; this.traffic.onward(A); }
  /** Drop the outrun, also in its wind-down, and whatever an earlier one has left behind. */
  endOutrun(): void { for (const O of this.over.splice(0)) this.handBack(O.A); const o = this.outrun; if (!o) return; this.handBack(o.A); this.outrun = null; this.opts.onOutrunOver?.(); }
}
