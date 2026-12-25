import path from 'node:path';
import { beforeAll, beforeEach, describe, it, expect, vi } from 'vitest';
import { DRAG_LANES, EventRunner, countBegun, countProgress, sortStandings, STILL_S, type EventFx, type NetField, type Racer } from './events';
import { HOLD_MAX_S, soloCountLen } from './lights';
import { bodyOf, makeAI, type AI } from './ai';
import { cpPoint, nearestRoadPoint, routePoint } from './routes';
import { gridPlace } from './grid';
import { routeFor, trackLoaded, trackOfEvent, TRACKS } from './district';
import { zoneGround, zoneRoads } from './zone';
import { readTrackSync, setTrackDir } from './districtNode';
import { pointOnRoad } from './roadGraph';
import { makeVehicle, carParams, resetVehicle, NO_INPUT, type Params } from '../physics';
import { ARCHETYPES, EVENTS, STOCK_CFG, TUNE_DEF, specFor, type EventDef } from '../data';
import { hullFor } from '../hull';
import { baselines, stock } from '../lab/cars';
import { axlesOf, standOn } from '../surface';
import { seedWorld } from '../random';

beforeAll(() => { setTrackDir(path.resolve(process.cwd(), 'public/strip/tracks')); for (const t of TRACKS) readTrackSync(t.id); });

const ev = (id: string): EventDef => EVENTS.find(e => e.id === id)!;
const sprint = ev('lagoons_sprint'), drag = ev('royal_drag'), circuit = ev('harbour_gp'), streetx = ev('drylagoon_x');
const sedan = () => carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF);
/** past the longest solo start-light count (the lights and the longest hold) */
const PAST_COUNT = soloCountLen(HOLD_MAX_S) + .1;

type StubFx = EventFx & { cps: ({ tx: number; tz: number } | undefined)[]; banners: string[]; sounds: string[]; spawned: unknown[]; disposed: unknown[] };
function stubFx(): StubFx {
  const cps: StubFx['cps'] = [], banners: string[] = [], sounds: string[] = [], spawned: unknown[] = [], disposed: unknown[] = [];
  return { cps, banners, sounds, spawned, disposed, banner: t => { banners.push(t); }, sfx: n => { sounds.push(n); }, spawnRacerMesh: (cfg, who, style) => { const m = { cfg, who, style }; spawned.push(m); return m; }, disposeMesh: m => { disposed.push(m); }, placeCp: (p, t) => { if (p) cps.push(t); }, stage: () => 1, styleRating: () => 0 };
}
function runner(_ev: EventDef): EventRunner {
  const ais: AI[] = [];
  const at = (s: number) => { const [x, z] = pointOnRoad('loop', s); return { x, z }; };
  for (let i = 0; i < 6; i++) ais.push(makeAI({ kind: 'traffic', vmax: 12, acc: 5, brk: 8, ...at(i * 100) }));
  ais.push(makeAI({ kind: 'rival', vmax: 16, acc: 6, brk: 10, name: 'Rico', ...at(450) }));
  return new EventRunner(makeVehicle(sedan()), ais, stubFx(), sedan);
}
function tick(r: EventRunner, seconds: number): void {
  const dt = 1 / 60;
  for (let i = 0; i < Math.round(seconds * 60); i++) { r.input(NO_INPUT, dt); r.postStep(dt); r.update(dt); }
}
/* Progress along a route is tracked incrementally (routeProgress searches ±45 m around the last s each step),
   so a single jump to the last checkpoint is not seen as progress. "Teleport" in 20 m hops along the route,
   one update per hop, ending exactly at the last checkpoint. */
function teleportToEnd(r: EventRunner): void {
  const a = r.active!, route = a.route, last = cpPoint(route, route.cps.length - 1);
  for (let s = a.pS; s < route.len; s += 20) { const p = routePoint(route, s); resetVehicle(r.PV, p.x, p.z, Math.atan2(p.tx, p.tz)); r.update(1 / 60); if (r.active!.state !== 'race') return; }
  resetVehicle(r.PV, last.x, last.z, r.PV.h);
}

describe('strip events', () => {
  it('an event quit without results is reported once; one with results is not', () => {
    const r = runner(sprint), quit: string[] = []; r.onAbandon = e => quit.push(e.id);
    r.start(sprint); tick(r, 1); r.quit(); r.cleanup(); expect(quit).toEqual(['lagoons_sprint']);
    r.start(drag); r.start(sprint); expect(quit).toEqual(['lagoons_sprint', 'royal_drag']); // a new start abandons the old one
    tick(r, PAST_COUNT); teleportToEnd(r); tick(r, 0.5); r.results(); r.cleanup(); expect(quit).toEqual(['lagoons_sprint', 'royal_drag']);
  });
  it('put back in a race, the car stands on the route where it had got to, with a computer\'s car there too, facing the way the race runs, and is not told it goes the wrong way', () => {
    const r = runner(sprint), fx = r.fx as StubFx, V = r.PV; r.start(sprint); tick(r, PAST_COUNT); const a = r.active!; expect(a.state).toBe('race'); for (const R of a.racers) R.hold = true;
    for (let s = 0; s <= 500; s += 4) { const p = routePoint(a.route, s); resetVehicle(V, p.x, p.z, Math.atan2(p.tx, p.tz)); r.update(1 / 60); } expect(a.pS).toBeCloseTo(500, 3);
    for (const s of [500, 494, 488, 482]) for (const lane of [0, 3, -3]) { const p = routePoint(a.route, s); r.ais.push(makeAI({ x: p.x - p.tz * lane, z: p.z + p.tx * lane, h: Math.atan2(p.tx, p.tz), hold: true })); }
    V.h += Math.PI; r.putBack(); const p = routePoint(a.route, a.pS); expect(a.pS).toBeCloseTo(500, 3); expect(Math.sin(V.h) * p.tx + Math.cos(V.h) * p.tz).toBeGreaterThan(.99); expect(Math.hypot(V.x - p.x, V.z - p.z)).toBeLessThan(.01);
    fx.banners.length = 0; tick(r, 1); expect(fx.banners).not.toContain('Wrong way'); expect(a.time).toBeGreaterThan(1); // the clock runs on
  });
  it('put back from the grass, the car stands where it left the road: not on the piece of it beyond a hairpin, though that one is nearer by then', () => {
    for (const id of ['airfield_gp', 'airfield_sprint']) {
      const r = runner(ev(id)), V = r.PV, track = trackLoaded('silverstone')!; r.roads = () => zoneRoads({ kind: 'track', track }); r.start(ev(id)); tick(r, PAST_COUNT); const a = r.active!, half = r.roads()[0].width / 2; for (const R of a.racers) R.hold = true;
      const to = (x: number, z: number): void => { const L = Math.hypot(x - V.x, z - V.z), n = Math.ceil(L / .5), x0 = V.x, z0 = V.z; for (let i = 1; i <= n; i++) { V.x = x0 + (x - x0) * i / n; V.z = z0 + (z - z0) * i / n; r.update(1 / 120); } };
      const from = 1640, over = routePoint(a.route, 1705); for (let s = a.pS; s < from; s += 5) { const p = routePoint(a.route, s); to(p.x, p.z); } const p = routePoint(a.route, from); to(p.x, p.z); expect(a.pS).toBeCloseTo(from, 1);
      let left = from, cut = 0; const x0 = V.x, z0 = V.z;
      for (let k = 1; k <= 40; k++) {
        to(x0 + (over.x - x0) * k / 40, z0 + (over.z - z0) * k / 40); const q = nearestRoadPoint(V.x, V.z, r.roads()), off = Math.hypot(q.x - V.x, q.z - V.z); if (off < half) { if (a.pS < from + 25) left = a.pS; else break; } else if (a.pS > left + 20) {
          cut++; const at = { x: V.x, z: V.z, pS: a.pS, pMax: a.pMax, kept: a.keptS }; r.putBack(); expect(a.pS, `${id}: left at ${left.toFixed(0)}, back at ${a.pS.toFixed(0)}`).toBeLessThan(left + 5.1); expect(left - a.pS).toBeLessThan(3); const b = routePoint(a.route, a.pS); expect(Math.hypot(V.x - b.x, V.z - b.z)).toBeLessThan(3.1);
          V.x = at.x; V.z = at.z; a.pS = at.pS; a.pMax = at.pMax; a.keptS = at.kept; a.still = 0; }
      }
      expect(cut, id).toBeGreaterThan(3);
      to(over.x, over.z); expect(a.pS).toBeGreaterThan(1700); tick(r, STILL_S + .1); r.putBack(); expect(a.pS).toBeGreaterThan(1700); // on the road again for as long as R would hold it, it goes on from there
    }
  });
  it('along the edge of the road the place goes with the car; further out over the grass it stays where the road was left', () => {
    const r = runner(sprint), V = r.PV, track = trackLoaded('interlagos')!; r.roads = () => zoneRoads({ kind: 'track', track }); r.start(sprint); tick(r, PAST_COUNT); const a = r.active!, half = r.roads()[0].width / 2; for (const R of a.racers) R.hold = true;
    const along = (from: number, to: number, right: number): void => { for (let s = from; s <= to; s++) { const p = routePoint(a.route, s); V.x = p.x - p.tz * right; V.z = p.z + p.tx * right; r.update(1 / 120); } };
    along(1, 100, 0); along(100, 220, half + 3); r.putBack(); a.still = 0; expect(a.pS).toBeGreaterThan(215); expect(a.pS).toBeLessThan(225);
    along(220, 260, 0); along(260, 340, half + 9); expect(a.pS).toBeGreaterThan(325); r.putBack(); expect(a.pS).toBeGreaterThan(250); expect(a.pS).toBeLessThan(270);
  });
  it('and so on every circuit: a car that comes straight off the road goes back to where it did, give or take the inside of the tightest bends', () => {
    let n = 0, wide = 0; for (const e of EVENTS) { if (e.type === 'drag') continue; const track = trackLoaded(trackOfEvent(e.id))!, r = runner(e), V = r.PV, roads = zoneRoads({ kind: 'track', track }), half = roads[0].width / 2, onRoad = () => { const q = nearestRoadPoint(V.x, V.z, roads); return Math.hypot(q.x - V.x, q.z - V.z) <= half; }; r.roads = () => roads; r.start(e); tick(r, PAST_COUNT); const a = r.active!; r.ais.length = a.racers.length = 0;
      for (let s = 20; s < a.route.len - 30; s += 20) for (const side of [1, -1]) { const p = routePoint(a.route, s); V.x = p.x; V.z = p.z; r.update(1 / 120); expect(a.pS).toBeCloseTo(s, 3); a.keptS = s; let other = false;
        for (let d = .5; d <= half + 8 && !other; d += .5) { V.x = p.x - p.tz * d * side; V.z = p.z + p.tx * d * side; r.update(1 / 120); other = d > half + .6 && onRoad(); }
        if (!other) { r.putBack(); n++; expect(Math.abs(a.pS - s), `${e.id} at ${s} m, ${side > 0 ? 'right' : 'left'}`).toBeLessThan(17); if (Math.abs(a.pS - s) > 5) wide++; a.still = 0; } a.pS = a.pMax = a.keptS = s; }
    } expect(n).toBeGreaterThan(5000); expect(wide).toBeLessThan(n / 100);
  });
  it('leaving a race puts the car on the circuit, facing the way it runs, whichever way it was going', () => {
    const r = runner(sprint), V = r.PV, track = trackLoaded('interlagos')!; r.roads = () => zoneRoads({ kind: 'track', track }); r.start(sprint); tick(r, PAST_COUNT); V.h += Math.PI; r.quit();
    const q = nearestRoadPoint(V.x, V.z, r.roads()); expect(r.active).toBeNull(); expect(Math.sin(V.h) * q.tx + Math.cos(V.h) * q.tz).toBeGreaterThan(.99);
  });
  it('a sprint counts down, then races, then finishes when the player passes the last node', () => { const r = runner(sprint); r.start(sprint); expect(r.active!.state).toBe('count'); tick(r, PAST_COUNT); expect(r.active!.state).toBe('race'); teleportToEnd(r); tick(r, 0.5); expect(r.active!.state).toBe('done'); const res = r.results()!; expect(res.pos).toBeGreaterThanOrEqual(1); expect(res.failed).toBeNull(); });
  it('a lap race lights five lights a second apart, then goes after the hold', () => {
    const rnd = vi.spyOn(Math, 'random').mockReturnValue(0); // the shortest hold: 0.5 s
    try {
      const r = runner(sprint), fx = r.fx as StubFx; r.start(sprint);
      for (let i = 1; i <= 52; i++) { r.input(NO_INPUT, .1); r.postStep(.1); r.update(.1); if (i === 48) expect(r.active!.state).toBe('count'); }
      expect(r.active!.state).toBe('race');
      expect(fx.sounds).toEqual(['beep', 'beep', 'beep', 'beep', 'beep', 'go']);
      expect(fx.banners.filter(b => ['3', '2', '1', 'GO'].includes(b))).toEqual([]);
    } finally { rnd.mockRestore(); }
  });
  it('a drag counts 3, 2, 1, GO: each shown once, with one beep each and the horn', () => {
    const r = runner(drag), fx = r.fx as StubFx; r.start(drag); expect(countBegun(r.active!)).toBe(true); tick(r, 3.2);
    expect(r.active!.state).toBe('race'); expect(fx.banners).toEqual(['3', '2', '1', 'GO']); expect(fx.sounds).toEqual(['beep', 'beep', 'beep', 'go']);
  });
  it('the camera sweep follows the lights', () => {
    const rnd = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      const r = runner(circuit); r.start(circuit);
      expect(countProgress(r.active!)).toBe(0);
      tick(r, 2.45); expect(countProgress(r.active!)).toBeCloseTo(.5, 1);
    } finally { rnd.mockRestore(); }
  });
  it("a circuit's standings carry keys, colours and gaps once racing", () => {
    const rnd = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      const r = runner(circuit); r.start(circuit); tick(r, PAST_COUNT + 6);
      const st = r.standings();
      expect(st.every(p => typeof p.key === 'string')).toBe(true);
      expect(st.find(p => p.me)!.key).toBe('me');
      expect(st.filter(p => !p.me).every(p => typeof p.color === 'string')).toBe(true);
      expect(st[0].gap ?? null).toBeNull();
      for (const p of st.slice(1)) expect(p.gap == null || (Number.isFinite(p.gap) && p.gap >= 0)).toBe(true);
    } finally { rnd.mockRestore(); }
  });
  it('every place on the grid has all four wheels on the asphalt, for every car, and faces the way the circuit runs there', () => {
    const fleet = baselines().map(c => makeVehicle(stock(c.spec))); let n = 0;
    for (const e of EVENTS) { if (e.type === 'drag') continue; const zone = { kind: 'track', track: trackLoaded(trackOfEvent(e.id))! } as const, G = zoneGround(zone)!, roads = zoneRoads(zone), r = runner(e); r.start(e); const a = r.active!, cars = [r.PV, ...a.racers]; expect(cars).toHaveLength(4);
      for (const c of cars) { const q = nearestRoadPoint(c.x, c.z, roads); expect(Math.abs(Math.sin(c.h) * q.tx + Math.cos(c.h) * q.tz), e.id).toBeGreaterThan(.95); for (const V of fleet) { resetVehicle(V, c.x, c.z, c.h); standOn(V, G, axlesOf(V.P)); n++; expect(V.on, `${e.id}, ${c.x.toFixed(1)} ${c.z.toFixed(1)}`).toEqual(['asphalt', 'asphalt', 'asphalt', 'asphalt']); } }
      for (const c of cars) for (const o of cars) if (c !== o) expect(Math.hypot(c.x - o.x, c.z - o.z), e.id).toBeGreaterThan(5); r.cleanup();
    } expect(n).toBeGreaterThan(2500);
  });
  it("the computer's cars are as big and as heavy as the bodies they are drawn with, and those come from the seed, like the drivers", () => {
    const field = (seed: number) => { seedWorld(seed); try { const r = runner(circuit); r.start(circuit); return { racers: r.active!.racers, styles: ((r.fx as StubFx).spawned as { style: string }[]).map(m => m.style) }; } finally { seedWorld(null); } }, seen = new Set<string>();
    for (let seed = 1; seed < 9; seed++) { const { racers, styles } = field(seed); expect(styles).toHaveLength(3); racers.forEach((R, i) => { expect({ mass: R.mass, hull: R.hull }).toEqual(bodyOf(styles[i])); seen.add(styles[i]); }); expect(field(seed).styles).toEqual(styles); }
    expect([...seen].sort()).toEqual(['coupe', 'sports']); expect(bodyOf('sports').mass).toBe(ARCHETYPES.sports.mass); expect(bodyOf('truck').hull).toEqual(hullFor({ bodyStyle: 'truck' })); expect(bodyOf('sedan', 'smart-fortwo').hull).toEqual(hullFor({ meshId: 'smart-fortwo' }));
  });
  it('drag and drift have no timing', () => {
    const r = runner(drag); r.start(drag); expect(r.active!.timing).toBeNull();
    const d = ev('harbour_drift'); r.start(d); expect(r.active!.timing).toBeNull();
  });
  it('standings put a DNF last and sort finishers by time', () => { const list = [{ name: 'a', ft: 30 }, { name: 'You', me: true, ft: 25 }, { name: 'b', ft: null, s: 100 }]; expect(sortStandings(list, 'sprint').map(p => p.name)).toEqual(['You', 'a', 'b']); });
  it('drift sorts by score', () => { expect(sortStandings([{ name: 'a', score: 10 }, { name: 'You', me: true, score: 40 }], 'drift')[0].name).toBe('You'); });
  it('a blown engine fails a drag race', () => { const r = runner(drag); r.start(drag); tick(r, 4); r.PV.overRev = 2; r.update(1/60); expect(r.active!.fail).toBe('Engine blown'); expect(r.results()!.failed).toBe('Engine blown'); });
  it('cleanup removes racers from the AI list and restores traffic', () => { const r = runner(circuit); r.start(circuit); const n = r.ais.length; r.cleanup(); expect(r.active).toBeNull(); expect(r.ais.length).toBeLessThan(n); expect(r.ais.every(a => !a.parked)).toBe(true); });
  it('placeCp gets the route tangent as a unit vector', () => {
    const r = runner(circuit); const fx = r.fx as StubFx; r.start(circuit); tick(r, PAST_COUNT);
    expect(fx.cps.length).toBeGreaterThan(0);
    for (const t of fx.cps) { expect(t).toBeDefined(); expect(Math.hypot(t!.tx, t!.tz)).toBeCloseTo(1, 3); }
  });
  it('cleanup calls onCleanup once', () => { const r = runner(sprint); let n = 0; r.onCleanup = () => { n++; }; r.start(sprint); r.cleanup(); r.cleanup(); expect(n).toBe(1); });
  it('cleanup un-parks the traffic a no-traffic event parked and disposes every racer mesh', () => { const r = runner(streetx); const fx = r.fx as StubFx; r.start(streetx); expect(r.ais.some(a => a.parked)).toBe(true); expect(fx.spawned.length).toBe(3); r.cleanup(); expect(r.active).toBeNull(); expect(r.ais.every(a => !a.parked)).toBe(true); expect(fx.disposed.length).toBe(fx.spawned.length); expect(new Set(fx.disposed)).toEqual(new Set(fx.spawned)); });
  it('cleanup after a drag race restores parked traffic and disposes every drag car', () => { const r = runner(drag); const fx = r.fx as StubFx; r.start(drag); expect(r.ais.some(a => a.parked)).toBe(true); expect(fx.spawned.length).toBe(3); r.cleanup(); expect(r.active).toBeNull(); expect(r.ais.every(a => !a.parked)).toBe(true); expect(fx.disposed.length).toBe(fx.spawned.length); expect(new Set(fx.disposed)).toEqual(new Set(fx.spawned)); });
  it('a circuit counts its laps through the checkpoints', () => {
    const r = runner(circuit); r.start(circuit); tick(r, PAST_COUNT); expect(r.active!.state).toBe('race');
    const route = r.active!.route;
    for (let s = 0; s <= route.len * 2 + 20; s += 20) { const p = routePoint(route, s); resetVehicle(r.PV, p.x, p.z, Math.atan2(p.tx, p.tz)); r.update(1 / 60); if (r.active!.state !== 'race') break; }
    expect(r.active!.state).toBe('done'); tick(r, 1.5); expect(r.results()!.pos).toBeGreaterThanOrEqual(1);
  });
  it('the flag times the last lap: the player and the computer cars finish with every lap counted', () => {
    // the last lap ends on the line itself, for everyone
    const r = runner(circuit); r.start(circuit); tick(r, PAST_COUNT);
    const a = r.active!, route = a.route;
    for (let s = 0; s <= route.len * a.laps + 20; s += 20) { const p = routePoint(route, s); resetVehicle(r.PV, p.x, p.z, Math.atan2(p.tx, p.tz)); r.update(1 / 60); if (a.state !== 'race') break; }
    expect(a.state).toBe('done');
    expect(a.timing!.laps('me')).toBe(a.laps);
    const r2 = runner(circuit); r2.start(circuit); tick(r2, PAST_COUNT);
    const b = r2.active!;
    for (let i = 0; i < 400 * 60 && !b.racers.some(R => R.done); i++) r2.update(1 / 60);      // the player idles; the others race
    const done = b.racers.filter(R => R.done && R.key);
    expect(done.length).toBeGreaterThan(0);
    for (const R of done) expect(b.timing!.laps(R.key!)).toBe(b.laps);
  });

  it('a sprint times its final sector at the flag', () => {
    const r = runner(sprint); r.start(sprint); tick(r, PAST_COUNT);
    const a = r.active!, route = a.route;
    for (let s = 0; s <= route.len - .6; s += 20) { const p = routePoint(route, Math.min(s, route.len - .6)); resetVehicle(r.PV, p.x, p.z, Math.atan2(p.tx, p.tz)); r.update(1 / 60); }
    const p = routePoint(route, route.len - .6); resetVehicle(r.PV, p.x, p.z, Math.atan2(p.tx, p.tz)); r.update(1 / 60);
    expect(a.state).toBe('race');                                        // 0.6 m short of the line is not home yet
    expect(a.timing!.sectors('me').map(x => x.time != null)).toEqual([true, true, false]);
    r.PV.x += p.tx * .7; r.PV.z += p.tz * .7; r.update(1 / 60);
    expect(a.state).toBe('done');
    expect(r.active!.timing!.sectors('me').map(x => x.time != null)).toEqual([true, true, true]);
  });

  it('a drag finishes at its length', () => {
    const r = runner(drag); r.start(drag); tick(r, 4); const a = r.active!, route = routeFor(drag.id);
    const p0 = a.drag.p0!; resetVehicle(r.PV, p0.x + a.drag.fwd[0] * route.len, p0.z + a.drag.fwd[1] * route.len, a.drag.dir); r.update(1 / 60);
    expect(a.state).toBe('done'); expect(r.results()!.failed).toBeNull();
  });
  it('a drift sector finishes at its last checkpoint', () => {
    const d = ev('harbour_drift'), r = runner(d); r.start(d); tick(r, 4); teleportToEnd(r); tick(r, 0.5); expect(r.active!.state).toBe('done');
  });
});

describe('the race cap', () => {
  it('is the larger of 600 s and 60 s plus 1 s per 8 m', async () => {
    const { raceCapS } = await import('./events');
    expect(raceCapS(402)).toBe(600);
    expect(raceCapS(13938)).toBeCloseTo(1802.25, 1);
  });
  it('a drag at the last stages is run against more of your own power by a car that can answer with nitrous; an electric one has none, and meets its equals, each a little different', () => {
    const at = (P: Params, stage: number) => { const V = makeVehicle(P), fx = { ...stubFx(), stage: () => stage }, r = new EventRunner(V, [], fx, () => P), share: number[] = []; for (let n = 1; n <= 8; n++) { seedWorld(n); r.start(drag); for (const o of r.active!.drag.ai) { share.push(o.V.P.tqMul / P.tqMul); expect(o.V.P.peakT / P.peakT).toBeCloseTo(o.V.P.tqMul / P.tqMul, 9); } r.cleanup(); } return [Math.min(...share), Math.max(...share)]; };
    const petrol = sedan(), electric = carParams(specFor({ make: 'Tezla', model: 'Modell 3', bodyStyle: 'sedan', year: 2024 }), STOCK_CFG.perf, TUNE_DEF); expect(electric.motor).not.toBeNull();
    const tuned = carParams(sedan().spec, { ...STOCK_CFG.perf, engine: 3 }, TUNE_DEF); expect(tuned.tqMul).toBeGreaterThan(1.3); // (parts count once)
    for (const [P, least, most] of [[petrol, 1.11, 1.17], [tuned, 1.11, 1.17], [electric, .97, 1.03]] as const) { const [lo, hi] = at(P, 5); expect(lo).toBeGreaterThanOrEqual(least); expect(hi).toBeLessThanOrEqual(most); expect(hi - lo).toBeGreaterThan(.03); }
    expect(at(electric, 1)[1]).toBeLessThanOrEqual(.97); for (const st of [2, 3, 4, 5]) expect(at(electric, st)[0], `stage ${st}`).toBeGreaterThan(at(electric, st - 1)[0]); // the first stages are as easy as before, and each is harder than the one before it
  });
  it('a drag on a no-traffic event runs no lane traffic', () => {
    const r = runner(drag); r.start(drag); expect(drag.noTraffic).toBe(true); expect(r.active!.drag.trafficA).toHaveLength(0);
    expect(r.ais.filter(a => a.kind === 'traffic').every(a => a.parked)).toBe(true);
  });
});

describe('a challenge: the other cars are people', () => {
  // the clock the racers share, and the green light on it (null until the server has named it)
  let clock = 0, go: number | null = null;
  beforeEach(() => { clock = 0; go = null; });
  const field = (over: Partial<NetField> = {}): NetField => ({
    slot: 2,
    others: [{ id: 'p2', name: 'Ana', slot: 0, color: '#ffd23f', style: 'coupe' }, { id: 'p3', name: 'Bo', slot: 1, color: '#2a9df4', style: 'coupe' }],
    goAt: () => go, now: () => clock, ...over,
  });
  /** `seconds` of updates at `hz` a second, the clock moving with them */
  function tickClock(r: EventRunner, seconds: number, hz = 60): void {
    const dt = 1 / hz;
    for (let i = 0; i < Math.round(seconds * hz); i++) { clock += 1000 / hz; r.input(NO_INPUT, dt); r.postStep(dt); r.update(dt); r.people(); }
  }
  /** a challenge on `e`, past its green light (at 5 s) */
  function racing(e: EventDef, over: Partial<NetField> = {}): EventRunner {
    const r = runner(e); go = 5000; r.start(e, { net: field(over) }); tickClock(r, 5.1);
    expect(r.active!.state).toBe('race');
    return r;
  }
  const people = (r: EventRunner) => r.active!.racers as Racer[];

  it('a challenge spawns only the people', () => {
    const r = runner(circuit), fx = r.fx as StubFx; r.start(circuit, { net: field({ meshId: 'nissan-370z' }) });
    for (const car of fx.spawned) expect(car).toMatchObject({ who: { meshId: 'nissan-370z' } });
    expect(fx.spawned.map(m => { const s = m as { cfg: { color: string }; who: { name: string; style: string } }; return [s.who.name, s.who.style, s.cfg.color]; }))
      .toEqual([['Ana', 'coupe', '#ffd23f'], ['Bo', 'coupe', '#2a9df4']]);
    expect(people(r).map(p => [p.name, p.remote, p.pid, p.kind])).toEqual([['Ana', true, 'p2', 'racer'], ['Bo', true, 'p3', 'racer']]);
    expect(people(r).every(p => r.ais.includes(p))).toBe(true); // the scene draws what is in the AI list
    const d = runner(drag), dfx = d.fx as StubFx; d.start(drag, { net: field() });
    expect(d.active!.drag.ai).toEqual([]);
    expect(dfx.spawned).toHaveLength(2);
  });
  it('a person who finishes has their last lap timed', () => {
    const r = racing(circuit), a = r.active!, P = people(r).find(R => R.remote)!;
    P.s = a.target - 1; a.timing!.step(P.key!, P.s, a.time);
    r.remoteDone(P.pid!, a.time + .2);
    expect(a.timing!.laps(P.key!)).toBe(a.laps);
  });

  it('everyone stands on the place the room gave', () => {
    const r = runner(circuit); r.start(circuit, { net: field({ slot: 2 }) });
    const [ana, bo] = people(r), on = (at: { x: number; z: number; h: number }, slot: number) => { const g = gridPlace(circuit.id, slot); expect(at.x).toBeCloseTo(g.x, 6); expect(at.z).toBeCloseTo(g.z, 6); expect(at.h).toBeCloseTo(g.h, 6); };
    on(r.PV, 2); on(ana, 0); on(bo, 1); // the third place, the first, the second (grid.test.ts: where they are)
    expect([r.active!.pS, ana.s, bo.s]).toEqual([-8, 0, 0]); expect([ana.num, bo.num]).toEqual([1, 2]);
    const from = routePoint(r.active!.route, 0), me = { along: (r.PV.x - from.x) * from.tx + (r.PV.z - from.z) * from.tz, right: (r.PV.x - from.x) * -from.tz + (r.PV.z - from.z) * from.tx };
    expect(me.along).toBeCloseTo(-8, 0); expect(me.right).toBeCloseTo(-3, 0); // back row, left
    for (let i = 0; i < 20; i++) { const again = runner(circuit); again.start(circuit, { net: field({ slot: 2 }) }); on(again.PV, 2); } // never a random place
  });
  it('every size of room stands on as many places, and the back row is not told it is going the wrong way', () => {
    for (const n of [4, 8, 12, 16]) {
      const others = Array.from({ length: n - 1 }, (_, i) => ({ id: 'p' + i, name: 'N' + i, slot: i, color: '#fff', style: 'coupe' as const }));
      const r = runner(circuit), fx = r.fx as StubFx; clock = 0; go = 5000; r.start(circuit, { net: field({ slot: n - 1, others }) });
      expect(people(r)).toHaveLength(n - 1);
      expect(new Set([r.PV, ...people(r)].map(c => c.x.toFixed(2) + ',' + c.z.toFixed(2))).size, `a grid of ${n}`).toBe(n);
      expect(r.active!.pS).toBe(-8 * ((n - 1) >> 1));
      tickClock(r, 13); // eight seconds past the green, still standing on the last place
      expect(r.active!.state).toBe('race'); expect(fx.banners).not.toContain('Wrong way');
    }
  });
  it('the back of the grid crosses the line without a lap, and its laps are as long as everybody else\'s', () => {
    const others = Array.from({ length: 15 }, (_, i) => ({ id: 'p' + i, name: 'N' + i, slot: i, color: '#fff', style: 'coupe' as const }));
    const r = runner(circuit); clock = 0; go = 5000; r.start(circuit, { net: field({ slot: 15, others }) }); tickClock(r, 6);
    const a = r.active!, at = (s: number) => { const p = routePoint(a.route, ((s % a.route.len) + a.route.len) % a.route.len); r.PV.x = p.x; r.PV.z = p.z; r.PV.h = Math.atan2(p.tx, p.tz); r.PV.v = 40; r.update(1 / 60); };
    expect(a.pS).toBeCloseTo(-56, 0);
    for (let s = -56; s <= 40; s += 4) at(s);
    expect(a.pS).toBeCloseTo(40, 0); expect(a.timing!.laps('me')).toBe(0);
    for (let s = 40; s <= a.route.len + 8; s += 4) at(s);
    expect(a.timing!.laps('me')).toBe(1); expect(Math.abs(a.pS - a.route.len - 8)).toBeLessThan(4.1);
  });
  it('a drag fills the middle lanes first, so two people race side by side on the tarmac', () => {
    /** metres to the right of the drag line: this player, then the others; and the lane the drag holds this player in */
    const lanes = (slot: number, others: number[]) => {
      const d = runner(drag); d.start(drag, { net: field({ slot, others: others.map((sl, i) => ({ id: 'p' + i, name: 'N' + i, slot: sl, color: '#fff', style: 'coupe' as const })) }) });
      const g = d.active!.drag, right = (at: { x: number; z: number }) => (at.x - g.p0!.x) * g.right[0] + (at.z - g.p0!.z) * g.right[1];
      return { me: right(d.PV), others: people(d).map(right), lane: g.lane };
    };
    const near = (v: number) => expect.closeTo(v, 4);
    expect(DRAG_LANES).toEqual([-6, -2, 2, 6]); // the outside two are on the edge of the tarmac
    expect(lanes(0, [1])).toEqual({ me: near(-2), others: [near(2)], lane: 1 });
    expect(lanes(1, [0])).toEqual({ me: near(2), others: [near(-2)], lane: 2 });
    expect(lanes(2, [0, 1])).toEqual({ me: near(-6), others: [near(-2), near(2)], lane: 0 }); // a third takes an outside lane
    expect(lanes(3, [0, 1, 2])).toEqual({ me: near(6), others: [near(-2), near(2), near(-6)], lane: 3 }); // and a fourth the other
  });
  it('it waits for the green light', () => {
    const r = runner(sprint), fx = r.fx as StubFx; r.start(sprint, { net: field() });
    const x = r.PV.x, z = r.PV.z;
    tickClock(r, 10);
    expect(r.active!.state).toBe('count');
    expect(fx.banners).toEqual([]); expect(fx.sounds).toEqual([]); // no count, no beep, until there is an instant to count to
    expect(r.active!.lit).toBeNull(); expect(countBegun(r.active!)).toBe(false);
    expect(r.PV.x).toBe(x); expect(r.PV.z).toBe(z);
  });
  it('goes at the named instant whatever the frame rate', () => {
    for (const hz of [60, 5]) {
      clock = 0; go = 5000;
      const r = runner(sprint), fx = r.fx as StubFx; r.start(sprint, { net: field() });
      let wentAt = -1;
      for (let i = 0; i < 8 * hz && wentAt < 0; i++) { tickClock(r, 1 / hz, hz); if (r.active!.state === 'race') wentAt = clock; }
      expect(wentAt).toBeGreaterThanOrEqual(5000);
      expect(wentAt - 1000 / hz).toBeLessThan(5000); // the first update at or after the instant, not one later
      expect(fx.banners).toEqual([]); // the five lights are the count: no 3-2-1 banners
      expect(fx.sounds).toEqual(['beep', 'beep', 'beep', 'beep', 'beep', 'go']);
    }
  });
  it('a green light named late still goes at its instant', () => {
    const r = runner(sprint), fx = r.fx as StubFx; r.start(sprint, { net: field() });
    tickClock(r, 2); go = 2500; // named with half a second to go: the count joins at 1
    tickClock(r, 1);
    expect(r.active!.state).toBe('race');
    expect(fx.banners).toEqual([]);
    expect(fx.sounds).toEqual(['beep', 'go']); // all five lights at once, then out at the instant
  });
  it('the lit count never goes down when the green is named again later', () => {
    const r = runner(sprint); go = 5000; r.start(sprint, { net: field() });
    tickClock(r, 2.5); const lit = r.active!.lit!;
    expect(lit).toBe(3);
    go = 6000; tickClock(r, .1);
    expect(r.active!.lit).toBeGreaterThanOrEqual(lit);
  });
  it('the race clock is the wall clock', () => {
    const r = racing(sprint);
    clock = 5000 + 12_500; r.update(1 / 60);
    expect(r.active!.time).toBeCloseTo(12.5, 6);
  });
  it('the cap does not end a challenge', () => {
    const r = racing(sprint); // a 4.3 km sprint is capped at 600 s when raced against the computer
    clock = 5000 + 605_000; r.update(1 / 60);
    expect(r.active!.state).toBe('race');
  });
  it('the others are ranked by their progress, and nobody is stepped', () => {
    const r = racing(sprint), a = r.active!, [ana, bo] = people(r);
    ana.s = a.pS + 50; bo.s = a.pS - 20;
    expect(r.standings().map(p => p.name)).toEqual(['Ana', 'You', 'Bo']);
    const at = [ana.x, ana.z, bo.x, bo.z];
    tickClock(r, 2);
    expect([ana.x, ana.z, bo.x, bo.z]).toEqual(at); // their browsers drive them, not this one
  });
  it('onFinish fires once at the line, with the wall time', () => {
    const r = racing(sprint); let n = 0; r.onFinish = () => { n++; };
    clock = 5000 + 61_000;
    teleportToEnd(r); r.update(1 / 60);
    expect(r.active!.state).toBe('done');
    expect(n).toBe(1);
    expect(r.active!.pFt).toBeCloseTo(61, 6);
    tickClock(r, 2);
    expect(n).toBe(1);
    expect(people(r).every(p => p.ft === null && !p.estimated)).toBe(true); // nobody's time is guessed: the room has the real ones
  });
  it('a blown engine in a challenge drag ends it once, failed', () => {
    const r = racing(drag); let n = 0; r.onFinish = () => { n++; };
    r.PV.overRev = 2; r.update(1 / 60); tickClock(r, 1);
    expect(n).toBe(1);
    expect(r.active!.fail).toBe('Engine blown'); expect(r.active!.pFt).toBeNull();
  });
  it('remoteDone records a finish, or parks a racer who is out', () => {
    const r = racing(sprint), [ana, bo] = people(r);
    r.remoteDone('p2', 31.2);
    expect(ana).toMatchObject({ ft: 31.2, done: true, parked: false });
    r.remoteDone('p3', null);
    expect(bo).toMatchObject({ ft: null, done: true, parked: true });
    r.remoteDone('nobody', 1);
    expect(r.standings().map(p => [p.name, p.ft ?? null])).toEqual([['Ana', 31.2], ['You', null], ['Bo', null]]);
  });
  it('someone who is out has no place: the leader who quits is behind everyone, in a drift with all their points', () => {
    const r = racing(sprint), [ana, bo] = people(r); ana.s = 900; bo.s = 40; r.active!.pS = 300; expect(r.standings().map(p => p.name)).toEqual(['Ana', 'You', 'Bo']);
    r.remoteDone('p2', null); expect(r.standings().map(p => p.name)).toEqual(['You', 'Bo', 'Ana']);
    const d = racing(EVENTS.find(e => e.type === 'drift')!), [eva] = people(d); eva.score = 9000; d.active!.drift.score = 500; expect(d.standings()[0].name).toBe('Eva'.replace('Eva', eva.name!)); d.remoteDone(eva.pid!, null); expect(d.standings().at(-1)!.name).toBe(eva.name); expect(d.standings()[0].name).toBe('You');
  });
  it("a drag's standings list the people", () => {
    const r = racing(drag);
    expect(r.standings().map(p => p.name).sort()).toEqual(['Ana', 'Bo', 'You']);
  });
  it("cleanup disposes every racer's mesh and takes them off the AI list", () => {
    const r = racing(circuit), fx = r.fx as StubFx, racers = people(r).slice();
    r.cleanup();
    expect(new Set(fx.disposed)).toEqual(new Set(fx.spawned)); expect(fx.disposed).toHaveLength(2);
    expect(racers.some(p => r.ais.includes(p))).toBe(false);
  });
  it('without a challenge onFinish still fires once, and the computer still races', () => {
    const r = runner(sprint), fx = r.fx as StubFx; let n = 0; r.onFinish = () => { n++; };
    r.start(sprint); tick(r, PAST_COUNT); teleportToEnd(r); tick(r, 0.5);
    expect(n).toBe(1);
    expect(fx.spawned).toHaveLength(3);
    expect(r.active!.racers.every(p => p.ft !== null)).toBe(true); // the computer's unfinished cars get an estimated time, as before
  });
});
