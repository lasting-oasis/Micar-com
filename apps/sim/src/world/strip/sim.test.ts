import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Driver, STEP, type DriveOpts } from '../driver';
import { NO_INPUT, type Input } from '../physics';
import { EVENTS, FLEET_SPECS, STOCK_CFG, TUNE_DEF, type EventDef } from '../data';
import { seedWorld } from '../random';
import { readTrackSync, setTrackDir } from './districtNode';
import { HUB, TRACKS, trackLoaded, trackOfEvent } from './district';
import { setWallZone } from './ai';
import { zoneRoads, zoneWalls, type Zone } from './zone';
import { makeAI, setWander } from './ai';
import { hubPoint } from './roadGraph';
import { StripSim } from './sim';
import type { EventFx, EventResults } from './events';

beforeAll(() => { setTrackDir(path.resolve(process.cwd(), 'public/strip/tracks')); for (const t of TRACKS) readTrackSync(t.id); });
afterEach(() => { seedWorld(null); });

const ev = (id: string): EventDef => EVENTS.find(e => e.id === id)!;
const OPTS: DriveOpts = { drift: false, fuel: () => 100, burn: () => {}, collide: () => 0 };
const fx = (log: string[]): EventFx => ({ banner: t => { if (t) log.push(t); }, sfx: n => { log.push('~' + n); }, spawnRacerMesh: () => ({}), disposeMesh: () => {}, placeCp: () => {}, stage: () => 1, styleRating: () => 0 });
/** A stock Ronin in the Strip with no scene: on this event's circuit, or in the hub with six cars of traffic. */
function world(seed: number, event?: EventDef) {
  seedWorld(seed);
  const zone: Zone = event ? { kind: 'track', track: trackLoaded(trackOfEvent(event.id))! } : { kind: 'hub' }; setWallZone(zoneWalls(zone));
  const D = new Driver(FLEET_SPECS.ronin, { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: HUB.spawn.x, z: HUB.spawn.z, h: HUB.spawn.h }), log: string[] = [], results: EventResults[] = [];
  const S = new StripSim(D.V, { fx: fx(log), params: () => D.V.P, roads: () => zoneRoads(zone), hub: () => zone.kind === 'hub', entered: () => true, onResults: r => { results.push(r); } });
  if (event) S.runner.start(event); else for (let i = 0; i < 6; i++) { const A = makeAI({ kind: 'traffic', vmax: 12, acc: 5, brk: 8, lane: 3.2 }); setWander(A, hubPoint()); S.ais.push(A); }
  return { D, S, log, results, zone };
}
/** real time in frames, the car driven flat out through the gears, until `ticks` steps are run */
function play(w: ReturnType<typeof world>, frame: (i: number) => number, ticks: number): void {
  const bot = (I: Input): Input => { I.fwd = 1; I.manual = true; I.shiftUp = w.D.V.rpm > w.D.V.P.redline * .95 && w.D.V.shift <= 0; return I; };
  const opts: DriveOpts = { ...OPTS, ...w.S.drive, map: (I, dt) => w.S.drive.map(bot(I), dt), after: (V, dt, b) => { if (w.D.ticks <= ticks) w.S.drive.after(V, dt, b); } };
  for (let i = 0; w.D.ticks < ticks; i++) w.D.stepFrame(frame(i), NO_INPUT, opts);
}

describe('the Strip runs on the physics step', () => {
  // it used to step the computer's cars once a frame: the same drag race ran differently on every screen
  it('the same drag race, to the last digit, at every frame rate and through stalls', () => {
    const run = (frame: (i: number) => number) => { const w = world(11, ev('royal_drag')); play(w, frame, 28 / STEP); return { r: w.results.map(r => ({ pos: r.pos, time: r.time, list: r.list.map(p => [p.name, p.ft]) })), log: w.log }; };
    const want = run(() => STEP); expect(want.r).toHaveLength(1); expect(want.r[0].time).toBeGreaterThan(8); expect(want.r[0].list).toHaveLength(4);
    for (const hz of [30, 60, 75, 144, 240]) expect(run(() => 1 / hz), hz + ' Hz').toEqual(want);
    expect(run(i => (i % 50 === 9 ? .09 : 1 / 60)), 'stalls').toEqual(want);
  });
  it('another seed is another race', () => {
    const go = (seed: number) => { const w = world(seed, ev('royal_drag')); play(w, () => STEP, 28 / STEP); return w.results[0].list.map(p => [p.name, p.ft]); };
    expect(go(1)).toEqual(go(1)); expect(go(1)).not.toEqual(go(2));
  });
  it('the city\'s traffic is in the same places too', () => {
    const go = (hz: number) => { const w = world(5); w.D.V.x += 400; play(w, () => 1 / hz, 20 / STEP); return w.S.ais.map(A => [A.x, A.z, A.h, A.v]); };
    const want = go(120); for (const hz of [30, 144]) expect(go(hz)).toEqual(want);
  });
  it('reports the results once, and an event that is over stays over', () => {
    const w = world(3, ev('royal_drag')); play(w, () => 1 / 60, 40 / STEP); expect(w.results).toHaveLength(1); expect(w.S.runner.active!.state).toBe('done');
  });
  it('a page that goes away as the car rolls out over the line has its results at once, and once', () => {
    const w = world(11, ev('royal_drag')); for (let i = 0; i < 400 && w.S.runner.active!.state !== 'done'; i++) play(w, () => 1 / 60, w.D.ticks + 12); expect(w.S.runner.active!.state).toBe('done'); expect(w.results).toHaveLength(0);
    w.S.settle(); expect(w.results).toHaveLength(1); expect(w.results[0].time).toBeGreaterThan(9); w.S.settle(); play(w, () => 1 / 60, w.D.ticks + 400); expect(w.results).toHaveLength(1);
    const m = world(11, ev('royal_drag')); play(m, () => 1 / 60, 700); m.S.settle(); expect(m.S.runner.active!.state).toBe('race'); expect(m.results).toHaveLength(0); // not in the middle of a run
  });
  it('with no car to step it (the lobby), whole steps are run and the rest is kept', () => {
    const w = world(5), at = () => w.S.ais.map(A => [A.x, A.z]), p0 = at();
    w.S.run(STEP * .6); expect(at()).toEqual(p0); w.S.run(STEP * .6); expect(at()).not.toEqual(p0);
    const go = (hz: number) => { const L = world(5); for (let i = 0; i < hz * 5; i++) L.S.run(1 / hz); return L.S.ais.map(A => [A.x, A.z]); };
    expect(go(144)).toEqual(go(60));
  });
});
