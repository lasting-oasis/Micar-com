import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { boxGap, HULL_BOX, noTouch, type Hull } from '../contact';
import { hullFor } from '../hull';
import { Driver, STEP, type DriveOpts } from '../driver';
import { NO_INPUT, resetVehicle, type Input } from '../physics';
import { EVENTS, FLEET_SPECS, STOCK_CFG, TUNE_DEF, type EventDef } from '../data';
import { seedWorld } from '../random';
import { readTrackSync, setTrackDir } from './districtNode';
import { HUB, TRACKS, trackLoaded, trackOfEvent } from './district';
import { bodyOf, makeAI, setWallZone } from './ai';
import { startOutrun } from './outrun';
import { nearestRoadPoint, roadRoute, routePoint } from './routes';
import { onLoop } from './traffic';
import { zoneGround, zoneRoads, zoneWalls, type Zone } from './zone';
import { NEAR_MISS, StripSim } from './sim';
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
  const S = new StripSim(D.V, { fx: fx(log), params: () => D.V.P, roads: () => zoneRoads(zone), ground: () => zoneGround(zone), hub: () => zone.kind === 'hub', entered: () => true, onResults: r => { results.push(r); } });
  if (event) S.runner.start(event); else { for (let i = 0; i < 6; i++) S.ais.push(makeAI({ kind: 'traffic', vmax: 12, acc: 4, brk: 7 })); S.traffic.scatter(D.V); }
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
  /** One car standing in the hub, the player's driven by hand past it: `lat` m to its side at v m/s, from 40 m before it to 40 m after. */
  const passes = (lat: number, v: number, times = 1, gap = 0, hull?: Hull, turn = 0) => {
    const w = world(5); w.S.ais.length = 0; let n = 0, after = 0, touched = false; const A = makeAI({ kind: 'traffic', x: 400, z: 0, h: turn, hold: true }), V = w.D.V; if (hull) V.P.hull = hull; w.S.ais.push(A);
    const S = new StripSim(V, { fx: fx([]), params: () => V.P, roads: () => zoneRoads(w.zone), hub: () => true, entered: () => true, onNearMiss: () => { n++; after = V.z; } }); S.ais.push(A);
    for (let k = 0; k < times; k++) { for (let z = -40; z < 40; z += v * STEP) { Object.assign(V, { x: 400 + lat, z, h: 0, u: v, vx: 0, vz: v }); S.collide(V); if (V.x !== 400 + lat) touched = true; S.tick(STEP); } for (let t = 0; t < gap; t += STEP) { V.x = 500; S.tick(STEP); } }
    return { n, after, touched };
  };
  it('a near miss is a close pass at speed that is over, and never one with a touch in it', () => {
    const clean = passes(3, 30); expect(clean.n).toBe(1); expect(clean.touched).toBe(false); expect(clean.after).toBeGreaterThan(NEAR_MISS.IN - 1); // told once past it, not on the way in
    const scrape = passes(1.9, 30); expect(scrape.touched).toBe(true); expect(scrape.n).toBe(0); // it used to be told before the scrape
    expect(passes(3, 20).n).toBe(0); expect(passes(3.6, 30).n).toBe(0);
    expect(passes(3, 30, 2).n).toBe(1); expect(passes(3, 30, 2, NEAR_MISS.REST).n).toBe(2); // to and fro past the same car: once in 3 s
  });
  it('it is as near as the two bodies come, not their middles: of a pickup, a small car, and past the tail of one that stands across', () => {
    const [pickup, small] = ['toyota-tundra', 'smart-fortwo'].map(meshId => hullFor({ meshId })), air = (h: Hull, m: number) => HULL_BOX.hw + h.hw + m;
    for (const h of [pickup, small, HULL_BOX]) { expect(passes(air(h, 1.42), 30, 1, 0, h).n).toBe(1); expect(passes(air(h, 1.48), 30, 1, 0, h).n).toBe(0); expect(passes(HULL_BOX.hl + h.hw + .6, 30, 1, 0, h, Math.PI / 2)).toMatchObject({ n: 1, touched: false }); }
  });
  it('a car of the traffic that is rammed is shoved aside, without a jump, and goes on to where it was going', () => {
    for (const [how, turn, v] of [['from behind', 0, 25], ['from the side', Math.PI / 2, 30], ['from the other side', -Math.PI / 2, 15], ['head on', Math.PI, 15], ['a glancing blow', .35, 25]] as const) {
      const w = world(1), V = w.D.V, A = makeAI({ kind: 'traffic', vmax: 13, acc: 4, brk: 7, ...bodyOf('sedan') }); w.S.ais.length = 0; w.S.ais.push(A); w.S.traffic.scatter(null); for (let i = 0; (!onLoop(A) || A.s < A.trip!.join + 40) && i < 400 / STEP; i++) w.S.tick(STEP);
      const h = A.h + turn, away = v * .5 + 4.8, to = A.trip!; w.D.place(A.x + Math.sin(A.h) * A.v * .5 - Math.sin(h) * away, A.z + Math.cos(A.h) * A.v * .5 - Math.cos(h) * away, h); V.u = v; V.vx = Math.sin(h) * v; V.vz = Math.cos(h) * v;
      let hit = 0, last = 0, back = -1, x = A.x, z = A.z; for (let t = 0; t < 14 && back < 0; t += STEP) {
        const r = w.D.stepFrame(STEP, { ...NO_INPUT, hb: true }, { ...OPTS, ...w.S.drive }); if (r.impact > 0) last = t; hit = Math.max(hit, r.impact); expect(Math.hypot(A.x - x, A.z - z) / STEP, how).toBeLessThan(25); x = A.x; z = A.z;
        const q = nearestRoadPoint(x, z, HUB.roads); if (hit > 0 && t > last + .5 && A.v > 8 && Math.abs(Math.hypot(q.x - x, q.z - z) - 3.2) < .5) back = t;
      }
      expect(hit, how).toBeGreaterThan(5); expect(back, how).toBeGreaterThan(0); expect(A.trip, how).toBe(to);
    }
  });
  it('an outrun that is decided is over for the player 2.2 s later, whoever its rival still has in its way: they may begin the next one while it looks after itself, and touches nobody', () => {
    const w = world(5), S = w.S, V = w.D.V, road = roadRoute(HUB.roads.find(r => r.id === HUB.wander)!), at = (s: number, lat: number) => { const p = routePoint(road, s); return { x: p.x - p.tz * lat, z: p.z + p.tx * lat, h: Math.atan2(p.tx, p.tz) }; }, me = () => ({ x: V.x, z: V.z, h: V.h, hull: V.P.hull });
    const [R, Q] = ['Kira', 'Dex'].map(name => makeAI({ kind: 'rival', name, vmax: 16, acc: 6, brk: 8, ...bodyOf('sedan') })); S.ais.length = 0; S.ais.push(R, Q); S.traffic.scatter(null); for (const [A, s, lat] of [[R, 700, 0], [Q, 640, 3.2]] as const) { Object.assign(A, at(s, lat), { v: 13 }); S.traffic.onward(A); }
    const c = at(790, .4); resetVehicle(V, c.x, c.z, c.h); S.outrun = startOutrun(R, 60, 5, 3, undefined, { v: 34 }); S.outrun.state = 'done'; let rid = 0, near = 99, own = 0, t = 0; // decided a moment ago: the player has come to a stand before it
    for (; t < 40 && (rid === 0 || R.pace || Q.pace); t += STEP) {
      S.tick(STEP); near = Math.min(near, boxGap(R, me()), boxGap(Q, me()), boxGap(R, Q)); if (S.outrun?.A === Q && t > rid + 6) S.endOutrun(); // (the second one is given up after 6 s)
      if (!S.outrun && !rid) { rid = t; expect(R.cool).toBeGreaterThan(0); expect(R.pace, 'it is still at it').toBeDefined(); S.outrun = startOutrun(Q, 60, 5, 3, undefined, { v: 20 }); } if (rid && R.pace) own = t - rid;
    }
    expect(rid).toBeLessThan(2.3); expect(own, 'on its own for a while').toBeGreaterThan(.3); expect(t).toBeLessThan(30); expect(near).toBeGreaterThan(.1); expect([R, Q].map(A => [A.vmax, A.acc, A.brk, A.pace, A.cap])).toEqual([0, 1].map(() => [16, 6, 8, undefined, undefined])); expect([R, Q].every(onLoop)).toBe(true);
  });
  it('a car shoved by another is held against the wall and not pushed into it; one that leans on a wall is told as a scrape', () => {
    const w = world(5), V = w.D.V, T = noTouch(), A = makeAI({ kind: 'traffic', x: 4.5, h: -Math.PI / 2, v: 8, hold: true, mass: 2600 }); setWallZone([[[0, -500], [0, 500]]]); w.S.ais.length = 0; w.S.ais.push(A); resetVehicle(V, 1.2, 0, 0); let last = 0;
    for (let i = 0; i < 240; i++) { A.v = Math.min(8, A.v + 5 * STEP); A.x += Math.sin(A.h) * A.v * STEP; V.x += V.vx * STEP; const hit = w.S.collide(V, noTouch(T)); expect(V.x).toBeGreaterThan(V.P.hull.hw - 1e-6); expect(A.x - A.hull.hl).toBeGreaterThan(V.P.hull.hw); if (hit > 3) last = i; }
    expect(last).toBeLessThan(60); // one crash, and then it is only being leaned on
    w.S.ais.length = 0; resetVehicle(V, V.P.hull.hw - .001, 0, 0); V.vx = -.2; V.vz = 10; expect(w.S.collide(V, noTouch(T))).toBeCloseTo(.2, 6); expect(T.slide).toBeCloseTo(10, 6);
  });
  it('the wheels stand on the circuit\'s own ground before every step; the hub is asphalt, and so is a drag strip, its outer lanes too', () => {
    const w = world(5, ev('ardennes_gp')), V = w.D.V, c = zoneRoads(w.zone)[0], stood = (d: number, i = 200) => { const [x, z] = c.pts[i], [x1, z1] = c.pts[i + 1], L = Math.hypot(x1 - x, z1 - z), tx = (x1 - x) / L, tz = (z1 - z) / L; resetVehicle(V, x + tz * d, z - tx * d, Math.atan2(tx, tz)); w.S.drive.ground(V); return V.on.join(' '); };
    expect(stood(0)).toBe('asphalt asphalt asphalt asphalt'); expect(stood(8)).toBe('grass grass grass grass'); expect(V.ground.f).toBeLessThan(.6); expect(stood(6)).toBe('grass asphalt grass asphalt'); expect(stood(-6)).toBe('asphalt grass asphalt grass');
    const seen = new Set<string>(); w.D.stepFrame(1 / 60, NO_INPUT, { ...OPTS, ...w.S.drive, after: X => { X.on.forEach(o => seen.add(o)); } }); expect([...seen].sort()).toEqual(['asphalt', 'grass']); // the driver asks for it in each step
    const d = world(11, ev('royal_drag')), L = d.S.runner.active!.drag; for (const lane of [-6, 6]) { resetVehicle(d.D.V, L.p0!.x + L.right[0] * lane, L.p0!.z + L.right[1] * lane, L.dir); expect(zoneGround(d.zone)!.edge(d.D.V.x, d.D.V.z)).toBeLessThan(.5); d.S.drive.ground(d.D.V); expect(d.D.V.on).toEqual(['asphalt', 'asphalt', 'asphalt', 'asphalt']); }
    const h = world(5); h.D.V.on.fill('grass'); h.S.drive.ground(h.D.V); expect(h.D.V.on).toEqual(['asphalt', 'asphalt', 'asphalt', 'asphalt']); expect(h.D.V.ground).toEqual({ f: 1, r: 1, drag: 0 });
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
