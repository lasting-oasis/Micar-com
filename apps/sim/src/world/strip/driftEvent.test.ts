// A drift event run by the event runner: what earns, what the rivals are worth, the same at any frame rate.
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { EventRunner, type EventFx } from './events';
import { LabWorld } from '../lab/race';
import { TRACKS } from './district';
import { readTrackSync, setTrackDir } from './districtNode';
import { bendAt, driftCeiling } from './drift';
import { routePoint, type Route } from './routes';
import { NO_INPUT, carParams, makeVehicle, type Input, type Vehicle } from '../physics';
import { ARCHETYPES, EVENTS, FLEET_SPECS, STOCK_CFG, TUNE_DEF } from '../data';

beforeAll(() => { setTrackDir(path.resolve(process.cwd(), 'public/strip/tracks')); for (const t of TRACKS) readTrackSync(t.id); });
const STEP = 1 / 120, ev = EVENTS.find(e => e.id === 'harbour_drift')!;
type Log = { banners: string[]; sounds: string[] };
function runner(stage = 1): EventRunner & { log: Log } {
  const log: Log = { banners: [], sounds: [] }, fx: EventFx = { banner: t => { log.banners.push(t); }, sfx: n => { log.sounds.push(n); }, spawnRacerMesh: () => ({}), disposeMesh: () => {}, placeCp: () => {}, stage: () => stage, styleRating: () => 0 };
  const sedan = () => carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF); return Object.assign(new EventRunner(makeVehicle(sedan()), [], fx, sedan), { log });
}
/** the player's car on the road at `s`, moving along it at `v` m/s with its tail `b` rad out (v < 0: backwards) */
const put = (r: EventRunner, s: number, v: number, b: number) => { const p = routePoint(r.active!.route, s), V = r.PV; V.x = p.x; V.z = p.z; V.vx = p.tx * v; V.vz = p.tz * v; V.h = Math.atan2(p.tx, p.tz) - b; V.u = v * Math.cos(b); V.beta = b; };
const toGreen = (r: EventRunner) => { for (let i = 0; i < 600 && r.active!.state === 'count'; i++) r.update(1 / 60); expect(r.active!.state).toBe('race'); };
/** the tail half a radian out, to the outside of the bend at `s`; on a straight not at all */
const wide = (r: EventRunner, s: number) => -.5 * Math.sign(bendAt(r.active!.route, s));
/** a slide of the whole route at `v` m/s, `n` physics steps to a frame */
const drive = (r: EventRunner, n: number, v = 18) => { const a = r.active!; let s = a.pS; while (a.state === 'race' && s < a.route.len + 5) { for (let i = 0; i < n; i++) { s += v * STEP; put(r, s, v, wide(r, s)); r.postStep(STEP); } r.update(n * STEP); } return a; };

describe('a drift event', () => {
  it('the review\'s case: three seconds at 12 m/s backwards on one spot are worth nothing (352.5 before)', () => {
    for (const v of [-12, 12]) { const r = runner(); r.start(ev); toGreen(r); const s = r.active!.pS; for (let i = 0; i < 180; i++) { for (let k = 0; k < 2; k++) { put(r, s, v, wide(r, s) * .8); r.postStep(STEP); } r.update(1 / 60); } const D = r.active!.drift; expect(bendAt(r.active!.route, s)).not.toBe(0); expect(D.cur * D.mult + D.score).toBeLessThan(17 * .4 * .5 + .01); }
  });
  it('a slide down the route scores the same at 144, 60 and 30 frames a second', () => {
    const got = [1, 2, 4].map(n => { const r = runner(); r.start(ev, { slot: 0 }); toGreen(r); return drive(r, n).drift.score; }); expect(got[0]).toBeGreaterThan(3000); for (const g of got) expect(Math.abs(g / got[0] - 1)).toBeLessThan(.002); expect(got[0]).toBeLessThan(driftCeiling(899));
  });
  it('the rivals slide the same until the round changes, and are home with what their slide is worth', () => {
    const end = (round: number) => { const r = runner(2); r.start(ev, { round, slot: 0 }); toGreen(r); drive(r, 2); return r.active!.racers.map(R => [Math.round(R.score!), R.plan!.total]); };
    const a = end(0); expect(end(0)).toEqual(a); expect(end(1)).not.toEqual(a); for (const [score, total] of a) expect(score).toBe(total);
  });
  it('a rival\'s score is that of the road the player has done, whatever the clock says', () => {
    const r = runner(3); r.start(ev, { slot: 0 }); toGreen(r); put(r, 300, 18, 0); for (let s = r.active!.pS; s < 300; s += 20) { put(r, s, 18, 0); r.update(1 / 60); } const was = r.active!.racers.map(R => R.score!); expect(was[0]).toBeGreaterThan(0); for (let i = 0; i < 600; i++) r.update(1 / 60); r.active!.racers.forEach((R, i) => expect(R.score).toBeCloseTo(was[i], 3));
  });
  it('a crash loses the chain, with the contact of the very step', () => {
    const r = runner(); r.start(ev); toGreen(r); let s = r.active!.pS; for (let i = 0; i < 120; i++) { s += 18 * STEP; put(r, s, 18, wide(r, s)); r.postStep(STEP); } expect(r.active!.drift.cur).toBeGreaterThan(0); r.postStep(STEP, 6); expect(r.active!.drift.cur).toBe(0); expect(r.log.banners.at(-1)).toBe('Crash: drift lost');
  });
  it('a chain lost in a crash is lost in the sectors too: none of them is worth less than nothing', () => {
    const r = runner(); r.start(ev, { slot: 0 }); toGreen(r); const a = r.active!, cut = a.splits.cuts[1].s; let s = a.pS; const go = (to: number) => { for (; s < to; s += 18 * STEP) { put(r, s, 18, wide(r, s)); r.postStep(STEP); r.update(STEP); } };
    go(cut + 10); expect(a.splits.at[1] - a.drift.score, 'the chain that is on, in the sector').toBeGreaterThan(500); r.postStep(STEP, 6); r.update(STEP); expect(a.splits.at[1]).toBe(a.drift.score); go(a.route.len + 5); r.update(1.5);
    const { sec } = r.results()!.run!; expect(Math.min(...sec)).toBeGreaterThanOrEqual(0); expect(sec.reduce((x, y) => x + y)).toBeCloseTo(a.drift.score, 6);
  });
  it('leaves its splits, in points, and its trace', () => {
    const r = runner(); r.start(ev, { slot: 2 }); toGreen(r); const a = drive(r, 2), res = (r.update(1.5), r.results()!); expect(a.state).toBe('done'); expect(res.run!.slot).toBe(2); expect(res.run!.sec.reduce((x, y) => x + y)).toBeCloseTo(res.score, 6); expect(res.run!.cuts.at(-1)).toBe(res.score); expect(res.run!.g!.length).toBeGreaterThan(100);
  });
});

/* Two pairs of hands for the whole of a drift in a lent car, as the game itself scores it. One only swings the wheel, by a clock; on a road that happens to suit its clock (at Harbour bend follows on bend) that makes more than the other's
   one habit for every bend, but never as much as the last computer driver of stage 5. The other holds one slide through each bend, and is good for stage 3. */
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)), clamp = (v: number, a: number, b: number) => v < a ? a : v > b ? b : v;
/** the speed for each two metres of the road: what a grip of `lat` allows in the bends, braked for at `brk`, `top` at most */
function pace(R: Route, lat: number, brk: number, top: number): (s: number) => number {
  const n = Math.floor(R.len / 2), head = (s: number) => { const p = routePoint(R, clamp(s, 0, R.len)); return Math.atan2(p.tx, p.tz); }, v = Array.from({ length: n + 1 }, (_, i) => Math.min(top, Math.sqrt(lat * 16 / Math.max(1e-3, Math.abs(wrap(head(i * 2 + 9) - head(i * 2 - 7)))))));
  for (let i = n; i-- > 0;) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 4 * brk)); return s => v[Math.min(n, Math.floor(s / 2) + 1)];
}
type Hand = (V: Vehicle, s: number) => Input;
/** Swings the wheel from side to side every `T` seconds (`sharp`: thrown over at once; `ph`: how much of a swing is over at the start), a pull of the hand brake in the first `hb` of each swing, and follows the road at `v` m/s. */
type Clock = { v: number; lat: number; T: number; amp: number; hb: number; look: number; kp: number; gas: number; sharp: number; ph?: number };
const clock = (q: Clock) => (R: Route): Hand => {
  const at = pace(R, q.lat, 6, q.v), I: Input = { ...NO_INPUT }; let t = 0;
  return (V, s) => {
    const sp = Math.hypot(V.vx, V.vz), p = routePoint(R, Math.min(R.len, s + q.look)), off = wrap(Math.atan2(p.x - V.x, p.z - V.z) - (sp > 3 ? Math.atan2(V.vx, V.vz) : V.h)), beat = (t / q.T + (q.ph ?? 0)) % 1, x = Math.sin(beat * 2 * Math.PI), vt = at(s); t += STEP;
    I.steer = clamp((q.sharp ? Math.sign(x) : x) * q.amp - q.kp * off, -1, 1); I.hb = t > 1 && beat * 2 % 1 < q.hb; I.back = sp > vt + 3 ? .4 : 0; I.fwd = I.back ? 0 : sp < vt ? 1 : q.gas; return I;
  };
};
/** Throws the car `ahead` m before each bend (`pull` s of hand brake, or none), holds its tail `slip` rad out by countersteer and gas, gathers it up at the bend's end, and drives plainly in between. */
type Clean = { slip: number; lat: number; ahead: number; pull: number; look: number; kp: number; kd: number; gas: number; brk: number };
const clean = (q: Clean) => (R: Route): Hand => {
  const at = pace(R, q.lat, q.brk, 45), I: Input = { ...NO_INPUT }; let side = 0, since = 0;
  return (V, s) => {
    const sp = Math.hypot(V.vx, V.vz), k = sp > 6 ? Math.sign(bendAt(R, s + q.ahead)) : 0, p = routePoint(R, Math.min(R.len, s + q.look + sp * .25)), to = Math.atan2(p.x - V.x, p.z - V.z), vt = at(s); since = k === side ? since + STEP : 0; side = k;
    I.steer = clamp(q.kd * V.w - q.kp * wrap(to + side * q.slip - V.h), -1, 1); I.hb = side !== 0 && since < q.pull; I.back = sp > vt + 1.5 ? clamp((sp - vt) / 5, .2, 1) : 0; I.fwd = I.back ? 0 : sp < vt ? 1 : side ? clamp(q.gas - 2 * side * wrap(to - Math.atan2(V.vx, V.vz)), 0, 1) : .2; return I;
  };
};
type Lent = keyof typeof FLEET_SPECS;
/** the points of a whole drift in the game, with the road to itself (these hands do not look out for the others' cars) */
function run(id: string, hand: (R: Route) => Hand, car: Lent = 'ronin'): number {
  const w = new LabWorld({ event: id, seed: 5, car: FLEET_SPECS[car], stage: 5, drift: true, grid: 2, rivals: false }), a = w.S.runner.active!, V = w.D.V; w.play(12, STEP, () => a.state === 'race'); const h = hand(a.route); w.hands = () => h(V, a.pS); w.play(200, STEP, () => (a.state as string) === 'done');
  expect(a.state, id).toBe('done'); return a.drift.score;
}
/** what the event's computer drivers have at the end, over twenty rounds: the least the last of them has, and the most the first */
const rivals = (id: string, stage: number): { last: number; first: number } => { const all = Array.from({ length: 20 }, (_, round) => { const r = runner(stage); r.start(EVENTS.find(e => e.id === id)!, { round }); return r.active!.racers.map(R => R.plan!.total); }); return { last: Math.min(...all.flat()), first: Math.max(...all.flat()) }; };

describe('the whole of a drift in a lent car', () => {
  /** For each event the best swinging wheels found: for the rule before, whose chain grew by the clock on any road (18,395, 41,592 and 43,472 points then), and for this one, in the five lent cars.
   *  And one clean habit for every bend, in the Ronin: not the best paid, but one that is worth as much with every number of it a little off. */
  const drives: [string, [Lent, Clock][], Clean][] = [
    ['harbour_drift', [['ronin', { v: 13.08, lat: 8.61, T: 2.74, amp: .97, hb: 0, look: 11.73, kp: 2.77, gas: .49, sharp: 0 }], ['kanjo', { v: 15.1, lat: 6.88, T: 2.98, amp: .68, hb: .15, look: 22.72, kp: 3.13, gas: .32, sharp: 0 }], ['brute', { v: 10.392, lat: 9.343, T: 3.253, amp: .511, hb: .068, look: 20.625, kp: 2.666, gas: .487, sharp: 0, ph: .012 }], ['civet', { v: 15.677, lat: 8.319, T: 2.935, amp: .657, hb: .205, look: 22.897, kp: 3.434, gas: .181, sharp: 0, ph: .056 }]],
      { slip: .39, lat: 7.88, ahead: 2.03, pull: .47, look: 9.49, kp: 4.14, kd: .12, gas: .49, brk: 5.51 }],
    ['figure8_drift', [['ronin', { v: 13.37, lat: 8.11, T: 3, amp: .83, hb: .03, look: 17.99, kp: 2.53, gas: .46, sharp: 1 }], ['ronin', { v: 22.31, lat: 11.76, T: 2.67, amp: .93, hb: 0, look: 10.99, kp: 2.92, gas: .24, sharp: 1 }], ['kanjo', { v: 23.34, lat: 8.85, T: 2.96, amp: .59, hb: .26, look: 15.42, kp: 1.82, gas: .37, sharp: 1, ph: .39 }], ['tsubasa', { v: 23.65, lat: 8.82, T: 4.79, amp: .66, hb: .02, look: 22.83, kp: 2.21, gas: .29, sharp: 1, ph: .72 }]],
      { slip: .7, lat: 11.85, ahead: 7.88, pull: 0, look: 9.56, kp: 4.44, kd: .2, gas: .64, brk: 4.61 }],
    ['mountain_drift', [['ronin', { v: 12.97, lat: 12.27, T: 2.61, amp: .84, hb: .02, look: 22.98, kp: 3.5, gas: .42, sharp: 1 }], ['tsubasa', { v: 21.03, lat: 6.8, T: 2.83, amp: .55, hb: .02, look: 24.07, kp: 3.93, gas: .37, sharp: 0 }]],
      { slip: .66, lat: 7.86, ahead: 7.33, pull: .26, look: 9.89, kp: 3.71, kd: .67, gas: .46, brk: 3.76 }],
  ];
  for (const [id, swings, habit] of drives) it(`${id}: a wheel swung by a clock is behind the last computer driver of stage 5, one clean slide through each bend ahead of the first of stage 3`, () => {
    const { last } = rivals(id, 5), { first } = rivals(id, 3); for (const [car, q] of swings) expect(run(id, clock(q), car), `the ${car} at ${q.v} m/s`).toBeLessThan(last);
    expect(run(id, clean(habit)), 'clean').toBeGreaterThan(first);
  });
});
