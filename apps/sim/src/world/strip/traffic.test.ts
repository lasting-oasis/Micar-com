// The hub's traffic: journeys from portal to portal that never stick, whatever stands in the way. The lab's suite of the same name runs 50 seeds.
import { afterEach, describe, expect, it } from 'vitest';
import { boxFree, boxGap, HULL_BOX, type Hull } from '../contact';
import { STYLES } from '../data';
import { seedWorld } from '../random';
import { HUB, TRACKS, type Pt } from './district';
import { nearRival } from './events';
import { bodyOf, makeAI, setWallZone, stepAI, zoneWallHash, type AI } from './ai';
import { FENCES, GATE, SOLIDS, onApron, segDist, type Solid } from './nav';
import { startOutrun } from './outrun';
import { nearestRoadPoint, roadRoute, routePoint, routeProgress } from './routes';
import { onLoop, touch, Traffic, tripLine, type Mover } from './traffic';
import { airTo, cars, chase, HULLS, PLACES, ROAD_FREE, watch } from '../lab/suites/traffic';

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
  it.each([['not there', 15], ['in a lane', 40], ['across the road', 40], ['in the way in', 45], ['in the way out', 45], ['on the junction', 45], ['across the gate', 45], ['aslant before the gate', 45], ['in an aisle', 40], ['on a portal', 40],
    ['a pickup turned in the road', 40], ['a truck across the road', 40], ['a pickup on the junction', 45], ['a truck askew on the junction', 45], ['a pickup askew between the gate and the junction', 45], ['a small car in a lane', 40]] as const)('the player\'s car %s: nobody stays stuck, and nothing touches', (place, most) => {
    const w = watch(7, 100, place, 1 / 60); expect(w.longest).toBeLessThan(most); expect(w.stuck).toBe(0); expect([w.contacts, w.bumps, w.afresh]).toEqual([0, 0, 0]); expect(w.trips).toBeGreaterThan(2); expect(Math.min(w.fence, w.solid)).toBeGreaterThan(.2); expect(w.off).toBeLessThan(7);
    if (place.startsWith('in ') || place.includes('road')) expect(w.rounds).toBeGreaterThan(0); // it was gone round, not waited out
    if (PLACES[place](0)) expect(w.air).toBeGreaterThan(.05); // by the bodies' own boxes, a pickup's as a city car's
  });
  it('waits in its portal until the player\'s car is clear of the ring, whatever its length', () => {
    const out = (hull = HULLS.small) => { seedWorld(3); const A = makeAI({ vmax: 12, acc: 4, brk: 7, kind: 'traffic' }), T = new Traffic([A]), [x, z] = HUB.portals.spa, V = { x: x + 22.4, z, h: Math.PI / 2, vx: 0, vz: 0, hull }; T.scatter(); T['off'](A, 0); A.trip!.to = 'spa'; T.step(1 / 60, V); return !A.parked; };
    expect(out()).toBe(true); expect(out(HULLS.pickup)).toBe(false);
  });
  it('one that comes to a stand before the player\'s car round the gate or on the junction gets away, wherever exactly it stands: past it, or out or home another way; and never touches it', () => {
    const bad: string[] = [], dt = 1 / 60, { pickup, truck } = HULLS, at: [x: number, z: number, deg: number, hull: Hull, way: 'out' | 'in', dir: 1 | -1][] = [
      [-1.5, 134, 135, HULL_BOX, 'out', 1], [-4, 136, 120, HULL_BOX, 'out', 1], [-3.3, 136, 134, HULL_BOX, 'out', 1], [.24, 148.18, 133, pickup, 'out', 1], [-2.4, 156.7, 246, truck, 'out', -1],
      [.9, 161.14, 183, HULL_BOX, 'out', 1], [4.18, 161.14, 188, pickup, 'out', 1], [-8.89, 159.64, 14, pickup, 'out', -1], [8.29, 159.81, 25, pickup, 'in', -1]];
    for (const [x, z, deg, hull, way, dir] of at) for (let i = 0; i < 6; i++) {
      seedWorld(3); const A = makeAI({ vmax: 13, acc: 4, brk: 7, kind: 'traffic' }), T = new Traffic([A]), V = { x, z, h: deg * Math.PI / 180, vx: 0, vz: 0, hull }; T['setOff'](A, 'spa', dir, 1); const L = A.trip!, q = L.line.pts, on = (i: number) => way === 'out' ? L.line.cum[i] < L.join : L.line.cum[i] > L.leave - 20;
      const s0 = L.line.cum[q.reduce((a, p, i) => (on(i) && (a < 0 || Math.hypot(p[0] - x, p[1] - z) < Math.hypot(q[a][0] - x, q[a][1] - z)) ? i : a), -1)], look = T['goRound'];
      T['put'](A, s0 - 40); A.v = 6; T['goRound'] = () => {}; for (let t = 0, rest = 0; rest < .5 && t < 30; t += dt) { T.step(dt, V); rest = A.v < .02 ? rest + dt : 0; } T['goRound'] = look; // (it had to wait for others there)
      T['put'](A, A.s - i * .25); Object.assign(L, { wait: 0, plan: 0, hold: Infinity }); const from = { x: A.x, z: A.z };
      let away = Infinity, near = 99; for (let t = 0; t < 30 && away === Infinity; t += dt) { T.step(dt, V); near = Math.min(near, boxGap(A, V)); if (Math.hypot(A.x - from.x, A.z - from.z) > 25) away = t; }
      if (away > 25 || near < .05) bad.push(`${way} (${dir}), at rest at ${from.x.toFixed(1)}, ${from.z.toFixed(1)} before one at ${x}, ${z}: ${away.toFixed(0)} s, ${near.toFixed(2)} m`);
    }
    expect(bad).toEqual([]);
  }, 60_000);
  it('and one that the player stops right before, askew in the mouth of the way out, goes back as far as it must, and then round them', () => {
    const bad: string[] = [], dt = 1 / 60, { pickup, truck, small } = HULLS, at: [x: number, z: number, deg: number, hull: Hull, style: (typeof STYLES)[number], dir: 1 | -1, d: number][] = [
      [-1.61, 132.86, 82, HULL_BOX, 'suv', -1, 4.4], [-1.94, 132.34, 142, HULL_BOX, 'sports', -1, 7.7], [-1.81, 132.12, 75, pickup, 'suv', 1, 7.6], [-2.07, 131.69, 271, pickup, 'truck', -1, 8.5], [-1, 133.29, 84, truck, 'truck', -1, 9.7], [-3.29, 131.14, 257, small, 'truck', -1, 8.4]];
    for (const [x, z, deg, hull, style, dir, d] of at) {
      seedWorld(3); const A = makeAI({ vmax: 13, acc: 4, brk: 7, kind: 'traffic', ...bodyOf(style) }), T = new Traffic([A]), V = { x, z, h: deg * Math.PI / 180, vx: 0, vz: 0, hull }; T['setOff'](A, 'spa', dir, 1); const { line, give } = A.trip!, far = ([a, b]: Pt) => Math.hypot(a - x, b - z);
      T['put'](A, line.cum[line.pts.reduce((a, p, i) => (line.cum[i] < give && far(p) < far(line.pts[a]) ? i : a), 0)] - d); A.v = 0; let t = 0, near = 99; for (; t < 40 && (t < 3 || far([A.x, A.z]) < 26); t += dt) { T.step(dt, V); near = Math.min(near, boxGap(A, V), airTo(A, FENCES), airTo(A, SOLIDS)); }
      if (t > 30 || near < .05) bad.push(`a ${style} ${d} m before one at ${x}, ${z}: ${t.toFixed(0)} s, ${near.toFixed(2)} m`);
    }
    expect(bad).toEqual([]);
  }, 30_000);
  it('one that comes in while another begins its way round the player in the gate waits for it short of that, not nose to nose with it in there', () => {
    const bad: string[] = [], dt = 1 / 60; for (const [x, z, deg] of [[-1.5, 134, 135], [-4, 136, 120]]) for (const dir of [1, -1] as const) for (let into = 0; into < 16; into += 2) {
      seedWorld(3); const [A, B] = [0, 1].map(() => makeAI({ vmax: 13, acc: 4, brk: 7, kind: 'traffic' })), T = new Traffic([A, B]), V = { x, z, h: deg * Math.PI / 180, vx: 0, vz: 0, hull: HULL_BOX }, look = T['goRound'].bind(T); T['goRound'] = (A, left, movers, reach) => look(A, left, movers, reach, () => false);
      T['setOff'](A, 'spa', 1, 1); T['put'](A, A.trip!.give - 60); A.v = 6; T['off'](B, 999); for (let t = 0, rest = 0; rest < 3 && t < 30; t += dt) { T.step(dt, V); rest = A.v < .02 ? rest + dt : 0; } // (it stands where its way round begins, and waits for others)
      T['setOff'](B, 'suzuka', dir, 1); const L = B.trip!, was = A.trip; T['put'](B, L.leave - 30); B.v = 8; for (let t = 0; B.s < L.leave + into && t < 30; t += dt) T.step(dt, V); T['goRound'] = look; A.trip!.plan = 0;
      let done = Infinity, near = 99; for (let t = 0; t < 30 && done === Infinity; t += dt) { T.step(dt, V); near = Math.min(near, boxGap(A, B), boxGap(A, V), boxGap(B, V)); if ((A.z > 152 || A.trip !== was) && B.z < 122) done = t; }
      if (done > 25 || near < .05) bad.push(`one at ${x}, ${z}; the other (${dir}) ${into} m into the turn: ${done.toFixed(0)} s, ${near.toFixed(2)} m; they are at ${A.x.toFixed(1)}, ${A.z.toFixed(1)} and ${B.x.toFixed(1)}, ${B.z.toFixed(1)}`);
    }
    expect(bad).toEqual([]);
  }, 30_000);
  it('and one that goes out does not begin its way round the player while another turns in from the loop over its own way, who has claimed that road', () => {
    const bad: string[] = [], dt = 1 / 60; for (const [x, z, deg, hull] of [[-1.63, 146.2, 137, HULLS.pickup], [-2.5, 145, 60, HULL_BOX]] as const) for (let into = -6; into <= 10; into += 2) for (const back of [8, 20]) {
      seedWorld(3); const [A, B] = [0, 1].map(() => makeAI({ vmax: 13, acc: 4, brk: 7, kind: 'traffic' })), T = new Traffic([A, B]), V = { x, z, h: deg * Math.PI / 180, vx: 0, vz: 0, hull }; T['setOff'](A, 'spa', 1, 1); T['setOff'](B, 'suzuka', 1, 1); const L = A.trip!;
      T['put'](A, L.line.cum[L.line.pts.findIndex(p => p[1] > 130 && Math.abs(p[0]) < 6)] - back); A.v = 6; T['put'](B, B.trip!.leave + into); B.v = 5;
      let t = 0, near = 99; for (; t < 40 && ((A.trip === L && A.z < 156 && Math.abs(A.x) < 12) || B.z > 124); t += dt) { T.step(dt, V); near = Math.min(near, boxGap(A, B), boxGap(A, V), boxGap(B, V)); }
      if (t > 25 || near < .05) bad.push(`the player at ${x}, ${z}; one ${back} m before the gate, the other ${into} m into the turn: ${t.toFixed(0)} s, ${near.toFixed(2)} m; they are at ${A.x.toFixed(1)}, ${A.z.toFixed(1)} and ${B.x.toFixed(1)}, ${B.z.toFixed(1)}`);
    }
    expect(bad).toEqual([]);
  }, 30_000);
  it('nor do two who come in side by side wait for each other, one of them back from round something: the one in front goes on, the other comes in behind it', () => {
    const bad: string[] = [], dt = 1 / 60; for (const side of [-2.8, -3.4]) for (const ahead of [.5, 1, 1.5, 2, 3]) for (const v of [0, 1, 2]) {
      seedWorld(3); const [A, B] = [0, 1].map(() => makeAI({ vmax: 13, acc: 4, brk: 7, kind: 'traffic' })), T = new Traffic([A, B]); T['setOff'](A, 'spa', 1, 1); T['setOff'](B, 'suzuka', 1, 1);
      const a = A.trip!, b = B.trip!; Object.assign(b, { side, lat: side, k: .5, at: b.gate - 32, till: b.gate - 24, claim: b.gate - 15 }); T['put'](A, a.gate - 24.7 + ahead); T['put'](B, b.gate - 24.7); a.claim = A.s + 5.7; A.v = B.v = v;
      let t = 0, near = 99; for (; t < 20 && (A.s < a.gate || B.s < b.gate); t += dt) { T.step(dt, null); near = Math.min(near, boxGap(A, B)); } if (t > 12 || near < .05) bad.push(`${side} m beside, ${ahead} m behind, at ${v} m/s: ${t.toFixed(0)} s, ${near.toFixed(2)} m`);
    }
    expect(bad).toEqual([]);
  });
  it('one who stands at the junction while others come out one after another round the player in the gate gets its turn, however many they are', () => {
    const dt = 1 / 60; for (const [x, z, deg] of [[-1.5, 134, 135], [-3.3, 136, 134]]) for (const n of [4, 8]) {
      seedWorld(3); const all = Array.from({ length: n + 1 }, () => makeAI({ vmax: 13, acc: 4, brk: 7, kind: 'traffic' })), [B, ...row] = all, T = new Traffic(all), V = { x, z, h: deg * Math.PI / 180, vx: 0, vz: 0, hull: HULL_BOX };
      row.forEach((A, i) => { T['setOff'](A, 'spa', 1, 1); T['put'](A, A.trip!.give - 45 - i * 8); A.v = 5; }); T['setOff'](B, 'suzuka', -1, 2); const L = B.trip!, by = L.leave - 1717; T['put'](B, by - 60); B.v = 10; // (it only wants straight on)
      let stood = 0, most = 0; for (let t = 0; t < 60 && B.s < by + 27; t += dt) { T.step(dt, V); stood = B.v < .5 ? stood + dt : 0; most = Math.max(most, stood); }
      expect(B.s, `${n} come out round one at ${x}, ${z}`).toBeGreaterThan(by + 27); expect(most).toBeLessThan(20); expect(T.stats.slips).toBe(0);
    }
  });
  it('swings round it clear with all of its body, its tail too where its way bends', () => {
    const bad: string[] = [], dt = 1 / 60; for (let i = 0; i < 8; i++) {
      seedWorld(3); const A = makeAI({ vmax: 13, acc: 4, brk: 7, kind: 'traffic' }), T = new Traffic([A]), V = { x: -.4, z: 162.5, h: 227 * Math.PI / 180, vx: 0, vz: 0, hull: HULL_BOX }; T['setOff'](A, 'spa', 1, 1); T['put'](A, A.trip!.leave - 35 - i * .5); A.v = 6; const L = A.trip!;
      let near = 99, t = 0; for (; t < 40 && A.trip === L && A.s < L.leave + 25; t += dt) { T.step(dt, V); near = Math.min(near, boxGap(A, V)); } if (near < .15 || t >= 40) bad.push(`from ${35 + i * .5} m before it: ${near.toFixed(2)} m, after ${t.toFixed(0)} s`);
    }
    expect(bad).toEqual([]);
  });
  it('drives past one that stands close beside its way clear of it with all of its body, a long car\'s tail in the turn too', () => {
    const bad: string[] = [], dt = 1 / 60; for (const [x, z, deg, way, dir] of [[-1.06, 151.33, 338, 'out', -1], [-.58, 150.41, 148, 'out', -1], [-3.38, 165.84, 121.7, 'in', 1]] as const) for (const style of STYLES) {
      seedWorld(3); const A = makeAI({ vmax: 13, acc: 4, brk: 7, kind: 'traffic', ...bodyOf(style) }), T = new Traffic([A]), V = { x, z, h: deg * Math.PI / 180, vx: 0, vz: 0, hull: HULL_BOX }; T['setOff'](A, 'spa', dir, 1); const L = A.trip!, s = way === 'out' ? L.give : L.leave; T['put'](A, s - 32); A.v = 7;
      let near = 99, t = 0; for (; t < 40 && A.trip === L && A.s < s + 25; t += dt) { T.step(dt, V); near = Math.min(near, boxGap(A, V)); } if (near < .1 || t >= 40) bad.push(`a ${style} ${way} past one at ${x}, ${z}: ${near.toFixed(2)} m, after ${t.toFixed(0)} s`);
    }
    expect(bad).toEqual([]);
  });
  it('and on the inside of the turn off the loop, where a long car\'s tail swings out furthest', () => {
    const bad: string[] = [], dt = 1 / 60; let least = 99, round = 0; for (const [x, z, deg, hull] of [[-2, 162.5, 215, HULL_BOX], [-2.42, 162.83, 215, HULL_BOX], [-3.5, 163.5, 215, HULLS.pickup]] as const) for (const style of STYLES) for (const d of [16, 26, 50]) {
      seedWorld(3); const A = makeAI({ vmax: 13, acc: 4, brk: 7, kind: 'traffic', ...bodyOf(style) }), T = new Traffic([A]), V = { x, z, h: deg * Math.PI / 180, vx: 0, vz: 0, hull }; T['setOff'](A, 'spa', 1, 1); T['put'](A, A.trip!.leave - d); A.v = 5;
      let near = 99, t = 0; for (; t < 30 && A.z > 126; t += dt) { T.step(dt, V); near = Math.min(near, boxGap(A, V)); } round += T.stats.rounds; least = Math.min(least, near); if (near < .2 || t >= 30) bad.push(`a ${style} from ${d} m past one at ${x}, ${z}: ${near.toFixed(2)} m, after ${t.toFixed(0)} s`);
    }
    expect(bad).toEqual([]); expect(round).toBeGreaterThan(20); expect(least).toBeLessThan(.5); // (it is as narrow as that)
  }, 30_000);
  it('finds its way out past a truck askew on the junction, or a pickup askew before it, whatever its own size and wherever it stands', () => {
    const bad: string[] = [], dt = 1 / 60; for (const [x, z, deg, hull, from] of [[-2.4, 156.7, 246, HULLS.truck, [40, 12, 9, 6]], [-.2, 138.6, 300, HULLS.pickup, [40, 26, 23.6]]] as [number, number, number, Hull, number[]][]) for (const style of ['coupe', 'van', 'truck'] as const) for (const dir of [1, -1] as const) for (const d of from) {
      seedWorld(3); const A = makeAI({ vmax: 16, acc: 6, brk: 8, kind: 'traffic', ...bodyOf(style) }), T = new Traffic([A]), V = { x, z, h: deg * Math.PI / 180, vx: 0, vz: 0, hull }; T['setOff'](A, 'spa', dir, 1); T['put'](A, A.trip!.give - d); A.v = d < 30 ? 0 : 6;
      let t = 0, near = 99, off = 0; for (; t < 60 && (t < 8 || Math.hypot(A.x - x, A.z - z) < 24); t += dt) { const { side } = A.trip!; T.step(dt, V); near = Math.min(near, boxGap(A, V)); if (side && A.trip!.off) off = side; } if (t > 30 || near < .1 || off) bad.push(`a ${style} (${dir}) from ${d} m before the loop past one at ${x}, ${z}: ${t.toFixed(0)} s, ${near.toFixed(2)} m${off ? `, and its own way round, ${off} m, put it off the road` : ''}`);
    }
    expect(bad).toEqual([]);
  }, 60_000);
  it('and swings out clear of the lamp post and the end of the fence with all of its body', () => {
    const bad: string[] = [], dt = 1 / 60; for (const [x, z, deg] of [[-1.5, 134, 135], [-4, 136, 120], [2.1, 120.8, 231], [-1.83, 129.81, 70], [3.88, 135.74, 223]]) for (const style of STYLES) for (const [way, d, v] of [['out', 50, 6], ['out', 33, 0], ['out', 30, 0], ['out', 26.5, 0], ['in', 50, 6]] as const) { // (driving up to it, or from where it stood before it)
      seedWorld(3); const A = makeAI({ vmax: 13, acc: 4, brk: 7, kind: 'traffic', ...bodyOf(style) }), T = new Traffic([A]), V = { x, z, h: deg * Math.PI / 180, vx: 0, vz: 0, hull: HULL_BOX }; T['setOff'](A, 'spa', 1, 1); const L = A.trip!, s = way === 'out' ? L.give : L.gate + 25; T['put'](A, s - d); A.v = v; if (boxGap(A, V) < .5) continue;
      let t = 0, air = 99, off = false; for (; t < 40 && A.trip === L && A.s < s; t += dt) { const { side } = L; T.step(dt, V); air = Math.min(air, airTo(A, FENCES), airTo(A, SOLIDS)); off ||= !!side && L.off; } if (t >= 40 || air < .2 || off) bad.push(`a ${style} ${way} past one at ${x}, ${z}, from ${d} m: ${air.toFixed(2)} m, after ${t.toFixed(0)} s${off ? ', off the road' : ''}`);
    }
    expect(bad).toEqual([]);
  }, 60_000);
  it('and when the player drives on through the gate and shuts the way it has begun, it gives that up without going through the lamp post', () => {
    const bad: string[] = [], dt = 1 / 60, to = { x: -3.8, z: 122.9 }; let gave = 0; for (const [x, z, deg] of [[2.6, 134.8, 160], [2, 134, 180]]) for (const dir of [1, -1] as const) for (const v of [3, 5]) for (let after = 0; after <= 4; after += .5) {
      seedWorld(3); const A = makeAI({ vmax: 13, acc: 4, brk: 7, kind: 'traffic' }), T = new Traffic([A]), D = Math.hypot(to.x - x, to.z - z), h = Math.atan2(to.x - x, to.z - z), V: Mover = { x, z, h: deg * Math.PI / 180, vx: 0, vz: 0, hull: HULL_BOX }; T['setOff'](A, 'spa', dir, 1); const L = A.trip!; T['put'](A, L.leave - 30); A.v = 6;
      let t = 0, since = 0, air = 99, shut = false; for (; t < 45 && A.trip === L && A.s < L.gate + 25; t += dt) {
        if (since || (L.side && A.s > L.at + 4)) since += dt; const d = Math.min(D, Math.max(0, since - after) * v), go = d < D ? v : 0; if (d) Object.assign(V, { x: x + Math.sin(h) * d, z: z + Math.cos(h) * d, h, vx: Math.sin(h) * go, vz: Math.cos(h) * go }); if (since > 20) V.x = 100; // (they stop there, and drive away later)
        const { side, till } = L; T.step(dt, V); shut ||= !!side && !L.side && A.s < till - 1 && Math.abs(L.lat) > 2; air = Math.min(air, airTo(A, FENCES), airTo(A, SOLIDS));
      } if (shut) gave++; if (t >= 45 || air < .2) bad.push(`the player from ${x}, ${z} at ${v} m/s after ${after} s (${dir}): ${air.toFixed(2)} m, after ${t.toFixed(0)} s`);
    }
    expect(bad).toEqual([]); expect(gave).toBeGreaterThan(15);
  }, 30_000);
  it('its nose stays clear of somebody who waits beside it while it swings over, however little that is', () => {
    const bad: string[] = [], dt = 1 / 60; for (const ahead of [6.5, 7.5, 9]) for (const off of [2, 2.3]) for (const on of [2, 4]) { // (one stands half in its lane before it, another one waits in the other lane)
      seedWorld(3); const [A, B] = [0, 1].map(() => makeAI({ vmax: 13, acc: 4, brk: 7, kind: 'traffic' })), T = new Traffic([A, B]); for (const C of [A, B]) T['setOff'](C, 'spa', 1, 1); const s = A.trip!.join + 400; T['put'](A, s);
      const { x, z, h } = A, by = (d: number, lat: number) => ({ x: x + Math.sin(h) * d - Math.cos(h) * lat, z: z + Math.cos(h) * d + Math.sin(h) * lat }), V = { ...by(ahead, off), h, vx: 0, vz: 0, hull: HULL_BOX }, there = { ...by(on, -3.4), h: h + Math.PI, v: 0 };
      let near = 99; for (let t = 0; t < 12; t += dt) { Object.assign(B, there); B.trip!.wait = 5; T.step(dt, V); near = Math.min(near, boxGap(A, Object.assign(B, there))); } if (near < .1) bad.push(`${ahead} m before one ${off} m to the right of its line, ${on} m on: ${near.toFixed(2)} m`);
    }
    expect(bad).toEqual([]);
  }, 30_000);
  it('nor does a truck touch one that waits beside it when it straightens out at the end of its swing', () => {
    const bad: string[] = [], dt = 1 / 60; for (const ahead of [7.5, 9, 11]) for (const lat of [-2.5, -2.6, -2.7]) for (const on of [0, 1]) {
      seedWorld(3); const [A, B] = [0, 1].map(k => makeAI({ vmax: 13, acc: 4, brk: 7, kind: 'traffic', ...(k ? {} : bodyOf('truck')) })), T = new Traffic([A, B]); for (const C of [A, B]) T['setOff'](C, 'spa', 1, 1); const s = A.trip!.join + 400; T['put'](A, s); T['put'](B, s + on);
      const { x, z, h } = A, by = (d: number, lat: number) => ({ x: x + Math.sin(h) * d - Math.cos(h) * lat, z: z + Math.cos(h) * d + Math.sin(h) * lat }), V = { ...by(ahead + A.hull.hl - HULL_BOX.hl, 1.2), h, vx: 0, vz: 0, hull: HULL_BOX }, there = { ...by(on, lat), h: h + Math.PI, v: 0 };
      let near = boxGap(A, Object.assign(B, there)); if (near < .15) continue; for (let t = 0; t < 12; t += dt) { Object.assign(B, there); B.trip!.wait = 5; T.step(dt, V); near = Math.min(near, boxGap(A, Object.assign(B, there))); } if (near < .1) bad.push(`${ahead} m before one 1.2 m to the right of its line, the other ${lat} m beside it, ${on} m on: ${near.toFixed(2)} m`);
    }
    expect(bad).toEqual([]);
  }, 30_000);
  it('lets a rival in an outrun go first who has waited long enough at the other side of something, and then does not wait for it for ever', () => {
    const dt = 1 / 60, go = (rival: boolean): number => {
      seedWorld(3); const [A, R] = ['traffic', 'rival'].map(kind => makeAI({ vmax: 13, acc: 4, brk: 7, kind: kind as AI['kind'] })), T = new Traffic([A, R]); for (const C of [A, R]) T['setOff'](C, 'spa', 1, 1); const s = A.trip!.join + 400; T['put'](A, s);
      const { x, z, h } = A, by = (d: number, lat: number) => ({ x: x + Math.sin(h) * d - Math.cos(h) * lat, z: z + Math.cos(h) * d + Math.sin(h) * lat }), V = { ...by(0, -3.2), h: h + Math.PI / 2, vx: 0, vz: 0, hull: HULL_BOX }, there = { ...by(20, -6.4), h: h + Math.PI, v: 0 }; // (one stands across the road)
      T['put'](A, s - 100); A.v = 6; if (!rival) T['off'](R, 999); let t = 0; for (; t < 60 && A.s < s + 5; t += dt) { if (rival) Object.assign(R, there); T.step(dt, V, ...(rival ? [R] : [])); } return t;
    };
    const alone = go(false), after = go(true); expect(alone).toBeLessThan(20); expect(after).toBeGreaterThan(24); expect(after).toBeLessThan(36);
  });
  it('one who has waited long in a queue that moves pushes past nobody', () => {
    const dt = 1 / 60, slips = (first: number): number => { seedWorld(3); const [A, B] = [0, 1].map(() => makeAI({ vmax: 13, acc: 4, brk: 7, kind: 'traffic' })), T = new Traffic([A, B]); for (const C of [A, B]) T['setOff'](C, 'spa', 1, 1); const s = A.trip!.join + 400; T['put'](A, s); T['put'](B, s - 8); const V = { x: A.x + Math.sin(A.h) * 7, z: A.z + Math.cos(A.h) * 7, h: A.h + Math.PI / 2, vx: 0, vz: 0, hull: HULL_BOX }; T['goRound'] = () => {}; for (let t = 0; t < 1; t += dt) T.step(dt, V); A.trip!.wait = first; B.trip!.wait = 45; for (let t = 0; t < .5; t += dt) T.step(dt, V); return T.stats.slips; };
    expect(slips(3)).toBe(0); expect(slips(30)).toBe(1); // (the one before it got on a moment ago; or it stands there as well)
  });
  it('goes round something with its nose the way it goes, in the turn off the loop too', () => {
    const bad: string[] = [], dt = 1 / 60; for (const dir of [1, -1] as const) for (const side of [-5, 5]) for (let at = -20; at < 16; at += 2) {
      seedWorld(3); const A = makeAI({ vmax: 13, acc: 4, brk: 7, kind: 'traffic' }), T = new Traffic([A]); T['setOff'](A, 'spa', dir, 1); const L = A.trip!; T['put'](A, L.leave + at); A.v = 2; Object.assign(L, { side, at: A.s + 2, till: A.s + 40, k: 1 });
      let off = 0; for (let t = 0; Math.abs(L.lat) < 4.9 && t < 20; t += dt) { const { x, z } = A; T['move'](A, dt, []); A.v = 2; const w = Math.atan2(A.x - x, A.z - z) - A.h; if (Math.abs(L.lat) > 1) off = Math.max(off, Math.abs(Math.atan2(Math.sin(w), Math.cos(w))) * 57.3); }
      if (off > 12) bad.push(`${dir}, ${side} m, from ${at} m on: ${off.toFixed(0)}° off`);
    }
    expect(bad).toEqual([]);
  });
  it('is the same traffic for the same seed', () => { const go = (seed: number) => watch(seed, 20, 'not there', 1 / 60); expect(go(3)).toEqual(go(3)); expect(go(3)).not.toEqual(go(4)); });
  it('is put on the road clear of the player and of each other', () => {
    for (let seed = 1; seed <= 20; seed++) { seedWorld(seed); const ais = cars(), T = new Traffic(ais), V = PLACES.spawn(0)!; T.scatter(V); for (const A of ais) { expect(A.parked).toBe(false); expect(Math.hypot(A.x - V.x, A.z - V.z)).toBeGreaterThan(40); for (const B of ais) if (B !== A) expect(Math.hypot(A.x - B.x, A.z - B.z)).toBeGreaterThan(8); } }
  });
  it('one that comes to a stand close behind the player, who came in before it and stopped, backs off a little and goes round them, also with the next one close behind it', () => {
    const road = roadRoute(LOOP), dt = 1 / 60;
    for (const hull of [HULL_BOX, HULLS.pickup, HULLS.small]) for (const queue of [false, true]) {
      seedWorld(1); const ais = Array.from({ length: queue ? 2 : 1 }, () => makeAI({ vmax: 13, acc: 4, brk: 7 })), T = new Traffic(ais), at = (s: number, lat: number) => { const p = routePoint(road, s); return { x: p.x - p.tz * lat, z: p.z + p.tx * lat, h: Math.atan2(p.tx, p.tz), vx: p.tx, vz: p.tz, hull }; }; T.scatter();
      ais.forEach((A, i) => { const { x, z, h } = at(700 - 16 * i, 3.2); Object.assign(A, { x, z, h, v: 13 }); T.onward(A); }); let near = 99, past = Infinity;
      for (let t = 0; t < 60 && past === Infinity; t += dt) {
        const b = Math.min(t, 1.3), V = at(707 + hull.hl - HULL_BOX.hl + 13 * b - 5 * b * b, 3.2), v = 13 - 10 * b; V.vx *= v; V.vz *= v; T.step(dt, V); near = Math.min(near, ...ais.map(A => boxGap(A, V))); if (ais.every(A => (A.x - V.x) * Math.sin(V.h) + (A.z - V.z) * Math.cos(V.h) > 8)) past = t;
      }
      expect(near, `${hull.hl} m, ${ais.length}`).toBeGreaterThan(.05); expect(past, `${hull.hl} m, ${ais.length}`).toBeLessThan(35);
    }
  });
  it('those who are on their way round the player when they drive off come back into the lane one after the other', () => {
    const road = roadRoute(LOOP), dt = 1 / 60;
    for (const from of [500, 900, 1300]) for (const after of [4, 4.1, 4.2]) {
      seedWorld(1); const ais = Array.from({ length: 3 }, () => makeAI({ vmax: 13, acc: 4, brk: 7 })), T = new Traffic(ais), at = (s: number) => { const p = routePoint(road, s); return { x: p.x - p.tz * 3.2, z: p.z + p.tx * 3.2, h: Math.atan2(p.tx, p.tz), vx: p.tx, vz: p.tz, hull: HULL_BOX }; }; T.scatter();
      ais.forEach((A, i) => { const { x, z, h } = at(from - 45 - 14 * i); Object.assign(A, { x, z, h, v: 12 }); T.onward(A); }); let out = Infinity, near = 99, me = 99, s = from, v = 0;
      for (let t = 0; t < 25; t += dt) {
        if (out === Infinity && ais[0].trip!.lat < -.3) out = t; const V = at(s), before = ais.some(A => { const dx = A.x - V.x, dz = A.z - V.z, on = dx * V.vx + dz * V.vz; return on > 0 && on < 7 + v * v / 8 && Math.abs(dz * V.vx - dx * V.vz) < 2.4; }); // (they look before them)
        if (t > out + after) v = before ? Math.max(0, v - 8 * dt) : Math.min(14, v + 4 * dt); s += v * dt; V.vx *= v; V.vz *= v; T.step(dt, V); ais.forEach((A, i) => { me = Math.min(me, boxGap(A, V)); for (const B of ais.slice(i + 1)) near = Math.min(near, boxGap(A, B)); });
      }
      expect(out, 'one swings out').toBeLessThan(9); expect(near, `from ${from}, after ${after} s`).toBeGreaterThan(.3); expect(me, `from ${from}, after ${after} s: the player`).toBeGreaterThan(.2);
    }
  });
  it('one that goes round the player in the gate comes to the junction no faster than it can stop for somebody who drives through it', () => {
    const V = { x: -3.6, z: 128, h: 0, vx: 0, vz: 0 }, dt = 1 / 60;
    for (const turn of [1, -1] as const) for (const late of [4.8, 5, 5.2, 5.4, 5.6, 5.8, 6]) {
      seedWorld(3); const A = makeAI({ vmax: 13, acc: 4, brk: 7 }), B = makeAI({ vmax: 12, acc: 4, brk: 7 }), T = new Traffic([A, B]); T.scatter(); T['setOff'](A, 'spa', turn, 1); T['put'](A, A.trip!.give - 60); A.v = 9; let out = false, near = 99, on = Infinity;
      for (let t = 0; t < 40 && on === Infinity; t += dt) {
        T.step(dt, V); if (!out && A.trip!.lat < -1) { out = true; Object.assign(B, { x: 20 + 11.5 * late, z: 156.8, h: -Math.PI / 2, v: 11 }); T.onward(B); } // it has swung out; the other one is so far from the junction
        if (out) near = Math.min(near, boxGap(A, B)); if (out && A.s > A.trip!.join + 5) on = t;
      }
      expect(near, `turning ${turn}, the other ${late} s before the junction`).toBeGreaterThan(1); expect(on, 'on the loop after').toBeLessThan(25);
    }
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
  /** How much deeper than a shove has left it a car's own body gets into the fence or the lamp post in the gate (m; the fence: at least so deep), where that is, and after how long it is well through the gate. */
  const home = (T: Traffic, A: AI, way: string, dt: number): { deep: number; where: string; back: number } => {
    const lamp = { x: GATE.x, z: GATE.z - 3, h: 0, hull: { hl: .15, hw: .15 } }, free = (by: number) => boxFree(A.x, A.z, A.h, { hl: A.hull.hl - by, hw: A.hull.hw - by }, zoneWallHash(), [], 0, 0), w = { deep: 0, where: '', back: Infinity }; let left = NaN;
    for (let t = 0; t < 40 && w.back === Infinity; t += dt) {
      T.step(dt, null); if (A.sx || A.sz) continue; const d = Math.max(-boxGap(A, lamp), [.6, .4, .2, .1].find(by => !free(by)) ?? 0) - left; if (Number.isNaN(d)) left = Math.max(0, -boxGap(A, lamp), [.6, .4, .2, .1].find(by => !free(by)) ?? 0); else if (d > w.deep) { w.deep = d; w.where = `${A.x.toFixed(1)}, ${A.z.toFixed(1)}`; }
      if (way === 'in' ? A.z < GATE.z - 22 : A.z > GATE.z + 22) w.back = t;
    } return w;
  };
  it('rammed in the gate it finds its way back through the gate: not through the end of the fence, nor the lamp post', () => {
    setWallZone(HUB.walls); const bad: string[] = [], dt = 1 / 60, one = (way: string, at: number) => { seedWorld(3); const A = makeAI({ vmax: 13, acc: 4, brk: 7, kind: 'traffic' }), T = new Traffic([A]); T['setOff'](A, 'spa', 1, 1); const L = A.trip!; T['put'](A, at + (way === 'in' ? L.gate : L.line.cum[L.line.pts.findIndex(p => p[1] >= GATE.z)])); A.v = 7; return { A, T }; };
    const judge = (what: string, w: ReturnType<typeof home>) => { if (w.deep > .1 || w.back > 25) bad.push(`${what}: ${w.deep.toFixed(2)} m deep at ${w.where}, back after ${w.back.toFixed(0)} s`); }; let shoved = 0, stood = 0;
    try {
      for (const way of ['in', 'out']) for (let at = -12; at <= 6; at += 1.5) for (const v of [-25, -21, -17, -13, -9, 9, 13, 17, 21, 25]) { const { A, T } = one(way, at); A.sx = v; shoved++; judge(`${way}, shoved at ${v} m/s ${at} m from the gate`, home(T, A, way, dt)); }
      for (const way of ['in', 'out']) for (let x = -16; x <= 16; x += 4) for (const z of [119, 123, 126.5, 130, 133.5, 137, 141]) for (let h = 0; h < 6; h += Math.PI / 3) {
        const { A, T } = one(way, 0); if (!boxFree(x, z, h, A.hull, zoneWallHash(), [], .1) || boxGap({ x, z, h, hull: A.hull }, { x: GATE.x, z: GATE.z - 3, h: 0, hull: { hl: .3, hw: .3 } }) < .1) continue;
        Object.assign(A, { x, z, h, v: 0 }); A.trip!.off = true; stood++; judge(`${way}, off the road at ${x}, ${z}, nose to ${Math.round(h * 57.3)}°`, home(T, A, way, dt));
      }
    } finally { setWallZone([]); }
    expect(shoved).toBe(260); expect(stood).toBeGreaterThan(500); expect(bad).toEqual([]);
  }, 60_000);
  it('is not left there for good, between two posts or in a corner of the fence either', () => {
    const dt = 1 / 60; for (const [way, x, z, deg] of [['in', -66.28, 30.34, 357], ['in', -71.7, 29.76, 358], ['in', -157.09, 23.14, 150], ['out', 157.79, -117.02, 32]] as const) {
      seedWorld(3); const A = makeAI({ vmax: 13, acc: 4, brk: 7, kind: 'traffic' }), T = new Traffic([A]); T['setOff'](A, 'spa', 1, 1); const L = A.trip!, q = L.line.pts, on = (i: number) => way === 'in' ? L.line.cum[i] > L.leave : L.line.cum[i] < L.join;
      T['put'](A, L.line.cum[q.reduce((a, p, i) => (on(i) && (a < 0 || Math.hypot(p[0] - x, p[1] - z) < Math.hypot(q[a][0] - x, q[a][1] - z)) ? i : a), -1)]); Object.assign(A, { x, z, h: deg * Math.PI / 180, v: 0 }); L.off = true;
      let t = 0; while (t < 40 && (L.off || A.v < 4)) { T.step(dt, null); t += dt; } expect(t, `${way}, from ${x}, ${z}`).toBeLessThan(20);
    }
  });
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
  it('nor does it move over onto the player who drives in that lane then: beside it, before it or coming up from behind; it lets them by, and goes past one who crawls or stands', () => {
    const dt = 1 / 120, road = roadRoute(LOOP), put = <T extends object>(o: T, s: number, lat: number) => { const p = routePoint(road, s); return Object.assign(o, { x: p.x - p.tz * lat, z: p.z + p.tx * lat, h: Math.atan2(p.tx, p.tz), vx: p.tx, vz: p.tz }); };
    for (const hull of [HULL_BOX, HULLS.pickup]) for (const [on, u] of [[0, 16], [-4, 16], [4, 10], [-14, 22], [-30, 26], [8, 13], [12, 3], [16, 0]] as const) {
      seedWorld(5); const R = makeAI({ vmax: 16, acc: 6, brk: 8, kind: 'rival', name: 'Kira' }), T = new Traffic([R]); T.scatter(); put(R, 700, 0); R.v = 16; T.onward(R); let near = 99, home = Infinity;
      for (let t = 0; t < 16; t += dt) { const V = put({ hull, x: 0, z: 0, h: 0, vx: 0, vz: 0 }, 700 + on + u * t, 3.2); V.vx *= u; V.vz *= u; T.step(dt, V); near = Math.min(near, boxGap(R, V)); if (home === Infinity && Math.abs(R.trip!.lat) < .3) home = t; }
      expect(near, `${on} m ahead of it at ${u} m/s, ${hull.hl} m`).toBeGreaterThan(.8); expect(home, `${on} m ahead of it at ${u} m/s, ${hull.hl} m`).toBeLessThan(12);
    }
  });
  it('and it stops behind the player who brakes to a stand before it when they have won, wherever on the road, and then goes round them', () => {
    const dt = 1 / 120, road = roadRoute(LOOP), put = <T extends object>(o: T, s: number, lat: number) => { const p = routePoint(road, s); return Object.assign(o, { x: p.x - p.tz * lat, z: p.z + p.tx * lat, h: Math.atan2(p.tx, p.tz), vx: p.tx, vz: p.tz }); };
    for (const hull of [HULL_BOX, HULLS.pickup]) for (const lat of [0, 1.5, -1.5, 3.2]) for (const [on, v, u] of [[39, 32, 29.5], [20, 24, 26]] as const) {
      seedWorld(5); const R = makeAI({ vmax: 16, acc: 6, brk: 8, kind: 'rival', name: 'Kira' }), T = new Traffic([R]); T.scatter(); put(R, 700, 0); R.v = v; T.onward(R); let near = 99, past = Infinity;
      for (let t = 0; t < 40 && past === Infinity; t += dt) { const b = Math.min(t, u / 9), s = 700 + on + u * b - 4.5 * b * b, V = put({ hull, x: 0, z: 0, h: 0, vx: 0, vz: 0 }, s, lat), w = Math.max(0, u - 9 * t); V.vx *= w; V.vz *= w; T.step(dt, V); near = Math.min(near, boxGap(R, V)); const p = routePoint(road, s); if ((R.x - p.x) * p.tx + (R.z - p.z) * p.tz > 8) past = t; }
      expect(near, `${on} m before it, ${lat} m right of the middle, ${hull.hl} m`).toBeGreaterThan(.2); expect(past, `${on} m before it, ${lat} m right of the middle, ${hull.hl} m`).toBeLessThan(35);
    }
  });
  it('nor do it and one behind it in the lane wait for each other there, when it has come to a stand between the lanes', () => {
    const dt = 1 / 120, road = roadRoute(LOOP), at = (s: number, lat: number) => { const p = routePoint(road, s); return { x: p.x - p.tz * lat, z: p.z + p.tx * lat, h: Math.atan2(p.tx, p.tz) }; };
    for (const lat of [.8, .95, 1.1]) {
      seedWorld(5); const R = makeAI({ vmax: 16, acc: 6, brk: 8, kind: 'rival', name: 'Kira' }), B = makeAI({ vmax: 13, acc: 4, brk: 7 }), T = new Traffic([R, B]), V = { ...at(712, 1.5), vx: 0, vz: 0, hull: HULL_BOX }; T.scatter(); for (const [A, s, l] of [[B, 695.5, 3.2], [R, 700, lat]] as const) { Object.assign(A, at(s, l), { v: 0 }); T.onward(A); }
      let near = 99, past = Infinity; for (let t = 0; t < 60 && past === Infinity; t += dt) { T.step(dt, V); near = Math.min(near, boxGap(R, V), boxGap(B, V), boxGap(R, B)); if ([R, B].every(A => (A.x - V.x) * Math.sin(V.h) + (A.z - V.z) * Math.cos(V.h) > 8)) past = t; }
      expect(near, `${lat} m right of the middle`).toBeGreaterThan(.05); expect(past, `${lat} m right of the middle`).toBeLessThan(25);
    }
  });
  it('too fast to stop for one who does so further on, or on its way round them already, it goes round them with its eyes open, and only then is it the traffic\'s again', () => {
    for (const [seed, stage, far] of [[4, 5, 14], [4, 5, 40], [12, 3, 14]]) { const w = chase(seed, stage, { far, pace: 1, lat: () => 1.5, stays: true }, true); expect([w.end, w.me, w.deep], `seed ${seed}, ${far} m before it at the start`).toEqual(['won', 0, 0]); expect(w.past).toBeLessThan(10); expect(w.kept, 'the player waits for nothing of that').toBeLessThan(2.3); }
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
