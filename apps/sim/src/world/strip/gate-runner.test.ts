import path from 'node:path';
import { afterEach, beforeAll, describe, it, expect, vi } from 'vitest';
import { DRAG_LANES, EventRunner, raceCapS, type EventFx } from './events';
import { gridPlace } from './grid';
import { HOLD_MAX_S, soloCountLen } from './lights';
import { buildRoute, routePoint, routeProgress, type Pt } from './routes';
import { registerTrack, routeFor, TRACKS, type TrackData } from './district';
import { readTrackSync, setTrackDir } from './districtNode';
import { makeVehicle, carParams, resetVehicle, NO_INPUT } from '../physics';
import { STEP } from '../driver';
import { ARCHETYPES, EVENTS, STOCK_CFG, TUNE_DEF, type EventDef } from '../data';

beforeAll(() => { setTrackDir(path.resolve(process.cwd(), 'public/strip/tracks')); for (const t of TRACKS) readTrackSync(t.id); });
afterEach(() => { vi.restoreAllMocks(); readTrackSync('monza'); });
const ev = (id: string): EventDef => EVENTS.find(e => e.id === id)!;
const sedan = () => carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF);
type Log = { banners: string[]; sounds: string[] };
const fxOf = (log: Log): EventFx => ({ banner: t => { log.banners.push(t); }, sfx: n => { log.sounds.push(n); }, spawnRacerMesh: () => ({}), disposeMesh() {}, placeCp() {}, stage: () => 1, styleRating: () => 0 });
/** an event past its count, the player alone on it (the computer's cars held where they stand) */
function racing(e: EventDef, alone = true) {
  const log: Log = { banners: [], sounds: [] }, r = new EventRunner(makeVehicle(sedan()), [], fxOf(log), sedan); r.start(e);
  for (let i = 0; i < 60 * (soloCountLen(HOLD_MAX_S) + .1) && r.active!.state === 'count'; i++) { r.input(NO_INPUT, STEP); r.postStep(STEP); r.update(1 / 60); }
  expect(r.active!.state).toBe('race');
  if (alone) for (const R of r.active!.racers) R.hold = true;
  return { r, a: r.active!, log };
}
/** put the car somewhere, heading along (tx, tz), at `u` m/s */
const put = (r: EventRunner, x: number, z: number, u = 0) => { r.PV.x = x; r.PV.z = z; r.PV.u = u; };
/** the player follows `where` (race seconds in) at `hz` frames a second, each frame made of whole ticks, as Driver.stepFrame does */
function drive(r: EventRunner, where: (t: number) => Pt, hz: number, maxS: number, u = 0) {
  const a = r.active!; let tick = 0, acc = 0;
  for (let f = 0; f < maxS * hz && a.state === 'race'; f++) {
    acc += Math.min(.05, 1 / hz); let n = 0;
    while (acc >= STEP - 1e-9 && n < 6) { acc -= STEP; r.input(NO_INPUT, STEP); tick++; const [x, z] = where(tick * STEP); put(r, x, z, u); r.postStep(STEP); n++; }
    r.update(n * STEP);
  }
  return a;
}
/** a straight sprint 1,200 m long towards +z on Royal Park's data, checkpoints every 400 m: `pts` replaces its shape */
function synthetic(over: Partial<{ pts: Pt[]; loop: boolean; cps: number[] }> = {}): EventDef {
  const T = readTrackSync('monza'), route = { pts: [[0, 0], [0, 1200]] as Pt[], loop: false, cps: [0, 400, 800, 1200], ...over };
  registerTrack('monza', { ...T, offset: [0, 0], centre: { ...T.centre, width: 12 }, routes: { ...T.routes, royal_gp: route } } as TrackData);
  return { ...ev('royal_gp'), loop: route.loop, laps: route.loop ? 2 : undefined, type: route.loop ? 'circuit' : 'sprint' } as EventDef;
}

describe('gates in a race', () => {
  it('a sprint finishes on its line, not a metre short of it, and times its last sector there', () => {
    const { r, a } = racing(ev('lagoons_sprint')), route = a.route;
    for (let s = 0; s < route.len - .6; s += 20) { const p = routePoint(route, s); put(r, p.x, p.z); r.update(1 / 60); }
    const p = routePoint(route, route.len - .6); put(r, p.x, p.z); r.update(1 / 60);
    expect(a.state).toBe('race'); expect(a.timing!.sectors('me')[2].time).toBeNull();
    const q = routePoint(route, route.len); put(r, q.x + q.tx, q.z + q.tz); r.update(1 / 60);
    expect(a.state).toBe('done'); expect(a.timing!.sectors('me').every(x => x.time != null)).toBe(true);
    expect(a.timing!.sectors('me').reduce((n, x) => n + x.time!, 0)).toBeCloseTo(a.pFt!, 6);
  });
  it('one path, one time: 20 to 240 frames a second agree to the microsecond', () => {
    const v = 47.3, times = [20, 30, 60, 75, 120, 144, 240].map(hz => { const { r } = racing(synthetic()), a = drive(r, t => [1, v * t], hz, 40, v); return [a.pFt, ...a.timing!.sectors('me').map(x => x.time)]; });
    for (const t of times) { expect(t[0]).toBeCloseTo(1200 / v, 5); t.forEach((x, i) => expect(x).toBeCloseTo(times[0][i]!, 5)); }
  });
  it('the checkpoints are taken in order: the finish without them is nothing', () => {
    const { r, a } = racing(synthetic());
    put(r, 0, 1190); r.update(1 / 60); put(r, 0, 1210); r.update(1 / 60);
    expect(a.state).toBe('race'); expect(a.pCp).toBe(1);
  });
  it('driving back over a gate counts nothing, and over it again nothing more', () => {
    const { r, a, log } = racing(synthetic());
    drive(r, t => [0, 50 * t], 60, 8.1, 50); expect(a.pCp).toBe(2);
    let z = r.PV.z; for (let i = 0; i < 60; i++) { z -= .5; put(r, 0, z, -30); r.update(1 / 60); }      // back over 400 m
    expect(z).toBeLessThan(400); expect(a.pCp).toBe(2); expect(a.pS).toBeLessThan(400);
    for (let i = 0; i < 60; i++) { z += .5; put(r, 0, z, 30); r.update(1 / 60); }
    expect(a.pCp).toBe(2); expect(log.sounds.filter(s => s === 'cp')).toHaveLength(1);
  });
  it('a lap driven the wrong way round counts nothing', () => {
    const { r, a, log } = racing(ev('harbour_gp')), L = a.route.len; let s = a.pS;
    for (; s > -L - 40; s -= 5) { const p = routePoint(a.route, s); put(r, p.x, p.z, -40); r.update(1 / 8); }
    expect(a).toMatchObject({ state: 'race', pLap: 0, pCp: 1 }); expect(a.timing!.laps('me')).toBe(0); expect(log.banners).toContain('Wrong way'); expect(log.banners).not.toContain('Checkpoint missed');
  });
  it('a road beside the route does not pass its checkpoint: progress waits there and the driver is told', () => {
    const { r, a, log } = racing(synthetic());
    drive(r, t => [t > 2 ? 25 : 12.5 * t, 50 * t], 60, 10, 50);                                            // 25 m to the side at 400 m
    expect(a.pCp).toBe(1); expect(a.pS).toBeLessThan(400); expect(a.pS).toBeGreaterThan(399.9);
    expect(log.banners).toContain('Checkpoint missed'); expect(log.banners).not.toContain('Wrong way');
    expect(a.timing!.sectors('me')[0].time).toBeNull();                                                    // sector 1 ends at 400 m too
  });
  it("straight across Harbour's hairpin: a lap race keeps the checkpoint in it and says it was missed, a drift goes on from where the car is", () => {
    const gp = routeFor('harbour_gp'), d0 = routePoint(routeFor('harbour_drift'), 0), START = routeProgress(gp, d0.x, d0.z, 1400, 60).s, U = 14, DT = 1 / 30; // (the drift starts there on the lap)
    for (const id of ['harbour_gp', 'harbour_drift']) {
      const { r, a, log } = racing(ev(id)), off = id === 'harbour_gp' ? 0 : START, at = (s: number) => routePoint(a.route, s - off);  // lap metres in both
      const go = (from: number, to: number) => { for (let s = from; s <= to && a.state === 'race'; s += U * DT) { const p = at(s); put(r, p.x, p.z, U); r.update(DT); } };
      go(off + a.pS, 1935); const cp = a.pCp, p = at(1935), q = at(2075); expect(Math.hypot(q.x - p.x, q.z - p.z)).toBeLessThan(20);
      for (let k = 1; k <= 30; k++) { put(r, p.x + (q.x - p.x) * k / 30, p.z + (q.z - p.z) * k / 30, U); r.update(DT); }              // 140 m of road in a second
      go(2075, 2110); expect(log.banners).not.toContain('Wrong way');                                                               // on down the other leg, the right way
      if (off) { expect(a.pS + off).toBeCloseTo(2110, 0); go(2110, off + a.route.len + 1); expect(a).toMatchObject({ state: 'done', outcome: 'finished' }); continue; }
      expect(a.pCp).toBe(cp); expect(a.pS).toBeGreaterThan(1925); expect(a.pS).toBeLessThan(1940); expect(log.banners).toContain('Checkpoint missed'); // where it left the road, not at the checkpoint
      go(2110, 2360); expect(a.pCp).toBe(cp);                                                                                       // the one after it does not count either
      go(1985, 2010); expect(a.pCp).toBe(cp + 1); expect(log.banners.at(-1)).toBe('');                                              // back, and through it: all is well
    }
  });
  it('a figure eight: over a gate from the other leg is nothing, on its own leg it counts', () => {
    // two straights crossing at right angles at (0, 0); the checkpoint stands on the first one, right on the crossing
    const pts: Pt[] = [[0, -300], [0, 300], [300, 300], [300, 0], [-300, 0], [-300, -400], [0, -400]], at = 300, len = buildRoute(pts, true).len, cross = 600 + 300 + 300 + 300;
    const { r, a } = racing(synthetic({ pts, loop: true, cps: [0, at, cross + 200] })), P = (s: number) => routePoint(a.route, s);
    const go = (from: number, to: number) => { for (let s = from; s <= to; s += 5) { const p = P(s); put(r, p.x, p.z, 40); r.update(1 / 8); } };
    go(0, 280); expect(a.pCp).toBe(1);
    const keep = a.pS; put(r, -40, 0); r.update(0); for (let x = -40; x <= 40; x += 2) { put(r, x, 0, 40); r.update(1 / 20); }  // across it, east: along the crossing leg
    expect(a.pCp).toBe(1); expect(a.pS).toBeLessThan(at);
    put(r, P(keep).x, P(keep).z); r.update(0); go(keep, at + 20); expect(a.pCp).toBe(2);
    go(at + 20, cross + 190); expect(a.pCp).toBe(2);                                                       // through the crossing on the other leg
    go(cross + 190, len + 10); expect(a).toMatchObject({ pLap: 1, pCp: 1 }); expect(a.timing!.laps('me')).toBe(1);
  });
  it('R lands short of the next gate and never crosses it', () => {
    const { r, a } = racing(synthetic());
    drive(r, t => [50 * t > 397 ? 25 : 0, 50 * t], 60, 8.2, 50);                                           // beside the gate, 10 m past it
    r.putBack(); expect([r.PV.x, r.PV.z]).toEqual([0, 395]); r.input(NO_INPUT, STEP); r.postStep(STEP); r.update(STEP);
    expect(a.pCp).toBe(1); expect(a.state).toBe('race');
    drive(r, t => [0, 395 + 20 * t], 60, 1, 20); expect(a.pCp).toBe(2);                                    // it counts once driven over
  });
  it('R puts the car where it left the road; along the wall beside it that place moves on, over the grass it does not', () => {
    const past = (x: number) => { const { r } = racing(synthetic()); drive(r, t => [50 * t > 100 ? x : 0, 50 * t], 60, 5, 50); r.putBack(); return r.active!.pS; };
    expect(past(9)).toBeCloseTo(250, 0); expect(past(25)).toBeCloseTo(100, 0);
  });
  it('the wrong way is said while the car goes it, and no longer once it has turned round', () => {
    const { r, a, log } = racing(synthetic()), says = () => log.banners.at(-1); let z = 0;
    const go = (to: number, v: number) => { const d = Math.sign(to - z) * v * STEP; while (Math.sign(to - z) === Math.sign(d)) { z += d; put(r, 0, z, Math.abs(v)); r.PV.vz = Math.sign(d) * v; r.PV.h = d > 0 ? 0 : Math.PI; r.postStep(STEP); r.update(STEP); } };
    go(300, 40); expect(says()).not.toBe('Wrong way'); go(240, 30); expect(says()).toBe('Wrong way'); go(250, 15); expect(says()).toBe(''); expect(a.pMax - a.pS).toBeGreaterThan(14); // still 50 m short of where it had been
    r.PV.vz = 0; for (let i = 0; i < 240; i++) { r.postStep(STEP); r.update(STEP); } expect(says()).toBe('');                                                                 // stopped, facing the right way
    r.PV.h = Math.PI; for (let i = 0; i < 240; i++) { r.postStep(STEP); r.update(STEP); } expect(says()).toBe('Wrong way');                                                    // stopped, facing the wrong way
  });
  it('and from the grid of a road that is no loop too, where there is no progress to lose; the back of a grid driving up to the line is not told', () => {
    for (const id of ['lagoons_sprint', 'ardennes_sprint', 'harbour_drift', 'mountain_drift']) {
      const { r, log } = racing(ev(id)), V = r.PV, x0 = V.x, z0 = V.z, told = () => log.banners.includes('Wrong way'), go = (from: number, to: number, v: number) => { for (let d = from; Math.abs(d - from) < Math.abs(to - from); d += v * STEP) { put(r, x0 + Math.sin(h) * d, z0 + Math.cos(h) * d, Math.abs(v)); V.vx = Math.sin(h) * v; V.vz = Math.cos(h) * v; r.postStep(STEP); r.update(STEP); } }, h = V.h;
      go(0, 6, 10); expect(told(), id).toBe(false); V.h = h + Math.PI; go(6, -40, -20); expect(told(), id).toBe(true); expect(log.banners).not.toContain('Checkpoint missed');
    }
    const { r, log } = racing(ev('lagoons_sprint')), V = r.PV, q = gridPlace('lagoons_sprint', 15); V.x = r.active!.startX = q.x; V.z = r.active!.startZ = q.z; V.h = q.h;
    for (let d = 0; d < 40; d += .1) { put(r, q.x + Math.sin(q.h) * d, q.z + Math.cos(q.h) * d, 12); V.vx = Math.sin(q.h) * 12; V.vz = Math.cos(q.h) * 12; r.postStep(STEP); r.update(STEP); } expect(log.banners).not.toContain('Wrong way');
  });
  it('the back row crosses the start line without a lap', () => {
    vi.spyOn(Math, 'random').mockReturnValue(.99); // the fourth place: 8 m behind the line
    const { r, a } = racing(ev('harbour_gp')); expect(a.pS).toBeCloseTo(-8, 1);
    for (let s = -8; s < 60; s += .5) { const p = routePoint(a.route, s); put(r, p.x, p.z, 30); r.update(1 / 60); }
    expect(a).toMatchObject({ pLap: 0, pCp: 1 }); expect(a.timing!.laps('me')).toBe(0); expect(a.pS).toBeGreaterThan(50);
  });
  it('a photo finish is in crossing order, inside one frame', () => {
    for (const [ahead, want] of [[+.4, 2], [-.4, 1]] as const) {
      const { r, a } = racing(synthetic()), R = a.racers[0], v = 48;
      a.pCp = 3; a.pS = 1199.2; put(r, 0, 1199.2, v); r.update(0);                                         // both cross in this frame's two ticks
      Object.assign(R, { hold: false, x: 3, z: 1199.2 + ahead, px: 3, pz: 1199.2 + ahead, s: 1199.2 + ahead, h: 0, v }); const M = a.pack!.cars[0]; M.wait = 0; resetVehicle(M.V, 3, 1199.2 + ahead, 0); M.V.u = M.V.vz = M.v = v; M.V.gear = 5;
      for (let i = 1; i <= 4; i++) { r.input(NO_INPUT, STEP); put(r, 0, 1199.2 + v * i * STEP, v); r.postStep(STEP); }
      r.update(4 * STEP);
      expect(a.state).toBe('done'); expect(R.estimated ?? false).toBe(false);
      expect(R.ft! - a.pFt!).toBeCloseTo(-ahead / v, 3);
      expect(r.results()!.pos).toBe(want);
    }
  });
  it('a drag takes the same time in every lane and at every frame rate, and so do the computer cars', () => {
    const seen = new Set<string>(), others = new Set<string>();
    for (let lane = 0; lane < 4; lane++) for (const hz of [20, 30, 60, 120, 144]) {
      let n = 0; vi.spyOn(Math, 'random').mockImplementation(() => (n++ === 0 ? (lane + .5) / 4 : .5));
      const { r, a } = racing(ev('royal_drag')), g = a.drag, L = DRAG_LANES[g.lane], v = 21.7; expect(g.lane).toBe(lane); // slow enough for the others to be home first
      drive(r, t => [g.p0!.x + g.fwd[0] * v * t + g.right[0] * L, g.p0!.z + g.fwd[1] * v * t + g.right[1] * L], hz, 20, v);
      seen.add(a.pFt!.toString()); expect(g.ai.every(o => o.ft != null && !o.estimated)).toBe(true); others.add(g.ai.map(o => o.ft).join());
      expect(a.pFt!).toBeCloseTo(routeFor('royal_drag').len / v, 6);
    }
    expect(seen.size).toBe(1); expect(others.size).toBe(1);
  });
});

describe('the end of a run', () => {
  const at = (r: EventRunner, s: number) => { const p = routePoint(r.active!.route, Math.min(s, r.active!.route.len)); put(r, p.x + p.tx * Math.max(0, s - r.active!.route.len), p.z + p.tz * Math.max(0, s - r.active!.route.len)); r.update(1 / 60); };
  it('a run left between its end and its results counts, once; one left on the road is given up', () => {
    const late: unknown[] = [], gone: string[] = [], hook = (r: EventRunner) => { r.onLate = x => { late.push(x); }; r.onAbandon = e => { gone.push(e.id); }; };
    const one = racing(ev('lagoons_sprint')); hook(one.r); for (let s = 0; one.a.state === 'race'; s += 20) at(one.r, s);
    expect(one.a.results).toBeNull(); one.r.cleanup(); one.r.cleanup(); expect(late).toEqual([expect.objectContaining({ outcome: 'finished', failed: null, time: one.a.pFt })]); expect(gone).toEqual([]);
    const two = racing(ev('lagoons_sprint')); hook(two.r); for (let s = 0; s < 500; s += 20) at(two.r, s); two.r.quit(); expect(late).toHaveLength(1); expect(gone).toEqual(['lagoons_sprint']);
    const three = racing(ev('lagoons_sprint')); hook(three.r); for (let s = 0; three.a.state === 'race'; s += 20) at(three.r, s); for (let i = 0; i < 90; i++) three.r.update(1 / 60);
    expect(three.a.results).not.toBeNull(); three.r.cleanup(); expect(late).toHaveLength(1); expect(gone).toHaveLength(1); // the scene has the results already
  });
});

describe('out of time', () => {
  it('a car that never moves gets no time in any of the twenty events', () => {
    for (const e of EVENTS) {
      const { r, a, log } = racing(e, false); let n = 0; r.onFinish = () => { n++; };
      const cap = raceCapS(a.target); a.time = cap - .5;
      for (let i = 0; i < 60 && a.state === 'race'; i++) { r.input(NO_INPUT, STEP); r.postStep(STEP); r.update(1 / 60); }
      const res = r.results()!;
      expect(res, e.id).toMatchObject({ outcome: 'timedOut', why: null, time: null }); expect(res.failed).toBeTruthy(); expect(n).toBe(1);
      expect(res.list.some(p => p.estimated)).toBe(false); expect(res.list.find(p => p.me)!.ft ?? null).toBeNull();
      expect(res.list[res.list.length - 1].me, e.id).toBe(true); expect(res.pos).toBe(res.list.length);                              // behind everyone, whoever is home
      expect(log.sounds).not.toContain('finish'); expect(log.banners).not.toContain('Finish');
    }
  });
});
