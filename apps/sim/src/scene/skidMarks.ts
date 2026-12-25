import * as THREE from 'three';
import { RUBBER } from '../world/carFeel';
import type { Rgb } from '../world/surface';
import { WORLD_PER_M } from '../world/units';

const W = WORLD_PER_M;
const FADE_RATE = .06; // alpha per second: a .55 mark is gone in about nine seconds

/** Tyre marks, rubber on the paving and tracks in the earth: one mesh of `max` quads (oldest reused), laid in world units. */
export class SkidMarks {
  readonly mesh: THREE.Mesh;
  private pos: THREE.BufferAttribute;
  private col: THREE.BufferAttribute;
  private head = 0;
  private live = 0;
  private maxA = 0; // the strongest alpha still on the mesh: 0 means nothing is visible, so nothing needs work

  constructor(private scene: THREE.Scene, private max = 800) {
    const geo = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(max * 12), 3);
    this.col = new THREE.BufferAttribute(new Float32Array(max * 16), 4);
    const idx = new Uint32Array(max * 6);
    for (let q = 0; q < max; q++) idx.set([q * 4, q * 4 + 2, q * 4 + 1, q * 4, q * 4 + 3, q * 4 + 2], q * 6);
    geo.setAttribute('position', this.pos);
    geo.setAttribute('color', this.col);
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
  }

  get count(): number { return this.live; }

  /** A mark .3 m wide from one place of a wheel to the next, in world units. `on`: the number of the mark that this one goes on from; the two share an edge then,
   *  unless the wheel has turned back on itself. Returns the number of this one. */
  lay(x0: number, z0: number, x1: number, z1: number, alpha: number, tint: Rgb = RUBBER, on = -1): number {
    const q = this.head, p = this.pos, d = Math.hypot(x1 - x0, z1 - z0) || 1, half = .15 * W, y = .045 * W;
    this.head = (q + 1) % this.max;
    this.live = Math.min(this.max, this.live + 1);
    const rx = (z1 - z0) / d * half, rz = -(x1 - x0) / d * half; // half the width, to its right
    p.setXYZ(q * 4, x0 - rx, y, z0 - rz); p.setXYZ(q * 4 + 1, x0 + rx, y, z0 + rz); p.setXYZ(q * 4 + 2, x1 + rx, y, z1 + rz); p.setXYZ(q * 4 + 3, x1 - rx, y, z1 - rz);
    if (on >= 0) {
      const l = on * 4 + 3, r = on * 4 + 2, along = (p.getX(r) - p.getX(l)) * rx + (p.getZ(r) - p.getZ(l)) * rz;
      if (along > half * half) { p.setXYZ(q * 4, p.getX(l), y, p.getZ(l)); p.setXYZ(q * 4 + 1, p.getX(r), y, p.getZ(r)); }
    }
    for (let k = 0; k < 4; k++) this.col.setXYZW(q * 4 + k, tint[0], tint[1], tint[2], alpha);
    this.maxA = Math.max(this.maxA, alpha);
    p.needsUpdate = this.col.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, this.live * 6);
    return q;
  }

  fade(dt: number): void {
    if (this.maxA <= 0) return;
    const d = FADE_RATE * dt, a = this.col.array as Float32Array;
    for (let i = 0; i < this.max * 4; i++) { const j = i * 4 + 3; if (a[j] > 0) a[j] = Math.max(0, a[j] - d); }
    this.maxA = Math.max(0, this.maxA - d);
    this.col.needsUpdate = true;
    if (this.maxA <= 0) this.mesh.geometry.setDrawRange(0, 0); // all faded: draw nothing until the next mark
  }

  clear(): void {
    this.head = this.live = 0; this.maxA = 0;
    (this.col.array as Float32Array).forEach((_, i) => { if (i % 4 === 3) (this.col.array as Float32Array)[i] = 0; });
    this.col.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, 0);
  }

  dispose(): void {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
