// R in an event (EventRunner.putBack): where the car goes, and that it never saves time. The real car, walls, runner and test driver.
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { STEP } from '../driver';
import { LabWorld } from '../lab/race';
import { Pilot } from '../lab/pilot';
import { NO_INPUT, resetVehicle, type Vehicle } from '../physics';
import { readTrackSync, setTrackDir } from './districtNode';
import { TRACKS } from './district';
import { STILL_S } from './events';
import { gridPlace } from './grid';
import { planSpeed } from './plan';
import { routePoint, routeProgress, type Route } from './routes';

beforeAll(() => { setTrackDir(path.resolve(process.cwd(), 'public/strip/tracks')); for (const t of TRACKS) readTrackSync(t.id); });
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const live = (event: string, o = {}) => { const w = new LabWorld({ event, seed: 5, rivals: false, ...o }); w.play(12, STEP, x => x.S.runner.active!.state === 'race'); return w; };
/** the car on the route at `s`, going `v` m/s, with every gate up to there crossed */
function at(w: LabWorld, s: number, v: number): void {
  const r = w.S.runner, a = r.active!, V = w.D.V, p = routePoint(a.route, s); w.D.place(p.x, p.z, Math.atan2(p.tx, p.tz)); V.u = v; V.vx = v * p.tx; V.vz = v * p.tz; V.gear = v > 30 ? 4 : 2; V.rpm = V.P.redline * .7;
  a.pS = a.pMax = a.keptS = s; a.drift.far = Math.max(a.drift.far, s); a.pCp = a.route.cps.filter(c => c > 0 && c <= s).length + 1; const at = (r as unknown as { at: { x: number; z: number } }).at; at.x = p.x; at.z = p.z;
}
const onRoad = (route: Route, V: Vehicle, s: number) => { const p = routePoint(route, s); expect(Math.hypot(V.x - p.x, V.z - p.z)).toBeLessThan(.01); expect(Math.abs(wrap(V.h - Math.atan2(p.tx, p.tz)))).toBeLessThan(1e-6); };

describe('R in a race', () => {
  it('puts the car on the road where it had got to, and there it stands for four seconds of the race, whatever is pressed', () => {
    const w = live('lagoons_gp'), r = w.S.runner, a = r.active!, V = w.D.V; at(w, 900, 40); w.hands = () => ({ ...NO_INPUT, fwd: 1, steer: .3 }); w.play(.5); const s = a.pS, t = a.time;
    expect(s).toBeGreaterThan(915); expect(r.putBack()).toBe(true); onRoad(a.route, V, s); expect(V.u).toBe(0);
    w.play(STILL_S - .05); onRoad(a.route, V, s); expect(V.u).toBe(0); expect(a.time - t).toBeCloseTo(STILL_S - .05, 6); expect(a.state).toBe('race');   // the clock runs
    w.play(1); expect(V.u).toBeGreaterThan(2);
    expect(w.notes.map(n => n.text).filter(x => /^Back on the road/.test(x))).toEqual([4, 3, 2, 1].map(n => `Back on the road · ${n}`));                     // and the driver is told why
  });
  it('pressed again while it stands, it changes nothing', () => {
    const w = live('lagoons_gp'), r = w.S.runner; at(w, 900, 30); r.putBack(); w.hands = () => ({ ...NO_INPUT, fwd: 1 }); w.play(STILL_S - 1); expect(r.putBack()).toBe(false); w.play(1.5); expect(w.D.V.u).toBeGreaterThan(1);
  });
  it('is nothing in the count, in a drag and after the end', () => {
    const c = new LabWorld({ event: 'lagoons_gp', seed: 5, rivals: false }); const x = c.D.V.x; expect(c.S.runner.putBack()).toBe(false); expect(c.D.V.x).toBe(x);
    const d = live('royal_drag'); d.hands = () => ({ ...NO_INPUT, fwd: 1 }); d.play(2); const u = d.D.V.u; expect(d.S.runner.putBack()).toBe(false); expect(d.D.V.u).toBe(u);
    const e = live('lagoons_sprint'), a = e.S.runner.active!; a.state = 'done'; expect(e.S.runner.putBack()).toBe(false);
  });
  it('a gate that was driven past beside it still stands ahead, a few metres on, and counts once it is driven through', () => {
    const w = live('lagoons_gp'), r = w.S.runner, a = r.active!, V = w.D.V, gate = a.route.cps[2]; at(w, gate - 40, 0); const n = a.pCp;
    for (let s = gate - 40; s < gate + 20; s += .4) { const p = routePoint(a.route, s), off = s < gate - 2 ? 0 : 25; V.x = p.x - p.tz * off; V.z = p.z + p.tx * off; r.postStep(STEP); r.update(STEP); }
    expect(a.pCp).toBe(n); r.putBack(); onRoad(a.route, V, gate - 5); expect(a.pS).toBeCloseTo(gate - 5, 6); w.play(STILL_S); expect(a.pCp).toBe(n);
    w.hands = () => ({ ...NO_INPUT, fwd: 1 }); w.play(3); expect(a.pCp).toBe(n + 1);
  });
  it('before the start line it is the own place on the grid, not the line', () => {
    for (const event of ['lagoons_sprint', 'harbour_drift', 'harbour_gp']) {
      const net = { slot: 13, others: [], goAt: () => 0, now: () => 1 }, w = new LabWorld({ event, seed: 5, rivals: false }), r = w.S.runner, mine = gridPlace(event, 13); let now = -9000; net.now = () => now;
      r.start(w.S.runner.active!.ev, { net }); w.play(9.05, STEP, () => { now += STEP * 1000; return false; }); const a = r.active!, V = w.D.V; expect(a.state, event).toBe('race');
      w.hands = () => ({ ...NO_INPUT, fwd: 1 }); w.play(.4, STEP, () => { now += STEP * 1000; return false; }); expect(a.pS, event).toBeLessThanOrEqual(0); r.putBack();
      expect(Math.hypot(V.x - mine.x, V.z - mine.z), event).toBeLessThan(.01); expect(Math.abs(wrap(V.h - mine.h)), event).toBeLessThan(1e-6);
    }
  });
});

describe('R in traffic', () => {
  it("the computer's cars go round one that stands after R; one too close for that passes through it, until it is under way again", () => {
    const w = new LabWorld({ event: 'lagoons_gp', seed: 5 }), r = w.S.runner, a = r.active!, V = w.D.V, P = w.pilot(); w.play(12, STEP, () => a.state === 'race'); w.play(20); r.putBack(); P.s = a.pS; const s = a.pS;
    a.racers.forEach((R, i) => { const back = 10 + i * 40, p = routePoint(a.route, s - back), C = a.pack!.cars[i], M = C.V; R.s = s - back; resetVehicle(M, p.x, p.z, Math.atan2(p.tx, p.tz)); M.u = 22; M.vx = 22 * p.tx; M.vz = 22 * p.tz; M.gear = 3; R.x = M.x; R.z = M.z; R.h = M.h; R.v = C.v = 22; }); // (what this bend of 45 m takes: at 30 m/s the wall had to bring one of them round)
    let hit = 0; const near = a.racers.map(() => Infinity); w.play(STILL_S + 2.9, STEP, () => { hit = Math.max(hit, V.hit); a.racers.forEach((R, i) => { near[i] = Math.min(near[i], Math.hypot(R.x - V.x, R.z - V.z)); }); return false; });
    expect(near[0]).toBeLessThan(1); for (const d of near.slice(1)) expect(d).toBeGreaterThan(2); expect(a.racers.every(R => R.s > s)).toBe(true); expect(hit).toBe(0);
    w.play(.2); const R = a.racers[0]; R.x = V.x + Math.sin(V.h) * 4; R.z = V.z + Math.cos(V.h) * 4; R.h = V.h; R.v = 0; V.u = 15; V.vx = 15 * Math.sin(V.h); V.vz = 15 * Math.cos(V.h); expect(w.S.collide(V)).toBeGreaterThan(1); // and then they are cars again
  });
});

describe('a car that is still on the grid', () => {
  it('is passed through from a second after the green until a second after it has left its place, as one that stands after R; one that got away in time is not, nor as it comes past there again', () => {
    for (const event of ['lagoons_gp', 'lagoons_sprint']) for (const late of [0, 4]) {
      const w = new LabWorld({ event, seed: 5, grid: 1 }), a = w.S.runner.active!, V = w.D.V, x = V.x, z = V.z, R = a.racers[0]; w.play(12, STEP, () => a.state === 'race'); w.hands = () => ({ ...NO_INPUT, fwd: a.time > late ? 1 : 0 });
      /** whether one that comes up behind at this moment would run into it (tried on copies) */
      const solid = () => { const was = { ...R }; Object.assign(R, { x: V.x - Math.sin(V.h) * 4, z: V.z - Math.cos(V.h) * 4, h: V.h, v: V.u + 15 }); const hit = w.S.collide({ ...V, hyd: { ...V.hyd } }); Object.assign(R, was); return hit > 1; };
      w.play(.8); expect(solid(), event).toBe(true); w.play(1); expect(solid(), event).toBe(!late);
      if (late) { w.play(2); expect(solid(), event).toBe(false); expect([V.x, V.z]).toEqual([x, z]); w.play(.7); expect(Math.hypot(V.x - x, V.z - z)).toBeGreaterThan(.5); expect(solid(), event).toBe(false); w.play(1.5); }
      else { resetVehicle(V, x, z, V.h); V.u = 30; V.vx = 30 * Math.sin(V.h); V.vz = 30 * Math.cos(V.h); w.play(STEP * 2); }
      expect(solid(), event).toBe(true);
    }
  });
});

describe('R saves nobody time', () => {
  it('over the grass inside a bend the car goes back to where it left the road, not to the piece of road beside it: from the grass, at the first touch of that road, and until it has been on it as long as R would hold it', () => {
    for (const [way, on] of [[.5, 0], [1, 0], [1, STILL_S - 1], [1, STILL_S]] as const) { // (it comes near that road within the last second of the way)
      const w = live('airfield_gp'), r = w.S.runner, a = r.active!, V = w.D.V, from = routePoint(a.route, 1640), to = routePoint(a.route, 1705); at(w, 1640, 20);
      for (let k = 0; k <= way; k += .005) { V.x = from.x + (to.x - from.x) * k; V.z = from.z + (to.z - from.z) * k; r.postStep(STEP); r.update(STEP); }
      const near = routeProgress(a.route, V.x, V.z, 1660, 60); if (way < 1) expect(near.d).toBeGreaterThan(a.gates[0].half); else { expect(near.d).toBeLessThan(.5); expect(a.pS).toBeGreaterThan(1700); }
      resetVehicle(V, V.x, V.z, Math.atan2(to.tx, to.tz)); w.play(on); r.putBack(); if (on === STILL_S) expect(a.pS).toBeGreaterThan(1700); else expect(a.pS, `${way} of the way, ${on} s there`).toBeLessThan(1655); onRoad(a.route, V, a.pS);
    }
  });
  it("Harbour's hairpin: straight over the grass to its far side, and R, puts the car back where it left the road", () => {
    const w = live('harbour_gp'), r = w.S.runner, a = r.active!, V = w.D.V, n = (at(w, 1884, 25), a.pCp), from = routePoint(a.route, 1884), to = routePoint(a.route, 2082), L = Math.hypot(to.x - from.x, to.z - from.z); expect(L).toBeLessThan(60);
    for (let d = 0; d <= L; d += .25) { const k = d / L; V.x = from.x + (to.x - from.x) * k; V.z = from.z + (to.z - from.z) * k; r.postStep(STEP); r.update(STEP); }
    w.play(.7); expect(a.pCp).toBe(n); expect(w.notes.some(x => x.text === 'Checkpoint missed')).toBe(true); expect(a.pS).toBeLessThan(1930);
    r.putBack(); expect(a.pS).toBeLessThan(1930); onRoad(a.route, V, a.pS);
  });
  /** seconds from `from` to `to` along the route; `r`: flat out from there on, and R once the race has got to there */
  function pass(event: string, from: number, to: number, o: { effort: number; lane?: number; r?: { flat: number; press: number } }): number {
    const w = live(event), run = w.S.runner, a = run.active!, V = w.D.V, probe = new Pilot(a.route, V, { effort: .85 }); at(w, from, planSpeed(probe.plan, from)); const p = new Pilot(a.route, V, { effort: o.effort, lane: o.lane }); p.s = from; const t0 = a.time; let done = !o.r;
    w.hands = x => { const I = p.drive(x.D.V); return !done && p.s >= o.r!.flat ? { ...I, fwd: 1, back: 0 } : I; };
    w.play(30, STEP, () => { if (!done && a.pS >= o.r!.press) { done = true; run.putBack(); } return a.pS >= to; }); return a.time - t0;
  }
  it('flat out into a slow bend, and R at its slowest point, is behind a driver who brakes', () => {
    for (const [event, s] of [['lonestar_gp', 3310], ['ardennes_gp', 328]] as const) {
      const from = Math.max(20, s - 260), to = s + 160, driven = Math.min(...[.85, .95].map(effort => pass(event, from, to, { effort }))), reset = Math.min(...[0, 8, 26].map(k => pass(event, from, to, { effort: .95, r: { flat: from, press: s + k } })));
      expect(reset - driven, event).toBeGreaterThan(0);
    }
  }, 30_000);
  it("nor flat out over the grass inside the Airfield's hairpin, and R as the car comes onto the road behind it", () => {
    const from = 1405, to = 1865; let hops = 0; for (const [flat, steer] of [[1585, 0], [1595, -.05], [1605, -.1]]) { // the best ways that touch no wall
      const w = live('airfield_gp'), r = w.S.runner, a = r.active!, V = w.D.V; at(w, from, planSpeed(new Pilot(a.route, V, { effort: .85 }).plan, from)); const p = new Pilot(a.route, V, { effort: .95 }), t0 = a.time; p.s = from; let back = false;
      w.hands = x => { const I = p.drive(x.D.V); return back || p.s < flat ? I : { ...NO_INPUT, fwd: 1, steer }; };
      w.play(40, STEP, () => { if (!back && a.pS > 1685 && V.on.every(s => s === 'asphalt')) { back = true; hops++; r.putBack(); p.s = a.pS; } return a.pS >= to && back; }); expect(a.time - t0, `flat out from ${flat} m`).toBeGreaterThan(pass('airfield_gp', from, to, { effort: .85 }));
    }
    expect(hops).toBe(3);
  }, 30_000);
});

describe('R in a drift', () => {
  it('drops the chain that is on, out of the sectors too', () => {
    const w = live('harbour_drift'), r = w.S.runner, a = r.active!; at(w, 100, 15); a.drift.cur = 900; a.drift.mult = 3; a.drift.turn = 1.2; a.splits.at.push(2700); a.splits.at.push(2700);
    r.putBack(); expect(a.drift).toMatchObject({ cur: 0, mult: 1, turn: 0, score: 0 }); w.play(1); expect(a.drift.score).toBe(0); expect(a.splits.at).toEqual([0, 0]);
  });
  it('gains nothing from a stretch slid once already', () => { const w = live('harbour_drift'), a = w.S.runner.active!; at(w, 200, 10); w.play(.1); const far = a.drift.far; a.pS = a.keptS = 150; w.S.runner.putBack(); expect(a.drift.far).toBe(far); expect(routeProgress(a.route, w.D.V.x, w.D.V.z, 150, 20).s).toBeCloseTo(150, 1); });
});
