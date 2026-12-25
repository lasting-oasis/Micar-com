/* The other cars of a race of people. They are all the one car the room lends, so they are drawn together: a draw for each
   part of the car, however many cars there are (scene/carModel.ts buildCarField). Each has a bare node in the scene, which
   the scene places as it places any other car's group; this turns the nodes into instances, once a frame. */
import * as THREE from 'three';
import { buildCarField, type CarField } from '../../scene/carModel';
import { ROOM_MAX_LIMIT } from '../race';
import { looksOf, type FieldCar, type Look } from './fieldRules';

type Seat = { node: THREE.Group; color: THREE.Color; spin: number; step: number; steer: number; quiet: number | null; look: Look };
const m0 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1);

export class RacerField {
  readonly car: CarField;
  private readonly seats = new Set<Seat>();
  constructor(scene: THREE.Object3D, style: string, meshId: string | null, readonly cap = ROOM_MAX_LIMIT - 1) {
    this.car = buildCarField(style, meshId, cap);
    scene.add(this.car.group);
  }
  get size(): number { return this.seats.size; }
  /** A place for one more car in `color`: its node, for the scene to add and move. */
  take(color: string): THREE.Group {
    if (this.seats.size >= this.cap) throw new Error('the field is full');
    const node = new THREE.Group(), seat: Seat = { node, color: new THREE.Color(color), spin: 0, step: 0, steer: 0, quiet: null, look: 'none' };
    node.userData.seat = seat; this.seats.add(seat);
    return node;
  }
  free(node: THREE.Object3D): void { const s = node.userData.seat as Seat | undefined; if (s) this.seats.delete(s); node.removeFromParent(); }
  /** how the last frame drew this car */
  look(node: THREE.Object3D): Look { return (node.userData.seat as Seat | undefined)?.look ?? 'none'; }
  /** What the wheels do this frame (`dist`: world units rolled), and how long ago its browser was last heard. */
  drive(node: THREE.Object3D, dist: number, steer: number, quiet: number | null): void {
    const s = node.userData.seat as Seat; s.step = dist / this.car.wheelR(); s.spin = (s.spin - s.step) % (Math.PI * 2); s.steer = steer; s.quiet = quiet;
  }
  /** The frame's instances: every car as fieldRules says, for a camera at `cam` (world units; the distances updateCars uses). */
  draw(cam: THREE.Vector3, high: boolean): void {
    const f = this.car, seats = [...this.seats];
    const cars = seats.map((s): FieldCar => ({ dist: s.node.position.distanceTo(cam), was: s.look, quiet: s.quiet, hidden: !s.node.visible }));
    const looks = looksOf(cars, high ? 108 : 80, high ? 120 : 90, high ? 10 : 6);
    f.begin();
    seats.forEach((s, i) => {
      const look = s.look = looks[i];
      if (look === 'none') return;
      m0.compose(p.copy(s.node.position), s.node.quaternion, ONE);
      f.put(look, m0, s.color);
      if (look === 'near') for (let w = 0; w < 4; w++) f.wheel(w, m0, q.setFromAxisAngle(UP, w < 2 ? s.steer : 0), s.spin, Math.abs(s.step) > .28);
    });
    f.end(high);
  }
  dispose(): void { for (const s of this.seats) s.node.removeFromParent(); this.seats.clear(); this.car.dispose(); }
}
