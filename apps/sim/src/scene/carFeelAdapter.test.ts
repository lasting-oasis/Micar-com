import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CarFeelAdapter } from './carFeelAdapter';
import { RUBBER } from '../world/carFeel';
import { carParams, makeVehicle, resetVehicle, type Vehicle } from '../world/physics';
import { SURFACES, type Wheels } from '../world/surface';
import { ARCHETYPES, STOCK_CFG, TUNE_DEF } from '../world/data';

/** A car group as carModel builds it, as far as the adapter reads it: tilt, pivots (FL, FR, RL, RR) and wheels. */
const rig = () => {
  const g = new THREE.Group(), tilt = new THREE.Group();
  const pivots = [[-1.5, -2.9], [1.5, -2.9], [-1.5, 2.7], [1.5, 2.7]].map(([x, z]) => { const p = new THREE.Object3D(); p.position.set(x, .68, z); return p; });
  const wheels = pivots.map(p => { const w = new THREE.Object3D(); p.add(w); return w; });
  g.add(tilt); g.userData.car = { tilt, pivots, wheels };
  return { g, pivots };
};

describe('the driven car\'s feel', () => {
  it('a body swap (resetSmoke) moves the tyre smoke to the new rear wheels, keeping the smoke and its material', () => {
    const a = new CarFeelAdapter(), { g, pivots } = rig(), scene = new THREE.Scene(); scene.add(g);
    const V = makeVehicle(carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF));
    a.frame(g, V, 1 / 60, .68, 'town', scene, false);
    const smoke = g.children.find(o => o instanceof THREE.Points) as THREE.Points, mat = smoke.material as THREE.Material;
    let disposed = 0; mat.addEventListener('dispose', () => { disposed++; });
    const emitters = () => ((a as unknown as { smoke: { points: THREE.Vector3[] } }).smoke.points).map(p => [p.x, p.z]);
    expect(emitters()).toEqual([[-1.5, 2.7], [1.5, 2.7]]); // RL, RR (pivots 2 and 3)
    pivots[2].position.set(-1.74, .7, 2.6); pivots[3].position.set(1.74, .7, 2.6); // the model's wheels
    a.resetSmoke();
    expect(emitters()).toEqual([[-1.74, 2.6], [1.74, 2.6]]);
    a.frame(g, V, 1 / 60, .68, 'town', scene, false);
    expect(g.children.filter(o => o instanceof THREE.Points)).toEqual([smoke]); // not rebuilt
    expect(disposed).toBe(0);
    a.release(g); expect(disposed).toBe(1);
  });
  /** the car driven straight along +z for `n` frames at `u` m/s on what `on` says is under it; `each`: done to it before each of them */
  const roll = (on: Wheels, u: number, n: number, set?: (V: Vehicle) => void, fps = 60, each?: (V: Vehicle, i: number) => void) => {
    const a = new CarFeelAdapter(), { g } = rig(), scene = new THREE.Scene(); scene.add(g); const V = makeVehicle(carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF)); V.u = u; V.on = on; set?.(V);
    const side = [-1, 1].map(x => { const o = new THREE.Object3D(); o.position.set(x * 1.8, 0, 0); (g.userData.car as { tilt: THREE.Group }).tilt.add(o); return o; }), high = side.map(() => ({ lo: Infinity, hi: -Infinity })); // the body's two sides: it faces -Z, so its left is -X
    for (let i = 0; i < n; i++) { each?.(V, i); V.z += u / fps; g.position.set(V.x * 2, 0, V.z * 2); g.rotation.y = Math.PI; a.frame(g, V, 1 / fps, .68, 'strip', scene, false); g.updateMatrixWorld(true); side.forEach((o, k) => { const y = o.getWorldPosition(new THREE.Vector3()).y; high[k].lo = Math.min(high[k].lo, y); high[k].hi = Math.max(high[k].hi, y); }); }
    const marks = scene.children.find(o => o instanceof THREE.Mesh) as THREE.Mesh | undefined;
    return { a, scene, marks, swing: high.map(h => h.hi - h.lo), smoke: g.children.find(o => o instanceof THREE.Points) as THREE.Points };
  };
  it('off the road every wheel leaves a track of the earth it runs in, on a kerb and on the road none does', () => {
    for (const s of ['asphalt', 'kerb'] as const) expect(roll([s, s, s, s], 15, 60).a.skidCount('strip')).toBe(0);
    for (const s of ['grass', 'gravel'] as const) { const r = roll([s, s, s, s], 15, 60), col = r.marks!.geometry.getAttribute('color'), n = r.a.skidCount('strip'); expect(n % 4).toBe(0); expect(n).toBeGreaterThan(80); expect(n).toBeLessThanOrEqual(160); expect([col.getX(0), col.getY(0), col.getZ(0)]).toEqual(SURFACES[s].mark!.map(v => expect.closeTo(v, 6))); }
    const two = roll(['asphalt', 'grass', 'asphalt', 'grass'], 15, 60); expect(two.a.skidCount('strip') % 2).toBe(0); const p = two.marks!.geometry.getAttribute('position'), xs = [0, 1].map(q => (p.getX(q * 4) + p.getX(q * 4 + 2)) / 2); expect(xs.every(x => x < 0)).toBe(true); // driving along +z its right wheels are at -x
    expect(roll(['grass', 'grass', 'grass', 'grass'], 1, 60).a.skidCount('strip')).toBe(0);
  });
  it('a slide on the road leaves the two rear tyres\' rubber, as it always did', () => {
    const r = roll(['asphalt', 'asphalt', 'asphalt', 'asphalt'], 15, 30, V => { V.hand = true; }), col = r.marks!.geometry.getAttribute('color'); expect(r.a.skidCount('strip')).toBeGreaterThan(20); expect(col.getX(0)).toBeCloseTo(RUBBER[0], 6); expect(col.getW(0)).toBeGreaterThan(.35);
  });
  /** the lines the marks make, m: how far to the side each is, where it begins and ends along the road, and its longest mark. A mark belongs to the line that ends where it begins. */
  const lines = (marks: THREE.Mesh, n: number) => { const p = marks.geometry.getAttribute('position'), mid = (q: number, a: number, b: number) => ({ x: (p.getX(q * 4 + a) + p.getX(q * 4 + b)) / 4, z: (p.getZ(q * 4 + a) + p.getZ(q * 4 + b)) / 4 }); const out: { x: number; from: number; to: number; most: number }[] = []; for (let q = 0; q < n; q++) { const a = mid(q, 0, 1), b = mid(q, 2, 3), l = out.find(o => Math.abs(o.x - a.x) < 1e-3 && Math.abs(o.to - a.z) < 1e-3) ?? (out.push({ x: a.x, from: a.z, to: a.z, most: 0 }), out.at(-1)!); l.most = Math.max(l.most, b.z - a.z); l.to = b.z; } return out; };
  it('what a wheel leaves is one line without a gap, however fast the car goes and however few pictures a second there are', () => {
    for (const fps of [30, 60, 120]) for (const u of [8, 15, 40, 90]) for (const on of ['asphalt', 'grass'] as const) {
      const n = fps, r = roll([on, on, on, on], u, n, V => { V.hand = on === 'asphalt'; }, fps), all = lines(r.marks!, r.a.skidCount('strip')), what = `${on} at ${u} m/s, ${fps} pictures a second`;
      expect(all.length, what).toBe(on === 'asphalt' ? 2 : 4); for (const l of all) { expect(l.to - l.from, what).toBeGreaterThan(u * (n - 2) / fps - .5); expect(l.to - l.from, what).toBeLessThan(u * n / fps + .01); }
    }
  });
  it('a car that is put somewhere else draws no line from where it was, and one that stops sliding none to where it slides again', () => {
    const at = (V: Vehicle, i: number) => { V.hand = i < 20 || i >= 40; if (i === 60) { resetVehicle(V, V.x + 30, V.z - 200, 0); V.u = 15; V.hand = true; } }, r = roll(['asphalt', 'asphalt', 'asphalt', 'asphalt'], 15, 80, undefined, 60, at), all = lines(r.marks!, r.a.skidCount('strip'));
    expect(all.length).toBe(6); for (const l of all) { expect(l.most).toBeLessThan(.8); expect(l.to - l.from).toBeGreaterThan(4); expect(l.to - l.from).toBeLessThan(5.6); } // two wheels, three slides of twenty pictures
  });
  it('rough ground shakes the body, most on the side that stands on it; the road does not', () => {
    expect(roll(['asphalt', 'asphalt', 'asphalt', 'asphalt'], 20, 90).swing).toEqual([0, 0]);
    const all = roll(['kerb', 'kerb', 'kerb', 'kerb'], 20, 90).swing; expect(all[0]).toBeGreaterThan(.03); expect(all[0]).toBeLessThan(.05); expect(all[0]).toBeCloseTo(all[1], 6); // 1 cm up and 1 cm down, two units a metre
    const left = roll(['kerb', 'asphalt', 'kerb', 'asphalt'], 20, 90).swing, right = roll(['asphalt', 'kerb', 'asphalt', 'kerb'], 20, 90).swing; expect(left[0]).toBeGreaterThan(left[1] * 1.5); expect(right[1]).toBeGreaterThan(right[0] * 1.5);
  });
  it('dust flies behind a car on grass, and none behind one on the road', () => {
    const lit = (p: THREE.Points) => { const c = p.geometry.getAttribute('color'); let n = 0; for (let i = 0; i < c.count; i++) if (c.getW(i) > 0) n++; return n; };
    expect(lit(roll(['asphalt', 'asphalt', 'asphalt', 'asphalt'], 20, 60).smoke)).toBe(0); expect(lit(roll(['kerb', 'kerb', 'kerb', 'kerb'], 20, 60).smoke)).toBe(0); expect(lit(roll(['grass', 'grass', 'grass', 'grass'], 20, 60).smoke)).toBeGreaterThan(20);
  });
  it('resetSmoke before any smoke exists does nothing', () => {
    expect(() => new CarFeelAdapter().resetSmoke()).not.toThrow();
  });
});
