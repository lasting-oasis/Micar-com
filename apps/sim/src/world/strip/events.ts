/* Night Tuner 06-events.js — races: sprint, circuit, street X, drag, drift; outrun; results.
   A pure state machine in metres: no THREE, no DOM. Banners, sounds, racer meshes, the checkpoint mark,
   the career stage and the style rating come in through `EventFx`. Racer meshes are opaque handles;
   the renderer places them from the AI / drag-car state. Payout is not here (server side, later). */
import { clamp, makeVehicle, NO_INPUT, resetVehicle, simStats, startVehicle, stepVehicle, type Input, type Params, type Vehicle } from '../physics';
import { rnd } from '../random';
import { CATS, PALETTE, STOCK_CFG, type CarCfg, type EventDef, type EventType, type VisualCfg } from '../data';
import { STEP } from '../driver';
import { fmtTime } from '../fmtTime';
import { raceCapS, type FailWhy, type Outcome } from '../raceResult';
import { outOfTouch } from './fieldRules';
import { GRID_LANE_M, GRID_PLACES, gridPlace, type GridPlace } from './grid';
import { cpPoint, roadRoute, routePoint, routeProgress, type RoadData, type Route } from './routes';
import { Leg, clearOf, snapToRoad, snapToRoute } from './reset';
import { HUB, routeFor, trackLoaded, trackOfEvent } from './district';
import { NEAR_M } from './nav';
import { bankDrift, bendAt, DRIFT_RANK, driftSeed, freshDrift, loseDrift, planAt, planDrift, slipAt, stepDrift, type DriftPlan, type DriftState } from './drift';
import { GhostRecorder } from './ghost';
import { cutsOf, Splits, type Secs } from './splits';
import { bodyOf, makeAI, parkAI, zoneWallHash, type AI } from './ai';
import { courseOf } from './course';
import { bump, Pack, seat, type Ride, type Rides } from './racer';
import { zoneRoads } from './zone';
import { axlesOf, standOn, type GroundMap } from '../surface';
import { onLoop } from './traffic';
import { LIGHTS, NET_HOLD_S, lightsLit, soloCountLen, soloHold, usesLights } from './lights';
import { RaceTiming, SECTORS, withTiming } from './timing';
import { crossGate, gatesOf, GATE_OVER_M, type Gate } from './gates';
import { bends } from './bends';
import { CleanExits } from './cleanExits';
import { newSlip, type MarkId, type Slip } from './dragSlip';

export type { EventType };
export { raceCapS };
export { openRoad, outrunRoute, startOutrun, updateOutrun, type Outrun } from './outrun';

export type EventFx = {
  banner(txt: string, bad?: boolean, hold?: boolean): void;
  sfx(name: string): void;
  /** a racer's car; with `who` (a person in a challenge) that body style, with the name over it; else in the body `style` (none: any) */
  spawnRacerMesh(cfg: VisualCfg, who?: { style: string; name: string; meshId?: string | null }, style?: string): unknown;
  disposeMesh(m: unknown): void;
  placeCp(p: { x: number; z: number } | null, tangent?: { tx: number; tz: number }): void;
  /** the race did something, for whoever records it (lab/trace.ts): 'line' the car is on the grid, 'go' the green, 'finish' the player is over the line (v: the time; why: a run that does not count); and what the
   *  driver did beside the car's controls: 'putBack' (R; v: the seconds it stands), 'lane' (a drag; v: 1 or -1) */
  mark?(kind: 'line' | 'go' | 'finish' | 'putBack' | 'lane', v: number, why?: string): void;
  stage(): number;
  styleRating(): number;
};

/** `key`: the car in the race's timing ('me', 'r0'.., 'p:<pid>'); `best`: its best lap (s); `gap`: seconds to the leader (null: the leader, or not known) */
export type Standing = { name: string; me?: boolean; /** a drag: when the car left, seconds from the green */ rt?: number | null; ft?: number | null; s?: number; score?: number; estimated?: boolean; /** a person who left the race */ out?: boolean; key?: string; color?: string; best?: number | null; gap?: number | null; /** a person still racing whose browser has gone quiet (fieldRules.outOfTouch) */ lost?: boolean };
/** `remote`: a person in a challenge (`pid`), whose state comes from the network: never stepped, never estimated.
 *  `num`: their number (their grid place, 1 is pole); `quiet`: how long ago their newest pose was made (ms; the scene).
 *  `plan`: a computer driver's slide in a drift event (drift.ts). `px`, `pz`: where the last step left it (the line is checked from there). */
export type Racer = AI & { estimated?: boolean; remote?: boolean; pid?: string; key?: string; color?: string; num?: number; quiet?: number; plan?: DriftPlan; px?: number; pz?: number };
/** A challenge race: the field the room made, and the clock its racers share. */
export type NetField = {
  /** Everyone in this challenge drives the same stock rental. */
  meshId?: string | null;
  /** my place on the grid, 0..15 (a drag: 0..3, which names my lane) */
  slot: number;
  others: { id: string; name: string; slot: number; color: string; style: string }[];
  /** the green light, in ms on `now`'s clock; null until the server has named it */
  goAt(): number | null;
  now(): number;
};
export type DragCar = { V: Vehicle; /** its car, when it is not the old model's */ ride?: Ride; m: unknown; lane: number; s: number; ft: number | null; react: number; rt: number | null; name: string; crash: boolean; estimated?: boolean };
export type DragTraffic = { A: AI; s: number; lane: number; v: number };
export type ActiveEvent = {
  ev: EventDef; route: Route; laps: number; type: EventType; state: 'count' | 'race' | 'done'; t: number; time: number;
  racers: Racer[]; pS: number; pMax: number; pLap: number; pCp: number; wrong: number; pFt: number | null;
  results: Standing[] | null; quick: boolean; retT: number; fail: string | null; target: number;
  /** how the run ended (null while it is on), and why it failed */
  outcome: Outcome | null; why: FailWhy | null;
  /** a lap's gates in order (an open route's: all of them); the next one is gates[pCp - 1]. `line` is the finish, open to any width, for the computer's cars */
  gates: Gate[]; line: Gate | null;
  drift: DriftState;
  drag: { lane: number; trafficA: DragTraffic[]; ai: DragCar[]; dir: number; fwd: [number, number]; right: [number, number]; p0: { x: number; z: number } | null; perfSeen?: number; slip: Slip };
  startX?: number; startZ?: number; startH?: number; lastB?: string; wrongShown?: boolean;
  /** after R: the race time until which the car stands (0: it may go), and the second of it that is on the screen */
  still: number; stillN: number;
  /** the place on the road the race had got to before the car left it (R puts it there), and the race time until which the computer's cars pass through it after that */
  keptS: number; clear: number;
  /** seconds the car has been on another piece of road than that place */
  over: number;
  /** a challenge (the other cars are people), and its green light once the count has begun */
  net: NetField | null; go: number | null;
  /** a lap race's start lights: how many are on (null: a challenge still waiting for its green), seconds to the
   *  green, the hold after the fifth, and the count's whole length (for the camera's sweep). Unused by drag and drift. */
  lit: number | null; goIn: number; hold: number; countLen: number;
  /** lap, sector and gap timing for a lap race (null for drag and drift) */
  timing: RaceTiming | null;
  /** the run cut into pieces, to compare with the best (splits.ts), and the race time of the last cut */
  splits: Splits; cutAt: number;
  /** the run's trace for the next one's ghost (a solo race on a road; null in a challenge and a drag), and its grid place */
  trace: GhostRecorder | null; slot: number;
  /** which rivals a drift meets (start) */
  round: number;
  /** a sprint's splits called so far; a Street X's exits; a drag whose driver plays with false starts (a throttle down at the green is one) */
  split: number; exits: CleanExits | null; falseStart: boolean;
  /** the rivals at their wheels (null: the others are people, or a drag), and whether they race close */
  pack?: Pack | null; close?: boolean;
};
/** What a finished run leaves for the next: its value at each cut, its sectors, its grid place and its trace. */
export type RunTrace = { cuts: number[]; sec: Secs; slot: number; g?: string };
export type EventResults = { pos: number; list: Standing[]; outcome: Outcome; why: FailWhy | null; failed: string | null; type: EventType; ev: EventDef; time: number | null; score: number;
  /** null for a run without a finish */
  run?: RunTrace | null;
  /** what the event's own goal came to: a drag's slip, a sprint's splits (race times), a Street X's clean exits */
  slip?: Slip; splits?: (number | null)[]; exits?: { clean: number; of: number } };

export const DRAG_LANES = [-6, -2, 2, 6];
/** The lane each place of a challenge takes: the middle two first, so two people race side by side and nobody starts on the tarmac's edge until a third comes. */
const NET_LANES = [1, 2, 0, 3];
/** A gate is live once the car's own progress is this close to it, metres (the reach of the progress search). */
const REACH = 45;
/** A car off its own road is looked for on the next so many metres of it. */
const ACROSS = 200;
/** Progress stops this far short of a gate that has not been crossed. */
const HOLD = 1e-3;
/** After R the car stands this long while the race runs, so that no reset is quicker than the brakes, those of a heavy car with every power part and nitrous neither; and it is put this far short of the next gate (m), which it then drives through. */
export const STILL_S = 4; const SHORT = 5;
/** R can put a car right in front of another: the computer's cars pass through one that stands after it, and for so long more (s), until it is under way again. */
const UNDER_WAY = 3;
/** They pass through one who has not left the grid so long after the green too (nobody behind can be there sooner), and for so long more once that one does (s). */
const LATE = 1;
/** Beside the road (within a gate's reach of its middle, along a wall say) the place R goes back to moves on with the car; further off than this (m) at once is another piece of road, and counts once the
 *  car has been there as long as R would hold it: hopped over the grass onto the far side of a hairpin, R would stop it for nothing. */
const LEAP = 5;
/** The bodies the computer's racers drive. */
const RACER_STYLES = ['coupe', 'sports'];
/** A crossing time, to the microsecond: a lane's rounding error never splits a tie. */
const us = (t: number): number => Math.round(t * 1e6) / 1e6;
/** What the runner calls out (English ids: world/words.ts has the words): how a run failed, a drag's marks. */
export const FAIL_TXT: Record<FailWhy, string> = { engine: 'Engine blown', traffic: 'Crashed into traffic', foul: 'False start' };
const MARK_TXT: Partial<Record<MarkId, string>> = { eighth: '1/8 mile', quarter: '1/4 mile' };
const AI_NAMES = ['Rico', 'Nadia', 'Vince', 'Tam', 'Lola', 'Jet', 'Suki', 'Bram'];
const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o)) as T;

export function randomCfg(): CarCfg {
  const c = clone(STOCK_CFG); c.color = PALETTE[Math.floor(rnd() * PALETTE.length)][0];
  c.finish = (['gloss', 'metallic', 'pearl', 'candy'] as const)[rnd() * 4 | 0]; c.rim = CATS.rim.items[1 + rnd() * 5 | 0].v as CarCfg['rim']; c.rimSize = 18;
  c.spoiler = (rnd() * 5 | 0) as CarCfg['spoiler']; c.front = (rnd() * 4 | 0) as CarCfg['front']; c.rear = (rnd() * 3 | 0) as CarCfg['rear']; c.skirts = (rnd() * 3 | 0) as CarCfg['skirts'];
  c.hood = (rnd() * 4 | 0) as CarCfg['hood']; c.vinyl = (rnd() * 5 | 0) as CarCfg['vinyl']; c.vinylColor = CATS.vinylColor.items[rnd() * 7 | 0].v as string; c.tint = 2;
  if (rnd() < .5) c.neon = CATS.neon.items[1 + rnd() * 6 | 0].v as string;
  return c;
}
export function playerTopMs(P: Params): number { return simStats(P).top / 3.6; }
export function playerAccel(P: Params): number { const st = simStats(P); return st.t100 ? 100 / 3.6 / st.t100 : 3; }

/** The order: by points or by time, then by the way come so far; whoever is out of the race stands behind everyone in it. */
export function sortStandings<T extends Standing>(list: T[], type: EventType): T[] {
  const out = (p: T) => p.out ? 1 : 0;
  if (type === 'drift') return list.sort((p, q) => out(p) - out(q) || (q.score ?? 0) - (p.score ?? 0));
  return list.sort((p, q) => { if (out(p) !== out(q)) return out(p) - out(q); const pf = p.ft == null ? Infinity : p.ft, qf = q.ft == null ? Infinity : q.ft; if (pf !== qf) return pf - qf; return (q.s || 0) - (p.s || 0); });
}

export class EventRunner {
  active: ActiveEvent | null = null;
  /** ms: how far behind the clock the step being run is */
  private lag = 0;
  /** where this race's rivals got their cars (null: the old model) */
  private riding: Rides | null = null;
  /** the player's path since the last update: where the car was last seen, the seconds its steps covered, the gates it went over; how far along it is for the exits; its throttle on the grid; the leg of the circuit it is on, for R */
  private readonly at = { x: 0, z: 0 }; private tau = 0; private readonly hits: { s: number; tau: number; lap: boolean; mark?: Slip['marks'][number] }[] = []; private sx = 0; private thr = 0; private readonly leg = new Leg();
  constructor(public PV: Vehicle, public ais: AI[], public fx: EventFx, public playerParams: () => Params, public roads: () => RoadData[] = () => HUB.roads, /** what the rivals' wheels stand on, as the player's do (sim.ts) */ private ground: () => GroundMap | null = () => null, /** the rivals' cars, when the player's is not on the old model */ private rides: () => Rides | null = () => null) {}

  /** `round`: which rivals a drift meets (the same ones, sliding the same, until it changes); `slot`: the grid place of a solo race (the best run's, so that the two compare; none: any). */
  start(ev: EventDef, opts: { quick?: boolean; net?: NetField; round?: number; slot?: number; falseStart?: boolean; /** close racing: a rival far ahead of the player eases off, one far behind tries harder (racer.ts); off unless asked for, so in the lab and the tests */ close?: boolean } = {}): void {
    const PV = this.PV, fx = this.fx;
    if (this.active) this.cleanup();
    const route = routeFor(ev.id), rides = opts.net ? null : this.rides(); rides?.start(); this.riding = rides;
    const a: ActiveEvent = this.active = { ev, route, laps: ev.laps || 1, type: ev.type, state: 'count', t: 3.6, time: 0, racers: [], pS: 0, pMax: 0, pLap: 0, pCp: 1, wrong: 0, pFt: null, results: null, quick: !!opts.quick, retT: 0, fail: null, target: 0, outcome: null, why: null, gates: [], line: null,
      drift: freshDrift(), drag: { lane: 1, trafficA: [], ai: [], dir: 0, fwd: [0, 1], right: [1, 0], p0: null, slip: newSlip(route.len) }, net: opts.net ?? null, go: null, lit: null, goIn: 0, hold: 0, countLen: 0, timing: null, splits: new Splits(cutsOf(route, ev.laps)), cutAt: 0, trace: opts.net || ev.type === 'drag' ? null : new GhostRecorder(), slot: 0, round: opts.round ?? 0, split: 0, exits: null, still: 0, stillN: 0, keptS: 0, over: 0, clear: 0, falseStart: !!opts.falseStart && !opts.net && ev.type === 'drag' };
    const net = a.net, within = (slot: number, n: number) => clamp(Math.floor(slot) || 0, 0, n - 1), laneOf = (slot: number) => NET_LANES[within(slot, 4)];
    a.target = route.loop ? route.len * a.laps : route.len;
    a.timing = usesLights(ev.type) ? new RaceTiming(route.len, route.loop) : null;
    const p0 = routePoint(route, 0), fwd: [number, number] = [p0.tx, p0.tz], right: [number, number] = [-p0.tz, p0.tx]; const dir = Math.atan2(fwd[0], fwd[1]);
    const place = (lane: number, back: number) => ({ x: p0.x + right[0] * lane + fwd[0] * back, z: p0.z + right[1] * lane + fwd[1] * back });
    const st = fx.stage(); let mine: GridPlace | null = null; // the player's place on a room's grid
    // traffic
    for (const A of this.ais) { if (A.kind === 'traffic' || A.kind === 'rival') { if (ev.noTraffic || ev.type === 'drag') parkAI(A); else A.hold = false; } }
    if (ev.type === 'drag') {
      a.drag.dir = dir; a.drag.fwd = fwd; a.drag.right = right; a.drag.p0 = p0;
      a.gates = [{ x: p0.x + fwd[0] * route.len, z: p0.z + fwd[1] * route.len, tx: fwd[0], tz: fwd[1], half: Infinity }];
      // the place is drawn even when it is given, so that a race run again from its seed draws the same numbers after it
      const slots = [0, 1, 2, 3], any = Math.floor(rnd() * 4), my = net ? laneOf(net.slot) : within(opts.slot ?? any, 4); a.drag.lane = a.slot = my;
      const pp = place(DRAG_LANES[my], 0); startVehicle(PV, pp.x, pp.z, dir);
      if (net) for (const o of net.others) this.addPerson(a, o, { ...place(DRAG_LANES[laneOf(o.slot)], 0), h: dir, s: 0 });
      else for (const li of slots) {
        if (li === my) continue;
        // your own car, with a little less power in the first stage and a little more in the last: what a bottle makes up for. A car with a motor takes none: it meets its equals
        const P = { ...this.playerParams() }, k = Math.min(P.motor ? .92 + .01 * st : 2, .86 + .05 * st) + rnd() * .06; P.tqMul *= k; P.peakT *= k; const ride = rides?.drag(k), AV = ride ? ride.V : makeVehicle(P); const pp2 = place(DRAG_LANES[li], 0); startVehicle(AV, pp2.x, pp2.z, dir); if (ride) rides!.stage(ride);
        const m = fx.spawnRacerMesh(randomCfg());
        a.drag.ai.push({ V: AV, ride, m, lane: li, s: 0, ft: null, react: .15 + rnd() * .4, rt: null, name: AI_NAMES[(li * 2 + rnd() * 2) | 0], crash: false });
      }
      // lane traffic only on an event that allows it (every library event is noTraffic: closed circuits)
      const tr = ev.noTraffic ? [] : this.ais.filter(A => A.kind === 'traffic').slice(0, 6); let s = 70;
      for (const A of tr) { A.parked = false; A.hold = true; a.drag.trafficA.push({ A, s, lane: Math.floor(rnd() * 4), v: 10 + rnd() * 3 }); s += 55 + rnd() * 50; }
    } else {
      // everyone stands on the grid that follows the circuit back from the start (grid.ts): a race of people on the room's places (up to sixteen), a solo race on the first four
      const any = Math.floor(rnd() * 4), half = (trackLoaded(ev.track)?.centre.width ?? 12) / 2; a.slot = net ? within(net.slot, GRID_PLACES) : within(opts.slot ?? any, 4); mine = gridPlace(ev.id, a.slot);
      a.gates = gatesOf(route, half + GATE_OVER_M); a.line = { ...a.gates[a.gates.length - 1], half: Infinity };
      if (ev.type === 'streetx') a.exits = new CleanExits(bends(route), route.len, a.laps, half);
      startVehicle(PV, mine.x, mine.z, mine.h);
      const top = playerTopMs(PV.P), acc = playerAccel(PV.P);
      if (net) for (const o of net.others) this.addPerson(a, o, gridPlace(ev.id, o.slot));
      else for (let i = 0; i < 4; i++) {
        // its body is told from its kit, which the seed gave it: how big and heavy it is belongs to the race, and one more seeded number would make every race another
        if (i === a.slot) continue; const q = gridPlace(ev.id, i), cfg = randomCfg(), style = RACER_STYLES[cfg.front % 2], m = fx.spawnRacerMesh(cfg, undefined, style);
        const A: Racer = makeAI({ m, ...bodyOf(style), kind: 'racer', route, lane: (i % 2 ? GRID_LANE_M : -GRID_LANE_M) * .9, vmax: top * (.74 + .06 * st) * (.96 + rnd() * .08), acc: acc * 1.1, brk: 10, name: AI_NAMES[(i * 2 + rnd() * 2) | 0], hold: true });
        A.key = 'r' + i; A.color = cfg.color; A.x = A.px = q.x; A.z = A.pz = q.z; A.h = q.h; A.s = q.s; A.ft = null; A.laps = 0; A.done = false;
        if (ev.type === 'drift') { const k = a.racers.length; A.plan = planDrift(route, st, driftSeed(ev.id, st, a.round, k), (k + a.round) % DRIFT_RANK.length, ev.id); }
        a.racers.push(A); this.ais.push(A);
      }
      if (!net) { const road = zoneRoads({ kind: 'track', track: trackLoaded(trackOfEvent(ev.id))! })[0]; a.close = !!opts.close; a.pack = new Pack(courseOf(route, road.width, roadRoute(road)), a.racers.map(R => seat(R, PV.P, st, rides)), { catchUp: a.close, ground: V => standOn(V, this.ground(), axlesOf(V.P)) }); }
    }
    a.pS = mine ? mine.s : routeProgress(route, PV.x, PV.z, 0, 30).s; a.pMax = a.keptS = a.pS; a.drift.far = a.pS;
    this.at.x = PV.x; this.at.z = PV.z; this.tau = 0; this.sx = a.pS; this.hits.length = 0;
    this.placeCpMark(); fx.mark?.('line', 0);
    if (usesLights(ev.type)) {
      if (net) { a.hold = NET_HOLD_S; a.countLen = LIGHTS; } // lit stays null until the server has named the green
      else { a.hold = soloHold(rnd); a.countLen = soloCountLen(a.hold); a.goIn = a.countLen; a.lit = 0; }
    } else if (!net) { a.lastB = '3'; fx.banner('3'); fx.sfx('beep'); } // a challenge counts only once the server has named the green light
  }
  /** A person in a challenge, on their grid place: a racer this browser never drives (the scene places it from the network). */
  private addPerson(a: ActiveEvent, o: NetField['others'][number], at: GridPlace): void {
    const m = this.fx.spawnRacerMesh({ ...STOCK_CFG, color: o.color }, { style: o.style, name: o.name, meshId: a.net?.meshId });
    const A: Racer = makeAI({ m, ...bodyOf(o.style, a.net?.meshId), kind: 'racer', route: a.route, lane: 0, name: o.name, hold: true });
    A.remote = true; A.pid = o.id; A.key = 'p:' + o.id; A.color = o.color; A.num = Math.floor(o.slot) + 1; A.x = at.x; A.z = at.z; A.h = at.h; A.s = at.s; A.ft = null; A.laps = 0; A.done = false;
    a.racers.push(A); this.ais.push(A);
  }
  /** A person in the challenge is home in `ft` seconds; or (null) is out of the race, and their car leaves the track. */
  remoteDone(pid: string, ft: number | null): void {
    const a = this.active, R = a?.racers.find(r => r.remote && r.pid === pid); if (!a || !R) return;
    R.done = true; R.ft = ft; if (ft == null) parkAI(R);
    else if (R.key) a.timing?.step(R.key, Math.max(R.s, a.target), ft);   // home: their last lap ends on the line at ft
  }

  private placeCpMark(): void {
    const a = this.active; if (!a) return; const r = a.route;
    if (a.type === 'drag' || (a.state !== 'race' && a.state !== 'count')) { this.fx.placeCp(null); return; }
    const q = routePoint(r, r.cps[a.pCp % r.cps.length]);
    this.fx.placeCp(cpPoint(r, a.pCp % r.cps.length), { tx: q.tx, tz: q.tz });
  }
  private dragLat(): number { const d = this.active!.drag; return (this.PV.x - d.p0!.x) * d.right[0] + (this.PV.z - d.p0!.z) * d.right[1]; }
  private dragS(x: number, z: number): number { const d = this.active!.drag; return (x - d.p0!.x) * d.fwd[0] + (z - d.p0!.z) * d.fwd[1]; }

  /* called each physics step with the player's raw input; returns the input the car should get */
  input(I: Input, _dt: number): Input {
    const a = this.active; if (!a) return I;
    if (a.state === 'count') { this.thr = I.fwd; return Object.assign({}, I, { steer: 0, hb: false, nos: false }); }
    if (a.still) return Object.assign({}, I, { fwd: 0, back: 0, steer: 0, hb: false, nos: false });
    if (a.type === 'drag') { const S = a.drag.slip; if (S.rt == null && I.fwd > .1 && a.state === 'race') S.rt = us(a.time + this.tau); return Object.assign({}, I, { steer: 0, hb: false, manual: true }); }
    return a.type === 'streetx' && I.nos ? Object.assign({}, I, { nos: false }) : I; // Street X: no nitrous
  }
  /** After each physics step of the player's car; `hit`: the hardest contact in it, m/s. */
  postStep(dt: number, hit = 0): void {
    const a = this.active, PV = this.PV; this.leg.step(PV, this.roads()); if (!a) return;
    if (a.state === 'count') { PV.u = PV.v = PV.w = PV.vx = PV.vz = 0; PV.x = a.startX != null ? a.startX : (a.startX = PV.x); PV.z = a.startZ != null ? a.startZ : (a.startZ = PV.z); a.startH ??= PV.h; return; }
    if (a.type === 'drag' && a.state === 'race') {
      const d = a.drag; PV.h = d.dir; PV.v = 0; PV.w = 0; PV.vx = d.fwd[0] * PV.u; PV.vz = d.fwd[1] * PV.u;
      const lat = this.dragLat(), tgt = DRAG_LANES[d.lane]; const nl = lat + clamp(tgt - lat, -7 * dt, 7 * dt); PV.x += d.right[0] * (nl - lat); PV.z += d.right[1] * (nl - lat);
    }
    if (a.state !== 'race') return;
    if (a.type === 'drag' && PV.overRev > 1.5) PV.blown = true; // decided on the step, before the line is looked at
    if (!(a.type === 'drag' && PV.blown)) this.sweep(dt, hit);
    if (a.type === 'drift') this.slide(dt, hit);
  }
  /** The next gate's distance, race metres (cumulative across laps). */
  private gateS(): number {
    const a = this.active!, r = a.route; if (a.type === 'drag') return r.len;
    return a.pLap * r.len + (a.pCp < r.cps.length ? r.cps[a.pCp] : r.len);
  }
  private home(): boolean { const a = this.active!; return a.pLap >= (a.route.loop ? a.laps : 1); }
  /** R, or back at the wheel after a while away: the car stands on the road where it left it, short of the gate it has not driven through (before the start line: on its own grid place), and stays
   *  there for `still` seconds of the race. Whether there was anything to put back: not in the count, a drag, after the end, or while it stands already. */
  putBack(still = STILL_S): boolean {
    const a = this.active, V = this.PV; if (!a || a.type === 'drag' || a.state !== 'race' || a.still) return false;
    let s = Math.min(a.keptS, this.gateS() - SHORT);
    if (s <= 0 && a.startX != null) resetVehicle(V, a.startX, a.startZ!, a.startH!); else s = snapToRoute(V, a.route, s, this.room([])); // (the computer's cars pass through it, and people's always do)
    a.pS = a.pMax = a.keptS = this.sx = s; a.over = 0; this.at.x = V.x; this.at.z = V.z; a.wrong = 0; a.wrongShown = false; // (it did not drive there)
    if (a.type === 'drift') this.loseChain();
    a.still = still && a.time + still; a.clear = a.time + still + UNDER_WAY; a.stillN = 0; this.fx.mark?.('putBack', still); if (still) this.countStill();
    return true;
  }
  /** The seconds the car still stands, on the screen. */
  private countStill(): void {
    const a = this.active!, n = Math.max(0, Math.ceil(a.still - a.time - 1e-6)); if (n === a.stillN) return;
    a.stillN = n; if (!n) a.still = 0; this.fx.banner(n ? 'Back on the road · ' + n : '', false, true);
  }
  /** The car's path since it was last seen, against the gates in their order: only the next one counts. */
  private sweep(dt: number, hit: number): void {
    const a = this.active!, p = this.at, { x, z } = this.PV;
    if (a.type === 'drag') { const s0 = this.dragS(p.x, p.z), s1 = this.dragS(x, z); for (const k of a.drag.slip.marks) if (s0 < k.m && s1 >= k.m && k.t == null) this.hits.push({ s: k.m, tau: this.tau + (k.m - s0) / (s1 - s0) * dt, lap: false, mark: k }); }
    while (!this.home()) {
      const s = this.gateS(); if (a.type !== 'drag' && Math.abs(s - a.pS) > REACH) break;
      const f = crossGate(a.gates[a.pCp - 1], p.x, p.z, x, z); if (f == null) break;
      const lap = a.pCp >= a.gates.length; if (lap) { a.pLap++; a.pCp = 1; } else a.pCp++;
      this.hits.push({ s, tau: this.tau + f * dt, lap });
    }
    if (a.exits) { // a Street X's exits
      this.sx = routeProgress(a.route, x, z, this.sx, 6).s; const q = routePoint(a.route, this.sx);
      if (a.exits.step(Math.min(this.sx, this.home() ? a.target : this.gateS() - HOLD), (x - q.x) * -q.tz + (z - q.z) * q.tx, hit)) this.fx.sfx('ok');
    }
    this.tau += dt; p.x = x; p.z = z;
  }
  /** The gates crossed since the last update, on the race clock; the time of the finish when one of them was it. */
  private crossed(dt: number, t0: number): number | null {
    const a = this.active!, H = this.hits;
    if (this.tau === 0 && !(a.type === 'drag' && this.PV.blown)) this.sweep(dt, this.PV.hit); // moved without a step (a test); an engine that went in the last step ends its run short of the line
    let end: number | null = null;
    for (const h of H) {
      const t = us(Math.max(t0, a.time - (this.tau - h.tau)));
      if (h.mark) { h.mark.t = t; const say = MARK_TXT[h.mark.id]; if (say) this.fx.banner(say + ' · ' + (t - (a.drag.slip.rt ?? 0)).toFixed(2)); continue; }
      const last = this.home() && h === H[H.length - 1];
      a.timing?.step('me', last ? a.target : h.s, t);
      if (last) end = t; else { if (h.lap) this.fx.banner('Lap ' + (a.pLap + 1) + '/' + a.laps); this.fx.sfx('cp'); }
    }
    if (H.length && end == null) this.placeCpMark();
    this.tau = 0; H.length = 0;
    return end;
  }
  dragLane(dir: -1 | 1): void { const a = this.active; if (!a || a.type !== 'drag' || a.state !== 'race') return; a.drag.lane = clamp(a.drag.lane + dir, 0, 3); this.fx.mark?.('lane', dir); }

  /** One physics step of the event. `behind`: how long before now the step ended (s): a challenge's clock is the room's, read at the step's own time. */
  update(dt: number, behind = 0): void {
    const a = this.active, fx = this.fx; if (!a) return;
    this.lag = behind * 1000;
    if (a.state === 'count') {
      if (usesLights(a.type)) { this.countLights(dt); return; }
      let n: number, off: boolean;
      if (a.net) {
        // a challenge: everyone's count ends at the one instant the server named, whatever this browser's frame rate
        const g = a.net.goAt(); if (g == null) return;   // on the grid, the others still loading
        const ms = g - (a.net.now() - this.lag); if (ms > 3000) return; // named, but the count is three seconds long
        a.go = g; a.t = .6 + ms / 1000; n = Math.ceil(ms / 1000); off = ms <= 0;
      } else { a.t -= dt; n = Math.ceil(a.t - .6); off = a.t <= .6; }
      const txt = n >= 1 ? String(n) : 'GO'; if (txt !== a.lastB) { a.lastB = txt; fx.banner(txt); fx.sfx(n >= 1 ? 'beep' : 'go'); }
      if (off) { a.state = 'race'; a.time = 0; for (const r of a.racers) r.hold = false; this.placeCpMark(); fx.mark?.('go', 0); if (a.falseStart && this.thr > .1) this.finish('failed', null, 'foul'); }
      return;
    }
    if (a.state === 'race') {
      // a challenge is timed on the wall clock from the shared green light: a pause or a slow frame costs real time
      const t0 = a.time, cap = a.net ? Infinity : raceCapS(a.target); a.time = a.net && a.go != null ? (a.net.now() - this.lag - a.go) / 1000 : a.time + dt; // a challenge is closed by its room, not by a cap here
      a.trace?.step(a.time, this.PV.x, this.PV.z, this.PV.h); if (a.still) this.countStill();
      const end = this.crossed(dt, t0); if ((end ?? a.time) > cap) return this.finish('timedOut', null);
      if (a.type === 'drag') this.updateDrag(dt, end); else this.updateRace(dt, end); return;
    }
    if (a.state === 'done') { this.stepPack(dt); a.retT += dt; if (a.retT > 1.4 && !a.results) this.results(); }
  }
  /** A lap race's count: the lights come on one a second and never go back; all out is the green. */
  private countLights(dt: number): void {
    const a = this.active!, fx = this.fx;
    if (a.net) {
      const g = a.net.goAt(); if (g == null) return;      // on the grid, the others still loading
      const ms = g - (a.net.now() - this.lag); if (ms > LIGHTS * 1000) return; // named, but the lights take five seconds
      a.go = g; a.goIn = ms / 1000;
    } else a.goIn -= dt;
    const was = a.lit ?? 0, lit = Math.max(was, lightsLit(a.goIn, a.hold));
    if (lit > was) fx.sfx('beep');
    a.lit = lit;
    if (a.goIn <= 0) { a.state = 'race'; a.time = 0; a.lit = 0; for (const r of a.racers) r.hold = false; this.placeCpMark(); fx.mark?.('go', 0); fx.sfx('go'); }
  }
  /** How far along the route the car is, whatever gates it took: the nearest point within REACH of where it was; for a car off that road and on a
   *  later piece of it, the point there (Harbour's hairpin has no wall inside). The gates say what of it counts. `off`: how far from the road's middle that is. */
  private off = 0;
  private along(dt: number): number {
    const a = this.active!, { x, z, u } = this.PV, half = a.gates[0].half, q = routeProgress(a.route, x, z, a.pS + u * dt, REACH); this.off = q.d; if (q.d <= half) return q.s;
    const on = routeProgress(a.route, x, z, a.pS + REACH + ACROSS / 2, ACROSS / 2); if (on.d >= half) return q.s; this.off = on.d; return on.s;
  }
  /** `end`: when the player crossed the finish, if they did in this step. The others are moved up to the same instant first, so a photo finish is in crossing order. */
  private updateRace(dt: number, end: number | null): void {
    const a = this.active!, fx = this.fx;
    // progress never runs past a gate that has not been crossed: sectors, standings and R all stay behind it. A place read across a gap beyond one moves
    // nothing. R goes back to where the road was left: over the grass to another piece of it is no way on until the car has been on that for a while
    const next = end != null ? a.target : this.gateS(), raw = this.along(dt), half = a.gates[0].half;
    if (raw <= next || raw - a.pS <= REACH) a.pS = Math.min(raw, next - HOLD);
    const near = Math.abs(raw - a.keptS) < LEAP; a.over = near || this.off > half ? 0 : a.over + dt;
    if (raw <= next && this.off <= half && (near || a.over > STILL_S && this.off <= half - GATE_OVER_M)) a.keptS = a.pS;
    this.sx = raw;
    if (a.pS > a.pMax) a.pMax = a.pS;
    a.timing?.step('me', a.pS, a.time); if (end == null && a.splits.step(a.pS, this.worth())) a.cutAt = a.time;
    this.callSplit();
    // past a gate it went round, or on the way back (behind the line of a road that is no loop there is no progress to lose: there it is the way from its grid place)
    const missed = raw - next > 14, behind = !a.route.loop && a.pS <= 0 && a.startX != null && Math.hypot(this.PV.x - a.startX, this.PV.z - a.startZ!) > 14; a.wrong = missed || ((a.pMax - a.pS > 14 || behind) && this.goingBack()) ? a.wrong + dt : 0;
    if (a.wrong > .6 && !a.wrongShown) { a.wrongShown = true; fx.banner(missed ? 'Checkpoint missed' : 'Wrong way', true, true); } else if (a.wrong <= 0 && a.wrongShown) { a.wrongShown = false; fx.banner(''); }
    this.stepPack(dt);
    for (const R of a.racers) {
      if (R.done) continue;
      if (R.remote) continue; // a person: placed from the network once a frame (people)
      const f = R.s > a.target - REACH ? crossGate(a.line!, R.px ?? R.x, R.pz ?? R.z, R.x, R.z) : null; R.px = R.x; R.pz = R.z;
      if (f != null) { R.done = true; R.ft = us(a.time - dt * (1 - f)); }
      if (R.key) a.timing?.step(R.key, f != null ? a.target : Math.min(R.s, a.target - HOLD), R.ft ?? a.time); // home: its last lap ends on the line
      if (R.plan) { R.score = planAt(R.plan, a.pMax); R.slip = slipAt(R.plan, R.s); } // what its slide is worth as far as the player has come: the two are always compared at the same place
    }
    if (end != null) this.finish('finished', end);
  }
  /** The computer's racers: at their wheels, and moved apart as bodies are when one runs into another. One still on its grid place a moment after the green
   *  stands as after R: a car's length behind it there is no way round. */
  private stepPack(dt: number): void {
    const a = this.active!, V = this.PV; if (!a.pack) return;
    if (a.time > LATE && Math.abs(V.u) < .5 && a.startX != null && Math.hypot(V.x - a.startX, V.z - a.startZ!) < .5) a.clear = Math.max(a.clear, a.time + LATE);
    a.pack.step(dt, { V, s: a.pS }); bump(a.racers); this.riding?.tow();
  }
  /** Whether the car is driving back along the route, or stands facing that way: one that has turned round again is told no more. */
  private goingBack(): boolean {
    const { vx, vz, h } = this.PV, p = routePoint(this.active!.route, this.active!.pS), v = vx * p.tx + vz * p.tz;
    return Math.abs(v) > 1 ? v < 0 : Math.sin(h) * p.tx + Math.cos(h) * p.tz < 0;
  }
  /** A sprint's splits are called as they come, with the gap to the best rival so far. */
  private callSplit(): void {
    const a = this.active!, T = a.timing, k = a.split + 1, mine = a.route.loop || k >= SECTORS ? null : T?.split('me', k) ?? null; if (!T || mine == null) return;
    a.split = k; const rival = Math.min(...a.racers.map(R => T.split(R.key ?? '', k) ?? Infinity));
    this.fx.banner('Split ' + k + ' · ' + fmtTime(mine) + (rival < Infinity ? ' · ' + (mine >= rival ? '+' : '-') + Math.abs(mine - rival).toFixed(2) : ''));
  }
  /** The people in a challenge were just placed from the network: how far they have come goes into the timing, as of now. */
  people(): void {
    const a = this.active; if (!a?.net || a.go == null || a.state !== 'race') return;
    const t = (a.net.now() - a.go) / 1000;
    for (const R of a.racers) if (R.remote && !R.done && R.key) a.timing?.step(R.key, R.s, t);
  }
  /** The run is over: at the line, `t` seconds from the green; or without a time, out of time or failed (`why`). */
  private finish(outcome: Outcome, t: number | null, why: FailWhy | null = null): void {
    const a = this.active!, fx = this.fx, home = outcome === 'finished', drag = a.type === 'drag';
    a.outcome = outcome; a.why = why; a.pFt = t; a.fail = home ? null : why ? FAIL_TXT[why] : 'Out of time'; a.state = 'done'; a.retT = 0;
    fx.mark?.('finish', t ?? a.time, a.fail ?? undefined); fx.placeCp(null); fx.banner(a.fail ?? 'Finish', !home, drag || !home); if (home) fx.sfx('finish'); else if (!why) fx.sfx('no');
    // a car still out gets a guess at its time, marked as one (after a timeout it has none: it did not finish either)
    if (outcome !== 'timedOut' && why !== 'foul') {
      for (const o of a.drag.ai) if (o.ft == null) { o.ft = us(a.time + Math.max(0, a.route.len - o.s) / Math.max(10, Math.abs(o.V.u))); o.estimated = true; }
      for (const R of a.racers) if (!R.remote && R.ft == null) { R.ft = us(a.time + Math.max(0, a.target - R.s) / Math.max(6, R.s / Math.max(1, a.time))); R.estimated = true; }
    }
    if (!drag) {
      for (const A of this.ais) if (A.kind === 'traffic' || A.kind === 'rival') A.hold = false;
    }
    if (a.type === 'drift') { if (bankDrift(a.drift)) fx.sfx('ok'); for (const R of a.racers) if (R.plan) { R.score = R.plan.total; R.slip = 0; } }
    if (t != null) a.splits.home(a.type === 'drift' ? a.drift.score : t);
    a.trace?.close();
    this.onFinish?.(a);
  }
  /** What the run is worth so far: its time, or a drift's points with the chain that is on. */
  private worth(): number { const a = this.active!, D = a.drift; return a.type === 'drift' ? D.score + Math.round(D.cur * D.mult) : a.time; }
  /** A drift, each physics step: what the slide gains along the route (drift.ts). Per step, so that no frame rate changes a score. */
  private slide(dt: number, hit: number): void {
    const a = this.active!, PV = this.PV, D = a.drift, fx = this.fx, { s } = routeProgress(a.route, PV.x, PV.z, a.pS, 6), p = routePoint(a.route, s);
    const what = stepDrift(D, { s, u: PV.u, vs: PV.vx * p.tx + PV.vz * p.tz, beta: PV.beta, bend: bendAt(a.route, s), hit, moved: Math.hypot(PV.vx, PV.vz) * dt }, dt);
    if (what === 'crash') { this.loseChain(); fx.banner('Crash: drift lost', true); fx.sfx('no'); }
    else if (what === 'bank' && D.lastBank) { fx.sfx('ok'); fx.banner('+' + D.lastBank.toLocaleString('en-US') + (D.lastMult > 1 ? '  x' + D.lastMult : '')); }
  }
  /** The chain that is on is worth nothing (a wall, R), nor is it in the sectors it was counted into on the way. */
  private loseChain(): void { const { drift: D, splits } = this.active!; loseDrift(D); splits.lose(D.score); }
  private updateDrag(dt: number, end: number | null): void {
    const a = this.active!, d = a.drag, PV = this.PV, fx = this.fx, p0 = d.p0!;
    const s = this.dragS(PV.x, PV.z); a.pS = s;
    if (end == null && (PV.blown || PV.overRev > 1.5)) { PV.blown = true; fx.sfx('no'); return this.finish('failed', null, 'engine'); }
    const lat = this.dragLat();
    for (const t of d.trafficA) {
      t.s += t.v * dt; const p = { x: p0.x + d.fwd[0] * t.s + d.right[0] * DRAG_LANES[t.lane], z: p0.z + d.fwd[1] * t.s + d.right[1] * DRAG_LANES[t.lane] }; t.A.x = p.x; t.A.z = p.z; t.A.h = d.dir; t.A.v = t.v;
      if (Math.abs(t.s - s) < 4.4 && Math.abs(DRAG_LANES[t.lane] - lat) < 2.3 && !a.fail) { fx.sfx('crash'); PV.u *= .2; PV.vx = d.fwd[0] * PV.u; PV.vz = d.fwd[1] * PV.u; return this.finish('failed', null, 'traffic'); }
    }
    // the computer's cars run on whole physics steps however long `dt` is (the game's is one step; a test's may be a frame)
    const n = dt > 0 ? Math.max(1, Math.round(dt / STEP)) : 0, h = n ? dt / n : 0;
    for (const o of d.ai) for (let i = 0; i < n && o.ft == null; i++) {
      const AV = o.V, s0 = o.s; o.react -= h; const I: Input = Object.assign({}, NO_INPUT, { fwd: o.react <= 0 ? 1 : 0, manual: true, shiftUp: AV.rpm > AV.P.redline * .95 && AV.shift <= 0, nos: o.s > 60 && AV.gear >= 3 }); if (I.fwd && o.rt == null) o.rt = us(a.time - dt + i * h);
      if (o.ride) o.ride.step(AV, o.react <= 0 ? I : { ...I, fwd: 1 }, h, o.react > 0); else stepVehicle(AV, I, h, false); AV.h = d.dir; AV.v = 0; AV.w = 0; AV.vx = d.fwd[0] * AV.u; AV.vz = d.fwd[1] * AV.u; o.s = this.dragS(AV.x, AV.z);
      AV.x = p0.x + d.fwd[0] * o.s + d.right[0] * DRAG_LANES[o.lane]; AV.z = p0.z + d.fwd[1] * o.s + d.right[1] * DRAG_LANES[o.lane];
      if (o.s >= a.route.len) o.ft = us(a.time - dt + (i + (a.route.len - s0) / (o.s - s0)) * h);
    }
    if (PV.perfectN !== (d.perfSeen || 0)) { d.perfSeen = PV.perfectN; fx.banner('Perfect shift'); fx.sfx('perfect'); }
    if (end != null) return this.finish('finished', end);
    if (a.splits.step(s, a.time)) a.cutAt = a.time;
  }

  standings(): Standing[] {
    const a = this.active; if (!a) return []; let list: Standing[]; const gone = (r: { done: boolean; ft: number | null }) => r.done && r.ft == null ? { out: true } : {}; // a person who left the race
    if (a.type === 'drag') list = [{ name: 'You', me: true, ft: a.pFt, s: a.pS, rt: a.drag.slip.rt }, ...a.drag.ai.map(o => ({ name: o.name, ft: o.ft, s: o.s, estimated: o.estimated, rt: o.rt })), ...a.racers.map(r => ({ name: r.name, ft: r.ft, s: r.s, ...gone(r) }))];
    else if (a.type === 'drift') list = [{ name: 'You', me: true, score: Math.round(a.drift.score + a.drift.cur * a.drift.mult) }, ...a.racers.map(r => ({ name: r.name, score: Math.round(r.score), ...gone(r) }))];
    else list = [{ name: 'You', me: true, ft: a.pFt, s: a.pS, key: 'me' }, ...a.racers.map(r => ({ name: r.name, ft: r.ft, s: r.s, estimated: r.estimated, key: r.key, color: r.color, lost: outOfTouch(r.quiet, r.done), ...gone(r) }))];
    const sorted = sortStandings(list, a.type); if (a.outcome && a.outcome !== 'finished') sorted.push(...sorted.splice(sorted.findIndex(p => p.me), 1)); // a run without a finish is behind everyone
    return a.timing ? withTiming(sorted, a.timing, a.time) : sorted;
  }
  /* showResults without the DOM and the payout: freezes the standings once and reports them */
  results(): EventResults | null {
    const a = this.active; if (!a) return null;
    if (!a.results) { a.results = this.standings(); this.fx.banner(''); }
    const list = a.results; const pos = list.findIndex(p => p.me) + 1;
    return { pos, list, outcome: a.outcome ?? 'withdrawn', why: a.why, failed: a.fail, type: a.type, ev: a.ev, time: a.pFt, score: list.find(p => p.me)?.score ?? 0, run: this.trace(),
      ...(a.type === 'drag' ? { slip: a.drag.slip } : {}), ...(a.type === 'sprint' && a.timing ? { splits: Array.from({ length: SECTORS - 1 }, (_, i) => a.timing!.split('me', i + 1)) } : {}), ...(a.exits ? { exits: { clean: a.exits.clean, of: a.exits.of } } : {}) };
  }
  private trace(): RunTrace | null {
    const a = this.active!, sec = a.pFt === null ? null : a.splits.secs(); if (!sec) return null;
    return { cuts: a.splits.at.slice(), sec, slot: a.slot, ...(a.trace ? { g: a.trace.encode() } : {}) };
  }
  /** Called once when the player's run ends, at the line or by failing (a blown engine): before the pause that precedes the results. */
  onFinish?: (a: ActiveEvent) => void;
  /** Called once when a live event ends without results (R, leaving the Strip, a new start): the server drops its entry. */
  onAbandon?: (ev: EventDef) => void;
  /** Called instead when the driver goes between the end of the run and its results (1.4 s): the run is over, and it counts. */
  onLate?: (r: EventResults) => void;
  /** Called once whenever a live event ends (every path goes through cleanup): the scene drops its route ribbon. */
  onCleanup?: () => void;
  cleanup(): void {
    const a = this.active; if (!a) return;
    if (!a.results) { if (a.state === 'done' && !a.net) this.onLate?.(this.results()!); else this.onAbandon?.(a.ev); }
    for (const R of a.racers) { const i = this.ais.indexOf(R); if (i >= 0) this.ais.splice(i, 1); this.fx.disposeMesh(R.m); }
    for (const o of a.drag.ai) this.fx.disposeMesh(o.m);
    for (const A of this.ais) { if (A.kind === 'traffic' || A.kind === 'rival') { A.parked = false; A.trip = undefined; A.rest = 0; } A.hold = false; } // the traffic sets off again (traffic.ts), out of a portal
    this.riding?.start(); this.riding = null; this.fx.placeCp(null); this.fx.banner(''); this.active = null;
    this.onCleanup?.();
  }
  quit(): void { this.cleanup(); this.toRoad(); }
  /** With no event on: onto the nearest road, with room to every car around it (reset.ts). */
  toRoad(): void { snapToRoad(this.PV, this.roads(), this.room(this.ais.filter(A => !A.parked)), this.leg); }
  /** Where the player's car has room to stand, among the walls and these cars. */
  private room(others: readonly AI[]): (x: number, z: number, h: number) => boolean { return clearOf(this.PV.P.hull, zoneWallHash(), others); }
}

/** How far the count has run, 0..1, for the camera's sweep along the route before the start. */
export function countProgress(a: ActiveEvent): number {
  if (!usesLights(a.type)) return (3.6 - a.t) / 3;
  if (a.lit == null || a.countLen <= 0) return 0;
  return clamp(1 - a.goIn / a.countLen, 0, 1);
}
/** Whether the count has begun (a challenge waits for the server's green before it does). */
export function countBegun(a: ActiveEvent): boolean { return usesLights(a.type) ? a.lit !== null : a.lastB !== undefined; }

/* ---- free roam: markers, outrun. The caller skips these while an event or an outrun is running. ---- */
export function nearEvent(PV: Vehicle, markers: { ev: EventDef; x: number; z: number }[], stage: number): EventDef | null {
  for (const m of markers) { if (m.ev.stage > stage) continue; if (Math.hypot(PV.x - m.x, PV.z - m.z) < NEAR_M) return m.ev; }
  return null;
}
/** The rival an outrun is offered with: within 32 m, out on the loop and going the player's way. One coming the other way is as far ahead as it takes to turn round. */
export function nearRival(PV: { x: number; z: number; h: number }, ais: AI[]): AI | null {
  for (const A of ais) { if (A.kind !== 'rival' || A.parked || A.cool > 0 || (A.trip && !onLoop(A)) || Math.cos(A.h - PV.h) <= 0) continue; if (Math.hypot(PV.x - A.x, PV.z - A.z) < 32) return A; }
  return null;
}
