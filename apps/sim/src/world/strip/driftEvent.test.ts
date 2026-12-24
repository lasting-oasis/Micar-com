// A drift event run by the event runner: what earns, what the rivals are worth, the same at any frame rate.
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { EventRunner, type EventFx } from './events';
import { TRACKS } from './district';
import { readTrackSync, setTrackDir } from './districtNode';
import { driftCeiling } from './drift';
import { routePoint } from './routes';
import { carParams, makeVehicle } from '../physics';
import { ARCHETYPES, EVENTS, STOCK_CFG, TUNE_DEF } from '../data';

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
/** a slide of the whole route at `v` m/s, `n` physics steps to a frame */
const drive = (r: EventRunner, n: number, v = 18, b = .5) => { const a = r.active!; let s = a.pS; while (a.state === 'race' && s < a.route.len + 5) { for (let i = 0; i < n; i++) { s += v * STEP; put(r, s, v, b); r.postStep(STEP); } r.update(n * STEP); } return a; };

describe('a drift event', () => {
  it('the review\'s case: three seconds at 12 m/s backwards on one spot are worth nothing (352.5 before)', () => {
    for (const v of [-12, 12]) { const r = runner(); r.start(ev); toGreen(r); const s = r.active!.pS; for (let i = 0; i < 180; i++) { for (let k = 0; k < 2; k++) { put(r, s, v, .4); r.postStep(STEP); } r.update(1 / 60); } const D = r.active!.drift; expect(D.cur * D.mult + D.score).toBeLessThan(12.24 * .4 * .5 + .01); }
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
    const r = runner(); r.start(ev); toGreen(r); let s = r.active!.pS; for (let i = 0; i < 120; i++) { s += 18 * STEP; put(r, s, 18, .5); r.postStep(STEP); } expect(r.active!.drift.cur).toBeGreaterThan(0); r.postStep(STEP, 6); expect(r.active!.drift.cur).toBe(0); expect(r.log.banners.at(-1)).toBe('Crash: drift lost');
  });
  it('a chain lost in a crash is lost in the sectors too: none of them is worth less than nothing', () => {
    const r = runner(); r.start(ev, { slot: 0 }); toGreen(r); const a = r.active!, cut = a.splits.cuts[0].s; let s = a.pS; const go = (to: number, b = .5) => { for (; s < to; s += 18 * STEP) { put(r, s, 18, b); r.postStep(STEP); r.update(STEP); } };
    go(cut + 30); expect(a.splits.at[0]).toBeGreaterThan(500); r.postStep(STEP, 6); r.update(STEP); expect(a.splits.at[0]).toBe(a.drift.score); go(a.route.len + 5); r.update(1.5);
    const { sec } = r.results()!.run!; expect(Math.min(...sec)).toBeGreaterThanOrEqual(0); expect(sec.reduce((x, y) => x + y)).toBeCloseTo(a.drift.score, 6);
  });
  it('leaves its splits, in points, and its trace', () => {
    const r = runner(); r.start(ev, { slot: 2 }); toGreen(r); const a = drive(r, 2), res = (r.update(1.5), r.results()!); expect(a.state).toBe('done'); expect(res.run!.slot).toBe(2); expect(res.run!.sec.reduce((x, y) => x + y)).toBeCloseTo(res.score, 6); expect(res.run!.cuts.at(-1)).toBe(res.score); expect(res.run!.g!.length).toBeGreaterThan(100);
  });
});
