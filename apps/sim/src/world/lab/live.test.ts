import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { FLEET_SPECS, STOCK_CFG, TUNE_DEF } from '../data';
import { Driver, type DriveOpts } from '../driver';
import { NO_INPUT, type Input } from '../physics';
import { rnd, seedWorld } from '../random';
import { makeAI, parkAI, setWallZone } from '../strip/ai';
import { trackLoaded, trackOfEvent } from '../strip/district';
import { readTrackSync, setTrackDir } from '../strip/districtNode';
import { StripSim } from '../strip/sim';
import type { EventResults } from '../strip/events';
import { zoneGround, zoneRoads, zoneWalls, type Zone } from '../strip/zone';
import { LiveRecording } from './live';
import { Pilot } from './pilot';
import { eventOf } from './race';
import { rerace, whyNot } from './replay';
import { cell, readTrace } from './trace';

beforeAll(() => { setTrackDir(path.resolve(process.cwd(), 'public/strip/tracks')); for (const id of ['royal_drag', 'mountain_sprint', 'harbour_drift']) readTrackSync(trackOfEvent(id)); });
afterEach(() => { seedWorld(null); });

/** The game's own wiring of a drive (VanillaThreeScene, StripScene), without the screen: frames of any length, a person's keys. */
function game(event: string) {
  const zone: Zone = { kind: 'track', track: trackLoaded(trackOfEvent(event))! }; setWallZone(zoneWalls(zone));
  const D = new Driver(FLEET_SPECS.ronin, { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 }), results: EventResults[] = [];
  let driftMode = false, fuel = 100;
  const live: LiveRecording = new LiveRecording(() => ({ perf: STOCK_CFG.perf, tune: TUNE_DEF, drift: driftMode, manual: true, device: 'keyboard', stage: 1, build: 'test' }), () => S.runner.active, () => trackOfEvent(event));
  const S: StripSim = new StripSim(D.V, { fx: { banner() {}, sfx() {}, spawnRacerMesh: () => ({}), disposeMesh() {}, placeCp() {}, mark: live.mark, stage: () => 1, styleRating: () => 0 }, params: () => D.V.P, roads: () => zoneRoads(zone), ground: () => zoneGround(zone), hub: () => false, entered: () => true, onResults: r => results.push(r) });
  for (let i = 0; i < 17; i++) { const A = makeAI({ kind: i < 14 ? 'traffic' : 'rival', vmax: 11 + (i % 5), acc: 4, brk: 7, lane: 3.2 }); parkAI(A); S.ais.push(A); } // the hub's cars, parked while a circuit is driven
  const opts: DriveOpts = { drift: false, fuel: () => fuel, burn: () => {}, ...S.drive };
  const start = (o: { close?: boolean } = {}) => { if (S.runner.active) S.runner.cleanup(); live.before(); S.runner.start(eventOf(event), o); live.lined(S.runner.active!, D); };
  const frame = (dt: number, I: Partial<Input>) => { live.attach(D); opts.drift = driftMode || S.runner.active?.type === 'drift'; D.stepFrame(dt, { ...NO_INPUT, ...I }, opts); };
  /** the lab's driver at the wheel for `secs`, and what is done between two frames */
  const drive = (secs: number, each?: (i: number) => void) => { const p = new Pilot(S.runner.active!.route, D.V, { effort: .7 }); for (let i = 0; i < secs * 60 && !results.length; i++) { each?.(i); frame(uneven(i), p.drive(D.V)); } };
  return { D, S, live, start, frame, results, drive, drift: (on: boolean) => { driftMode = on; }, tank: (f: number) => { fuel = f; } };
}
/** frames as a real screen gives them: uneven, with a stall now and then */
const uneven = (i: number) => (i % 97 === 50 ? .07 : i % 3 ? .0166 : .0171);

describe('a drive recorded in the game', () => {
  it('is off until asked for, and leaves the race on chance', () => {
    const g = game('royal_drag'); g.start(); for (let i = 0; i < 200; i++) g.frame(uneven(i), { fwd: 1 });
    expect(g.live.json()).toBeNull(); expect(g.D.trace).toBeNull(); expect(rnd()).not.toBe(rnd());
  });
  it('a drag race, with the gears worked by hand between frames, is the same race when the lab runs it again', () => {
    const g = game('royal_drag'); g.live.start(); g.start();
    for (let i = 0; i < 2500 && !g.results.length; i++) { const V = g.D.V; if (V.rpm > V.P.redline * .93 && V.shift <= 0 && i % 5 === 0) g.D.actions.shift(1); g.frame(uneven(i), { fwd: 1, manual: true, nos: i % 300 > 200 }); }
    expect(g.results).toHaveLength(1); const t = readTrace(g.live.json()!); expect(t.header).toMatchObject({ event: 'royal_drag', device: 'keyboard', people: 0, build: 'test' }); expect(whyNot(t)).toBeNull();
    const again = rerace(t); expect(again.difference.exact).toBe(true); expect(again.world.results[0].time).toBe(g.results[0].time); expect(again.world.results[0].list.map(p => p.ft)).toEqual(g.results[0].list.map(p => p.ft));
  });
  it('a race on the road with close racing on has every rival in the same place when the lab runs it again', () => {
    const g = game('mountain_sprint'); g.live.start(); g.start({ close: true }); for (let i = 0; i < 2600; i++) g.frame(uneven(i), { fwd: .5 });
    const t = readTrace(g.live.json()!), again = rerace(t), where = (S: StripSim) => S.runner.active!.racers.map(R => [R.x, R.z, R.v]); expect(t.header).toMatchObject({ event: 'mountain_sprint', close: true });
    expect(again.difference.exact).toBe(true); expect(where(again.world.S)).toEqual(where(g.S));
  }, 30_000);
  it('a restart is recorded from its own grid, on a seed of its own', () => {
    const g = game('royal_drag'); g.live.start(); g.start(); for (let i = 0; i < 400; i++) g.frame(1 / 60, { fwd: 1 }); const a = readTrace(g.live.json()!);
    g.start(); for (let i = 0; i < 400; i++) g.frame(1 / 60, { fwd: 1 }); const b = readTrace(g.live.json()!);
    expect(b.header.seed).not.toBe(a.header.seed); expect(b.blocks[0].held).toBe(true); expect(b.blocks.reduce((n, x) => n + x.n, 0)).toBe(800); expect(rerace(b).difference.exact).toBe(true);
  });
  const again = (g: ReturnType<typeof game>) => { const t = readTrace(g.live.json()!); expect(whyNot(t)).toBeNull(); return { t, ...rerace(t) }; };
  it('whatever was done on the way, the race is the same one again: after a restart, with R, with the drift switch, on a dry tank', () => {
    const g = game('mountain_sprint'); g.live.start(); g.start(); g.drive(9); g.start();                    // the hub's cars are sent on their way as the first run ends
    g.drive(24, i => { if (i === 700) g.S.runner.putBack(); if (i === 1000) g.drift(true); if (i === 1100) g.drift(false); if (i === 1250) g.tank(0); if (i === 1310) g.tank(80); });
    const { t, difference, world } = again(g); expect(difference).toMatchObject({ exact: true, first: null }); expect(world.D.V.x).toBe(g.D.V.x); expect(world.S.runner.active!.pS).toBe(g.S.runner.active!.pS);
    expect(t.blocks.flatMap(b => b.events).filter(e => e.kind === 'putBack')).toHaveLength(1);
  });
  it('a drag with changes of lane, and a drift with its points', () => {
    const d = game('royal_drag'); d.live.start(); d.start(); d.drive(12, i => { if (i === 420) d.S.runner.dragLane(1); if (i === 520) d.S.runner.dragLane(-1); }); expect(again(d).difference.exact).toBe(true);
    const g = game('harbour_drift'); g.live.start(); g.start(); g.drive(30); const r = again(g); expect(r.difference.exact).toBe(true); expect(r.world.S.runner.active!.drift).toEqual(g.S.runner.active!.drift);
  });
  it('a recording begun in the middle of a race says that it cannot be made again, and a drive after one is a drive', () => {
    const g = game('mountain_sprint'); g.live.start(); g.start(); g.drive(8); g.live.start(); g.drive(3); let t = readTrace(g.live.json()!); expect(t.header.event).toBe('mountain_sprint'); expect(whyNot(t)).toMatch(/seed/);
    g.S.runner.cleanup(); g.live.start(); for (let i = 0; i < 60; i++) g.frame(1 / 60, { fwd: 1 }); t = readTrace(g.live.json()!); expect(t.header).toMatchObject({ test: 'drive', event: null, route: null, seed: null }); expect(whyNot(t)).toMatch(/event/);
  });
  it('begins again with another car or other parts, and stops when told', () => {
    const g = game('mountain_sprint'); g.live.start(20); for (let i = 0; i < 60; i++) g.frame(1 / 60, { fwd: 1 }); expect(readTrace(g.live.json()!).blocks[0].n).toBe(120);
    g.D.rebuild(FLEET_SPECS.ronin, { cfg: { ...STOCK_CFG, perf: { ...STOCK_CFG.perf, engine: 2 } }, tune: TUNE_DEF }); for (let i = 0; i < 30; i++) g.frame(1 / 60, { fwd: 1 });
    const t = readTrace(g.live.json()!); expect(t.blocks[0].n).toBe(60); expect(cell(t.blocks[0], 59, 'u')).toBe(g.D.V.u); expect(t.header.event).toBeNull();
    g.live.stop(); expect(g.D.trace).toBeNull(); for (let i = 0; i < 30; i++) g.frame(1 / 60, { fwd: 1 }); expect(readTrace(g.live.json()!).blocks[0].n).toBe(60);
  });
});
