// The hub's traffic: journeys from portal to portal that never stick, whatever stands in the way. The lab's suite of the same name runs 50 seeds.
import { afterEach, describe, expect, it } from 'vitest';
import { boxGap } from '../contact';
import { seedWorld } from '../random';
import { HUB, TRACKS, type Pt } from './district';
import { nearRival } from './events';
import { makeAI, stepAI, type AI } from './ai';
import { FENCES, GATE, SOLIDS, onApron, segDist, type Solid } from './nav';
import { startOutrun } from './outrun';
import { nearestRoadPoint, roadRoute, routePoint, routeProgress } from './routes';
import { onLoop, touch, Traffic, tripLine } from './traffic';
import { cars, chase, HULLS, PLACES, ROAD_FREE, watch } from '../lab/suites/traffic';

afterEach(() => { seedWorld(null); });
const PORTALS = TRACKS.map(t => t.id as string), LOOP = HUB.roads.find(r => r.id === HUB.wander)!, far = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const gap = (p: Pt, l: readonly Solid[]) => Math.min(...l.map(([ax, az, bx, bz, r]) => segDist(p[0], p[1], ax, az, bx, bz) - r));

describe('the traffic\'s journeys', () => {
  it('every one of the 90, either way round: on the right of the road, clear of all that stands on the apron, never turning back or standing in its line', () => {
    const r = roadRoute(LOOP); let turn = 0, off = 0, fence = 99, solid = 99, longest = 0, shortest = 99;
    for (const from of PORTALS) for (const to of PORTALS) for (const dir of [1, -1] as const) {
      if (from === to) continue; const T = tripLine(from, to, dir, 1), p = T.line.pts, n = p.length;
      expect(far(p[0], HUB.portals[from]), from).toBeLessThan(3.5); expect(far(p[n - 1], HUB.portals[to]), to).toBeLessThan(3.5);
      expect([0, T.give, T.join, T.leave, T.gate, T.line.len].every((s, i, l) => !i || s > l[i - 1])).toBe(true); expect(T.lim).toHaveLength(n); expect(Math.min(...T.lim)).toBeGreaterThan(1.5);
      for (let i = 1; i < n; i++) {
        const d = far(p[i], p[i - 1]), [ax, az] = T.line.dirs[i - 1], [bx, bz] = T.line.dirs[i]; longest = Math.max(longest, d); if (i < n - 1) shortest = Math.min(shortest, d); turn = Math.max(turn, Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz)));
        const s = T.line.cum[i]; if (s > T.join + 20 && s < T.leave - 20) { const q = nearestRoadPoint(p[i][0], p[i][1], [LOOP]), m = routePoint(r, q.s), right = (p[i][0] - m.x) * -bz + (p[i][1] - m.z) * bx; off = Math.max(off, Math.abs(right - 3.2)); }
        if (onApron(p[i][0], p[i][1])) { fence = Math.min(fence, gap(p[i], FENCES)); solid = Math.min(solid, gap(p[i], SOLIDS)); }
      }
    }
    expect(off).toBeLessThan(.6); expect(turn).toBeLessThan(.6); expect(longest).toBeLessThan(3.2); expect(shortest).toBeGreaterThan(.3); expect(fence).toBeGreaterThan(2.2); expect(solid).toBeGreaterThan(2.2); // the car is 1 m either side of it
  });
  it('a car on its own drives one after another: from the portal it went into, with no jump, and no stop on the way', () => {
    seedWorld(4); const A = makeAI({ vmax: 14, acc: 4, brk: 7, kind: 'traffic' }), T = new Traffic([A]), dt = 1 / 60, seen: string[][] = []; let was = A.trip, stop = 0, still = 0, step = 0, x = 0, z = 0, gate = 0;
    T.scatter(); for (let i = 0; i < 900 / dt; i++) {
      const out = !A.parked && A.trip === was; T.step(dt, null); if (A.trip !== was) { was = A.trip; if (A.trip) seen.push([A.trip.from, A.trip.to]); }
      if (out && !A.parked) { step = Math.max(step, Math.hypot(A.x - x, A.z - z)); still = A.v < .5 ? still + dt : 0; stop = Math.max(stop, still); if (Math.abs(A.x - GATE.x) < 100 && (z > GATE.z) !== (A.z > GATE.z)) { gate++; expect(Math.abs(A.x - GATE.x)).toBeLessThan(5); } } x = A.x; z = A.z;
    }
    expect(seen.length).toBeGreaterThan(2); seen.slice(1).forEach((s, i) => { expect(s[0]).toBe(seen[i][1]); expect(s[1]).not.toBe(s[0]); }); expect(gate).toBeGreaterThan(3); expect(stop).toBeLessThan(1); expect(step).toBeLessThan(14 * dt * 1.3);
  });
});
describe('the traffic together', () => {
  it.each([['not there', 15], ['in a lane', 40], ['across the road', 40], ['in the way in', 45], ['in the way out', 45], ['on the junction', 45], ['in an aisle', 40], ['on a portal', 40],
    ['a pickup turned in the road', 40], ['a truck across the road', 40], ['a pickup on the junction', 45], ['a small car in a lane', 40]] as const)('the player\'s car %s: nobody stays stuck, and nothing touches', (place, most) => {
    const w = watch(7, 100, place, 1 / 60); expect(w.longest).toBeLessThan(most); expect(w.stuck).toBe(0); expect([w.contacts, w.bumps, w.afresh]).toEqual([0, 0, 0]); expect(w.trips).toBeGreaterThan(2); expect(Math.min(w.fence, w.solid)).toBeGreaterThan(.5); expect(w.off).toBeLessThan(7);
    if (place.startsWith('in ') || place.includes('road')) expect(w.rounds).toBeGreaterThan(0); // it was gone round, not waited out
    if (PLACES[place](0)) expect(w.air).toBeGreaterThan(.05); // by the bodies' own boxes, a pickup's as a city car's
  });
  it('waits in its portal until the player\'s car is clear of the ring, whatever its length', () => {
    const out = (hull = HULLS.small) => { seedWorld(3); const A = makeAI({ vmax: 12, acc: 4, brk: 7, kind: 'traffic' }), T = new Traffic([A]), [x, z] = HUB.portals.spa, V = { x: x + 22.4, z, h: Math.PI / 2, vx: 0, vz: 0, hull }; T.scatter(); T['off'](A, 0); A.trip!.to = 'spa'; T.step(1 / 60, V); return !A.parked; };
    expect(out()).toBe(true); expect(out(HULLS.pickup)).toBe(false);
  });
  it('is the same traffic for the same seed', () => { const go = (seed: number) => watch(seed, 20, 'not there', 1 / 60); expect(go(3)).toEqual(go(3)); expect(go(3)).not.toEqual(go(4)); });
  it('is put on the road clear of the player and of each other', () => {
    for (let seed = 1; seed <= 20; seed++) { seedWorld(seed); const ais = cars(), T = new Traffic(ais), V = PLACES.spawn(0)!; T.scatter(V); for (const A of ais) { expect(A.parked).toBe(false); expect(Math.hypot(A.x - V.x, A.z - V.z)).toBeGreaterThan(40); for (const B of ais) if (B !== A) expect(Math.hypot(A.x - B.x, A.z - B.z)).toBeGreaterThan(8); } }
  });
  it('one that has stood for 25 s sets off again from another place, but not before the player\'s eyes', () => {
    const go = (away: number) => { seedWorld(2); const A = makeAI({ vmax: 12, acc: 4, brk: 7, kind: 'traffic' }), T = new Traffic([A]); T.scatter(); A.trip!.wait = 26; A.v = 0; T.step(1 / 60, { x: A.x + away, z: A.z, h: 0, vx: 0, vz: 0 }); return [T.stats.afresh, A.parked]; };
    expect(go(100)).toEqual([1, true]); expect(go(50)).toEqual([0, false]);
  });
});
describe('a car of the traffic whose way in is shut', () => {
  it('goes on round the loop, wherever it is: not to a stand before the same way in again', () => {
    seedWorld(2); const road = roadRoute(LOOP), A = makeAI({ vmax: 13, acc: 4, brk: 7 }), T = new Traffic([A]); T.scatter();
    for (let s = 0; s < road.len; s += 15) for (const dir of [1, -1]) { const p = routePoint(road, s); Object.assign(A, { x: p.x - p.tz * 3.2 * dir, z: p.z + p.tx * 3.2 * dir, h: Math.atan2(p.tx * dir, p.tz * dir), v: 0 }); T.onward(A); expect(A.trip!.leave - A.s, `${s} m along, ${dir}`).toBeGreaterThan(road.len - 60); }
  });
  it('nobody stands there for long', () => { const w = watch(6, 100, 'a pickup on the junction', 1 / 60); expect([w.stuck, w.contacts, w.bumps]).toEqual([0, 0, 0]); expect(w.longest).toBeLessThan(15); }, 60_000);
});
describe('a car of the traffic that is rammed', () => {
  const dt = 1 / 120, road = roadRoute(LOOP);
  /** One on the far straight of the loop, shoved to its right at v m/s: how far it got from the road's middle, the hardest change of speed and the furthest turn from one step to the next (after the shove), how long until it drives in its lane again, the deepest any two touched. `into`: with another one standing 3 m beside it. */
  const rammed = (seed: number, v: number, into = false) => {
    seedWorld(seed); const ais = cars(), T = new Traffic(ais), on = (A: AI) => !A.parked && onLoop(A) && A.s > A.trip!.join + 60 && A.s < A.trip!.leave - 300 && Math.abs(A.x) < 150 && A.z < -150; T.scatter(); for (let i = 0; i < 90 / dt && !ais.some(on); i++) T.step(dt, null);
    const A = ais.find(on)!, B = ais.find(q => q !== A && !q.parked)!, rx = -Math.cos(A.h), rz = Math.sin(A.h), w = { far: 0, jolt: 0, turn: 0, back: Infinity, deep: 0, moved: 0 }; if (into) { B.trip = { ...A.trip!, lat: 0, side: 0 }; T['put'](B, A.s + 1); B.trip.lat = 5; T['pose'](B); B.v = 0; B.trip.vT = 0; }
    const bx = B.x, bz = B.z; A.sx = rx * v; A.sz = rz * v; let [x, z, h, vx, vz] = [A.x, A.z, A.h, 0, 0];
    for (let t = 0; t < 30 && w.back === Infinity; t += dt) {
      T.step(dt, null); const ux = (A.x - x) / dt, uz = (A.z - z) / dt, q = nearestRoadPoint(A.x, A.z, [LOOP]), p = routePoint(road, q.s), off = Math.hypot(A.x - p.x, A.z - p.z); if (!A.sx && !A.sz && t > 1 && Math.abs(off - 3.2) < .3 && A.v > 5 && !A.trip!.off) w.back = t;
      if (t > 0) { w.jolt = Math.max(w.jolt, Math.hypot(ux - vx, uz - vz)); w.turn = Math.max(w.turn, Math.abs(Math.sin(A.h - h))); } w.far = Math.max(w.far, off); [x, z, h, vx, vz] = [A.x, A.z, A.h, ux, uz]; for (const C of ais) if (C !== A && !C.parked && Math.abs(C.x - A.x) < 7 && Math.abs(C.z - A.z) < 7) w.deep = Math.max(w.deep, -boxGap(A, C)); if (t < 5) w.moved = Math.max(w.moved, Math.hypot(B.x - bx, B.z - bz));
    } return w;
  };
  it('slides as far as the shove takes it, not to a stand at a line drawn 7.4 m beside its lane; and drives back to it', () => { for (const [seed, v, far] of [[1, 21, 13], [2, 25, 20], [3, 25, 25], [4, -24, 12]]) { const w = rammed(seed, v); expect(w.far, String(v)).toBeGreaterThan(far); expect(w.jolt, String(v)).toBeLessThan(2); expect(w.turn, String(v)).toBeLessThan(.03); expect(w.back, String(v)).toBeLessThan(25); expect(w.deep).toBeLessThan(.1); } }, 60_000);
  it('shoves another one that it slides into, and does not slide through it', () => { for (const seed of [1, 2, 3]) { const w = rammed(seed, 14, true); expect(w.deep).toBeLessThan(.15); expect(w.moved).toBeGreaterThan(1); expect(w.back).toBeLessThan(28); } }, 60_000);
});
describe('a rival', () => {
  it('goes from portal to portal like the traffic, and can be challenged on the loop, not on the apron', () => {
    seedWorld(6); const A = makeAI({ vmax: 16, acc: 6, brk: 8, kind: 'rival', name: 'Kira' }), said: string[] = [], T = new Traffic([A], R => { said.push(R.trip!.to); }); T.scatter(); let loop = 0, apron = 0, n = 0;
    for (let i = 0; i < 600 * 60; i++) { T.step(1 / 60, null); if (A.parked) continue; n++; const can = nearRival({ x: A.x + 5, z: A.z, h: A.h }, [A]) === A; if (can) loop++; else if (onApron(A.x, A.z)) apron++; expect(can && onApron(A.x, A.z)).toBe(false); expect(can).toBe(onLoop(A)); }
    expect(loop / n).toBeGreaterThan(.5); expect(apron).toBeGreaterThan(60); expect(said.length).toBeGreaterThan(2); expect(said[said.length - 1]).toBe(A.trip!.to); expect(HUB.portals[A.trip!.to]).toBeDefined();
  });
  it('races between the lanes, past the traffic without touching it, and joins it again from where it is', () => {
    seedWorld(3); const ais = cars(), T = new Traffic(ais), R = ais[14], dt = 1 / 120, hit = () => ais.some(B => B !== R && !B.parked && touch(R, B, 2.1)); T.scatter(); while (!onLoop(R) || R.s < R.trip!.join + 30) T.step(dt, null);
    const o = startOutrun(R, 60, 5, 5, undefined, { v: 25 }); let touched = 0, off = 0; const passed = new Set<AI>();
    for (let i = 0; R.s < o.finish; i++) { stepAI(R, dt); T.step(dt, null, R); if (hit()) touched++; if (i > 3 / dt) off = Math.max(off, routeProgress(o.route, R.x, R.z, R.s, 20).d); for (const B of ais) if (B !== R && Math.hypot(B.x - R.x, B.z - R.z) < 6) passed.add(B); }
    expect(passed.size).toBeGreaterThan(4); expect(touched).toBe(0); expect(off).toBeLessThan(1.7); expect(R.v).toBeGreaterThan(20); // the lanes' middles are 3.2 m from the road's
    const { x, z, h } = R; Object.assign(R, { vmax: 16, acc: 6, brk: 8, pace: undefined }); T.onward(R); expect([R.x, R.z, R.h]).toEqual([x, z, h]); let jump = 0; let [px, pz] = [x, z];
    for (let i = 0; i < 30 / dt; i++) { T.step(dt, null); jump = Math.max(jump, Math.hypot(R.x - px, R.z - pz) / dt); px = R.x; pz = R.z; if (hit()) touched++; } expect(touched).toBe(0); expect(jump).toBeLessThan(60); expect(onLoop(R)).toBe(true); expect(R.v).toBeLessThan(16.5);
  });
  it('an outrun with nobody in its way: past those who turn off the loop, and before those behind it afterwards, touching nobody', () => { for (const [seed, stage] of [[11, 2], [16, 2]]) { const w = chase(seed, stage, ROAD_FREE); expect(w.by).toBeGreaterThan(3); expect([w.cars, w.deep], String(seed)).toEqual([0, 0]); } }, 60_000);
  it('nobody pulls out in front of it at the junction when an outrun is over, who let it by while it raced; and it moves into its lane past the junction', () => {
    const dt = 1 / 120, road = roadRoute(LOOP), gate = nearestRoadPoint(0, 160, [LOOP]).s;
    // over so many metres before the junction, at v m/s; the other one 3 s earlier so far from the end of its way out onto the loop, or from its way in
    for (const [on, dir, v, way, turn, back] of [[60, 1, 36, 'give', 1, 24], [30, -1, 24, 'give', 1, 24], [60, -1, 24, 'give', -1, 48], [60, 1, 36, 'leave', 1, 30], [60, -1, 36, 'leave', 1, 24]] as const) {
      seedWorld(5); const R = makeAI({ vmax: 16, acc: 6, brk: 8, kind: 'rival', name: 'Kira' }), B = makeAI({ vmax: 13, acc: 4, brk: 7 }), T = new Traffic([R, B]); T.scatter(); T['setOff'](B, 'spa', turn, 1); T['put'](B, B.trip![way] - back); B.v = way === 'give' ? 6 : 13; let near = 99;
      const race = (m: number) => { const p = routePoint(road, (gate - dir * m + road.len) % road.len); Object.assign(R, { x: p.x, z: p.z, h: Math.atan2(p.tx * dir, p.tz * dir), v }); };
      for (let t = 3; t > 0; t -= dt) { race(on + t * v); T.step(dt, null, R); } race(on); T.onward(R); for (let t = 0; t < 12; t += dt) { T.step(dt, null); near = Math.min(near, boxGap(R, B)); } expect(near, `${on} m before it, ${dir}; the other one ${back} m from its ${way}, ${turn}`).toBeGreaterThan(.2); expect(Math.abs(R.trip!.lat)).toBeLessThan(.3);
    }
  });
  it('slows down after an outrun like somebody at a wheel, and moves into its lane where nobody is beside it', () => {
    const dt = 1 / 120, road = roadRoute(LOOP), put = (A: AI, T: Traffic, s: number, lat: number) => { const p = routePoint(road, s); Object.assign(A, { x: p.x - p.tz * lat, z: p.z + p.tx * lat, h: Math.atan2(p.tx, p.tz) }); T.onward(A); };
    for (let on = -40; on <= 180; on += 20) {
      seedWorld(5); const R = makeAI({ vmax: 16, acc: 6, brk: 8, kind: 'rival', name: 'Kira', v: 38 }), B = makeAI({ vmax: 13, acc: 4, brk: 7, v: 13 }), T = new Traffic([R, B]); T.scatter(); R.v = 38; B.v = 13; put(R, T, 700, 0); put(B, T, 700 + on, 3.2); let near = 99, brakes = 0;
      for (let t = 0; t < 22; t += dt) { const v = R.v; T.step(dt, null); if (t < 7) brakes = Math.max(brakes, (v - R.v) / dt); if (Math.abs(R.x - B.x) < 8 && Math.abs(R.z - B.z) < 8) near = Math.min(near, boxGap(R, B)); } // (7 s: before the bend)
      expect(near, `${on} m ahead of it`).toBeGreaterThan(.4); expect(brakes, `${on} m ahead of it`).toBeLessThan(3.3); expect(Math.abs(R.trip!.lat), `${on} m ahead of it`).toBeLessThan(.3); expect(R.v).toBeGreaterThan(5);
    }
  });
});
