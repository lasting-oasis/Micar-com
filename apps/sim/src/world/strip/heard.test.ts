import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { drivingSoundFacts } from '../../sound/drivingSoundFacts';
import { engineLoad } from '../audio';
import { Driver, STEP } from '../driver';
import { NO_INPUT } from '../physics';
import { EVENTS, FLEET_SPECS, STOCK_CFG, TUNE_DEF, specFor, type EventDef } from '../data';
import { seedWorld } from '../random';
import { HUB, TRACKS, trackLoaded, trackOfEvent } from './district';
import { readTrackSync, setTrackDir } from './districtNode';
import { makeAI, setWallZone } from './ai';
import { startOutrun, type EventFx, type NetField } from './events';
import { Opponents, SOON_M } from './heard';
import { QUIET_MS } from './remote';
import { StripSim } from './sim';
import { zoneGround, zoneRoads, zoneWalls, type Zone } from './zone';

beforeAll(() => { setTrackDir(path.resolve(process.cwd(), 'public/strip/tracks')); for (const t of TRACKS) readTrackSync(t.id); });
afterEach(() => { seedWorld(null); });
const ev = (id: string): EventDef => EVENTS.find(e => e.id === id)!, fx: EventFx = { banner() {}, sfx() {}, spawnRacerMesh: () => ({}), disposeMesh() {}, placeCp() {}, stage: () => 1, styleRating: () => 0 };
/** a stock Ronin in the Strip with no scene, on this event's circuit or in the hub with traffic and two rivals, and what the sound is told of the others */
function world(event?: EventDef, net?: NetField) {
  seedWorld(7); const zone: Zone = event ? { kind: 'track', track: trackLoaded(trackOfEvent(event.id))! } : { kind: 'hub' }; setWallZone(zoneWalls(zone));
  const D = new Driver(FLEET_SPECS.ronin, { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: HUB.spawn.x, z: HUB.spawn.z, h: HUB.spawn.h }), S = new StripSim(D.V, { fx, params: () => D.V.P, roads: () => zoneRoads(zone), ground: () => zoneGround(zone), hub: () => !event, entered: () => true });
  for (let i = 0; i < 6; i++) S.ais.push(makeAI({ kind: 'traffic', vmax: 12, acc: 4, brk: 7 })); if (!event) { for (const name of ['Kira', 'Dex']) S.ais.push(makeAI({ kind: 'rival', name, vmax: 16, acc: 6, brk: 8 })); S.traffic.scatter(D.V); } else S.runner.start(event, net ? { net } : undefined);
  const O = new Opponents(), style = (A: { name?: string }) => A.name === 'Dex' ? 'truck' as const : 'coupe' as const, now = (dt = 1 / 60) => O.now(S, dt, style).map(c => ({ ...c }));
  const run = (secs: number, fwd = 1) => { for (let i = 0; i < secs * 60; i++) { D.stepFrame(1 / 60, { ...NO_INPUT, fwd }, { drift: false, fuel: () => 100, burn() {}, ...S.drive }); S.runner.people(); now(); } }; return { D, S, O, now, run, style };
}
describe('whom the sound is told of', () => {
  it('a race of one\'s own: the rivals at their wheels, from the count on, each with what its engine does; the traffic never', () => {
    const { S, now, run } = world(ev('harbour_gp')), cars = S.runner.active!.pack!.cars; expect(cars.length).toBeGreaterThan(2); expect(S.runner.active!.state).toBe('count');
    const at = now(); expect(at.length).toBe(cars.length); at.forEach((c, i) => { const V = cars[i].V; expect(c).toMatchObject({ x: V.x, z: V.z, vx: V.vx, vz: V.vz, rpm: V.rpm, engine: null }); }); expect(new Set(at.map(c => c.id)).size).toBe(cars.length);
    run(12); expect(S.runner.active!.state).toBe('race'); const on = now(); expect(on.map(c => c.id)).toEqual(at.map(c => c.id)); expect(on.map(c => c.load)).toEqual(cars.map(c => Math.max(0, engineLoad(c.V)))); expect(on.every(c => c.rpm > 1500 && Math.hypot(c.vx, c.vz) > 3)).toBe(true); expect(on.some(c => c.load > .5)).toBe(true);
    S.runner.quit(); S.runner.cleanup(); expect(now()).toEqual([]);
  }, 20000);
  it('a drag: the cars in the other lanes, standing and then under way', () => { const { S, now, run } = world(ev('royal_drag')), ai = S.runner.active!.drag.ai; expect(ai.length).toBe(3); expect(now().map(c => [c.x, c.z, c.rpm])).toEqual(ai.map(o => [o.V.x, o.V.z, o.V.rpm])); run(7); const on = now(); expect(on.map(c => [c.vx, c.vz])).toEqual(ai.map(o => [o.V.vx, o.V.vz])); expect(on.every(c => Math.hypot(c.vx, c.vz) > 10 && c.rpm > 2000 && c.engine === null)).toBe(true); }, 20000);
  it('a room: the other people\'s cars where they stand on the screen, with the engine everybody was lent; not one that is gone', () => {
    const net: NetField = { slot: 2, others: [{ id: 'p2', name: 'Ana', slot: 0, color: '#ffd23f', style: 'coupe' }, { id: 'p3', name: 'Bo', slot: 1, color: '#2a9df4', style: 'coupe' }], goAt: () => 0, now: () => 10000 }, { S, D, now } = world(ev('harbour_gp'), net), [ana, bo] = S.runner.active!.racers.filter(r => r.remote);
    expect(now().length).toBe(2); expect(now()[0].rpm).toBe(D.V.P.idle); Object.assign(ana, { x: 5, z: 9, h: Math.PI / 2, v: 0 }); for (let v = 0; v <= 30; v += .1) { ana.v = v; now(); } const [a] = now(); expect(a).toMatchObject({ x: 5, z: 9, engine: null }); expect(a.vx).toBeCloseTo(30, 0); expect(a.vz).toBeCloseTo(0, 6); expect(a.rpm).toBeGreaterThan(3000); expect(a.load).toBe(1);
    bo.quiet = QUIET_MS - 1; expect(now().length).toBe(2); bo.quiet = QUIET_MS; expect(now().map(c => c.id)).toEqual([a.id]); ana.parked = true; expect(now()).toEqual([]); // out of touch it is drawn see-through and stands: what its engine does nobody knows
  });
  it('the city: nobody until an outrun is on, then its rival alone, in the car it is drawn as', () => {
    const { S, D, O, now, run, style } = world(), dex = S.ais.find(A => A.name === 'Dex')!; run(1, 0); expect(now()).toEqual([]);
    S.outrun = startOutrun(dex, 60, 5, 1); const was = [dex.x, dex.z]; run(3); expect([dex.x, dex.z]).not.toEqual(was); const l = now(); expect(l.length).toBe(1); expect(l[0]).toMatchObject({ x: dex.x, z: dex.z, engine: drivingSoundFacts({ bodyStyle: 'truck' }, 'truck', specFor({ bodyStyle: 'truck' }).redline) }); expect(Math.hypot(l[0].vx, l[0].vz)).toBeCloseTo(dex.v, 6); expect(l[0].rpm).toBeGreaterThan(900); expect(now()[0].engine).toBe(l[0].engine); // the same record: what its loops are kept under
    expect(O.soon(S, D.V, style)).toBeNull(); S.outrun = null; for (const A of S.ais) { A.x = D.V.x; A.z = D.V.z + 1000; } expect(O.soon(S, D.V, style)).toBeNull(); dex.z = D.V.z + SOON_M - 1; expect(O.soon(S, D.V, style)).toBe(l[0].engine); S.ais.find(A => A.kind === 'traffic')!.z = D.V.z; dex.parked = true; expect(O.soon(S, D.V, style)).toBeNull(); expect(STEP).toBeGreaterThan(0);
  });
  it('no engine turns faster than its limiter lets it, whatever its wheels do: spun round, a car can roll on in first gear at twice its redline until its driver is back on the throttle', () => {
    for (const [id, of] of [['harbour_gp', (S: StripSim) => S.runner.active!.pack!.cars], ['royal_drag', (S: StripSim) => S.runner.active!.drag.ai]] as const) { const { S, now } = world(ev(id)), { V } = of(S)[0]; V.rpm = 15232; expect(now()[0].rpm).toBe(V.P.redline + 150); V.rpm = V.P.redline + 100; expect(now()[0].rpm).toBe(V.rpm); }
  });
  it('a car whose numbers are none is left out: an AudioParam would throw on them, in the middle of the frame', () => { const { S, now } = world(ev('harbour_gp')), cars = S.runner.active!.pack!.cars, n = cars.length; cars[0].V.rpm = NaN; expect(now().length).toBe(n - 1); cars[1].V.vx = Infinity; expect(now().length).toBe(n - 2); });
  it('every race numbers its cars afresh: a voice never slides from a car of the last one to a car of this', () => { const { S, now } = world(ev('harbour_gp')), a = now().map(c => c.id); S.runner.cleanup(); now(); S.runner.start(ev('harbour_gp')); const b = now().map(c => c.id); expect(b.some(id => a.includes(id))).toBe(false); expect([...a, ...b].every(id => id >= 0)).toBe(true); });
});
