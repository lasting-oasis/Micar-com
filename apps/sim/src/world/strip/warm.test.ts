import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { forget, litLike, warm, warmSky, within, type Gpu } from './warm';

/** a graphics card that notes what it is asked to draw, and into which part of the screen */
function card() {
  const box = new THREE.Vector4(0, 0, 800, 600), seen: { meshes: THREE.Mesh[]; lights: number; into: number[]; clear: boolean; background: unknown }[] = []; let on = false;
  const r = { autoClear: true, ratio: 1, getPixelRatio: () => r.ratio, getScissorTest: () => on, setScissorTest: (v: boolean) => { on = v; }, getScissor: (v: THREE.Vector4) => v.copy(box),
    setScissor: (x: number | THREE.Vector4, y?: number, w?: number, h?: number) => { if (typeof x === 'number') box.set(x, y!, w!, h!); else box.copy(x); },
    render: (s: THREE.Scene) => { const meshes: THREE.Mesh[] = []; let lights = 0; s.traverse(o => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); if ((o as THREE.Light).isLight) lights++; }); seen.push({ meshes, lights, into: box.toArray(), clear: r.autoClear, background: s.background }); } };
  return { r: r as unknown as Gpu, seen, ratio: (k: number) => { r.ratio = k; }, state: () => ({ on, box: box.toArray(), clear: r.autoClear }) };
}
const place = () => { const s = new THREE.Scene(); s.fog = new THREE.FogExp2(0, .1); s.add(new THREE.HemisphereLight(), new THREE.DirectionalLight()); const off = new THREE.Group(); off.visible = false; off.add(new THREE.PointLight()); s.add(off); return s; };
const circuit = (n: number) => { const g = new THREE.Group(), mat = new THREE.MeshBasicMaterial(); for (let i = 0; i < n; i++) g.add(new THREE.Mesh(new THREE.BufferGeometry(), mat)); return g; };
const soon = () => Promise.resolve();
/** a clock on which every draw takes this long (ms) */
const clock = (c: ReturnType<typeof card>, ms: number) => () => c.seen.length * ms;

describe('a circuit made ready before it is seen', () => {
  it('draws each mesh once into the corner pixel, a slow one in a frame of its own, and puts the renderer back as it was', async () => {
    const c = card(), root = circuit(3), before = c.state(); let frames = 0;
    expect(await warm(c.r, root, place(), () => false, async () => { frames++; expect(c.state()).toEqual(before); }, clock(c, 5))).toBe(3);
    expect(frames).toBe(3); expect(c.seen.map(s => s.meshes.length)).toEqual([1, 1, 1]);
    expect(c.seen.map(s => s.meshes[0].geometry)).toEqual(root.children.map(m => (m as THREE.Mesh).geometry));
    for (const s of c.seen) { expect(s.into).toEqual([0, 0, 1, 1]); expect(s.clear).toBe(false); expect(s.meshes[0].frustumCulled).toBe(false); }
    expect(root.children).toHaveLength(3); expect((root.children[0] as THREE.Mesh).frustumCulled).toBe(true); // the circuit itself is as it was
  });
  it('quick ones share a frame, up to four milliseconds of it', async () => {
    const c = card(), at: number[] = []; expect(await warm(c.r, circuit(10), place(), () => false, async () => { at.push(c.seen.length); }, clock(c, 1))).toBe(10); expect(at).toEqual([4, 8]);
  });
  it('has the lights and the fog of the place it is for: they are part of every shader', () => {
    const s = place(), l = litLike(s); let n = 0; l.traverse(o => { if ((o as THREE.Light).isLight) n++; });
    expect(n).toBe(2); expect(l.fog).toBe(s.fog); // the light that is hidden is not one of them
  });
  it('does not draw the same mesh a second time, nor go on once it is told to stop', async () => {
    const c = card(), root = circuit(4), s = place(); let left = 2;
    expect(await warm(c.r, root, s, () => left-- <= 0, soon)).toBe(2); expect(await warm(c.r, root, s, () => false, soon)).toBe(2); expect(await warm(c.r, root, s, () => false, soon)).toBe(0);
  });
  it('two rounds at the same time (the gate fetches it, Enter is pressed meanwhile) draw each mesh once between them', async () => {
    const c = card(), root = circuit(12), s = place(), step = () => new Promise<void>(r => { setTimeout(r, 0); });
    const both = Promise.all([warm(c.r, root, s, () => false, step, clock(c, 3)), step().then(() => warm(c.r, root, s, () => false, step, clock(c, 3)))]);
    expect((await both).reduce((a, b) => a + b)).toBe(12); expect(new Set(c.seen.map(x => x.meshes[0].geometry)).size).toBe(12); expect(c.seen).toHaveLength(12);
  });
  it('what one renderer has drawn another has not, nor the same one after its graphics card lost everything', async () => {
    const a = card(), b = card(), root = circuit(3), s = place(), sky = new THREE.Texture(), go = async (c: ReturnType<typeof card>) => { warmSky(c.r, sky); return warm(c.r, root, s, () => false, soon); };
    expect(await go(a)).toBe(3); expect(await go(b)).toBe(3); expect(await go(a)).toBe(0); expect(a.seen).toHaveLength(4);
    forget(a.r); expect(await go(a)).toBe(3); expect(a.seen).toHaveLength(8); expect(await go(b)).toBe(0); // (with the sky)
  });
  it('the corner is a pixel of the picture that is drawn, however small that is: three counts it by the ratio and rounds down', async () => {
    for (const ratio of [2, 1.5, 1, .85, .72, .6, .3]) { const c = card(); c.ratio(ratio); await warm(c.r, circuit(1), place(), () => false, soon); const [x, y, w, h] = c.seen[0].into.map(v => Math.floor(v * ratio)); expect([x, y], String(ratio)).toEqual([0, 0]); expect(w, String(ratio)).toBeGreaterThanOrEqual(1); expect(w).toBeLessThanOrEqual(2); expect(h).toBe(w); }
  });
  it('the four wheels of a car are drawn as the one draw they are, and the copy lets go of what it holds', async () => {
    const c = card(), g = new THREE.Group(), wheels = new THREE.InstancedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial(), 4), gone: unknown[] = [], dispose = vi.spyOn(THREE.InstancedMesh.prototype, 'dispose').mockImplementation(function (this: THREE.InstancedMesh) { gone.push(this); return this; }); g.add(wheels);
    expect(await warm(c.r, g, place(), () => false, soon)).toBe(1); dispose.mockRestore(); const one = c.seen[0].meshes[0] as THREE.InstancedMesh; expect(one.isInstancedMesh).toBe(true); expect(one.count).toBe(4); expect(one).not.toBe(wheels); expect(gone).toEqual([one]);
  });
  it('a draw that fails leaves the renderer whole', async () => {
    const c = card(), before = c.state(); c.r.render = () => { throw new Error('lost'); };
    await expect(warm(c.r, circuit(1), place(), () => false, soon)).rejects.toThrow('lost'); expect(c.state()).toEqual(before);
  });
  it('the sky is drawn once', () => { const c = card(), sky = new THREE.Texture(); warmSky(c.r, null); warmSky(c.r, sky); warmSky(c.r, sky); expect(c.seen.map(s => s.background)).toEqual([sky]); });
  it('waits no longer than it is told to', async () => {
    vi.useFakeTimers(); try { let done = 0; void within(new Promise(() => {}), 8000).then(() => { done = 1; }); await vi.advanceTimersByTimeAsync(7999); expect(done).toBe(0); await vi.advanceTimersByTimeAsync(1); expect(done).toBe(1); } finally { vi.useRealTimers(); }
    await within(Promise.reject(new Error('no')), 1e6); // what fails is not waited for either
  });
});
