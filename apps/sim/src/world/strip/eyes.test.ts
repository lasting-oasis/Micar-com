// What an outrun's rival does about whoever is on its road, judged by the bodies' own boxes. (Through the game's own step, with the traffic: outrun.test.ts and the lab's suite.)
import { describe, expect, it } from 'vitest';
import { boxGap, HULL_BOX, type Hull } from '../contact';
import type { Vehicle } from '../physics';
import { HULLS } from '../lab/suites/traffic';
import { makeAI, stepAI } from './ai';
import { HUB } from './district';
import { look } from './eyes';
import { startOutrun } from './outrun';
import { roadRoute, routePoint } from './routes';

const LOOP = roadRoute(HUB.roads.find(r => r.id === HUB.wander)!), DT = 1 / 120;
/** somebody on the agreed road: `s` m ahead of where the rival began, `lat` m right of the middle, turned by so many degrees, at v m/s along it and w m/s to the right */
type Who = { s: number; lat: number; turn?: number; v?: number; w?: number; hull?: Hull };
/** The rival off at v m/s, 700 m before the junction (a straight of 200 m, then a bend), in the middle; `from`: `lat` m right of it, and with `had` m/s until it was challenged. `me`: the player's car, `others`: the traffic's, both moved by hand (`it`: where the rival is). */
const drive = (seconds: number, me: ((t: number, it: { s: number; v: number; lat: number }) => Who | null) | null, others: ((t: number, it: { s: number; lat: number }) => Who)[] = [], v = 30, blind = false, stage = 3, from = { lat: 0, had: v }) => {
  const p = routePoint(LOOP, 900), h = Math.atan2(p.tx, p.tz), A = makeAI({ kind: 'rival', name: 'Kira', x: p.x - p.tz * from.lat, z: p.z + p.tx * from.lat, h, v: from.had }), o = startOutrun(A, 60, 5, stage, undefined, { v }), s0 = A.s, cars = others.map(() => makeAI({})), V = { x: 0, z: 0, h: 0, vx: 0, vz: 0, P: { hull: HULL_BOX } };
  const put = (C: { x: number; z: number; h: number }, w: Who) => { const q = routePoint(o.route, s0 + w.s), r = { x: q.x - q.tz * w.lat, z: q.z + q.tx * w.lat, h: Math.atan2(q.tx, q.tz) + (w.turn ?? 0) * Math.PI / 180, vx: q.tx * (w.v ?? 0) - q.tz * (w.w ?? 0), vz: q.tz * (w.v ?? 0) + q.tx * (w.w ?? 0) }; Object.assign(C, r); };
  const log: { t: number; s: number; v: number; lat: number; ahead: number; air: number; near: number }[] = [];
  for (let t = 0; t < seconds; t += DT) {
    const it = log[log.length - 1] ?? { s: 0, v, lat: 0 }, w = me?.(t, it) ?? null; if (w) { V.P.hull = w.hull ?? HULL_BOX; put(V, w); } others.forEach((f, k) => { const u = f(t, it); put(cars[k], u); cars[k].v = Math.abs(u.v ?? 0); if (u.hull) cars[k].hull = u.hull; });
    if (!blind) look(o.eyes, A, o.route, w ? V as unknown as Vehicle : null, cars, DT); stepAI(A, DT);
    const q = routePoint(o.route, A.s); log.push({ t, s: A.s - s0, v: A.v, lat: (A.z - q.z) * q.tx - (A.x - q.x) * q.tz, ahead: w ? w.s - (A.s - s0) : 0, air: w ? boxGap(A, { x: V.x, z: V.z, h: V.h, hull: V.P.hull }) : 99, near: Math.min(99, ...cars.map(B => boxGap(A, B))) });
  }
  const past = log.find(q => q.ahead < -8); return { log, A, end: log[log.length - 1], air: Math.min(...log.map(q => q.air)), near: Math.min(...log.map(q => q.near)), past: past?.t ?? Infinity, beside: log.filter(q => Math.abs(q.ahead) < 1).map(q => q.lat) };
};

describe('the rival\'s eyes', () => {
  it('with nobody in its way it drives as if it had none, whoever follows it', () => {
    const track = (d: ReturnType<typeof drive>) => d.log.filter((_, i) => i % 60 === 0).map(q => [q.s, q.v, q.lat]), blind = track(drive(20, null, [], 30, true));
    expect(track(drive(20, null))).toEqual(blind); expect(track(drive(20, t => ({ s: -25 + 24 * t, lat: 0, v: 24 }), [t => ({ s: 160 + 12 * t, lat: 3.2, v: 12 }), t => ({ s: 400 - 14 * t, lat: -3.2, turn: 180, v: -14 })]))).toEqual(blind); // the traffic in its lanes is not in its way either
  });
  it('challenged at speed it is given the player\'s, a flying start is worth nothing; but close behind a slower car no more of it than it can stop from there, or get by with', () => {
    const from = { lat: 3.2, had: 13 }; for (const v of [25, 45]) expect(drive(.1, null, [t => ({ s: 14 + 12 * t, lat: -3.2, v: 12 })], v, false, 3, from).end.v, 'nobody in its way').toBeGreaterThan(Math.min(v, 30) - .5);
    for (const v of [20, 30, 45, 60]) for (const stage of [1, 3, 5]) for (const gap of [3, 8, 12, 16, 24, 40]) for (const lat of [3.2, 1.4, 0]) {
      const d = drive(6, null, [t => ({ s: gap + 2 * HULL_BOX.hl + 12 * t, lat, v: 12 })], v, false, stage, from); expect(d.near, `at ${v} m/s, stage ${stage}, ${gap} m behind one ${lat} m right of the middle`).toBeGreaterThan(.1); expect(d.log[0].v).toBeGreaterThan(12.5);
    }
  });
  it('goes past a slower one on the side with more room, and back to the middle', () => {
    for (const lat of [1.3, -1.3]) { const d = drive(16, t => ({ s: 40 + 16 * t, lat, v: 16, hull: HULLS.pickup })); expect(d.air).toBeGreaterThan(.3); expect(d.past).toBeLessThan(9); expect(Math.max(...d.beside.map(q => q * Math.sign(lat)))).toBeLessThan(0); expect(Math.abs(d.end.lat)).toBeLessThan(.3); }
  });
  it('makes way for one who comes over while it is beside them', () => {
    for (const v of [20, 24]) for (const w of [1.6, -1.6]) {
      const over = (from: number) => (t: number): Who => { const on = Math.min(2, Math.max(0, t - from)); return { s: 30 + v * t, lat: w * (on - .4), v, w: on > 0 && on < 2 ? w : 0 }; }, beside = drive(6, over(9)).log.find(q => q.ahead < 5)!.t, d = drive(6, over(beside));
      expect(d.air, `at ${v} m/s, ${w} m/s to the right`).toBeGreaterThan(.5); expect(d.past).toBeLessThan(6);
    }
  });
  it('stays behind one that weaves for some seconds, no faster than it can stop behind it; then it goes along the edge of the road and past them', () => {
    const d = drive(25, t => ({ s: 60 + 18 * t, lat: 2.6 * Math.sin(t * 1.6), v: 18, w: 2.6 * 1.6 * Math.cos(t * 1.6) })); expect(d.past).toBeGreaterThan(10); expect(d.past).toBeLessThan(22); expect(Math.min(...d.beside.map(Math.abs))).toBeGreaterThan(5);
    for (const q of d.log) if (q.t > 3.5 && q.t < 10) expect(q.v * .2 + q.v * q.v / (2 * d.A.brk) - 18 * 18 / 22, `at ${q.t.toFixed(1)} s`).toBeLessThan(q.ahead - 2 * HULL_BOX.hl); // (once it has seen the weaving: should that one brake at 1.1 g, and the rival a moment later)
    for (const [v, by, w] of [[8, 3.5, .9], [12, 4, .9], [18, 3, 1.2], [24, 2, 1.6]]) { const e = drive(40, t => ({ s: 60 + v * t, lat: by * Math.sin(t * w), v, w: by * w * Math.cos(t * w) })); expect(e.past, `${by} m to either side at ${v} m/s`).toBeLessThan(38); expect(e.air, `${by} m to either side at ${v} m/s`).toBeGreaterThan(.3); } // (nobody wins an outrun by weaving down the road)
  });
  it('stops behind one that brakes to a stand, and short of a road that is shut; when that is open again it goes on', () => {
    const stop = drive(12, t => ({ s: 14 + (t < 2 ? 30 * t : 60 + 30 * Math.min(t - 2, 3) - 5 * Math.min(t - 2, 3) ** 2), lat: 0, v: t < 2 ? 30 : Math.max(0, 30 - 10 * (t - 2)) })); expect(stop.air).toBeGreaterThan(.3); expect(stop.past).toBeLessThan(12);
    const shut = drive(40, t => ({ s: t < 25 ? 120 : 500, lat: 0, turn: 90, hull: { hl: 7.5, hw: 1.2 } })), wait = shut.log.filter(q => q.t > 12 && q.t < 25); expect(shut.air).toBeGreaterThan(4); expect(Math.max(...wait.map(q => Math.abs(q.v)))).toBeLessThan(3.1); expect(shut.end.s).toBeGreaterThan(200);
  });
  it('goes round one that stands, however it stands, within a few seconds', () => {
    for (const [lat, turn, hull] of [[0, 0, HULL_BOX], [0, 90, HULL_BOX], [0, 90, HULLS.pickup], [.8, 60, HULLS.pickup], [-.8, -75, HULLS.pickup], [1.6, 20, HULLS.truck], [-1.2, 180, HULLS.small]] as const) for (const s of [60, 150, 330]) {
      const d = drive(16, () => ({ s, lat, turn, hull })), came = d.log.find(q => q.ahead < 25)!.t; expect(d.air, `${lat} m, ${turn}°, at ${s} m`).toBeGreaterThan(.15); expect(d.past - came, `${lat} m, ${turn}°, at ${s} m`).toBeLessThan(5); // (330 m on: in the bend)
    }
  });
  it('gets out from right behind one that stands: backwards first; and with somebody at its own tail to and fro', () => {
    for (const lat of [0, .8]) { const d = drive(20, () => ({ s: 5.2, lat }), [], 0); expect(d.air).toBeGreaterThan(.05); expect(d.past).toBeLessThan(12); expect(Math.min(...d.log.map(q => q.v))).toBeLessThan(-1); }
    const d = drive(60, () => ({ s: 6, lat: 0 }), [() => ({ s: -6.6, lat: 0 })], 0); expect(d.air).toBeGreaterThan(.05); expect(d.near).toBeGreaterThan(.05); expect(d.past).toBeLessThan(45);
  });
  it('backs off only while nobody comes up from behind to where its tail goes: them it lets by first', () => {
    for (const hull of [HULL_BOX, HULLS.pickup]) for (const lat of [0, .8]) for (const from of [-28, -36, -44, -116]) {
      let s = from, u = 13; const behind = (_: number, it: { s: number; lat: number }): Who => { const on = it.s - s; u = on > 0 && on < 10 + u * u / 12 && Math.abs(it.lat - 3.2) < 2.2 ? Math.max(0, u - 6 * DT) : Math.min(13, u + 2 * DT); s += u * DT; return { s, lat: 3.2, v: u }; }; // (and brakes for whoever is in its lane)
      const d = drive(20, () => ({ s: 6.8 + hull.hl, lat, hull }), [behind], 0), at = `${lat} m, ${hull === HULL_BOX ? 'a car' : 'a pickup'}, from ${from} m`; expect(d.near, at).toBeGreaterThan(.2); expect(d.air, at).toBeGreaterThan(.05); expect(d.past, at).toBeLessThan(15); expect(Math.min(...d.log.map(q => q.v)), at).toBeLessThan(-1);
    }
  });
  it('lets somebody out of the only gap who comes the other way, out of their lane, and then goes itself', () => {
    for (const v of [20, 25, 30]) for (const from of [140, 160, 180]) {
      const d = drive(30, () => ({ s: 90, lat: .8, turn: 60, hull: HULLS.pickup }), [t => { const s = from - 8 * t; return { s, lat: s < 120 && s > 60 ? -4.3 : -3.2, turn: 180, v: -8 }; }], v), at = `at ${v} m/s, from ${from} m`; expect(d.near, at).toBeGreaterThan(.2); expect(d.air, at).toBeGreaterThan(.15); expect(d.past, at).toBeLessThan(20);
    }
  });
  it('beside one who speeds up with it, in the lane of those who come the other way, it can still stop for them, and goes back in behind', () => {
    let close = Infinity; for (const [v, up, from, stage] of [[24, 2, 220, 3], [24, 4, 240, 3], [32, 2, 300, 3], [32, 2, 320, 3], [40, 0, 360, 5]]) {
      let me = 14, u = v - 6, other = from, w = 13, beside = false;
      const player = (_: number, it: { s: number; v: number; lat: number }): Who => { const on = it.s - me - 2 * HULL_BOX.hl; beside ||= on > -11; u = Math.max(0, u + DT * (on > -2 && it.lat > -1.2 && on < 2 + Math.max(0, u - it.v) * .4 + (u * u - it.v * it.v) / 16 ? -9 : beside ? up : 0)); me += u * DT; return { s: me, lat: .8, v: u }; }; // (and brakes for one before its nose)
      const d = drive(14, player, [(_, it) => { if (other - it.s < 60) w = Math.max(0, w - 6 * DT); other -= w * DT; return { s: other, lat: -3.2, turn: 180, v: -w }; }], v, false, stage), at = `at ${v} m/s, from ${from} m`; expect(d.near, at).toBeGreaterThan(.3); expect(d.air, at).toBeGreaterThan(.2); expect(Math.abs(d.end.lat), at).toBeLessThan(1); close = Math.min(close, ...d.log.map(q => Math.abs(q.ahead)));
    }
    expect(close).toBeLessThan(4); // (it does get beside them)
  });
  it('is never further on for going round somebody', () => {
    const free = drive(25, null).log; for (const lat of [2.4, -2.4]) for (const s of [100, 250, 330]) drive(25, t => ({ s: s + 14 * t, lat, v: 14 })).log.forEach((q, i) => { if (i % 12 === 0) expect(q.s, `${lat} m, from ${s} m, at ${q.t.toFixed(1)} s`).toBeLessThan(free[i].s + .3); });
  });
});
