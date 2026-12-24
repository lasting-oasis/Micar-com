/* The warm-up on the ground (warmup.ts): its ring and sign, the cones, the paint, and the line the first pass was driven on.
   Metres in, world units out. Six draw calls in the hub, none on a circuit or during an event; no model or texture to load. */
import * as THREE from 'three';
import { WORLD_PER_M as W } from '../units';
import { ACCENT, CHROME, markerMeshes, nameSprite, rewriteSign, roadRibbons } from './park';
import { CONES, WARM } from './warmup';
import type { Pt } from './routes';

const { START, LINE, BOX } = WARM, box = (i: number, k: number): Pt => [BOX.x + i * BOX.w / 2, BOX.z + k * BOX.l / 2];
const PAINT = [
  { id: 'brake', loop: false, width: 1.5, pts: [[START.x - 4, START.z + LINE], [START.x + 4, START.z + LINE]] as Pt[] },
  { id: 'box', loop: true, width: .4, pts: [box(-1, -1), box(1, -1), box(1, 1), box(-1, 1)] },
];

export class WarmupView {
  readonly group = new THREE.Group();
  private readonly marker = markerMeshes('event', CHROME);
  private readonly cones = new THREE.InstancedMesh(new THREE.ConeGeometry(.24 * W, .75 * W, 10), new THREE.MeshStandardMaterial({ color: 0xff6a1f, roughness: .8 }), CONES.length);
  private readonly paint = new THREE.Mesh(roadRibbons(PAINT), new THREE.MeshBasicMaterial({ color: CHROME }));
  private readonly sign = nameSprite('Warm-up', 'free');
  private line: THREE.Mesh | null = null;
  constructor() {
    const { ring, beam } = this.marker; this.group.name = 'warmup'; for (const m of [ring, beam]) { m.position.x = START.x * W; m.position.z = START.z * W; }
    this.paint.position.y = .02 * W; if (this.sign) { this.sign.position.x = START.x * W; this.sign.position.z = (START.z - 9) * W; }
    this.group.add(ring, beam, this.cones, this.paint, ...(this.sign ? [this.sign] : [])); this.stand();
  }
  private set(i: number, at: THREE.Matrix4): void { this.cones.setMatrixAt(i, at); this.cones.instanceMatrix.needsUpdate = true; }
  /** every cone on its foot again */
  stand(): void { CONES.forEach(([x, z], i) => this.set(i, new THREE.Matrix4().makeTranslation(x * W, .375 * W, z * W))); }
  /** a cone knocked over, away from the car that came along `h` */
  fall(i: number, h: number): void { const [x, z] = CONES[i], sx = Math.sin(h), cz = Math.cos(h); this.set(i, new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(cz, 0, -sx), Math.PI / 2).setPosition((x + sx * 1.1) * W, .24 * W, (z + cz * 1.1) * W)); }
  /** the first pass's line on the ground (null: gone) */
  trace(path: Pt[] | null): void {
    if (this.line) { this.line.removeFromParent(); this.line.geometry.dispose(); (this.line.material as THREE.Material).dispose(); this.line = null; } if (!path || path.length < 2) return;
    this.line = new THREE.Mesh(roadRibbons([{ id: 'line', pts: path, loop: false, width: .5 }]), new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: .7, depthWrite: false })); this.line.name = 'firstLine'; this.line.position.y = .04 * W; this.group.add(this.line);
  }
  write(name: string, sub: string): void { rewriteSign(this.sign ?? undefined, name, sub); }
  /** one frame: `show`: the hub, with nothing else going on; `open`: its ring is somewhere to go: to begin, or back to at the end */
  frame(t: number, show: boolean, open: boolean): void {
    this.group.visible = show; const { ring, beam } = this.marker; ring.visible = beam.visible = open; if (this.sign) this.sign.visible = open;
    (ring.material as THREE.MeshBasicMaterial).opacity = .5 + .3 * Math.sin(t / 300); (beam.material as THREE.MeshBasicMaterial).opacity = .14 + .06 * Math.sin(t / 400);
  }
  dispose(): void {
    this.trace(null); this.group.removeFromParent(); const { ring, beam } = this.marker; (ring.material as THREE.Material).dispose(); (beam.material as THREE.Material).dispose(); // (their shapes are the hub's)
    this.cones.geometry.dispose(); (this.cones.material as THREE.Material).dispose(); this.cones.dispose(); this.paint.geometry.dispose(); (this.paint.material as THREE.Material).dispose();
    if (this.sign) { this.sign.material.map?.dispose(); this.sign.material.dispose(); }
  }
}
