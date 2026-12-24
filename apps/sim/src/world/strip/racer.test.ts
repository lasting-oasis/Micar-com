import { beforeAll, describe, expect, it } from 'vitest';
import { envelope, field, grid, H, Meter, STOCK, until } from '../lab/field';
import { FLEET_SPECS } from '../data';
import { hullFor } from '../hull';
import { delay, meet, setOff, type Meet } from '../lab/meet';
import { makeVehicle, NO_INPUT, startVehicle, stepVehicle } from '../physics';
import { seedWorld } from '../random';
import { bodyOf, collideCar, makeAI, type AI } from './ai';
import { sample, spot } from './course';
import { routeFor, TRACKS } from './district';
import { readTrackSync, setTrackDir } from './districtNode';
import { bump, seat } from './racer';

beforeAll(() => { setTrackDir('public/strip/tracks'); for (const t of TRACKS) readTrackSync(t.id); return () => seedWorld(null); });

/** the standard car in the longest and widest body there is */ const PICKUP = { ...FLEET_SPECS.ronin, hull: hullFor({ meshId: 'dodge-ram-1500-pickup' }) };
describe('the rivals drive the player\'s own car', () => {
  it('ask no more of the tyres than the car can give, stay on the road and off the walls', () => {
    const top = envelope(STOCK);
    for (const id of ['harbour_gp', 'royal_gp', 'mountain_gp']) { const w = field(id, 3, grid(5)), m = new Meter(w, top), at = until(w, w.route.len, 300, (_, i, hit) => { if (i === 0) m.see(hit); });
      expect(at.every(x => x > 0), id).toBe(true); expect(m.worst, id).toBeLessThan(1.05); expect(m.worst, id).toBeGreaterThan(.8); expect(m.off, id).toBeLessThan(2); for (const M of w.cars) { expect(M.resets, id).toBe(0); expect(M.hits, id).toBeLessThan(10); } }
  }, 60_000);
  it('are quicker the higher the stage, whatever the seed', () => {
    for (const seed of [1, 2]) { const t = [1, 3, 5].map(s => { const w = field('drylagoon_x', seed, grid(s)), at = until(w, w.route.len, 300); return at.reduce((a, b) => a + b, 0) / 3; }); expect(t[1]).toBeLessThan(t[0] - 3); expect(t[2]).toBeLessThan(t[1] - 3); }
  }, 60_000);
  it('drive the same race for the same seed, to the last bit, and another for another', () => {
    const run = (seed: number) => { const w = field('harbour_gp', seed, grid(3)); for (let i = 0; i < 120 * 40; i++) w.step(); return w.cars.flatMap(M => [M.V.x, M.V.z, M.V.u, M.V.w]); };
    expect(run(5)).toEqual(run(5)); expect(run(6)).not.toEqual(run(5));
  }, 30_000);
  it('the quicker get by the slower, and nobody is put off the road for it', () => {
    const w = field('lagoons_gp', 7, [{ stage: 5, s0: 0, o: 0 }, { stage: 1, s0: 30, o: -2 }, { stage: 1, s0: 45, o: 2 }, { stage: 1, s0: 60, o: 0 }]); let t = 0; while (t < 120 && !w.list.slice(1).every(B => w.list[0].s > B.s + 6)) { w.step(); t += H; }
    expect(t).toBeLessThan(120); for (const M of w.cars) expect(M.resets + M.hits).toBe(0);
  }, 30_000);
  it('one that is only a stage better gets by as well, within two laps, four times in five', () => {
    const stuck: string[] = []; let n = 0;
    for (const id of ['harbour_gp', 'drylagoon_x', 'royal_gp', 'lagoons_gp', 'figure8_gp', 'eifel_gp', 'lonestar_gp', 'airfield_gp', 'ardennes_gp', 'mountain_gp']) for (const stage of [2, 3, 4, 5]) for (const seed of [31, 62]) {
      const w = field(id, seed, [{ stage, s0: 0, o: 0 }, { stage: stage - 1, s0: 15, o: 0 }]), [A, B] = w.list; let led = 0; while (led < 3 && Math.max(A.s, B.s) < w.route.len * 2) { w.step(); led = A.s > B.s + 6 ? led + H : 0; }
      n++; if (led < 3) stuck.push(`${id} ${stage} (${seed})`); for (const M of w.cars) expect(M.resets + M.hits, `${id} ${stage}`).toBe(0); }
    expect(n).toBe(80); expect(stuck.length, stuck.join(', ')).toBeLessThanOrEqual(16);
  }, 120_000);
  it('go round a car that has stopped on the line', () => {
    const w = field('royal_gp', 7, [...grid(3), { stage: 3, s0: 400, o: 0 }]); w.list[3].hold = true; let t = 0; while (t < 60 && !w.list.slice(0, 3).every(B => B.s > 440)) { w.step(); t += H; } expect(t).toBeLessThan(40);
  }, 30_000);
  it('go round it wherever on the road it stands and whichever way it points, three abreast or not', () => {
    // (a hit is what the game's own collideCar says: how near the middles come tells nothing of a car that stands across the road)
    const into: string[] = [], n = ['harbour_gp', 'eifel_gp', 'lonestar_gp', 'airfield_gp'].flatMap(id => Array.from({ length: 12 }, (_, p) => {
      const L = routeFor(id).len, s = 260 + (L - 400) * p / 12, turn = [0, 20, 45, 90][p % 4], V = makeVehicle(STOCK), at = { x: 0, z: 0 }, w = field(id, p + 1, [{ stage: 1, s0: s - 250, o: -3 }, { stage: 1, s0: s - 250, o: 3 }, { stage: 1, s0: s - 258, o: -3 }]), c = w.pack.c, hit = w.list.map(() => 0); spot(c, s, [0, -2, 2][p % 3], at); startVehicle(V, at.x, at.z, Math.atan2(sample(c, c.tx, s), sample(c, c.tz, s)) + turn * Math.PI / 180);
      for (let t = 0; t < 60 && !w.list.every(A => A.s > s + 40); t += H) { w.step({ V, s }); w.list.forEach((A, i) => { if (Math.hypot(A.x - at.x, A.z - at.z) < 6) hit[i] = Math.max(hit[i], collideCar({ ...V, hyd: { ...V.hyd } }, { ...A })); }); }
      hit.forEach(v => { if (v > 3) into.push(`${id} ${Math.round(s)} m, turned ${turn}, at ${v.toFixed(0)} m/s`); }); expect(w.list.every(A => A.s > s + 40), `${id} ${Math.round(s)}`).toBe(true); return hit; })).length;
    expect(n).toBe(48); expect(into).toEqual([]);
  }, 60_000);
  // the player's car in their way in the game's own world (lab/meet.ts; the lab's `rivals` goes through more of each)
  it.each<[string, Meet]>([
    ['stands across a straight', { event: 'royal_gp', at: 312, turn: 90 }], ['stands on one, half turned', { event: 'lagoons_gp', at: 504, turn: 30, lane: 1.5 }],
    ['stands in a bend', { event: 'mountain_gp', at: 810 }], ['stands in a hairpin', { event: 'eifel_gp', at: 1380, lane: 3 }], ['stands across one', { event: 'harbour_gp', at: 2004, turn: 90, lane: 2 }],
    ['comes towards them', { event: 'lagoons_gp', at: 1500, turn: 180, v: 20 }], ['comes towards them where the road winds', { event: 'harbour_gp', at: 1200, turn: 180, v: 20 }],
    ['comes through a hairpin that they are about to go into', { event: 'harbour_gp', at: 1246, turn: 180, v: 10, lane: 1.8, seed: 2 }], ['comes through a tight bend with no room for two', { event: 'eifel_gp', at: 1480, turn: 180, v: 10, lane: 1.8, seed: 2 }],
    ['comes fast while they brake in a bend, and have to steer first', { event: 'harbour_gp', at: 3015, turn: 180, v: 28, lane: -.9 }], ['comes while two are side by side, and one has to drop behind', { event: 'eifel_gp', at: 1543, turn: 180, v: 28, lane: -.9, seed: 8 }],
    ['comes while they brake and change lanes at once, their tails out', { event: 'airfield_gp', at: 2265, turn: 180, v: 20, lane: 1.8, seed: 3 }], ['comes out of a bend before which they wait, each at its side', { event: 'eifel_gp', at: 1014, turn: 180, v: 20, lane: 1.8, seed: 3 }],
    ['swings out of it in a pickup', { event: 'eifel_gp', at: 1012, turn: 180, v: 20, lane: -1.8, seed: 2, car: PICKUP }],
    ['comes in a pickup, longer and wider than their own cars', { event: 'mountain_gp', at: 2670, turn: 180, v: 20, seed: 7, car: PICKUP }],
    ['comes round a fast bend, where they need their tyres to keep to their lane and not to brake', { event: 'royal_gp', at: 4710, turn: 180, v: 31, lane: 1.2, stage: 5 }], ['comes round another as they are about to brake for the next', { event: 'harbour_gp', at: 1760, turn: 180, v: 24, lane: .5, stage: 5 }],
    ['stands where the road crosses itself, on the piece that they are not on', { event: 'figure8_gp', at: 858, there: 3243, turn: 20 }], ['stands there on the other one', { event: 'figure8_gp', at: 3243, there: 858 }],
    ['stands behind the start of a sprint, where they come to its end', { event: 'lagoons_sprint', at: -28, there: 4285, turn: 90 }], ['stands past the start, where they run on past the end', { event: 'ardennes_sprint', at: 60, there: 7029, lane: -2, turn: 160 }],
    ['has gone round a gate and stopped 260 m on', { event: 'harbour_gp', at: 1200, missed: 260 }], ['has gone round a gate and drives on', { event: 'mountain_gp', at: 1289, missed: 260, v: 12 }],
  ])('keep clear of a player who %s, and get by', (_, m) => { const r = meet(m); expect(r.hit).toBeLessThan(1); expect(r.by).toBe(3); expect(r.resets).toBe(0); });
  it.each([['stands there', 0], ['drives back along it', 3]] as const)('lose next to no time over a car that has run off the road in a bend and %s, and gain none by it', (_, u) => {
    // (nobody gets further off it than 3 m: the walls stand 4 m from its edge)
    const late = ([['airfield_gp', 1674], ['mountain_gp', 2790], ['eifel_gp', 864], ['royal_gp', 5142]] as const).flatMap(([id, at]) => [1, 5].flatMap(stage => [1.5, 3].map(off => delay(id, at, off, stage, u))));
    expect(late.reduce((a, b) => a + b, 0) / late.length).toBeLessThan(.2); expect(Math.max(...late)).toBeLessThan(.8); expect(Math.min(...late)).toBeGreaterThan(-.02);
  }, 30_000);
  it('see a car that has not left the grid from their own places behind it, on a sprint too, where those lie before the road begins', () => {
    for (const event of ['mountain_sprint', 'harbour_gp']) for (const place of [0, 1]) { const r = setOff(event, place, Infinity, 10, true); expect(r.hit, event).toBeLessThan(1); expect(r.moved, event).toBeLessThan(.5); expect(r.by, event).toBe(3); }
  });
  it('go round the player as well when they are a lap down', () => {
    for (const down of [0, 1]) { const w = field('royal_gp', 17, grid(3)), V = makeVehicle(STOCK), at = { x: 0, z: 0 }, near = w.list.map(() => 9); spot(w.pack.c, 400, 0, at); startVehicle(V, at.x, at.z, 0);
      for (let t = 0; t < 90 && !w.list.every(A => A.s > 460); t += H) { w.step({ V, s: 400 - down * w.route.len }); w.list.forEach((A, i) => { near[i] = Math.min(near[i], Math.hypot(A.x - at.x, A.z - at.z)); }); }
      expect(Math.min(...near), down ? 'a lap down' : 'on the same lap').toBeGreaterThan(2); expect(w.list.every(A => A.s > 460)).toBe(true); }
  }, 30_000);
  it('to the walls each is as big as it is drawn, whatever the player drives', () => {
    for (const [make, model] of [['Smart', 'Fortwo'], ['Ram', '1500 Pickup']]) { const A = makeAI({ kind: 'racer', ...bodyOf('coupe') }), M = seat(A, { ...STOCK, hull: hullFor({ make, model }) }, 3); expect(M.V.P.hull, model).toEqual(A.hull); expect(M.V.P.hull, model).not.toEqual(hullFor({ make, model })); }
  });
  it('one that somebody leans on drives on: a touch takes speed by how hard it is, not by how long it lasts', () => {
    // from standing or at walking pace; the other car at its rear corner, its tail or its flank, foot down, and steering into it for six seconds
    for (const [id, s] of [['harbour_gp', 300], ['airfield_gp', 1684]] as const) for (const u of [0, 4]) {
      const go = (at?: readonly [right: number, ahead: number, turn: number]) => {
        const w = field(id, 5, grid(3).slice(0, 1)), M = w.cars[0], A = M.A, c = w.pack.c, p = { x: 0, z: 0 }; spot(c, s, 0, p); const h = Math.atan2(sample(c, c.tx, s), sample(c, c.tz, s)), sh = Math.sin(h), ch = Math.cos(h), V = makeVehicle(STOCK);
        startVehicle(M.V, p.x, p.z, h); M.V.u = u; M.V.vx = u * sh; M.V.vz = u * ch; A.x = p.x; A.z = p.z; A.h = h; A.v = M.v = u; A.s = s; M.wait = 0;
        if (at) { const [r, f, turn] = at; startVehicle(V, p.x + ch * r + sh * f, p.z - sh * r + ch * f, h + turn); V.u = u; V.vx = u * Math.sin(h + turn); V.vz = u * Math.cos(h + turn); }
        for (let t = 0; t < 6; t += H) { if (at) { const e = Math.atan2(A.x - V.x, A.z - V.z) - V.h; stepVehicle(V, { ...NO_INPUT, fwd: 1, steer: -Math.max(-1, Math.min(1, Math.atan2(Math.sin(e), Math.cos(e)) * 2)) }, H, false); collideCar(V, A); } w.step(); }
        return A.s - s;
      }, alone = go(); for (const at of [[-1.7, .5, .3], [-1.9, -.3, .5], [-.6, -3.2, 0], [1.7, .5, -.3], [1.9, -.3, -.5]] as const) expect(go(at) / alone, `${id} at ${u} m/s, ${at}`).toBeGreaterThan(.5);
    }
  }, 30_000);
  it('do not go into a hairpin side by side: the one further back drops behind', () => {
    for (const [id, at] of [['airfield_gp', 1674], ['harbour_gp', 1149]] as const) for (const stage of [1, 5]) {
      const w = field(id, 7 * stage, [-2, 2].map(o => ({ stage, s0: at - 120, o }))); let hit = 0, t = 0; while (t < 40 && !w.list.every(A => A.s > at + 40)) { hit = Math.max(hit, w.step()); t += H; }
      expect(hit, `${id}, stage ${stage}`).toBeLessThan(.5); expect(t).toBeLessThan(20);
    }
  });
  it('that touch each other lose no more than the speed they had over the other: a brush of flanks stops nobody, and who ran into whom is no matter of laps', () => {
    const car = (x: number, z: number, h: number, v: number, s: number) => makeAI({ kind: 'racer', x, z, h, v, s }), after = (a: AI, b: AI) => { for (let i = 0; i < 60; i++) { for (const c of [a, b]) { c.x += Math.sin(c.h) * c.v * H; c.z += Math.cos(c.h) * c.v * H; } bump([a, b]); } return [a.v, b.v]; };
    for (const laps of [0, 3000]) {
      for (const [va, vb] of [[40, 39], [21, 18]]) for (const ahead of [-2.4, -1.2, -.2, .2, 1.2, 2.4]) { const [a, b] = after(car(0, 0, .04, va, laps), car(1.97, ahead, 0, vb, ahead)), of = `${va} and ${vb} m/s, ${ahead} m ahead, ${laps} m further on`; expect(a, of).toBeGreaterThan(vb - .1); expect(b, of).toBe(vb); }
      const [a, b] = after(car(0, 0, 0, 40, laps), car(.3, 4.6, 0, 30, 4.6)); expect(a).toBeCloseTo(30, 1); expect(b).toBe(30); // into the back of a slower one
      for (const h of [Math.PI / 2, Math.PI]) { const [c, d] = after(car(0, 0, 0, 30, laps), car(.2, 4.6, h, 0, 4.6)); expect(c, `${h}`).toBeLessThan(1); expect(d).toBe(0); } // and of one that stands across the road or the other way
    }
    for (const turn of [.2, .4]) { const v = after(car(0, 0, turn, 12, 0), car(2.4, 0, -turn, 12, 0)); expect(Math.max(...v), `${turn}`).toBe(12); expect(Math.min(...v), `${turn}`).toBeGreaterThan(6); } // of two that close on each other one goes first
  });
  it('past a sprint\'s finish they run on along the circuit and stop well clear of the line', () => {
    const w = field('lagoons_sprint', 3, grid(5).map((g, i) => ({ ...g, s0: 3900 - i * 8 }))), end = w.route.len; let t = 0; const home = w.list.map(() => 0);
    while (t < 60) { w.step(); t += H; w.list.forEach((A, i) => { if (!A.done && A.s >= end - 1) { A.done = true; home[i] = t; } if (home[i] && Math.abs(t - home[i] - 2) < H / 2) expect(A.s).toBeGreaterThan(end + 30); }); }
    for (const M of w.cars) { expect(M.A.done).toBe(true); expect(M.A.s).toBeGreaterThan(end + 120); expect(M.V.u).toBeLessThan(3); expect(M.hits + M.resets).toBe(0); }
  }, 30_000);
  it('close racing holds the one in front back and leaves the one behind inside its tyres', () => {
    const lead = (on: boolean) => { const w = field('royal_gp', 4, grid(5), { catchUp: on }), V = makeVehicle(STOCK); let t = 0, s = -200; while (w.list[0].s < 3000) { s += 30 * H; V.x = 1e5; V.z = 1e5; V.u = 30; w.step({ V, s: Math.max(0, s) }); t += H; } return t; }; expect(lead(true)).toBeGreaterThan(lead(false) + 1);
  }, 30_000);
});
