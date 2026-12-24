import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { DRIFT_RANK, bankDrift, driftCeiling, driftPace, driftSeed, freshDrift, planAt, planDrift, slipAt, stepDrift, type DriftSample } from './drift';
import { TRACKS, routeFor } from './district';
import { readTrackSync, setTrackDir } from './districtNode';

beforeAll(() => { setTrackDir(path.resolve(process.cwd(), 'public/strip/tracks')); for (const t of TRACKS) readTrackSync(t.id); });
const DT = 1 / 120, V = 18, B = .4;
const at = (s: number, o: Partial<DriftSample> = {}): DriftSample => ({ s, u: V * Math.cos(B), vs: V, beta: B, hit: 0, moved: V * DT, ...o });
/** a slide along the route from where the state is, `sec` seconds at V m/s */
const slide = (D: ReturnType<typeof freshDrift>, sec: number, o: Partial<DriftSample> = {}, from = D.far) => { let s = from; for (let i = 0; i < Math.round(sec / DT); i++) { s += V * DT; stepDrift(D, at(s, o), DT); } return s; };

describe('drift points', () => {
  it('pay for ground gained along the route, by the angle and the chain', () => {
    const D = freshDrift(10); slide(D, 1); expect(D.cur).toBeCloseTo(12.24 * B * V, 6); expect(D.mult).toBe(1);
    slide(D, 1.6); expect(D.mult).toBe(2); expect(bankDrift(D)).toBe(Math.round(12.24 * B * V * 2.6) * 2); // 2.6 s: one more after 2.5
  });
  it('a metre pays in full from 58 km/h on, and less by the square of the speed below it: the slowest way round is never the best paid', () => {
    const at1 = (v: number) => { const D = freshDrift(0); for (let s = v * DT; s < 60; s += v * DT) stepDrift(D, { s, u: v * Math.cos(B), vs: v, beta: B, hit: 0, moved: v * DT }, DT); return D.cur / D.far; };
    expect(at1(30)).toBeCloseTo(12.24 * B, 6); expect(at1(16)).toBeCloseTo(12.24 * B, 6); expect(at1(8)).toBeCloseTo(12.24 * B / 4, 6);
    // the same road, slid from end to end: a chain that grows by the second reaches its best in fewer metres when it is slow, and is still worth less
    const whole = (v: number) => { const D = freshDrift(0); for (let s = v * DT; s < 900; s += v * DT) stepDrift(D, { s, u: v * Math.cos(B), vs: v, beta: B, hit: 0, moved: v * DT }, DT); bankDrift(D); return D.score; };
    const by = [9, 11, 13, 16].map(whole); expect(by).toEqual([...by].sort((a, b) => a - b)); expect(whole(11) / whole(16)).toBeLessThan(.6);
  });
  it('the review\'s case: three seconds of slide on one spot is worth nothing, in either direction', () => {
    for (const u of [12, -12]) { const D = freshDrift(50); for (let i = 0; i < 360; i++) stepDrift(D, { s: 50, u, vs: 0, beta: .4, hit: 0, moved: Math.abs(u) * DT }, DT); expect([D.cur, D.score, D.mult]).toEqual([0, 0, 1]); } // 352.512 before
  });
  it('nothing for going back, and nothing for the same ground again', () => {
    const D = freshDrift(0); const end = slide(D, 2), had = D.cur;
    for (let s = end; s > end - 20; s -= V * DT) stepDrift(D, at(s, { u: -V, vs: -V }), DT);
    slide(D, 20 / V, {}, end - 20); expect(D.score + D.cur * D.mult).toBeCloseTo(had, 0); expect(D.far).toBeCloseTo(end, 6);
    slide(D, .5); expect(D.score + D.cur).toBeGreaterThan(had + 10); // new ground pays again
  });
  it('nothing for reversing along the route', () => { const D = freshDrift(0); slide(D, 3, { u: -V }); expect(D.cur + D.score).toBe(0); });
  it('no more ground than was driven: a cut or a reset that lands further on is not a slide', () => {
    const D = freshDrift(0); stepDrift(D, at(40, { moved: V * DT }), DT); expect(D.cur).toBeLessThan(12.24 * B * (1.5 * V * DT + .5) + 1e-9); expect(D.far).toBe(40);
  });
  it('a chain waits .7 s, then is banked, and its multiplier with it', () => {
    const D = freshDrift(0); let s = slide(D, 2.6); const straight = (sec: number) => { let got: string | null = null; for (let i = 0; i < Math.round(sec / DT); i++) { s += V * DT; got = stepDrift(D, at(s, { beta: 0 }), DT) ?? got; } return got; };
    expect(straight(.65)).toBeNull(); expect(D.score).toBe(0); expect(straight(.1)).toBe('bank'); expect(D.score).toBe(D.lastBank); expect([D.lastMult, D.mult]).toEqual([2, 1]); slide(D, .1, {}, s); expect(D.mult).toBe(1);
  });
  it('a crash loses the chain and not what is banked; a car that leans on a wall earns nothing', () => {
    const D = freshDrift(0); slide(D, 1); D.score = 500; expect(stepDrift(D, at(D.far + .1, { hit: 5 }), DT)).toBe('crash'); expect([D.cur, D.mult, D.score]).toEqual([0, 1, 500]);
    slide(D, 2, { hit: 1 }); expect(D.cur).toBe(0);
  });
  it('the same slide is worth the same at 120 steps a second as at 30', () => {
    const go = (dt: number) => { const D = freshDrift(0); let s = 0; for (let t = 0; t < 6 - 1e-9; t += dt) { s += V * dt; stepDrift(D, at(s, { moved: V * dt }), dt); } return D.cur * D.mult; };
    expect(go(1 / 30) / go(1 / 120)).toBeCloseTo(1, 2);
  });
  it('no run is worth more than the ceiling', () => {
    const D = freshDrift(0); for (let s = 0; s < 899; s += .25) stepDrift(D, { s, u: 30, vs: 30, beta: 1.4, hit: 0, moved: .25 }, .25 / 30); bankDrift(D);
    expect(D.score).toBeLessThanOrEqual(driftCeiling(899)); expect(driftCeiling(899)).toBe(66073);
  });
});

describe('a computer driver\'s slide', () => {
  const evs = ['harbour_drift', 'figure8_drift', 'mountain_drift'];
  it('is the same for the same event, stage and seed, and another for another', () => {
    const r = routeFor(evs[0]), a = planDrift(r, 2, driftSeed(evs[0], 2, 0, 0)), b = planDrift(r, 2, driftSeed(evs[0], 2, 0, 0)), c = planDrift(r, 2, driftSeed(evs[0], 2, 1, 0));
    expect([...a.pts]).toEqual([...b.pts]); expect([...a.slip]).toEqual([...b.slip]); expect(c.total).not.toBe(a.total);
  });
  it('is worth what stepDrift says, within the ceiling, and grows along the route', () => {
    for (const id of evs) { const r = routeFor(id), p = planDrift(r, 3, driftSeed(id, 3, 0, 1), 1); expect(p.total).toBeGreaterThan(0); expect(p.total).toBeLessThan(driftCeiling(r.len)); expect(planAt(p, r.len)).toBe(p.total); expect(planAt(p, 0)).toBe(0); let was = 0; for (let s = 0; s <= r.len; s += 10) { const v = planAt(p, s); expect(v).toBeGreaterThanOrEqual(was - 1); was = v; expect(Math.abs(slipAt(p, s))).toBeLessThanOrEqual(.96); } }
  });
  it('is harder by the stage, and the three stand in order', () => {
    for (const id of evs) { const r = routeFor(id), of = (st: number, k: number) => planDrift(r, st, driftSeed(id, st, 0, k), k).total; for (let st = 2; st <= 5; st++) expect(of(st, 0)).toBeGreaterThan(of(st - 1, 0)); expect(of(3, 0)).toBeGreaterThan(of(3, 1)); expect(of(3, 1)).toBeGreaterThan(of(3, 2)); }
    expect(DRIFT_RANK).toHaveLength(3); expect(driftPace(1)).toBe(145);
  });
});
