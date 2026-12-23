import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { FLEET_SPECS, STOCK_CFG, TUNE_DEF } from '../data';
import { Driver, type DriveOpts } from '../driver';
import { NO_INPUT, type Input } from '../physics';
import { rnd, seedWorld } from '../random';
import { setWallZone } from '../strip/ai';
import { trackLoaded, trackOfEvent } from '../strip/district';
import { readTrackSync, setTrackDir } from '../strip/districtNode';
import { StripSim } from '../strip/sim';
import type { EventResults } from '../strip/events';
import { zoneRoads, zoneWalls, type Zone } from '../strip/zone';
import { LiveRecording } from './live';
import { eventOf } from './race';
import { rerace, whyNot } from './replay';
import { cell, readTrace } from './trace';

beforeAll(() => { setTrackDir(path.resolve(process.cwd(), 'public/strip/tracks')); readTrackSync(trackOfEvent('royal_drag')); readTrackSync(trackOfEvent('mountain_sprint')); });
afterEach(() => { seedWorld(null); });

/** The game's own wiring of a drive (VanillaThreeScene, StripScene), without the screen: frames of any length, a person's keys. */
function game(event: string) {
  const zone: Zone = { kind: 'track', track: trackLoaded(trackOfEvent(event))! }; setWallZone(zoneWalls(zone));
  const D = new Driver(FLEET_SPECS.ronin, { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 }), results: EventResults[] = [];
  const live = new LiveRecording(() => ({ perf: STOCK_CFG.perf, tune: TUNE_DEF, drift: false, manual: true, device: 'keyboard', stage: 1, build: 'test' }));
  const S = new StripSim(D.V, { fx: { banner() {}, sfx() {}, spawnRacerMesh: () => ({}), disposeMesh() {}, placeCp() {}, mark: live.mark, stage: () => 1, styleRating: () => 0 }, params: () => D.V.P, roads: () => zoneRoads(zone), hub: () => false, entered: () => true, onResults: r => results.push(r) });
  const opts: DriveOpts = { drift: false, fuel: () => 100, burn: () => {}, ...S.drive };
  const start = () => { live.before(); S.runner.start(eventOf(event)); live.lined(S.runner.active!, D); };
  const frame = (dt: number, I: Partial<Input>) => { live.attach(D); D.stepFrame(dt, { ...NO_INPUT, ...I }, opts); };
  return { D, S, live, start, frame, results };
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
  it('a restart is recorded from its own grid, on a seed of its own', () => {
    const g = game('royal_drag'); g.live.start(); g.start(); for (let i = 0; i < 400; i++) g.frame(1 / 60, { fwd: 1 }); const a = readTrace(g.live.json()!);
    g.start(); for (let i = 0; i < 400; i++) g.frame(1 / 60, { fwd: 1 }); const b = readTrace(g.live.json()!);
    expect(b.header.seed).not.toBe(a.header.seed); expect(b.blocks[0].held).toBe(true); expect(b.blocks.reduce((n, x) => n + x.n, 0)).toBe(800); expect(rerace(b).difference.exact).toBe(true);
  });
  it('begins again with another car or other parts, and stops when told', () => {
    const g = game('mountain_sprint'); g.live.start(20); for (let i = 0; i < 60; i++) g.frame(1 / 60, { fwd: 1 }); expect(readTrace(g.live.json()!).blocks[0].n).toBe(120);
    g.D.rebuild(FLEET_SPECS.ronin, { cfg: { ...STOCK_CFG, perf: { ...STOCK_CFG.perf, engine: 2 } }, tune: TUNE_DEF }); for (let i = 0; i < 30; i++) g.frame(1 / 60, { fwd: 1 });
    const t = readTrace(g.live.json()!); expect(t.blocks[0].n).toBe(60); expect(cell(t.blocks[0], 59, 'u')).toBe(g.D.V.u); expect(t.header.event).toBeNull();
    g.live.stop(); expect(g.D.trace).toBeNull(); for (let i = 0; i < 30; i++) g.frame(1 / 60, { fwd: 1 }); expect(readTrace(g.live.json()!).blocks[0].n).toBe(60);
  });
});
