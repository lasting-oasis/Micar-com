/* The Strip with one player's car and no screen: what the game runs on every physics step (Driver, StripSim), from a seed, so a
   run can be made again to the last digit. The tests and the lab's suites are written on it. Node or browser; no THREE, no DOM. */
import { Driver, STEP, type DriveOpts } from '../driver';
import { NO_INPUT, type Input, type VehicleSpec } from '../physics';
import { CoreDriver } from '../core/driver';
import type { CoreCar } from '../core/model';
import type { AssistsMode } from '../core/switch';
import { EVENTS, FLEET_SPECS, STOCK_CFG, TUNE_DEF, driveSpecFor, type CarCfg, type EventDef } from '../data';
import type { Tune } from '../physics';
import { seedWorld } from '../random';
import { HUB, trackLoaded, trackOfEvent } from '../strip/district';
import { makeAI, setWallZone } from '../strip/ai';
import { zoneGround, zoneRoads, zoneWalls, type Zone } from '../strip/zone';
import { StripSim } from '../strip/sim';
import type { EventResults } from '../strip/events';
import { routeVersion, type Route } from '../strip/routes';
import { Pilot, type PilotOpts } from './pilot';
import { Recorder, headerOf, onCore, physicsHead } from './trace';

export type WorldOpts = {
  seed?: number;
  /** the event to start (its circuit's track must be loaded); none: the hub, with its traffic */
  event?: string;
  /** without an event: this circuit to drive on alone, from its start (its track must be loaded) */
  circuit?: string;
  /** this car on the new physics core instead of `car` on the old model (core/driver.ts) */
  core?: CoreCar; /** its driving aids; default Standard */ aids?: AssistsMode;
  car?: VehicleSpec; cfg?: CarCfg; tune?: Tune; drift?: boolean;
  /** the career stage, 1 to 5 */
  stage?: number;
  /** cars of traffic in the hub; default 14, as in the game */
  traffic?: number;
  /** false: the player's car alone on the event's road */
  rivals?: boolean;
  /** the player's grid place (none: any, from the seed), which rivals a drift meets, whether a drag calls a false start, and whether the rivals race close (the driver's option; off here) */
  grid?: number; round?: number; falseStart?: boolean; close?: boolean;
};
/** What drives the car: the controls for a step, given the world as that step finds it. */
export type Hands = (w: LabWorld) => Input;
/** One thing a run said or played: at a step; `~` before a sound's name. */
export type LabNote = { tick: number; text: string };

export const eventOf = (id: string): EventDef => { const e = EVENTS.find(x => x.id === id); if (!e) throw new Error('no event ' + id); return e; };

export class LabWorld {
  readonly D: Driver;
  readonly S: StripSim;
  readonly zone: Zone;
  readonly notes: LabNote[] = [];
  readonly results: EventResults[] = [];
  /** the step on which the event's standings froze; 0 until then */
  doneAt = 0;
  /** what drives; default: nobody */
  hands: Hands = () => NO_INPUT;
  /** the drift switch, and what is in the tank (0..100; nothing is burnt) */
  drift: boolean; tank = 100;
  private readonly opts: DriveOpts;
  private rec: Recorder | null = null;

  constructor(readonly o: WorldOpts = {}) {
    seedWorld(o.seed ?? 1); this.drift = !!o.drift;
    const ev = o.event ? eventOf(o.event) : null, id = ev ? trackOfEvent(ev.id) : o.circuit, track = id ? trackLoaded(id) : null;
    if (id && !track) throw new Error(`load the track of ${ev?.id ?? id} first`);
    this.zone = track ? { kind: 'track', track } : { kind: 'hub' }; setWallZone(zoneWalls(this.zone));
    const build = { cfg: o.cfg ?? STOCK_CFG, tune: o.tune ?? TUNE_DEF }, at = track ? { x: track.lobby.x + track.offset[0], z: track.lobby.z + track.offset[1], h: track.lobby.h } : HUB.spawn;
    this.D = o.core ? new CoreDriver(o.core, driveSpecFor(o.core), build, at, { preset: o.aids ?? 'standard' }) : new Driver(o.car ?? FLEET_SPECS.ronin, build, at);
    const note = (text: string) => { this.notes.push({ tick: this.D.ticks, text }); this.rec?.note('race', text[0] === '~' ? 'sound' : 'says', 0, text.replace(/^~/, '')); };
    this.S = new StripSim(this.D.V, {
      fx: { banner: t => { if (t) note(t); }, sfx: n => { note('~' + n); }, spawnRacerMesh: () => ({}), disposeMesh() {}, placeCp() {}, mark: (kind, v, why) => { this.rec?.hold(kind === 'line'); this.rec?.note(kind === 'finish' ? 'me' : 'race', kind, v, why); }, stage: () => o.stage ?? 1, styleRating: () => 0 },
      params: () => this.D.V.P, roads: () => zoneRoads(this.zone), ground: () => zoneGround(this.zone), hub: () => this.zone.kind === 'hub', rides: () => this.D instanceof CoreDriver ? this.D.rides : null, entered: () => true,
      onResults: r => { this.results.push(r); this.doneAt = this.D.ticks; this.rec?.note('race', 'results', r.pos, r.failed ?? undefined); },
    });
    this.opts = { drift: this.drift, fuel: () => this.tank, burn: () => {}, held: () => this.S.runner.active?.state === 'count', ...this.S.drive, map: (_I, dt) => { const I = { ...this.hands(this) }; this.rec?.asked(I, this.opts.drift, this.tank <= 0); return this.S.drive.map(I, dt); } };
    if (ev) { this.S.runner.start(ev, { slot: o.grid, round: o.round, falseStart: o.falseStart, close: o.close }); if (o.rivals === false) for (const A of this.S.runner.active!.racers) { A.parked = true; A.x = A.z = -1e4; } }
    else if (!track) { for (let i = 0; i < (o.traffic ?? 14); i++) this.S.ais.push(makeAI({ kind: 'traffic', vmax: 11 + (i % 5), acc: 4, brk: 7 })); this.S.traffic.scatter(this.D.V); }
  }

  /** Real time for `seconds`, in frames this long (or as long as `frame(i)` says); until `stop` if given. */
  play(seconds: number, frame: number | ((i: number) => number) = STEP, stop?: (w: LabWorld) => boolean): this {
    for (let i = 0, t = 0; t < seconds - 1e-9 && !stop?.(this); i++) { const dt = typeof frame === 'number' ? frame : frame(i); this.opts.drift = this.drift; this.D.stepFrame(dt, NO_INPUT, this.opts); t += dt; }
    return this;
  }
  /** Until the event's results are in, or `seconds` have gone. */
  finish(seconds: number, frame?: number | ((i: number) => number)): this { return this.play(seconds, frame, w => w.results.length > 0); }

  /** Record from here on (`test`: what the run is called). A race recorded from its start can be run again from the recording. */
  record(test: string, seconds?: number): Recorder {
    const o = this.o, a = this.S.runner.active, D = this.D;
    this.rec = new Recorder(headerOf({ ...physicsHead(D), test, car: D.V.P.spec, perf: (o.cfg ?? STOCK_CFG).perf, tune: o.tune ?? TUNE_DEF, drift: !!o.drift, stage: o.stage ?? 1, event: a?.ev.id ?? null, route: a ? routeVersion(a.route) : null, seed: o.seed ?? 1, ...(a ? { grid: a.slot, round: a.round, ...(a.falseStart ? { falseStart: true } : {}), ...(a.close ? { close: true } : {}) } : {}) }), D.V, seconds, onCore(D));
    this.rec.at(this.zone.kind === 'track' ? this.zone.track.id : null); this.rec.hold(a?.state === 'count'); return D.trace = this.rec;
  }
  /** The test driver at the wheel, on the event's route or on a line of its own. */
  pilot({ route, ...o }: PilotOpts & { route?: Route } = {}): Pilot { const p = new Pilot(route ?? this.S.runner.active!.route, this.D.V, o); this.hands = w => p.drive(w.D.V); return p; }
}
