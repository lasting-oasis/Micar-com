import { beforeAll, describe, expect, it } from 'vitest';
import path from 'node:path';
import { CARRY_MS, RUN_V, RunCheck } from './runCheck';
import { eventDistance } from './payout';
import { EVENTS, FLEET_SPECS, type EventDef } from './data';
import { stock } from './lab/cars';
import { predict } from './predict';
import { TRACKS, routeFor, trackLoaded } from './strip/district';
import { readTrackSync, setTrackDir } from './strip/districtNode';
import { routePoint } from './strip/routes';
import { GATE_OVER_M } from './strip/gates';
import { RATE_MAX } from './strip/remote';

beforeAll(() => { setTrackDir(path.resolve(process.cwd(), 'public/strip/tracks')); for (const t of TRACKS) readTrackSync(t.id); });
const GO = 1_000_000, ev = (id: string): EventDef => EVENTS.find(e => e.id === id)!;
const check = (id: string, s0 = 0) => new RunCheck(routeFor(id), eventDistance(ev(id)), GO, s0, ev(id).type === 'drag' ? 0 : trackLoaded(ev(id).track)!.centre.width / 2 + GATE_OVER_M);
/** a car at `v` m/s along the route from `from`, a pose every 66 ms (`skip`: not sent; `late`: ms on the way); its true time at the line */
function drive(c: RunCheck, id: string, v: number, o: { from?: number; to?: number; skip?: (s: number) => boolean; late?: (s: number) => number; side?: number } = {}): number {
  const r = routeFor(id), L = eventDistance(ev(id)), from = o.from ?? 0; let now = 0;
  for (let k = 1; ; k++) {
    const t = GO + k * 66, s = from + v * k * .066; if (s > Math.min(o.to ?? Infinity, L + 5)) break;
    if (o.skip?.(s)) continue;
    const p = routePoint(r, s), side = o.side ?? 0; now = Math.max(now, t + (o.late?.(s) ?? 40)); c.pose(t, p.x - p.tz * side, p.z + p.tx * side, now);
  }
  return GO + (L - from) / v * 1000;
}

describe("a run followed by its poses", () => {
  it('no car a room lends comes near the speed that is taken for impossible, here or on another screen: they stay stock', () => {
    const top = Math.max(...Object.values(FLEET_SPECS).map(s => predict(stock(s)).topMs)); expect(top).toBeGreaterThan(60); expect(top).toBeLessThan(67); for (const most of [RUN_V, RATE_MAX]) expect(most).toBeGreaterThan(1.3 * top);
  });
  it('every kind of route: home at the instant the poses crossed the line, seen whole', () => {
    for (const id of ['harbour_gp', 'lagoons_sprint', 'royal_drag', 'figure8_gp', 'harbour_drift']) {
      const c = check(id), at = drive(c, id, 55, { side: 4 });
      expect(c.home, id).not.toBeNull(); expect(Math.abs(c.home! - at), id).toBeLessThan(40);
      expect(c.fits(at), id).toBe(true); expect(c.whole(at), id).toBe(true);
      expect(c.fits(at - 400), id).toBe(false); expect(c.fits(at + 400), id).toBe(false);
    }
  });
  it('the back row starts behind the line, and its first lap does not count twice', () => {
    const c = check('harbour_gp', -56), at = drive(c, 'harbour_gp', 55, { from: -56 });
    expect(Math.abs(c.home! - at)).toBeLessThan(40);
  });
  it('a finish that was three seconds on its way is home when it was, not when it came', () => {
    const c = check('royal_gp'), L = eventDistance(ev('royal_gp')), at = drive(c, 'royal_gp', 55, { late: s => (s > L - 110 ? 3000 : 40) });
    expect(Math.abs(c.home! - at)).toBeLessThan(40); expect(c.fits(at)).toBe(true); expect(c.whole(at)).toBe(false); // it stands, but it was not seen on time
  });
  it('silence up to the line: home when the pose sent there says, however late that comes, but not seen whole', () => {
    const c = check('royal_gp'), L = eventDistance(ev('royal_gp')), at = drive(c, 'royal_gp', 50, { skip: s => s > L - 200 && s < L - 1, late: s => (s > L - 1 ? 12_000 : 40) });
    expect(Math.abs(c.home! - at)).toBeLessThan(40); expect(c.fits(at)).toBe(true); expect(c.whole(at)).toBe(false);
  });
  it('a line that stands still for as long as eighteen seconds: the run is found again however far it has come, wherever that was', () => {
    for (const id of ['royal_gp', 'ardennes_gp', 'harbour_gp', 'lagoons_sprint']) for (const still of [5, 9, 13, 18]) {
      const L = eventDistance(ev(id)), lost: number[] = []; for (let from = 300; from + still * 55 < L - 50; from += 400) { const c = check(id), at = drive(c, id, 55, { side: 4, skip: s => s > from && s < from + still * 55 }); if (c.home === null || Math.abs(c.home - at) > 40) lost.push(from); else expect(c.whole(at)).toBe(false); }
      expect(lost, `${id}, ${still} s`).toEqual([]);
    }
  });
  it('but a car that is only off the road, its poses coming all the while, is not looked for further on: its run stands still, as it always did', () => {
    const c = check('drylagoon_x'), r = routeFor('drylagoon_x'); drive(c, 'drylagoon_x', 50, { to: 530 }); const s = c.s, t0 = c.t; let t = t0; expect(s).toBeGreaterThan(513); // (the longest stretch without a checkpoint: 513 to 1026 m)
    for (let k = 1; k <= 150; k++) { t = t0 + k * 66; const p = routePoint(r, s + k * 3); c.pose(t, p.x - p.tz * 60, p.z + p.tx * 60, t + 40); } // ten seconds through the fields beside it
    const back = routePoint(r, s + 470); for (let k = 1; k <= 20; k++) c.pose(t + k * 66, back.x, back.z, t + k * 66 + 40);
    expect(c.s).toBe(s); expect(c.home).toBeNull();
  });
  it('further on than a car can drive in the time is not where it is', () => {
    const c = check('royal_gp'), r = routeFor('royal_gp'); drive(c, 'royal_gp', 50, { to: 1000 }); const s = c.s, p = routePoint(r, s + 300);
    c.pose(c.t + 2000, p.x, p.z, c.t + 2040); expect(c.s).toBe(s); // 300 m in two seconds
    c.pose(c.t + 4000, p.x, p.z, c.t + 4040); expect(c.s).toBeGreaterThan(s + 295); // in four it can be
  });
  it('a car that never moved, or was put at the line, is not home', () => {
    const r = routeFor('harbour_gp'), a = check('harbour_gp'), b = check('harbour_gp'), p0 = routePoint(r, 0);
    for (let k = 1; k < 2000; k++) a.pose(GO + k * 66, p0.x, p0.z, GO + k * 66 + 40);
    expect(a.home).toBeNull(); expect(a.s).toBeLessThan(1); expect(a.fits(GO + 132_000)).toBe(false);
    drive(b, 'harbour_gp', 55, { to: 2000 }); const last = routePoint(r, r.len - 5); b.pose(GO + 40_000, last.x, last.z, GO + 40_040);
    expect(b.home).toBeNull(); expect(b.s).toBeLessThan(2010);
  });
  it("straight across the inside of Harbour's hairpin: round the checkpoint in it, a run is not home, in whichever lap it was", () => {
    const r = routeFor('harbour_gp'), L = r.len, A = 1935, Z = 2075, a = routePoint(r, A), b = routePoint(r, Z), n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 14 / .066);
    for (const cuts of [[], [0], [1], [0, 1]]) {
      const c = check('harbour_gp'); let t = GO; const say = (x: number, z: number) => { t += 66; c.pose(t, x, z, t + 40); };
      for (let s = 0, done = -1; s < 2 * L + 5;) {
        const lap = Math.floor(s / L); if (cuts.includes(lap) && done < lap && s % L >= A) { done = lap; for (let i = 1; i <= n; i++) say(a.x + (b.x - a.x) * i / n, a.z + (b.z - a.z) * i / n); s = lap * L + Z; continue; }
        s += (s % L > 1900 && s % L < 2110 ? 12 : 45) * .066; const p = routePoint(r, s); say(p.x, p.z);
      }
      if (cuts.length) expect(c.home, String(cuts)).toBeNull(); else expect(c.whole(c.home!)).toBe(true);
    }
  });
  it('a racer who comes back for the checkpoint goes on from it; one lost in a silence is not held up, but not seen whole', () => {
    const r = routeFor('harbour_gp'), c = check('harbour_gp'), q = check('harbour_gp'), P = (s: number) => routePoint(r, s); let t = 0;
    drive(c, 'harbour_gp', 50, { to: 1935 }); t = c.t; for (const s of [2075, 2080, 2085, 1990, 1995, 2003, 2008]) { t += 400; c.pose(t, P(s).x, P(s).z, t + 40); if (s === 2085 || s === 1995) expect(c.s).toBeLessThan(2001); }
    expect(c.s).toBeCloseTo(2008, 0);
    const at = drive(q, 'harbour_gp', 50, { skip: s => s > 1900 && s < 2100 }); expect(Math.abs(q.home! - at)).toBeLessThan(40); expect(q.whole(at)).toBe(false);
  });
  it('one who runs straight on across it in the second lap is not taken for a car in the first: back through the checkpoint they are home like anybody', () => {
    const r = routeFor('harbour_gp'), L = r.len, c = check('harbour_gp'), P = (s: number) => routePoint(r, s); drive(c, 'harbour_gp', 50, { to: L + 1935 }); let t = c.t;
    for (let k = 0; k < 30; k++) { t += 66; c.pose(t, P(L + 2075).x, P(L + 2075).z, t + 40); } expect(c.s).toBeGreaterThan(L + 1900); // two seconds on the far leg, and back
    for (let s = L + 1905; s < 2 * L + 5; s += 3.3) { t += 66; c.pose(t, P(s).x, P(s).z, t + 40); } expect(c.home).not.toBeNull(); expect(Math.abs(c.home! - t)).toBeLessThan(200);
  });
  it('on a sprint too the back of the grid is seen from the green on, though it stands before the start of the road', () => {
    for (const id of ['lagoons_sprint', 'airfield_sprint', 'harbour_drift']) for (const back of [24, 40, 56]) {
      const r = routeFor(id), c = check(id, -back), p = routePoint(r, 0); let t = GO; for (let d = back; d > 0; d -= Math.min(4, .3 + (back - d) * .08)) { t += 66; c.pose(t, p.x - p.tx * d, p.z - p.tz * d, t + 40); }
      const t0 = t - GO, at = eventDistance(ev(id)) / 55 * 1000; for (let s = 0; s < eventDistance(ev(id)) + 5; s += 3.63) { t += 66; const q = routePoint(r, s); c.pose(t, q.x, q.z, t + 40); }
      expect(c.whole(GO + t0 + at), `${id} from ${back} m back: longest silence ${c.gap} ms`).toBe(true);
    }
  });
  it('put back on the route, or turned round: it goes on from there, and has to drive it again', () => {
    const c = check('harbour_gp'), r = routeFor('harbour_gp'); drive(c, 'harbour_gp', 50, { to: 1500 });
    const t = c.t, back = routePoint(r, 900); c.pose(t + 66, back.x, back.z, t + 106);
    expect(c.s).toBeGreaterThan(895); expect(c.s).toBeLessThan(905); expect(c.home).toBeNull();
  });
  it('a connection cut a moment from the line does not take the finish away; one cut further out does', () => {
    const L = eventDistance(ev('royal_drag')), near = check('royal_drag'), far = check('royal_drag');
    const at = drive(near, 'royal_drag', 50, { to: L - 10 }); drive(far, 'royal_drag', 50, { to: L - 50 * (CARRY_MS / 1000) - 10 });
    expect(near.home).toBeNull(); near.cut(); far.cut();
    expect(Math.abs(near.home! - at)).toBeLessThan(40); expect(near.whole(near.home!)).toBe(false); expect(far.home).toBeNull(); // reckoned, not seen
  });
  it('old, repeated and future poses change nothing', () => {
    const c = check('royal_drag'), r = routeFor('royal_drag'), p = (s: number) => routePoint(r, s);
    c.pose(GO + 1000, p(20).x, p(20).z, GO + 1040); const s = c.s;
    c.pose(GO + 1000, p(30).x, p(30).z, GO + 1041); c.pose(GO + 500, p(5).x, p(5).z, GO + 1042); c.pose(GO + 9000, p(300).x, p(300).z, GO + 1043); c.pose(GO - 50, p(1).x, p(1).z, GO + 1044);
    expect(c.s).toBe(s); expect(c.n).toBe(1);
  });
});
