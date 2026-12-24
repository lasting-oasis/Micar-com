import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SkidMarks } from './skidMarks';
import { RUBBER } from '../world/carFeel';
import { SURFACES } from '../world/surface';

const alphas = (m: SkidMarks): number[] => {
  const mesh = m.mesh, a = mesh.geometry.getAttribute('color') as THREE.BufferAttribute, out: number[] = [];
  for (let i = 0; i < a.count; i++) out.push(a.getW(i));
  return out;
};

describe('SkidMarks', () => {
  it('lay 801 times keeps 800 quads live, in one mesh of one material: 1,600 triangles in one draw', () => {
    const scene = new THREE.Scene(), m = new SkidMarks(scene);
    for (let i = 0; i < 801; i++) m.lay(i, 0, i, 1, .55, i % 2 ? SURFACES.grass.mark! : RUBBER);
    expect(m.count).toBe(800);
    expect(m.mesh.geometry.drawRange.count).toBe(800 * 6);
    expect(scene.children).toEqual([m.mesh]); expect(Array.isArray(m.mesh.material)).toBe(false); expect(m.mesh.geometry.groups).toEqual([]);
  });
  it('each mark has its own colour: rubber unless told, and a slot used again takes the new one', () => {
    const m = new SkidMarks(new THREE.Scene(), 2), col = m.mesh.geometry.getAttribute('color'), at = (q: number) => [col.getX(q * 4 + 3), col.getY(q * 4 + 3), col.getZ(q * 4 + 3)], near = (c: readonly number[]) => c.map(v => expect.closeTo(v, 6));
    m.lay(0, 0, 0, 1, .55); m.lay(1, 0, 1, 1, .35, SURFACES.gravel.mark!); expect(at(0)).toEqual(near(RUBBER)); expect(at(1)).toEqual(near(SURFACES.gravel.mark!));
    m.lay(2, 0, 2, 1, .35, SURFACES.grass.mark!); expect(at(0)).toEqual(near(SURFACES.grass.mark!)); m.lay(3, 0, 3, 1, .55); expect(at(1)).toEqual(near(RUBBER));
  });
  it('fade(10) takes every alpha to 0', () => {
    const m = new SkidMarks(new THREE.Scene());
    for (let i = 0; i < 10; i++) m.lay(i, 0, i + .3, 1, .55);
    expect(Math.max(...alphas(m))).toBeCloseTo(.55);
    m.fade(10);
    expect(alphas(m).every(a => a === 0)).toBe(true);
  });
  it('clear resets count to 0', () => {
    const m = new SkidMarks(new THREE.Scene());
    m.lay(0, 0, 0, 1, .5); m.lay(1, 0, 1, 1, .5);
    expect(m.count).toBe(2);
    m.clear();
    expect(m.count).toBe(0);
    expect(m.mesh.geometry.drawRange.count).toBe(0);
  });
  it('the real sequence: idle fades, one lay, a fade -> the quad is drawn, visible, and faces up for every heading', () => {
    for (const h of [0, 1, 2.5, -2]) {
      const m = new SkidMarks(new THREE.Scene());
      for (let i = 0; i < 4; i++) m.fade(.016);
      m.lay(10, 20, 10 + Math.sin(h), 20 + Math.cos(h), .55);
      m.fade(.016);
      expect(m.mesh.geometry.drawRange.count).toBe(6);
      expect(alphas(m)[0]).toBeGreaterThan(0);
      // the first triangle's normal must point +Y, or the default front-face culling hides the mark from above
      const p = m.mesh.geometry.getAttribute('position') as THREE.BufferAttribute, ix = m.mesh.geometry.index!;
      const v = (i: number) => new THREE.Vector3().fromBufferAttribute(p, ix.getX(i));
      const n = v(1).sub(v(0)).cross(v(2).sub(v(0)));
      expect(n.y).toBeGreaterThan(0);
    }
  });
  it('a mark is .3 m wide and goes on from the edge of the one before it, through a bend too; a wheel that turns back begins anew', () => {
    const m = new SkidMarks(new THREE.Scene()), p = m.mesh.geometry.getAttribute('position'), at = (q: number, k: number) => [p.getX(q * 4 + k), p.getZ(q * 4 + k)], wide = (q: number) => Math.hypot(at(q, 2)[0] - at(q, 3)[0], at(q, 2)[1] - at(q, 3)[1]); let x = 0, z = 0, on = -1;
    for (let i = 0; i < 40; i++) { const h = i * .15, a = x + Math.sin(h), b = z + Math.cos(h), q = m.lay(x, z, a, b, .55, RUBBER, on); expect(wide(q)).toBeCloseTo(.6, 5); if (on >= 0) { expect(at(q, 0)).toEqual(at(on, 3)); expect(at(q, 1)).toEqual(at(on, 2)); } x = a; z = b; on = q; }
    const h = 39 * .15 + 2.6, q = m.lay(x, z, x + Math.sin(h), z + Math.cos(h), .55, RUBBER, on), own = at(q, 0); expect(own).not.toEqual(at(on, 3)); expect(Math.hypot(at(q, 1)[0] - own[0], at(q, 1)[1] - own[1])).toBeCloseTo(.6, 5);
  });
});
