/* The Strip without its drawing: the cars the computer drives, the event and the outrun, moved on one physics step at a
   time by the step of the player's car (`drive`). So nothing here depends on the frame rate: a race of the same presses
   ends on the same step at 30 frames a second and at 240. StripScene wraps it and draws what it finds; the driving lab
   (world/lab) runs it with no scene at all. Metres; no THREE, no DOM. */
import type { Touch } from '../contact';
import type { Input, Params, Vehicle } from '../physics';
import { STEP, type DriveOpts } from '../driver';
import type { RoadData } from './routes';
import { collideCar, collideWalls, parkAI, resumeWander, separateAIs, stepAI, type AI } from './ai';
import { EventRunner, updateOutrun, type ActiveEvent, type EventFx, type EventResults, type Outrun, type Racer } from './events';

export type StripSimOpts = {
  fx: EventFx;
  params: () => Params;
  /** the roads of the zone the player is in */
  roads: () => RoadData[];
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
  /** a near miss with traffic above 22 m/s */
  onNearMiss?(): void;
};

export class StripSim {
  readonly ais: AI[] = [];
  readonly runner: EventRunner;
  outrun: Outrun | null = null;
  /** the event whose results were reported */
  reported: ActiveEvent | null = null;
  private acc = 0;
  private readonly noRacers: AI[] = [];

  constructor(PV: Vehicle, private readonly opts: StripSimOpts) { this.runner = new EventRunner(PV, this.ais, opts.fx, opts.params, opts.roads); }

  /** How the player's car is driven here (Driver.stepFrame): the event has its say on the input, then come the walls and
   *  the cars, then everything else moves on by the same step. */
  readonly drive: Required<Pick<DriveOpts, 'map' | 'collide' | 'after'>> = {
    map: (I: Input, dt: number) => this.runner.input(I, dt),
    collide: (V, T) => { const hit = this.collide(V, T); this.runner.postStep(STEP, hit); return hit; },
    after: (_V, dt, behind) => this.tick(dt, behind),
  };

  /** The player's collisions in one step (the zone's walls, then the AI cars except in a drag race); returns the impact. */
  collide(V: Vehicle, _T?: Touch): number {
    let imp = collideWalls(V); const a = this.runner.active;
    // people in a challenge pass through each other: each is a moment out of date on the other screens, so a touch would be decided by lag
    // and the computer's cars pass through one that has just been put back on the road (EventRunner.putBack)
    if (!(a && (a.type === 'drag' || a.time < a.clear))) for (const A of this.ais) { if ((A as Racer).remote) continue; const r = collideCar(V, A); if (r > 0) { imp = Math.max(imp, r); if (A.kind === 'traffic' && !a && r > 2 && A.nm <= 0) A.nm = 3; } }
    return imp;
  }

  /** One step of the traffic, the event and the outrun. `behind`: how long before now the step ended (s), which a race on the room's clock needs. */
  tick(dt: number, behind = 0): void {
    const o = this.opts, run = this.runner, PV = run.PV, a = run.active, st = o.fx.stage(), hub = o.hub();
    this.noRacers.length = 0;
    for (const A of this.ais) {
      // the hub's traffic stays parked on a circuit (an event's cleanup brings it back to the hub)
      if (!hub && !(a && a.type === 'drag') && (A.kind === 'traffic' || A.kind === 'rival') && !A.parked) { A.hold = true; parkAI(A); }
      if (A.kind === 'racer') continue; this.noRacers.push(A);
      if (A.cool > 0) A.cool -= dt;
      stepAI(A, dt, null, st);
      if (hub && !a && o.entered() && A.kind === 'traffic' && A.nm <= 0 && Math.abs(PV.u) > 22) {
        const dx = A.x - PV.x, dz = A.z - PV.z;
        if (Math.abs(dx) < 3.4 && Math.abs(dz) < 3.4 && Math.hypot(dx, dz) < 3.4) { A.nm = 3; o.onNearMiss?.(); o.fx.sfx('cp'); }
      }
    }
    separateAIs(this.noRacers);
    run.update(dt, behind);
    this.report();
    if (this.outrun) {
      const O = this.outrun, r = updateOutrun(O, PV, dt, o.fx);
      if (r === 'won' || r === 'lost') o.onOutrun?.(r === 'won', O.A);
      else if (r === 'done') this.endOutrun();
    }
  }

  /** The standings froze: told once an event. */
  private report(): void { const b = this.runner.active; if (!b || !b.results || this.reported === b) return; this.reported = b; const r = this.runner.results(); if (r) this.opts.onResults?.(r); }
  /** The page is going away. A car that is over the line has a moment to roll out before its results: they come now, or a run that was won might never be told to anyone. */
  settle(): void { const a = this.runner.active; if (!a || a.state !== 'done' || a.net) return; this.runner.results(); this.report(); }

  /** Time for the Strip where no car of the player's is stepping it (the rental lobby): the whole steps in `dt`, the rest kept for the next call. */
  run(dt: number): void { this.acc += dt; while (this.acc >= STEP - 1e-9) { this.acc -= STEP; this.tick(STEP, this.acc); } }

  /** Drop the outrun, also in its wind-down: the rival gets its pace back and a rest, and drives on from where it is. */
  endOutrun(): void { const o = this.outrun; if (!o) return; o.A.vmax = 16; o.A.acc = 6; o.A.brk = 8; o.A.cool = 20; resumeWander(o.A); this.outrun = null; this.opts.onOutrunOver?.(); }
}
