import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import hubJson from './hub.json';
import { HUB, RENTAL, SPAWN, TRACKS, type Pt } from './district';
import { across, APRON, apronPose, CLEAR_M, GATE, NEAR_M, OFF_M, planRoute, segDist, segGap, SOLIDS, startNav, stepNav, type Nav } from './nav';
import { WARM } from './warmup';
import { ARCHETYPES, STOCK_CFG, TUNE_DEF } from '../data';
import { STEP } from '../driver';
import { carParams, makeVehicle, NO_INPUT, resetVehicle, stepVehicle } from '../physics';

const ids = TRACKS.map(t => t.id), far = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const plen = (p: Pt[]) => { let s = 0; for (let i = 1; i < p.length; i++) s += far(p[i], p[i - 1]); return s; };
/** the review's 110: the city spawn and the rental bay to each of the ten portals, and every portal to every other */
const spawn: Pt = [SPAWN.x, SPAWN.z], bay: Pt = [RENTAL.bay.x, RENTAL.bay.z];
const CASES = [...[['spawn', spawn], ['rental', bay]].flatMap(([n, a]) => ids.map(t => ({ name: `${n} to ${t}`, a: a as Pt, b: HUB.portals[t] }))),
  ...ids.flatMap(f => ids.filter(t => t !== f).map(t => ({ name: `${f} to ${t}`, a: HUB.portals[f], b: HUB.portals[t] })))];
const WALLS = (hubJson as unknown as { walls: Pt[][] }).walls.flatMap(w => w.slice(1).map((q, i) => [w[i], q] as const));
/** the way's least distance from a wall, and from anything that stands on the apron */
const gaps = (p: Pt[], from = 1) => { let wall = Infinity, solid = Infinity; for (let k = from; k < p.length; k++) { for (const [a, b] of WALLS) wall = Math.min(wall, segGap(p[k - 1], p[k], a[0], a[1], b[0], b[1])); for (const S of SOLIDS) solid = Math.min(solid, segGap(p[k - 1], p[k], S[0], S[1], S[2], S[3]) - S[4]); } return { wall, solid }; };

/** The footprint of every separate piece of the hub's model that stands on the ground and is taller than a kerb. */
function standing(): { name: string; x0: number; x1: number; z0: number; z1: number }[] {
  const b = readFileSync(resolve(process.cwd(), 'public/strip/hub.glb')), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n).toString('utf8')), bin = b.subarray(28 + n), out: ReturnType<typeof standing> = [];
  const read = (i: number): number[][] => { const a = j.accessors[i], v = j.bufferViews[a.bufferView], C = a.type === 'VEC3' ? 3 : 1, size = a.componentType === 5126 || a.componentType === 5125 ? 4 : 2, step = v.byteStride ?? size * C, at = (v.byteOffset ?? 0) + (a.byteOffset ?? 0); return Array.from({ length: a.count }, (_, k) => Array.from({ length: C }, (_, c) => { const o = at + k * step + c * size; return a.componentType === 5126 ? bin.readFloatLE(o) : size === 4 ? bin.readUInt32LE(o) : bin.readUInt16LE(o); })); };
  for (const m of j.meshes) for (const p of m.primitives) {
    const name = j.materials[p.material].name as string; if (!['steel', 'concrete', 'glass'].includes(name)) continue;
    const pos = read(p.attributes.POSITION), idx = read(p.indices).map(r => r[0]), id = new Map<string, number>(), up: number[] = [], of = pos.map(v => { const k = v.map(x => x.toFixed(3)).join(); if (!id.has(k)) { id.set(k, up.length); up.push(up.length); } return id.get(k)!; });
    const top = (i: number): number => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }; for (let i = 0; i < idx.length; i += 3) { up[top(of[idx[i + 1]])] = top(of[idx[i]]); up[top(of[idx[i + 2]])] = top(of[idx[i]]); }
    const box = new Map<number, number[]>(); pos.forEach((v, i) => { const r = top(of[i]), q = box.get(r) ?? [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity]; for (let c = 0; c < 3; c++) { q[c * 2] = Math.min(q[c * 2], v[c]); q[c * 2 + 1] = Math.max(q[c * 2 + 1], v[c]); } box.set(r, q); });
    for (const q of box.values()) if (q[2] < 1 && q[3] > .3) out.push({ name, x0: q[0], x1: q[1], z0: q[4], z1: q[5] });
  }
  return out;
}

describe('the way to a portal', () => {
  it('there are 110 cases', () => expect(CASES.length).toBe(110));
  it('each starts and ends exactly where it should, and is a way: not nothing, not a tour of the loop', () => {
    const bad = CASES.map(c => ({ ...c, p: planRoute(c.a, c.b) })).filter(({ a, b, p }) => far(p[0], a) > .01 || far(p[p.length - 1], b) > .01 || plen(p) < 50 || plen(p) > far(a, b) * 1.25);
    expect(bad.map(c => c.name)).toEqual([]);
  });
  it('a car fits all along each: clear of the fence and of whatever stands on the apron, and out of the rings of the portals it passes', () => {
    const bad = CASES.map(c => ({ ...c, p: planRoute(c.a, c.b) })).filter(({ a, b, p }) => {
      const g = gaps(p), passes = ids.map(t => HUB.portals[t]).filter(q => far(q, a) > 1 && far(q, b) > 1), ring = Math.min(...passes.map(q => Math.min(...p.slice(1).map((e, k) => segDist(q[0], q[1], p[k][0], p[k][1], e[0], e[1])))));
      return g.wall < CLEAR_M || g.solid < CLEAR_M || ring < NEAR_M;
    });
    expect(bad.map(c => c.name)).toEqual([]);
  });
  it('knows of every solid the hub\'s model has', () => {
    const parts = standing(); expect(parts.length).toBe(38); // 26 posts, 6 garages and their doors
    const bare = parts.filter(q => [[q.x0, q.z0], [q.x0, q.z1], [q.x1, q.z0], [q.x1, q.z1]].some(([x, z]) => !SOLIDS.some(S => segDist(x, z, S[0], S[1], S[2], S[3]) <= S[4] + .05)));
    expect(bare).toEqual([]);
  });
  it('from anywhere, in or out of the fence: it never crosses it but at the gate, and starts and ends where it should', () => {
    let R = 12345; const rnd = () => { R = (R * 1103515245 + 12345) & 0x7fffffff; return R / 0x7fffffff; }, bad: unknown[] = []; let n = 0;
    while (n < 600) {
      const a: Pt = [-330 + rnd() * 660, -190 + rnd() * 380], b = HUB.portals[ids[Math.floor(rnd() * 10)]];
      if (WALLS.some(([p, q]) => segDist(a[0], a[1], p[0], p[1], q[0], q[1]) < 1) || SOLIDS.some(S => segDist(a[0], a[1], S[0], S[1], S[2], S[3]) < S[4] + 1)) continue; // no car can stand there
      const p = planRoute(a, b), g = gaps(p, 1), on = gaps(p, 2); n++; if (g.wall < .9 || on.solid < 1 || far(p[0], a) > .01 || far(p[p.length - 1], b) > .01) bad.push([a, b, g, on]);
    }
    expect(bad).toEqual([]);
  });
  it('in or out, it keeps to its own side of the gate and goes over to the other well inside: not across the cars that come the other way', () => {
    const road: Pt[] = [[-150, 160], [150, 160]], ring: Pt = [WARM.START.x, WARM.START.z], spots: Pt[] = [ring, [95, 12], spawn, bay, ...Object.values(HUB.portals)], bad: unknown[] = [];
    for (let x = -150; x <= 150; x += 25) for (let z = -100; z <= 100; z += 25) if (SOLIDS.every(S => segDist(x, z, S[0], S[1], S[2], S[3]) > S[4] + CLEAR_M)) spots.push([x, z]);
    /** how far inside the gate it goes over, and the sharpest corner from the road to there */
    const over = (p: Pt[], side: 1 | -1) => { for (let i = 1; i < p.length; i++) { const [ax, az] = p[i - 1], [bx, bz] = p[i]; if (Math.max(az, bz) > GATE.z + .1 || ax * side <= 0 || bx * side > 0) continue; return GATE.z - (az + (bz - az) * ax / (ax - bx)); } return Infinity; };
    const turn = (p: Pt[]) => { let most = 0; for (let i = 1; i + 1 < p.length; i++) if (Math.abs(p[i][0]) < 8 && Math.abs(p[i][1] - GATE.z) < 12) { const t = Math.atan2(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]) - Math.atan2(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); most = Math.max(most, Math.abs(Math.atan2(Math.sin(t), Math.cos(t))) * 180 / Math.PI); } return most; };
    for (const q of spots) for (const r of road) { const into = planRoute(r, q), out = [...planRoute(q, r)].reverse(); for (const [n, p, side] of [['in', into, 1], ['out', out, -1]] as const) if (over(p, side) < 10 || turn(p) > 85) bad.push([n, q, +over(p, side).toFixed(1), Math.round(turn(p))]); }
    expect(bad).toEqual([]);
    expect(planRoute([GATE.out[0], GATE.z - 4], road[0])[1]).toEqual(GATE.out); // from right before the gate: out, not back in first
  });
  it('out from right inside the north fence, where the lamps stand in a row: clear of them and of the fence, without a tour of the apron, and from beyond the lane of those who come in it goes over well inside', () => {
    const bad: unknown[] = []; let n = 0;
    for (let x = -146; x <= 157; x += 3) for (let z = 120; z <= 129; z++) { // (further west no car gets out between the garages, the lamp and the fence)
      const a: Pt = [x, z], own = gaps([a, a]); if (own.wall < 1 || own.solid < 1) continue; n++; // no car can stand there
      const way = planRoute(a, [x < 0 ? 300 : -300, 0]), p = way.slice(0, way.findIndex(q => far(q, GATE.out) < .01) + 1), g = gaps(p), i = p.findIndex(q => q[0] <= 0), over = x > 2 ? GATE.z - (p[i - 1][1] + (p[i][1] - p[i - 1][1]) * p[i - 1][0] / (p[i - 1][0] - p[i][0])) : 99;
      if (p.length < 2 || g.wall < Math.min(CLEAR_M, own.wall) - .02 || g.solid < Math.min(CLEAR_M, own.solid) - .02 || plen(p) > far(a, GATE.out) + 25 || over < 5) bad.push([a, g, +over.toFixed(1), p]);
    }
    expect(n).toBeGreaterThan(900); expect(bad).toEqual([]);
  });
  it('a straight line on the open apron, a bend round what is in the way', () => {
    expect(across([60, 60], [90, 100]).length).toBe(2);
    const round = across([0, 10], [0, -90]); expect(round.length).toBeGreaterThan(2); // Silverstone's ring is on the straight line
  });
});

/** Drive to the arrow with the game's own car. `stray`: turn away for three seconds after five. */
function drive(a: Pt, b: Pt, h: number, stray = false): { n: Nav; fresh: number; at: number; t: number; off: number } {
  const V = makeVehicle(carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF)); resetVehicle(V, a[0], a[1], h); const n = startNav(a[0], a[1], b); let fresh = 0, off = 0;
  for (let i = 0; i < 120 * 150; i++) {
    const t = i / 120, away = stray && t > 5 && t < 8, turn = Math.atan2(n.aim[0] - V.x, n.aim[1] - V.z) - V.h, e = Math.atan2(Math.sin(turn), Math.cos(turn)), want = Math.abs(e) > .5 ? 7 : 14;
    stepVehicle(V, { ...NO_INPUT, steer: away ? 1 : Math.max(-1, Math.min(1, -e * 2)), fwd: V.u < want ? .7 : 0, back: V.u > want + 2 ? .6 : 0 }, STEP, false);
    if (i % 2) continue;
    const r = stepNav(n, V.x, V.z, V.u, 2 / 120); if (r === 'new') fresh++;
    // the car, the way and the arrow's point agree at every frame
    expect(far(n.path[0], [V.x, V.z])).toBeLessThan(1e-9); expect(n.path[n.path.length - 1]).toEqual(b);
    off = Math.max(off, Math.min(...n.path.slice(1).map((q, k) => segDist(n.aim[0], n.aim[1], n.path[k][0], n.path[k][1], q[0], q[1]))));
    if (r === 'there') return { n, fresh, at: far([V.x, V.z], b), t, off };
  }
  return { n, fresh, at: Infinity, t: Infinity, off };
}
describe('driving it', () => {
  it('steering for the arrow brings a car from the spawn and from the bay to every portal, and the way lasts until Enter works', () => {
    for (const [a, h] of [[spawn, SPAWN.h], [bay, RENTAL.bay.h]] as const) for (const t of ids) {
      const d = drive(a, HUB.portals[t], h); expect(d.at, t).toBeLessThan(NEAR_M); expect(d.at, t).toBeGreaterThan(NEAR_M - 1); expect(d.fresh, t).toBe(0); expect(d.off, t).toBeLessThan(1e-6);
    }
  });
  it('a car that strays gets a new way from where it is, and still arrives', () => {
    const d = drive(spawn, HUB.portals.spa, SPAWN.h, true); expect(d.fresh).toBeGreaterThan(0); expect(d.at).toBeLessThan(NEAR_M);
  });
  it('what is driven is dropped: the way gets shorter, starts at the car, and keeps the points still ahead', () => {
    const n = startNav(0, 30, HUB.portals.bathurst), all = n.path.length, left = n.left, way = n.way; expect(left).toBeCloseTo(plen(n.path), 6);
    let last = left; for (let k = 1; k < 200; k++) { const q = pointAt(way, k / 200 * left); if (stepNav(n, q[0], q[1], 10, 1 / 60) === 'there') break; expect(n.path[0]).toEqual(q); expect(n.left).toBeLessThan(last + 1e-6); expect(n.left).toBeCloseTo(plen(n.path), 6); last = n.left; }
    expect(n.path.length).toBeLessThanOrEqual(all); expect(n.way).toBe(way); expect(last).toBeLessThan(NEAR_M + 2);
  });
  it('off the way for a moment or by a little is not off it; for longer it is, and never twice in a second', () => {
    const at = (x: number, z: number, s: number) => { const n = startNav(0, 30, HUB.portals.cota); let k = 0; for (let t = 0; t < s; t += 1 / 60) if (stepNav(n, x, z, 0, 1 / 60) === 'new') k++; return k; };
    expect(at(OFF_M - 1, 25, 3)).toBe(0); expect(at(60, 25, .5)).toBe(0); expect(at(60, 25, 3)).toBe(1); // the new way starts at the car
  });
});
const pointAt = (p: Pt[], s: number): Pt => { for (let i = 1; i < p.length; i++) { const L = far(p[i], p[i - 1]); if (s <= L) return [p[i - 1][0] + (p[i][0] - p[i - 1][0]) * s / L, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * s / L]; s -= L; } return p[p.length - 1]; };

describe('R on the apron', () => {
  it('stops a car where it stands, just inside the fence when it is against it, and leaves the roads to the roads', () => {
    expect(apronPose(20, 40, 1)).toEqual({ x: 20, z: 40, h: 1 });
    const p = apronPose(APRON.maxX - 1, 0, Math.PI / 2)!; expect(p.x).toBe(APRON.maxX - 4); expect(Math.sin(p.h)).toBeCloseTo(-1, 6);
    expect(apronPose(0, 150, 0)).toBeNull();
    const other: Pt = [20, 42], room = (x: number, z: number) => far([x, z], other) > 5.5, q = apronPose(20, 40, 0, room)!; expect(room(q.x, q.z)).toBe(true); expect(q.z).toBeLessThan(40); expect(far([q.x, q.z], [20, 40])).toBeLessThan(7); // a car just ahead: back from it
    expect(apronPose(20, 40, 0, () => false)).toEqual({ x: 20, z: 40, h: 0 }); // no room anywhere: asking still stops it
  });
});
