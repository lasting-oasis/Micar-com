// The driving camera, ported from Night Tuner 09-main.js updateCamera: chase (0), far chase (1)
// and hood (2), a B look-back, crash shake and a nitrous fov kick.
// Physics is in metres with heading h facing +Z: the car's forward is (sin h, cos h) in the x/z
// plane (syncBody's u = vx·sin h + vz·cos h). The THREE scene is the same plane scaled by
// WORLD_PER_M (the lofted bodies face −Z locally and get rotation.y = h + π to line up), so the
// camera works out Night Tuner's metre offsets and multiplies by WORLD_PER_M.
import type * as THREE from 'three';
import { clamp, type Vehicle } from './physics';
import { WORLD_PER_M } from './units';
import { routePoint, type Route } from './strip/routes';

const W = WORLD_PER_M;
/** the field of view held in low motion: the chase camera's at 30 m/s */
export const CALM_FOV = 68;
export const CAM_NAMES = ['Chase', 'Far chase', 'Hood'] as const;
/** How fast the camera closes on where it should be (a second). It used to be worked out a picture at a time, which put it a metre further back at
 *  144 pictures a second than at 30; these give, at every rate, what 60 a second gave. */
const PLACE = 8.556, YAW = 4.516, YAW_HOOD = 30, FOV = 3.158;
/** Where a follower that closes on its target at `rate` is after dt, the target having gone from `from` to `to` meanwhile: exact, so the same path in many short pictures or a few long ones. */
function follow(p: number, from: number, to: number, rate: number, dt: number): number {
  if (!(dt > 0)) return p;
  const e = Math.exp(-rate * dt); return to - (to - from) * (1 - e) / (rate * dt) + (p - from) * e;
}
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export class ChaseCamera {
  /** 0 chase, 1 far chase, 2 hood */
  mode: 0 | 1 | 2 = 0;
  /** hold to look behind (Night Tuner: B held) */
  lookBack = false;
  /** crash shake 0..1; decays 2/s. Add to it on an impact (Night Tuner: shake = min(1, shake + imp/14)). */
  shake = 0;
  /** low motion (options.ts): no shake, no nitrous kick, no swing in a slide, no flyover, one field of view */
  calm = false;
  /** the smoothed yaw the chase cams follow */
  yaw = 0;
  /** where it was making for in the last picture (null: it has just been put somewhere) */
  private aim: { yaw: number; x: number; y: number; z: number; fov: number } | null = null;

  constructor(readonly cam: THREE.PerspectiveCamera) {}

  cycle(): void { this.mode = ((this.mode + 1) % 3) as 0 | 1 | 2; }

  /** Snap behind the car (spawn, respawn, event start). */
  reset(PV: Vehicle): void {
    this.yaw = PV.h; this.shake = 0; this.aim = null;
    const fx = Math.sin(PV.h), fz = Math.cos(PV.h);
    this.cam.position.set((PV.x - fx * 6) * W, 2 * W, (PV.z - fz * 6) * W);
    this.cam.lookAt((PV.x + fx * 3.5) * W, .95 * W, (PV.z + fz * 3.5) * W);
  }

  /** Countdown flyover: from 40 m behind the start and 28 m up, looking down the first 150 m of the route,
   *  settling (smoothstep) onto exactly the pose reset(PV) gives. */
  preview(route: Route, t01: number, PV: Vehicle): void {
    if (this.calm) { this.reset(PV); this.cam.fov = CALM_FOV; this.cam.updateProjectionMatrix(); return; }
    const t = clamp(t01, 0, 1), s = t * t * (3 - 2 * t), cam = this.cam;
    const st = routePoint(route, 0), la = routePoint(route, 150);
    const fx = Math.sin(PV.h), fz = Math.cos(PV.h);
    const ax = (st.x - st.tx * 40) * W, ay = 28 * W, az = (st.z - st.tz * 40) * W;
    const bx = (PV.x - fx * 6) * W, by = 2 * W, bz = (PV.z - fz * 6) * W;
    cam.position.set(ax + (bx - ax) * s, ay + (by - ay) * s, az + (bz - az) * s);
    const lx = la.x * W, ly = 1 * W, lz = la.z * W;
    const mx = (PV.x + fx * 3.5) * W, my = .95 * W, mz = (PV.z + fz * 3.5) * W;
    cam.lookAt(lx + (mx - lx) * s, ly + (my - ly) * s, lz + (mz - lz) * s);
    cam.fov += (62 - cam.fov) * .1; cam.updateProjectionMatrix();
    this.yaw = PV.h; this.shake = 0; this.aim = null;
  }

  update(PV: Vehicle, dt: number, nosOn: boolean): void {
    const cam = this.cam, p = cam.position, sp = Math.hypot(PV.vx, PV.vz);
    const to = PV.h + (this.mode === 2 || this.calm ? 0 : clamp(PV.beta, -.6, .6) * .5), last = this.aim;
    this.yaw += follow(0, wrap((last ? last.yaw : to) - this.yaw), wrap(to - this.yaw), this.mode === 2 ? YAW_HOOD : YAW, dt);
    const yaw = this.lookBack ? this.yaw + Math.PI : this.yaw; const fx = Math.sin(yaw), fz = Math.cos(yaw); let x = p.x, y = p.y, z = p.z;
    this.shake = Math.max(0, this.shake - dt * 2); const sh = this.calm ? 0 : (this.shake + (nosOn ? .12 : 0)) * .35;
    if (this.mode === 2 && !this.lookBack) {
      const hx = Math.sin(PV.h), hz = Math.cos(PV.h);
      p.set((PV.x + hx * .4) * W, 1.18 * W, (PV.z + hz * .4) * W);
      cam.lookAt((PV.x + hx * 20) * W, 1.0 * W, (PV.z + hz * 20) * W);
    } else {
      const dist = (this.mode === 1 ? 8.6 : 6.0) + sp * .025, hgt = this.mode === 1 ? 3.1 : 2.0;
      x = (PV.x - fx * dist) * W; z = (PV.z - fz * dist) * W; y = hgt * W;
      if (this.lookBack) p.set(x, y, z);
      else { const o = last ?? { x, y, z }; p.set(follow(p.x, o.x, x, PLACE, dt), follow(p.y, o.y, y, PLACE, dt), follow(p.z, o.z, z, PLACE, dt)); }
      if (sh > 0) { const j = sh * Math.sqrt(Math.min(2, dt * 60)) * W; p.x += (Math.random() - .5) * j; p.y += (Math.random() - .5) * j * .6; } // as strong at any number of pictures a second; none in one with no time in it (paused)
      cam.lookAt((PV.x + fx * 3.5) * W, .95 * W, (PV.z + fz * 3.5) * W);
    }
    const fov = this.calm ? CALM_FOV : 62 + Math.min(16, sp * .2) + (nosOn ? 8 : 0); cam.fov = follow(cam.fov, last ? last.fov : fov, fov, FOV, dt); cam.updateProjectionMatrix();
    this.aim = { yaw: to, x, y, z, fov };
  }
}
