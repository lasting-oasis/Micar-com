import * as THREE from 'three';
import type { Vehicle } from '../world/physics';
import { feelStep, freshFeel, puff, wheelMark, wheelRollRate, type Feel } from '../world/carFeel';
import { WORLD_PER_M } from '../world/units';
import { SkidMarks } from './skidMarks';
import { TireSmoke } from './tireSmoke';

const W = WORLD_PER_M;
type Rig = { tilt: THREE.Group; pivots: THREE.Object3D[]; wheels: THREE.Object3D[] };

/** The driven car's visual feel in the scene: body lean/dip/lift and the shake of rough ground, wheel overspin, tyre smoke and dust, tyre marks.
 *  Wheel nodes are FL, FR, RL, RR (carGeometry's wheelPos order). */
export class CarFeelAdapter {
  private feel: Feel = freshFeel();
  private smoke: TireSmoke | null = null;
  private smokeFor: THREE.Object3D | null = null;
  private smokeIdx: number[] = []; // the wheels the smoke comes from (RR, RL, and the fronts on a FWD car)
  private skids: Partial<Record<'town' | 'strip', SkidMarks>> = {};
  private trail: { x: number; z: number; on: number }[] = []; // each wheel: where it was in the frame before, or where its last mark ends, and which one that is
  private placed = -1;

  /** how much of the body's lean and dip shows: 1, or less in low motion */
  lean = 1;

  /** Per frame after the pose is placed. `at` is the scene the car is in this frame. */
  frame(mesh: THREE.Group, V: Vehicle, simDt: number, wheelR: number, district: 'town' | 'strip', at: THREE.Scene, halt: boolean): void {
    const rig = mesh.userData.car as Rig | undefined;
    if (!rig) return;
    feelStep(V, simDt, this.feel);
    const k = this.lean; // low motion takes the shaking down with the leaning
    rig.tilt.rotation.set(-this.feel.pitch * k, 0, -(this.feel.roll + this.feel.sway) * k); // the body faces -Z under the pi yaw
    rig.tilt.position.y = (this.feel.lift + this.feel.shake * k) * W;
    if (!halt && simDt > 0) {
      const k = W / wheelR * simDt;
      rig.wheels.forEach((w, i) => w.rotateX(-wheelRollRate(V, i < 2) * k));
    }
    if (this.smokeFor !== mesh) {
      this.smoke?.dispose();
      const idx = this.smokeIdx = V.P.drive === 'FWD' ? [2, 3, 0, 1] : [2, 3];
      this.smoke = new TireSmoke(mesh, idx.map(i => new THREE.Vector3(rig.pivots[i].position.x, 0, rig.pivots[i].position.z)));
      this.smokeFor = mesh;
    }
    const off = puff(V); this.smoke!.update(simDt, off.level, off.dust);
    this.skids[district]?.fade(simDt);
    if (V.placed !== this.placed) { this.placed = V.placed; this.trail = []; }
    const th = mesh.rotation.y, c = Math.cos(th), s = Math.sin(th);
    rig.pivots.forEach((p, i) => {
      const x = mesh.position.x + p.position.x * c + p.position.z * s, z = mesh.position.z - p.position.x * s + p.position.z * c, was = (this.trail[i] ??= { x, z, on: -1 }), m = halt ? null : wheelMark(V, i);
      if (m) { if (Math.hypot(x - was.x, z - was.z) < .4 * W) return; was.on = (this.skids[district] ??= new SkidMarks(at)).lay(was.x, was.z, x, z, m.alpha, m.tint, was.on); } else was.on = -1;
      was.x = x; was.z = z;
    });
  }

  /** Live skid quads in a district (for scripted checks). */
  skidCount(district: 'town' | 'strip'): number { return this.skids[district]?.count ?? 0; }

  /** The marks of a district go when the car leaves it. */
  clearSkids(district: 'town' | 'strip'): void { this.skids[district]?.dispose(); delete this.skids[district]; this.trail = []; }

  /** The car's body changed (its own model, or the lofted one back): the tyre smoke moves to its new wheels. */
  resetSmoke(): void {
    const rig = this.smokeFor?.userData.car as Rig | undefined;
    if (this.smoke && rig) this.smoke.moveTo(this.smokeIdx.map(i => new THREE.Vector3(rig.pivots[i].position.x, 0, rig.pivots[i].position.z)));
  }
  /** Out of the car: the body levels, smoke and marks go. */
  release(mesh: THREE.Group | undefined): void {
    const rig = mesh?.userData.car as Rig | undefined;
    if (rig) { rig.tilt.rotation.set(0, 0, 0); rig.tilt.position.y = 0; }
    this.smoke?.dispose(); this.smoke = this.smokeFor = null;
    this.clearSkids('town'); this.clearSkids('strip');
    this.feel = freshFeel();
  }
}
