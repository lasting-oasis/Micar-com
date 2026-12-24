import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { DRIFT_RANK, DRIFT_RULES, bankDrift, bendAt, driftAim, driftCeiling, driftSeed, freshDrift, planAt, planDrift, slipAt, stepDrift, type DriftSample } from './drift';
import { TRACKS, routeFor } from './district';
import { readTrackSync, setTrackDir } from './districtNode';
import { buildRoute, type Pt } from './routes';
import { ARCHETYPES, STOCK_CFG, TUNE_DEF } from '../data';
import { NO_INPUT, carParams, makeVehicle, stepVehicle, syncBody } from '../physics';
import { hashWalls, hitWalls, noTouch } from '../contact';

beforeAll(() => { setTrackDir(path.resolve(process.cwd(), 'public/strip/tracks')); for (const t of TRACKS) readTrackSync(t.id); });
/** 18 m/s with the tail out to the left, through a right-hand bend of 40 m: a metre is worth RATE * B there, and 21 m of it one more on the multiplier */
const DT = 1 / 120, V = 18, B = .4, RATE = 17, BEND = -1 / 40;
const at = (s: number, o: Partial<DriftSample> = {}): DriftSample => ({ s, u: V * Math.cos(B), vs: V, beta: B, bend: BEND, hit: 0, moved: V * DT, ...o });
/** a slide along the route from where the state is, `sec` seconds at V m/s */
const slide = (D: ReturnType<typeof freshDrift>, sec: number, o: Partial<DriftSample> = {}, from = D.far) => { let s = from; for (let i = 0; i < Math.round(sec / DT); i++) { s += V * DT; stepDrift(D, at(s, o), DT); } return s; };

describe('drift points', () => {
  it('pay for ground gained through a bend, by the angle and the chain', () => {
    const D = freshDrift(10); slide(D, 1); expect(D.cur).toBeCloseTo(RATE * B * V, 6); expect(D.mult).toBe(1);
    slide(D, .3); expect(D.mult).toBe(2); expect(bankDrift(D)).toBe(Math.round(RATE * B * V * 1.3) * 2); // the road turns 30 degrees in 20.9 m, 1.16 s
  });
  it('the multiplier goes by how far the road turns under the chain, not by the clock: half as fast is no more of it', () => {
    const of = (v: number, bend: number) => { const D = freshDrift(0); for (let s = v * DT; s < 60; s += v * DT) stepDrift(D, at(s, { vs: v, bend, moved: v * DT }), DT); return D.mult; };
    expect([of(18, BEND), of(9, BEND), of(18, BEND / 4)]).toEqual([3, 3, 1]);
  });
  it('nothing on a straight, and nothing with the tail to the inside: a car that swings from side to side is paid for the bends it slides through', () => {
    const none = freshDrift(0); slide(none, 5, { bend: 0 }); expect(none.cur + none.score).toBe(0); slide(none, 5, { beta: -B }); expect(none.cur + none.score).toBe(0); slide(none, 5, { bend: -BEND }); expect(none.cur + none.score).toBe(0);
    const left = freshDrift(0); slide(left, 1, { beta: -B, bend: -BEND }); expect(left.cur).toBeCloseTo(RATE * B * V, 6);
  });
  it('a slide that does not count keeps the next one waiting for as long as it lasted, three seconds at most: a swinging tail is not paid for the half of it that suits the bend', () => {
    const waits = (sec: number, o: Partial<DriftSample>) => { const D = freshDrift(0); slide(D, sec, o); let n = 0; for (; D.cur === 0 && n < 999; n++) slide(D, DT); return n * DT; };
    for (const o of [{ bend: 0 }, { beta: -B }]) { expect(waits(1, o)).toBeCloseTo(1, 1); expect(waits(9, o)).toBeCloseTo(3, 1); }
    const D = freshDrift(0); for (let i = 0; i < 6; i++) { slide(D, .8, { beta: -B }); slide(D, .8); } expect(D.cur * D.mult + D.score).toBeLessThan(RATE * B * V * .1); // round one bend for ten seconds
    const E = freshDrift(0); slide(E, 1, { bend: 0 }); slide(E, 1, { bend: 0, beta: 0 }); slide(E, .5); expect(E.cur).toBeGreaterThan(RATE * B * V * .45); // driven straight, it is made good as well
  });
  it('a metre pays in full from the speed the bend allows, 101 km/h at most, and less by the square of the speed below it: the slowest way round is never the best paid', () => {
    const at1 = (v: number, bend = -7 / 16 ** 2) => { const D = freshDrift(0); for (let s = v * DT; s < 15; s += v * DT) stepDrift(D, at(s, { vs: v, bend, moved: v * DT }), DT); return D.cur / D.far; };
    expect(at1(30)).toBeCloseTo(RATE * B, 6); expect(at1(16.01)).toBeCloseTo(RATE * B, 6); expect(at1(8)).toBeCloseTo(RATE * B / 4, 6); expect(at1(28.01, -1 / 160)).toBeCloseTo(RATE * B, 6); expect(at1(14, -1 / 160)).toBeCloseTo(RATE * B / 4, 6);
    // the same bend, slid from end to end
    const whole = (v: number) => { const D = freshDrift(0); for (let s = v * DT; s < 120; s += v * DT) stepDrift(D, at(s, { vs: v, moved: v * DT }), DT); bankDrift(D); return D.score; };
    const by = [9, 11, 13, 16].map(whole); expect(by).toEqual([...by].sort((a, b) => a - b)); expect(whole(11) / whole(16)).toBeLessThan(.6);
  });
  it('the review\'s case: three seconds of slide on one spot is worth nothing, in either direction', () => {
    for (const u of [12, -12]) { const D = freshDrift(50); for (let i = 0; i < 360; i++) stepDrift(D, at(50, { u, vs: 0, moved: Math.abs(u) * DT }), DT); expect([D.cur, D.score, D.mult]).toEqual([0, 0, 1]); } // 352.512 before
  });
  it('nothing for going back, and nothing for the same ground again', () => {
    const D = freshDrift(0); const end = slide(D, 1), had = D.cur;
    for (let s = end; s > end - 9; s -= V * DT) stepDrift(D, at(s, { u: -V, vs: -V }), DT);
    slide(D, 9 / V, {}, end - 9); expect(D.score + D.cur * D.mult).toBeCloseTo(had, 0); expect(D.far).toBeCloseTo(end, 6);
    slide(D, .5); expect(D.score + D.cur).toBeGreaterThan(had + 10); // new ground pays again
  });
  it('nothing for reversing along the route', () => { const D = freshDrift(0); slide(D, 3, { u: -V }); expect(D.cur + D.score).toBe(0); });
  it('no more ground than was driven: a cut or a reset that lands further on is not a slide', () => {
    const D = freshDrift(0); stepDrift(D, at(40, { moved: V * DT }), DT); expect(D.cur).toBeLessThan(RATE * B * (1.5 * V * DT + .5) + 1e-9); expect(D.far).toBe(40);
  });
  it('a chain waits .7 s, then is banked, and its multiplier with it', () => {
    const D = freshDrift(0); let s = slide(D, 1.3); const straight = (sec: number) => { let got: string | null = null; for (let i = 0; i < Math.round(sec / DT); i++) { s += V * DT; got = stepDrift(D, at(s, { beta: 0 }), DT) ?? got; } return got; };
    expect(straight(.65)).toBeNull(); expect(D.score).toBe(0); expect(straight(.1)).toBe('bank'); expect(D.score).toBe(D.lastBank); expect([D.lastMult, D.mult]).toEqual([2, 1]); slide(D, .1, {}, s); expect(D.mult).toBe(1);
  });
  it('a crash loses the chain and not what is banked; a touch, however light, earns nothing for a quarter of a second', () => {
    const D = freshDrift(0); slide(D, 1); D.score = 500; expect(stepDrift(D, at(D.far + .1, { hit: 5 }), DT)).toBe('crash'); expect([D.cur, D.mult, D.score]).toEqual([0, 1, 500]);
    slide(D, .3, { hit: .02 }); slide(D, .24); expect(D.cur).toBe(0); slide(D, .1); expect(D.cur).toBeGreaterThan(RATE * B * V * .08);
  });
  it('a real car that slides round a bend with its tail against the wall is paid for no metre it leans on', () => {
    // hand brake, full gas and most of the lock along a ring of 80 m: the wall gives it a knock of 1.5 m/s and then holds it, at a few centimetres a second (22 of those steps were paid)
    const R = 80, n = 101, W = hashWalls([Array.from({ length: n + 1 }, (_, i): Pt => [R * Math.cos(i % n / n * 2 * Math.PI), R * Math.sin(i % n / n * 2 * Math.PI)])]), T = noTouch(), D = freshDrift(0), car = makeVehicle(carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF));
    car.x = R - 3; car.h = -.6; car.vz = 20; car.vx = 1; car.gear = 2; syncBody(car); let a = 0, s = 0, since = 9, touches = 0, worst = 0, along = 0, leant = 0, free = 0; const I = { ...NO_INPUT, fwd: 1, hb: true, steer: .8 };
    for (let i = 0; i < 480; i++) {
      const x = car.x, z = car.z; stepVehicle(car, I, DT, true); noTouch(T); const hit = hitWalls(car, car.P.hull, W, T); if (hit > 0) { syncBody(car); touches++; since = 0; worst = Math.max(worst, hit); } else since += DT;
      const b = Math.atan2(car.z, car.x); s += (b - a) * (R - 5); a = b; const was = D.cur; stepDrift(D, { s, u: car.u, vs: (car.x * car.vz - car.z * car.vx) / Math.hypot(car.x, car.z), beta: car.beta, bend: -1 / (R - 5), hit, moved: Math.hypot(car.x - x, car.z - z) }, DT);
      if (since < .25) { leant += Math.max(0, D.cur - was); if (car.beta > .17 && car.u > 7) along += DT; } else free += Math.max(0, D.cur - was);
    }
    expect(touches, 'steps that touch').toBeGreaterThan(50); expect(worst, 'none of them a crash').toBeLessThan(2); expect(along, 'seconds of slide along the wall').toBeGreaterThan(.3); expect(leant).toBe(0); expect(free, 'before it got there').toBeGreaterThan(50);
  });
  it('the same slide is worth the same at 120 steps a second as at 30', () => {
    const go = (dt: number) => { const D = freshDrift(0); let s = 0; for (let t = 0; t < 6 - 1e-9; t += dt) { s += V * dt; stepDrift(D, at(s, { moved: V * dt }), dt); } return D.cur * D.mult; };
    expect(go(1 / 30) / go(1 / 120)).toBeCloseTo(1, 2);
  });
  // the number is in every record's stamp (world/rules.ts): without a new one the scores of two rules stand in one list, and the higher of them can never be beaten
  it('has a number of its own: whoever changes what a slide is worth puts DRIFT_RULES one up', () => {
    const at1 = (vs: number, o: Partial<DriftSample> = {}): Partial<DriftSample> => ({ u: vs, vs, moved: vs * DT, ...o }), none = { beta: 0 }, out = { beta: -B }, again = { s: 0 };
    /** what a run of slides is worth, each `[seconds, how]` */
    const worth = (...run: [number, Partial<DriftSample>?][]) => { const D = freshDrift(0); let s = 0; for (const [sec, o] of run) for (let i = 0; i < Math.round(sec / DT); i++) { s += (o?.vs ?? V) * DT; stepDrift(D, at(s, o), DT); } bankDrift(D); return D.score; };
    const r = routeFor('harbour_drift'); let turns = 0; for (let q = 0; q < r.len; q += 2) turns += Math.abs(bendAt(r, q));
    const now = { rules: DRIFT_RULES, turns: +turns.toFixed(3),
      speed: [6.8, 7, 12].map(v => worth([1, at1(v)])), fast: worth([1, at1(20, { bend: -1 / 160 })]), angle: [.165, .175, .95, 1.2].map(b => worth([1, { beta: b }])),
      chain: [1, 3, 6, 9].map(t => worth([t])), wait: [.65, .75].map(t => worth([2], [t, none], [1])), again: [.8, .9].map(t => worth([2], [t, again], [1])), touch: [1, 3.9, 4.1].map(hit => worth([1], [DT, { hit }], [1])), swing: [1, 2.8, 5].map(t => worth([t, out], [4])) };
    expect(now, 'a slide is worth something else now: raise DRIFT_RULES in drift.ts, then write the new figures here')
      .toEqual({ rules: 2, turns: 5.532, speed: [0, 8, 42], fast: 69, angle: [0, 54, 291, 306], chain: [122, 1102, 4406, 6610], wait: [1102, 612], again: [1113, 616], touch: [428, 428, 92], swing: [1105, 294, 122] });
  });
  it('no run is worth more than the ceiling', () => {
    const D = freshDrift(0); for (let s = 0; s < 899; s += .25) stepDrift(D, { s, u: 30, vs: 30, beta: 1.4, bend: -.1, hit: 0, moved: .25 }, .25 / 30); bankDrift(D);
    expect(D.score).toBeLessThanOrEqual(driftCeiling(899)); expect(D.score).toBeGreaterThan(.95 * driftCeiling(899)); expect(driftCeiling(899)).toBe(91748);
  });
});

describe('the bends a drift is paid in', () => {
  it('are where the road turns tighter than 160 m, and ten metres before and after', () => {
    // 100 m straight, a left-hand bend of 50 m through 90 degrees, 100 m straight, a right-hand one so wide that it is as good as straight
    const pts: Pt[] = [[0, 0]]; let x = 0, z = 0, h = 0; const go = (len: number, k: number) => { for (let i = 0; i < len; i++) { h += k; x += Math.sin(h); z += Math.cos(h); pts.push([x, z]); } }; go(100, 0); go(79, 1 / 50); go(100, 0); go(100, -1 / 300);
    const r = buildRoute(pts, false), paid = Array.from({ length: Math.floor(r.len) }, (_, s) => bendAt(r, s)), from = paid.findIndex(k => k !== 0), to = paid.length - 1 - [...paid].reverse().findIndex(k => k !== 0);
    expect(from).toBeGreaterThan(80); expect(from).toBeLessThan(95); expect(to).toBeGreaterThan(184); expect(to).toBeLessThan(199); for (let s = from; s <= to; s++) expect(paid[s], `at ${s} m`).toBeGreaterThan(0); expect(paid[140]).toBeCloseTo(1 / 50, 3);
  });
  it('of the three events are left and right as the road goes', () => {
    for (const [id, bends] of [['harbour_drift', 'LLRLRRL'], ['figure8_drift', 'RLLR'], ['mountain_drift', 'RLRRRRRLLRR']]) { const r = routeFor(id); let got = '', was = 0; for (let s = 0; s <= r.len; s += 2) { const k = Math.sign(bendAt(r, s)); if (k && k !== was) got += k > 0 ? 'L' : 'R'; was = k; } expect(got, id).toBe(bends); }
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
  it('does the share it aims at of what the road is worth, at every stage and on every road', () => {
    for (const id of evs) { const r = routeFor(id), worth: number[] = []; for (let st = 1; st <= 5; st++) for (let k = 0; k < 3; k++) for (let round = 0; round < 6; round++) worth.push(planDrift(r, st, driftSeed(id, st, round, k), k, id).total / (driftAim(st, id) * DRIFT_RANK[k])); expect(Math.max(...worth) / Math.min(...worth), id).toBeLessThan(1.08); } // (3% of chance either way)
  });
  it('slides through the bends and nowhere else, with the nose to their inside', () => {
    for (const id of evs) { const r = routeFor(id), p = planDrift(r, 3, driftSeed(id, 3, 0, 0)); let slid = 0; for (let s = 0; s <= r.len; s += 2) { const a = slipAt(p, s); if (Math.abs(a) > .17) { slid++; expect(a * bendAt(r, s), `${id} at ${s} m`).toBeGreaterThan(0); } } expect(slid, id).toBeGreaterThan(30); }
  });
  it('is harder by the stage, and the three stand in order', () => {
    for (const id of evs) { const r = routeFor(id), of = (st: number, k: number) => planDrift(r, st, driftSeed(id, st, 0, k), k).total; for (let st = 2; st <= 5; st++) expect(of(st, 0)).toBeGreaterThan(of(st - 1, 0)); expect(of(3, 0)).toBeGreaterThan(of(3, 1)); expect(of(3, 1)).toBeGreaterThan(of(3, 2)); }
    expect(DRIFT_RANK).toHaveLength(3); expect(driftAim(5)).toBeCloseTo(.46, 9); expect(driftAim(3) / driftAim(2)).toBeCloseTo(1.5, 9); for (const id of evs) expect(driftAim(5, id), id).toBeCloseTo(id === 'figure8_drift' ? .69 : .46, 9);
  });
});
