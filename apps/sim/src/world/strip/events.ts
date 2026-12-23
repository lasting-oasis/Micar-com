/* Night Tuner 06-events.js — races: sprint, circuit, street X, drag, drift; outrun; results.
   A pure state machine in metres: no THREE, no DOM. Banners, sounds, racer meshes, the checkpoint mark,
   the career stage and the style rating come in through `EventFx`. Racer meshes are opaque handles;
   the renderer places them from the AI / drag-car state. Payout is not here (server side, later). */
import { clamp, makeVehicle, NO_INPUT, simStats, startVehicle, stepVehicle, type Input, type Params, type Vehicle } from '../physics';
import { rnd } from '../random';
import { CATS, PALETTE, STOCK_CFG, type CarCfg, type EventDef, type EventType, type VisualCfg } from '../data';
import { cpPoint, routePoint, routeProgress, snapToRoad, type RoadData, type Route } from './routes';
import { HUB, routeFor } from './district';
import { hubPoint } from './roadGraph';
import { bankDrift, DRIFT_RANK, driftSeed, freshDrift, planAt, planDrift, slipAt, stepDrift, type DriftPlan, type DriftState } from './drift';
import { GhostRecorder } from './ghost';
import { cutsOf, Splits, type Secs } from './splits';
import { makeAI, parkAI, separateAIs, setWander, stepAI, type AI } from './ai';
import { LIGHTS, NET_HOLD_S, lightsLit, soloCountLen, soloHold, usesLights } from './lights';
import { RaceTiming, withTiming } from './timing';

export type { EventType };
export { openRoad, outrunRoute, startOutrun, updateOutrun, type Outrun } from './outrun';

export type EventFx = {
  banner(txt: string, bad?: boolean, hold?: boolean): void;
  sfx(name: string): void;
  /** a racer's car; with `who` (a person in a challenge) that body style, with the name over it */
  spawnRacerMesh(cfg: VisualCfg, who?: { style: string; name: string; meshId?: string | null }): unknown;
  disposeMesh(m: unknown): void;
  placeCp(p: { x: number; z: number } | null, tangent?: { tx: number; tz: number }): void;
  /** the race did something, for whoever records it (lab/trace.ts): 'line' the car is on the grid, 'go' the green, 'finish' the player is over the line (v: the time; why: a run that does not count) */
  mark?(kind: 'line' | 'go' | 'finish', v: number, why?: string): void;
  stage(): number;
  styleRating(): number;
};

/** `key`: the car in the race's timing ('me', 'r0'.., 'p:<pid>'); `best`: its best lap (s); `gap`: seconds to the leader (null: the leader, or not known) */
export type Standing = { name: string; me?: boolean; ft?: number | null; s?: number; score?: number; estimated?: boolean; key?: string; color?: string; best?: number | null; gap?: number | null };
/** `remote`: a person in a challenge (`pid`), whose state comes from the network: never stepped, never estimated. */
/** `plan`: a computer driver's slide in a drift event (drift.ts). */
export type Racer = AI & { estimated?: boolean; remote?: boolean; pid?: string; key?: string; color?: string; plan?: DriftPlan };
/** A challenge race: the field the room made, and the clock its racers share. */
export type NetField = {
  /** Everyone in this challenge drives the same stock rental. */
  meshId?: string | null;
  /** my place on the grid, 0..3 (a drag: my lane) */
  slot: number;
  others: { id: string; name: string; slot: number; color: string; style: string }[];
  /** the green light, in ms on `now`'s clock; null until the server has named it */
  goAt(): number | null;
  now(): number;
};
export type DragCar = { V: Vehicle; m: unknown; lane: number; s: number; ft: number | null; react: number; name: string; crash: boolean; estimated?: boolean };
export type DragTraffic = { A: AI; s: number; lane: number; v: number };
export type ActiveEvent = {
  ev: EventDef; route: Route; laps: number; type: EventType; state: 'count' | 'race' | 'done'; t: number; time: number;
  racers: Racer[]; pS: number; pMax: number; pLap: number; pCp: number; wrong: number; pFt: number | null;
  results: Standing[] | null; quick: boolean; retT: number; fail: string | null; target: number;
  drift: DriftState;
  drag: { lane: number; trafficA: DragTraffic[]; ai: DragCar[]; dir: number; fwd: [number, number]; right: [number, number]; p0: { x: number; z: number } | null; perfSeen?: number };
  startX?: number; startZ?: number; lastB?: string; wrongShown?: boolean;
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
};
/** What a finished run leaves for the next: its value at each cut, its sectors, its grid place and its trace. */
export type RunTrace = { cuts: number[]; sec: Secs; slot: number; g?: string };
export type EventResults = { pos: number; list: Standing[]; failed: string | null; type: EventType; ev: EventDef; time: number | null; score: number;
  /** null for a run without a finish */
  run?: RunTrace | null };

export const DRAG_LANES = [-6, -2, 2, 6];
/** The lane each place of a challenge takes: the middle two first, so two people race side by side and nobody starts on the tarmac's edge until a third comes. */
const NET_LANES = [1, 2, 0, 3];
/** A race (not a drift) auto-finishes after this many seconds: the larger of 600 s and 60 s plus 1 s per 8 m of the event (Ardennes GP, 13.9 km: about 30 min). */
export function raceCapS(targetM: number): number { return Math.max(600, 60 + targetM / 8); }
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

export function sortStandings<T extends Standing>(list: T[], type: EventType): T[] {
  if (type === 'drift') list.sort((p, q) => (q.score ?? 0) - (p.score ?? 0));
  else list.sort((p, q) => { const pf = p.ft == null ? Infinity : p.ft, qf = q.ft == null ? Infinity : q.ft; if (pf !== qf) return pf - qf; return (q.s || 0) - (p.s || 0); });
  return list;
}

export class EventRunner {
  active: ActiveEvent | null = null;
  /** ms: how far behind the clock the step being run is */
  private lag = 0;
  constructor(public PV: Vehicle, public ais: AI[], public fx: EventFx, public playerParams: () => Params, public roads: () => RoadData[] = () => HUB.roads) {}

  /** `round`: which rivals a drift meets (the same ones, sliding the same, until it changes); `slot`: the grid place of a solo race (the best run's, so that the two compare; none: any). */
  start(ev: EventDef, opts: { quick?: boolean; net?: NetField; round?: number; slot?: number } = {}): void {
    const PV = this.PV, fx = this.fx;
    if (this.active) this.cleanup();
    const route = routeFor(ev.id);
    const a: ActiveEvent = this.active = { ev, route, laps: ev.laps || 1, type: ev.type, state: 'count', t: 3.6, time: 0, racers: [], pS: 0, pMax: 0, pLap: 0, pCp: 1, wrong: 0, pFt: null, results: null, quick: !!opts.quick, retT: 0, fail: null, target: 0,
      drift: freshDrift(), drag: { lane: 1, trafficA: [], ai: [], dir: 0, fwd: [0, 1], right: [1, 0], p0: null }, net: opts.net ?? null, go: null, lit: null, goIn: 0, hold: 0, countLen: 0, timing: null, splits: new Splits(cutsOf(route, ev.laps)), cutAt: 0, trace: opts.net || ev.type === 'drag' ? null : new GhostRecorder(), slot: 0, round: opts.round ?? 0 };
    const net = a.net, gridOf = (slot: number) => clamp(Math.floor(slot) || 0, 0, 3);
    a.target = route.loop ? route.len * a.laps : route.len;
    a.timing = usesLights(ev.type) ? new RaceTiming(route.len, route.loop) : null;
    const p0 = routePoint(route, 0), fwd: [number, number] = [p0.tx, p0.tz], right: [number, number] = [-p0.tz, p0.tx]; const dir = Math.atan2(fwd[0], fwd[1]);
    const place = (lane: number, back: number) => ({ x: p0.x + right[0] * lane + fwd[0] * back, z: p0.z + right[1] * lane + fwd[1] * back });
    const st = fx.stage();
    // traffic
    for (const A of this.ais) { if (A.kind === 'traffic' || A.kind === 'rival') { if (ev.noTraffic || ev.type === 'drag') parkAI(A); else A.hold = false; } }
    if (ev.type === 'drag') {
      a.drag.dir = dir; a.drag.fwd = fwd; a.drag.right = right; a.drag.p0 = p0;
      // the place is drawn even when it is given, so that a race run again from its seed draws the same numbers after it
      const slots = [0, 1, 2, 3], any = Math.floor(rnd() * 4), my = net ? NET_LANES[gridOf(net.slot)] : gridOf(opts.slot ?? any); a.drag.lane = a.slot = my;
      const pp = place(DRAG_LANES[my], 0); startVehicle(PV, pp.x, pp.z, dir);
      if (net) for (const o of net.others) this.addPerson(a, o, place(DRAG_LANES[NET_LANES[gridOf(o.slot)]], 0), dir);
      else for (const li of slots) {
        if (li === my) continue;
        const P = { ...this.playerParams() }; P.tqMul *= (.86 + .05 * st + rnd() * .06); P.peakT *= P.tqMul; const AV = makeVehicle(P); const pp2 = place(DRAG_LANES[li], 0); startVehicle(AV, pp2.x, pp2.z, dir);
        const m = fx.spawnRacerMesh(randomCfg());
        a.drag.ai.push({ V: AV, m, lane: li, s: 0, ft: null, react: .15 + rnd() * .4, name: AI_NAMES[(li * 2 + rnd() * 2) | 0], crash: false });
      }
      // lane traffic only on an event that allows it (every library event is noTraffic: closed circuits)
      const tr = ev.noTraffic ? [] : this.ais.filter(A => A.kind === 'traffic').slice(0, 6); let s = 70;
      for (const A of tr) { A.parked = false; A.hold = true; a.drag.trafficA.push({ A, s, lane: Math.floor(rnd() * 4), v: 10 + rnd() * 3 }); s += 55 + rnd() * 50; }
    } else {
      const slots = [[-3, 0], [3, 0], [-3, -8], [3, -8]], any = Math.floor(rnd() * 4), my = a.slot = gridOf(net ? net.slot : opts.slot ?? any);
      const pp = place(slots[my][0], slots[my][1]); startVehicle(PV, pp.x, pp.z, dir);
      const top = playerTopMs(PV.P), acc = playerAccel(PV.P);
      if (net) for (const o of net.others) { const sl = slots[gridOf(o.slot)]; this.addPerson(a, o, place(sl[0], sl[1]), dir); }
      else slots.forEach((sl, i) => {
        if (i === my) return; const cfg = randomCfg(), m = fx.spawnRacerMesh(cfg);
        const A: Racer = makeAI({ m, kind: 'racer', route, lane: sl[0] * .9, vmax: top * (.74 + .06 * st) * (.96 + rnd() * .08), acc: acc * 1.1, brk: 10, name: AI_NAMES[(i * 2 + rnd() * 2) | 0], hold: true });
        A.key = 'r' + i; A.color = cfg.color;
        const q = place(sl[0], sl[1]); A.x = q.x; A.z = q.z; A.h = dir; A.s = routeProgress(route, A.x, A.z, 0, 30).s; A.ft = null; A.laps = 0; A.done = false;
        if (ev.type === 'drift') { const k = a.racers.length; A.plan = planDrift(route, st, driftSeed(ev.id, st, a.round, k), (k + a.round) % DRIFT_RANK.length); }
        a.racers.push(A); this.ais.push(A);
      });
    }
    a.pS = routeProgress(route, PV.x, PV.z, 0, 30).s; a.pMax = a.pS; a.drift.far = a.pS;
    this.placeCpMark(); fx.mark?.('line', 0);
    if (usesLights(ev.type)) {
      if (net) { a.hold = NET_HOLD_S; a.countLen = LIGHTS; } // lit stays null until the server has named the green
      else { a.hold = soloHold(rnd); a.countLen = soloCountLen(a.hold); a.goIn = a.countLen; a.lit = 0; }
    } else if (!net) { a.lastB = '3'; fx.banner('3'); fx.sfx('beep'); } // a challenge counts only once the server has named the green light
  }
  /** A person in a challenge, on their grid place: a racer this browser never drives (the scene places it from the network). */
  private addPerson(a: ActiveEvent, o: NetField['others'][number], at: { x: number; z: number }, dir: number): void {
    const m = this.fx.spawnRacerMesh({ ...STOCK_CFG, color: o.color }, { style: o.style, name: o.name, meshId: a.net?.meshId });
    const A: Racer = makeAI({ m, kind: 'racer', route: a.route, lane: 0, name: o.name, hold: true });
    A.remote = true; A.pid = o.id; A.key = 'p:' + o.id; A.color = o.color; A.x = at.x; A.z = at.z; A.h = dir;
    A.s = a.type === 'drag' ? 0 : routeProgress(a.route, A.x, A.z, 0, 30).s; A.ft = null; A.laps = 0; A.done = false;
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
    if (a.state === 'count') { const J = Object.assign({}, I, { steer: 0, hb: false, nos: false }); J.fwd = I.fwd; return J; }
    if (a.type === 'drag') { const J = Object.assign({}, I, { steer: 0, hb: false, manual: true }); return J; }
    return I;
  }
  /** After each physics step of the player's car; `hit`: the hardest contact in it, m/s. */
  postStep(dt: number, hit = 0): void {
    const a = this.active, PV = this.PV; if (!a) return;
    if (a.state === 'count') { PV.u = PV.v = PV.w = PV.vx = PV.vz = 0; PV.x = a.startX != null ? a.startX : (a.startX = PV.x); PV.z = a.startZ != null ? a.startZ : (a.startZ = PV.z); return; }
    if (a.type === 'drag' && a.state === 'race') {
      const d = a.drag; PV.h = d.dir; PV.v = 0; PV.w = 0; PV.vx = d.fwd[0] * PV.u; PV.vz = d.fwd[1] * PV.u;
      const lat = this.dragLat(), tgt = DRAG_LANES[d.lane]; const nl = lat + clamp(tgt - lat, -7 * dt, 7 * dt); PV.x += d.right[0] * (nl - lat); PV.z += d.right[1] * (nl - lat);
    }
    if (a.type === 'drift' && a.state === 'race') this.slide(dt, hit);
  }
  dragLane(dir: -1 | 1): void { const a = this.active; if (!a || a.type !== 'drag' || a.state !== 'race') return; a.drag.lane = clamp(a.drag.lane + dir, 0, 3); }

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
      if (off) { a.state = 'race'; a.time = 0; for (const r of a.racers) r.hold = false; this.placeCpMark(); fx.mark?.('go', 0); }
      return;
    }
    if (a.state === 'race') {
      // a challenge is timed on the wall clock from the shared green light: a pause or a slow frame costs real time
      a.time = a.net && a.go != null ? (a.net.now() - this.lag - a.go) / 1000 : a.time + dt;
      a.trace?.step(a.time, this.PV.x, this.PV.z, this.PV.h);
      if (a.type === 'drag') this.updateDrag(dt); else this.updateRace(dt); return;
    }
    if (a.state === 'done') { a.retT += dt; if (a.retT > 1.4 && !a.results) this.results(); }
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
  private updateRace(dt: number): void {
    const a = this.active!, r = a.route, PV = this.PV, fx = this.fx;
    const pr = routeProgress(r, PV.x, PV.z, a.pS + PV.u * dt, 45); a.pS = pr.s;
    if (a.pS > a.pMax) a.pMax = a.pS;
    a.timing?.step('me', a.pS, a.time); if (a.splits.step(a.pS, this.worth())) a.cutAt = a.time;
    a.wrong = (a.pMax - a.pS > 14) ? a.wrong + dt : 0;
    if (a.wrong > .6 && !a.wrongShown) { a.wrongShown = true; fx.banner('Wrong way', true, true); } else if (a.wrong <= 0 && a.wrongShown) { a.wrongShown = false; fx.banner(''); }
    // checkpoints / laps
    const nCp = r.cps.length; const cpS = a.pCp < nCp ? a.pLap * r.len + r.cps[a.pCp] : (a.pLap + 1) * r.len;
    if (a.pS >= cpS - 1) {
      if (!r.loop) { if (a.pCp >= nCp - 1) return this.crossLine(); a.pCp++; fx.sfx('cp'); }
      else if (a.pCp >= nCp) { a.pLap++; a.pCp = 1; if (a.pLap >= a.laps) return this.crossLine(); fx.banner('Lap ' + (a.pLap + 1) + '/' + a.laps); fx.sfx('cp'); }
      else { a.pCp++; fx.sfx('cp'); }
      this.placeCpMark();
    }
    // racers
    for (const R of a.racers) {
      if (R.done) continue;
      if (R.remote) continue; // a person: placed from the network once a frame (people)
      stepAI(R, dt, a.pS, fx.stage()); const tot = R.s; if (R.key) a.timing?.step(R.key, tot, a.time);
      if (tot >= a.target - 1) { R.done = true; R.ft = a.time; R.v *= .5; if (R.key) a.timing?.step(R.key, Math.max(tot, a.target), a.time); } // home: its last lap ends on the line
      if (R.plan) { R.score = planAt(R.plan, a.pMax); R.slip = slipAt(R.plan, R.s); } // what its slide is worth as far as the player has come: the two are always compared at the same place
    }
    if (!a.net) separateAIs(a.racers);
    if (!a.net && a.type !== 'drift' && a.time > raceCapS(a.target)) this.playerFinish(); // a challenge is closed by its room, not by a cap here
  }
  /** The people in a challenge were just placed from the network: how far they have come goes into the timing, as of now. */
  people(): void {
    const a = this.active; if (!a?.net || a.go == null || a.state !== 'race') return;
    const t = (a.net.now() - a.go) / 1000;
    for (const R of a.racers) if (R.remote && !R.done && R.key) a.timing?.step(R.key, R.s, t);
  }
  /** The player is home (a metre short counts): the last lap and the final sector end on the line. */
  private crossLine(): void {
    const a = this.active!; a.timing?.step('me', Math.max(a.pS, a.target), a.time); this.playerFinish();
  }
  private playerFinish(): void {
    const a = this.active!; a.pFt = a.time; a.state = 'done'; a.retT = 0; this.fx.placeCp(null); this.fx.mark?.('finish', a.time); this.fx.banner('Finish'); this.fx.sfx('finish');
    for (const R of a.racers) { if (R.remote) continue; if (R.ft == null) { R.ft = a.time + Math.max(0, a.target - R.s) / Math.max(6, R.vmax * .8); R.estimated = true; } R.hold = true; }
    for (const A of this.ais) if (A.kind === 'traffic' || A.kind === 'rival') A.hold = false;
    if (a.type === 'drift') { if (bankDrift(a.drift)) this.fx.sfx('ok'); for (const R of a.racers) if (R.plan) { R.score = R.plan.total; R.slip = 0; } }
    a.splits.home(this.worth()); a.trace?.close();
    this.onFinish?.(a);
  }
  /** What the run is worth so far: its time, or a drift's points with the chain that is on. */
  private worth(): number { const a = this.active!, D = a.drift; return a.type === 'drift' ? D.score + Math.round(D.cur * D.mult) : a.time; }
  /** A drift, each physics step: what the slide gains along the route (drift.ts). Per step, so that no frame rate changes a score. */
  private slide(dt: number, hit: number): void {
    const a = this.active!, PV = this.PV, D = a.drift, fx = this.fx, { s } = routeProgress(a.route, PV.x, PV.z, a.pS, 6), p = routePoint(a.route, s);
    const what = stepDrift(D, { s, u: PV.u, vs: PV.vx * p.tx + PV.vz * p.tz, beta: PV.beta, hit, moved: Math.hypot(PV.vx, PV.vz) * dt }, dt);
    if (what === 'crash') { fx.banner('Crash: drift lost', true); fx.sfx('no'); }
    else if (what === 'bank' && D.lastBank) { fx.sfx('ok'); fx.banner('+' + D.lastBank.toLocaleString('en-US') + (D.mult > 1 ? '  x' + D.mult : '')); }
  }
  private updateDrag(dt: number): void {
    const a = this.active!, d = a.drag, PV = this.PV, fx = this.fx, p0 = d.p0!;
    const s = this.dragS(PV.x, PV.z); a.pS = s;
    if (PV.overRev > 1.5 && !PV.blown) { PV.blown = true; a.fail = 'Engine blown'; fx.banner('Engine blown', true, true); fx.sfx('no'); return this.dragEnd(); }
    const lat = this.dragLat();
    for (const t of d.trafficA) {
      t.s += t.v * dt; const p = { x: p0.x + d.fwd[0] * t.s + d.right[0] * DRAG_LANES[t.lane], z: p0.z + d.fwd[1] * t.s + d.right[1] * DRAG_LANES[t.lane] }; t.A.x = p.x; t.A.z = p.z; t.A.h = d.dir; t.A.v = t.v;
      if (Math.abs(t.s - s) < 4.4 && Math.abs(DRAG_LANES[t.lane] - lat) < 2.3 && !a.fail) { a.fail = 'Crashed into traffic'; fx.banner('Crashed', true, true); fx.sfx('crash'); PV.u *= .2; PV.vx = d.fwd[0] * PV.u; PV.vz = d.fwd[1] * PV.u; return this.dragEnd(); }
    }
    for (const o of d.ai) {
      if (o.ft != null) continue; const AV = o.V; o.react -= dt; const I: Input = Object.assign({}, NO_INPUT, { fwd: o.react <= 0 ? 1 : 0, manual: true, shiftUp: AV.rpm > AV.P.redline * .95 && AV.shift <= 0, nos: o.s > 60 && AV.gear >= 3 });
      stepVehicle(AV, I, dt, false); AV.h = d.dir; AV.v = 0; AV.w = 0; AV.vx = d.fwd[0] * AV.u; AV.vz = d.fwd[1] * AV.u; o.s = this.dragS(AV.x, AV.z);
      AV.x = p0.x + d.fwd[0] * o.s + d.right[0] * DRAG_LANES[o.lane]; AV.z = p0.z + d.fwd[1] * o.s + d.right[1] * DRAG_LANES[o.lane];
      if (o.s >= a.route.len) o.ft = a.time;
    }
    if (PV.perfectN !== (d.perfSeen || 0)) { d.perfSeen = PV.perfectN; fx.banner('Perfect shift'); fx.sfx('perfect'); }
    if (a.splits.step(s, a.time)) a.cutAt = a.time;
    if (s >= a.route.len) return this.dragEnd();
  }
  private dragEnd(): void {
    const a = this.active!; a.pFt = a.fail ? null : a.time; a.state = 'done'; a.retT = 0; this.fx.mark?.('finish', a.time, a.fail ?? undefined); this.fx.banner(a.fail ? a.fail : 'Finish', !!a.fail, true); if (!a.fail) { this.fx.sfx('finish'); a.splits.home(a.time); }
    for (const o of a.drag.ai) if (o.ft == null) { const rem = Math.max(0, a.route.len - o.s); o.ft = a.time + rem / Math.max(10, Math.abs(o.V.u)); o.estimated = true; }
    this.onFinish?.(a);
  }

  standings(): Standing[] {
    const a = this.active; if (!a) return []; let list: Standing[];
    if (a.type === 'drag') list = [{ name: 'You', me: true, ft: a.pFt, s: a.pS }, ...a.drag.ai.map(o => ({ name: o.name, ft: o.ft, s: o.s, estimated: o.estimated })), ...a.racers.map(r => ({ name: r.name, ft: r.ft, s: r.s }))];
    else if (a.type === 'drift') list = [{ name: 'You', me: true, score: Math.round(a.drift.score + a.drift.cur * a.drift.mult) }, ...a.racers.map(r => ({ name: r.name, score: Math.round(r.score) }))];
    else list = [{ name: 'You', me: true, ft: a.pFt, s: a.pS, key: 'me' }, ...a.racers.map(r => ({ name: r.name, ft: r.ft, s: r.s, estimated: r.estimated, key: r.key, color: r.color }))];
    const sorted = sortStandings(list, a.type);
    return a.timing ? withTiming(sorted, a.timing, a.time) : sorted;
  }
  /* showResults without the DOM and the payout: freezes the standings once and reports them */
  results(): EventResults | null {
    const a = this.active; if (!a) return null;
    if (!a.results) { a.results = this.standings(); this.fx.banner(''); }
    const list = a.results; const pos = list.findIndex(p => p.me) + 1;
    return { pos, list, failed: a.fail, type: a.type, ev: a.ev, time: a.pFt, score: list.find(p => p.me)?.score ?? 0, run: this.trace() };
  }
  private trace(): RunTrace | null {
    const a = this.active!, sec = a.pFt === null ? null : a.splits.secs(); if (!sec) return null;
    return { cuts: a.splits.at.slice(), sec, slot: a.slot, ...(a.trace ? { g: a.trace.encode() } : {}) };
  }
  /** Called once when the player's run ends, at the line or by failing (a blown engine): before the pause that precedes the results. */
  onFinish?: (a: ActiveEvent) => void;
  /** Called once when a live event ends without results (R, leaving the Strip, a new start): the server drops its entry. */
  onAbandon?: (ev: EventDef) => void;
  /** Called once whenever a live event ends (every path goes through cleanup): the scene drops its route ribbon. */
  onCleanup?: () => void;
  cleanup(): void {
    const a = this.active; if (!a) return;
    if (!a.results) this.onAbandon?.(a.ev);
    for (const R of a.racers) { const i = this.ais.indexOf(R); if (i >= 0) this.ais.splice(i, 1); this.fx.disposeMesh(R.m); }
    for (const o of a.drag.ai) this.fx.disposeMesh(o.m);
    for (const t of a.drag.trafficA) { setWander(t.A, hubPoint()); }
    for (const A of this.ais) { if ((A.kind === 'traffic' || A.kind === 'rival') && A.parked) setWander(A, hubPoint()); A.hold = false; }
    this.fx.placeCp(null); this.fx.banner(''); this.active = null;
    this.onCleanup?.();
  }
  quit(): void { this.cleanup(); snapToRoad(this.PV, this.roads()); }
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
  for (const m of markers) { if (m.ev.stage > stage) continue; if (Math.hypot(PV.x - m.x, PV.z - m.z) < 11) return m.ev; }
  return null;
}
export function nearRival(PV: Vehicle, ais: AI[]): AI | null {
  for (const A of ais) { if (A.kind !== 'rival' || A.parked || A.cool > 0) continue; if (Math.hypot(PV.x - A.x, PV.z - A.z) < 32) return A; }
  return null;
}
