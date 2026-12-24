import { beforeAll, describe, expect, it } from 'vitest';
import { envelope, field, grid, H, Meter, STOCK, until } from '../lab/field';
import { makeVehicle, NO_INPUT, startVehicle, stepVehicle } from '../physics';
import { seedWorld } from '../random';
import { collideCar } from './ai';
import { sample, spot } from './course';
import { routeFor, TRACKS } from './district';
import { readTrackSync, setTrackDir } from './districtNode';

beforeAll(() => { setTrackDir('public/strip/tracks'); for (const t of TRACKS) readTrackSync(t.id); return () => seedWorld(null); });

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
  it('go round it wherever on the road it stands, three abreast or not', () => {
    const into: string[] = [], n = ['harbour_gp', 'eifel_gp', 'lonestar_gp', 'airfield_gp'].flatMap(id => Array.from({ length: 12 }, (_, p) => {
      const L = routeFor(id).len, s = 260 + (L - 400) * p / 12, V = makeVehicle(STOCK), at = { x: 0, z: 0 }, w = field(id, p + 1, [{ stage: 1, s0: s - 250, o: -3 }, { stage: 1, s0: s - 250, o: 3 }, { stage: 1, s0: s - 258, o: -3 }]), near = w.list.map(() => 9), v = w.list.map(() => 0); spot(w.pack.c, s, [0, -2, 2][p % 3], at); startVehicle(V, at.x, at.z, 0);
      for (let t = 0; t < 60 && !w.list.every(A => A.s > s + 40); t += H) { w.step({ V, s }); w.list.forEach((A, i) => { const d = Math.hypot(A.x - at.x, A.z - at.z); if (d < near[i]) { near[i] = d; v[i] = A.v; } }); }
      near.forEach((d, i) => { if (d < 1.9 && v[i] > 4) into.push(`${id} ${Math.round(s)} m at ${v[i].toFixed(0)} m/s`); }); expect(w.list.every(A => A.s > s + 40), `${id} ${Math.round(s)}`).toBe(true); return near; })).length;
    expect(n).toBe(48); expect(into.length, into.join(', ')).toBeLessThanOrEqual(1);
  }, 60_000);
  it('go round the player as well when they are a lap down', () => {
    for (const down of [0, 1]) { const w = field('royal_gp', 17, grid(3)), V = makeVehicle(STOCK), at = { x: 0, z: 0 }, near = w.list.map(() => 9); spot(w.pack.c, 400, 0, at); startVehicle(V, at.x, at.z, 0);
      for (let t = 0; t < 90 && !w.list.every(A => A.s > 460); t += H) { w.step({ V, s: 400 - down * w.route.len }); w.list.forEach((A, i) => { near[i] = Math.min(near[i], Math.hypot(A.x - at.x, A.z - at.z)); }); }
      expect(Math.min(...near), down ? 'a lap down' : 'on the same lap').toBeGreaterThan(2); expect(w.list.every(A => A.s > 460)).toBe(true); }
  }, 30_000);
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
  it('past a sprint\'s finish they run on along the circuit and stop well clear of the line', () => {
    const w = field('lagoons_sprint', 3, grid(5).map((g, i) => ({ ...g, s0: 3900 - i * 8 }))), end = w.route.len; let t = 0; const home = w.list.map(() => 0);
    while (t < 60) { w.step(); t += H; w.list.forEach((A, i) => { if (!A.done && A.s >= end - 1) { A.done = true; home[i] = t; } if (home[i] && Math.abs(t - home[i] - 2) < H / 2) expect(A.s).toBeGreaterThan(end + 30); }); }
    for (const M of w.cars) { expect(M.A.done).toBe(true); expect(M.A.s).toBeGreaterThan(end + 120); expect(M.V.u).toBeLessThan(3); expect(M.hits + M.resets).toBe(0); }
  }, 30_000);
  it('close racing holds the one in front back and leaves the one behind inside its tyres', () => {
    const lead = (on: boolean) => { const w = field('royal_gp', 4, grid(5), { catchUp: on }), V = makeVehicle(STOCK); let t = 0, s = -200; while (w.list[0].s < 3000) { s += 30 * H; V.x = 1e5; V.z = 1e5; V.u = 30; w.step({ V, s: Math.max(0, s) }); t += H; } return t; }; expect(lead(true)).toBeGreaterThan(lead(false) + 1);
  }, 30_000);
});
