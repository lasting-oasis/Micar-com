import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { cars } from '../lab/suites/traffic';
import { seedWorld } from '../random';
import { axlesOf } from '../surface';
import { carParams } from '../physics';
import { FLEET_SPECS, STOCK_CFG, TUNE_DEF } from '../data';
import { makeAI } from './ai';
import { HUB, RENTAL, SPAWN, TRACKS, type Pt, type TrackData } from './district';
import { readTrackSync, setTrackDir } from './districtNode';
import { planRoute } from './nav';
import { outrunRoute } from './outrun';
import { roadRoute, routePoint } from './routes';
import { Traffic } from './traffic';
import { CONES, LAP, WARM, wayOn } from './warmup';
import { zoneBounds, zoneGround, zoneRoads, zoneWalls, type Zone } from './zone';

let t: TrackData, monaco: Zone, ox: number, oz: number;
beforeAll(() => { setTrackDir(path.resolve(process.cwd(), 'public/strip/tracks')); t = readTrackSync(TRACKS[5].id); [ox, oz] = t.offset; monaco = { kind: 'track', track: t }; });

describe('zones', () => {
  it('zoneWalls of a track equals its walls plus the offset', () => {
    const w = zoneWalls(monaco);
    expect(w.length).toBe(t.walls.length);
    t.walls.forEach((wall, i) => wall.forEach((p, k) => { expect(w[i][k][0]).toBe(p[0] + ox); expect(w[i][k][1]).toBe(p[1] + oz); }));
  });
  it('zoneRoads of the hub are the hub roads and of a track the offset centreline', () => {
    expect(zoneRoads({ kind: 'hub' })).toBe(HUB.roads);
    const r = zoneRoads(monaco);
    expect(r).toHaveLength(1); expect(r[0].loop).toBe(true); expect(r[0].width).toBe(t.centre.width);
    expect(r[0].pts[0]).toEqual([t.centre.pts[0][0] + ox, t.centre.pts[0][1] + oz]);
  });
  it('a track\'s roads, walls and ground are computed once per track', () => {
    expect(zoneRoads({ kind: 'track', track: t })).toBe(zoneRoads(monaco));
    expect(zoneWalls({ kind: 'track', track: t })).toBe(zoneWalls(monaco));
    expect(zoneGround({ kind: 'track', track: t })).toBe(zoneGround(monaco));
  });
  it('a circuit has its own ground, in world metres', () => {
    const [x, z] = t.centre.pts[0], G = zoneGround(monaco)!; expect(G.at(x + ox, z + oz)).toBe('asphalt'); expect(G.at(x + ox + 500, z + oz)).toBe('grass');
  });
  it('a circuit is driven one way; the hub\'s roads both', () => { expect(zoneRoads(monaco)[0].oneWay).toBe(true); expect(zoneRoads({ kind: 'hub' }).some(r => r.oneWay)).toBe(false); });
  it('zoneBounds of a track adds the offset', () => {
    const b = zoneBounds(monaco);
    expect(b.minX).toBeCloseTo(t.bounds.minX + ox); expect(b.maxZ).toBeCloseTo(t.bounds.maxZ + oz);
    expect(zoneBounds({ kind: 'hub' })).toBe(HUB.bounds);
  });
});

describe('the ground of the hub', () => {
  const G = () => zoneGround({ kind: 'hub' })!;
  /** The triangles of the tarmac in the hub's model, seen from above: x, z of each corner, all turning the same way. */
  const tarmac = (): Pt[][] => {
    const b = readFileSync(path.resolve(process.cwd(), 'public/strip/hub.glb')), n = b.readUInt32LE(12), j = JSON.parse(b.toString('utf8', 20, 20 + n)), bin = b.subarray(28 + n), p = j.meshes.flatMap((m: { primitives: { material: number }[] }) => m.primitives).find((q: { material: number }) => j.materials[q.material].name === 'tarmac');
    const at = (i: number) => { const a = j.accessors[i], v = j.bufferViews[a.bufferView]; return { a, o: (v.byteOffset ?? 0) + (a.byteOffset ?? 0), step: v.byteStride }; }, P = at(p.attributes.POSITION), I = at(p.indices), wide = I.a.componentType === 5125;
    const pt = (k: number): Pt => { const i = wide ? bin.readUInt32LE(I.o + k * 4) : bin.readUInt16LE(I.o + k * 2), o = P.o + i * (P.step ?? 12); return [bin.readFloatLE(o), bin.readFloatLE(o + 8)]; }, area = ([a, q, c]: Pt[]) => (q[0] - a[0]) * (c[1] - a[1]) - (q[1] - a[1]) * (c[0] - a[0]);
    return Array.from({ length: I.a.count / 3 }, (_, k): Pt[] => [pt(k * 3), pt(k * 3 + 1), pt(k * 3 + 2)]).filter(q => Math.abs(area(q)) > .01).map(q => area(q) > 0 ? q : [q[0], q[2], q[1]]);
  };
  it('is what is drawn there: asphalt where the model has tarmac, and grass beside it', () => {
    const T = tarmac(), wrong: string[] = []; let on = 0, off = 0; expect(T.length).toBeGreaterThan(400);
    const inside = (x: number, z: number, by: number) => T.some(q => q.every((a, i) => { const c = q[(i + 1) % 3]; return ((c[0] - a[0]) * (z - a[1]) - (c[1] - a[1]) * (x - a[0])) / Math.hypot(c[0] - a[0], c[1] - a[1]) > by; }));
    for (let x = -320.3; x < 321; x += 2.7) for (let z = -180.2; z < 181; z += 2.7) { // to a hand's breadth at the edge
      const drawn = inside(x, z, -.1); if (drawn && !inside(x, z, .1) || !drawn && Math.hypot(Math.abs(x) - 264, Math.abs(z) - 157) < 9) continue; if (drawn) on++; else off++; // (at each corner the drawn road's edge has a nick, 2.6 m deep: no wheel is told of it)
      if (G().at(x, z) !== (drawn ? 'asphalt' : 'grass')) wrong.push(`${x.toFixed(1)}, ${z.toFixed(1)}: ${G().at(x, z)}`);
    }
    expect(wrong).toEqual([]); expect(on).toBeGreaterThan(10000); expect(off).toBeGreaterThan(10000);
  });
  it('has asphalt under everything the game sends over it: the warm-up, the first lap, the guide\'s ways, the traffic and the road of an outrun', () => {
    const off = new Set<string>(), H = carParams(FLEET_SPECS.ronin, STOCK_CFG.perf, TUNE_DEF), ax = axlesOf(H), g = G();
    /** a line driven by the car's middle: half a car's width from the grass, all along */
    const way = (what: string, p: readonly Pt[], room = 1) => { for (let i = 1; i < p.length; i++) { const n = Math.ceil(Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])) || 1; for (let k = 0; k <= n; k++) { const x = p[i - 1][0] + (p[i][0] - p[i - 1][0]) * k / n, z = p[i - 1][1] + (p[i][1] - p[i - 1][1]) * k / n; if (g.edge(x, z) < room) off.add(`${what}: ${x.toFixed(0)}, ${z.toFixed(0)}`); } } };
    const box: Pt = [WARM.BOX.x, WARM.BOX.z], home: Pt = [WARM.START.x, WARM.START.z]; way('the warm-up', [home, box, ...wayOn({ gate: 0 }, { x: box[0], z: box[1] })]); for (const c of CONES) way('a cone', [c, c]);
    const places: Pt[] = [[SPAWN.x, SPAWN.z], [RENTAL.bay.x, RENTAL.bay.z], [HUB.exit.x, HUB.exit.z], home, ...LAP, ...Object.values(HUB.portals)]; for (const a of places) for (const b of places) if (a !== b) way('the guide', planRoute(a, b));
    const loop = roadRoute(HUB.roads.find(r => r.id === HUB.wander)!); for (let s = 0; s < loop.len; s += 50) for (const d of [1, -1]) { const p = routePoint(loop, s); way('an outrun', outrunRoute(makeAI({ x: p.x, z: p.z, h: Math.atan2(p.tx * d, p.tz * d) })).pts, 2); }
    seedWorld(7); const ais = cars(), T = new Traffic(ais); T.scatter(); let on = 0;
    for (let i = 0; i < 120 * 120; i++) { T.step(1 / 120, null); if (i % 12 === 0) for (const A of ais) if (!A.parked) for (const f of [ax.f, -ax.r]) for (const w of [-.85, .85]) { const s = Math.sin(A.h), c = Math.cos(A.h), x = A.x + s * f + c * w, z = A.z + c * f - s * w; on++; if (g.at(x, z) !== 'asphalt') off.add(`the traffic: ${x.toFixed(0)}, ${z.toFixed(0)}`); } }
    seedWorld(null); expect([...off]).toEqual([]); expect(on).toBeGreaterThan(50000);
  }, 60000);
});
