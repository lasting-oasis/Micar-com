import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { ChaseCamera } from './cameras';
import { carParams, makeVehicle, resetVehicle } from './physics';
import { ARCHETYPES, STOCK_CFG, TUNE_DEF } from './data';
import { WORLD_PER_M } from './units';
import { buildRoute } from './strip/routes';

const W = WORLD_PER_M;
const car = (x: number, z: number, h: number) => { const V = makeVehicle(carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF)); resetVehicle(V, x, z, h); return V; };

describe('ChaseCamera', () => {
  it('sits 6 m behind and 2 m up a parked car, in world units, looking along its heading', () => {
    const cam = new THREE.PerspectiveCamera(64, 1, .1 * W, 900 * W), C = new ChaseCamera(cam);
    const PV = car(10, 20, 0); C.reset(PV);
    for (let i = 0; i < 200; i++) C.update(PV, 1 / 60, false);
    expect(cam.position.x).toBeCloseTo(10 * W, 3); expect(cam.position.y).toBeCloseTo(2 * W, 3); expect(cam.position.z).toBeCloseTo((20 - 6) * W, 3);
    const dir = cam.getWorldDirection(new THREE.Vector3());
    expect(dir.z).toBeGreaterThan(.9); // heading 0 faces +Z
  });

  it('follows a quarter turn: heading pi/2 puts the chase cam on -X of the car', () => {
    const C = new ChaseCamera(new THREE.PerspectiveCamera()); const PV = car(0, 0, Math.PI / 2); C.reset(PV);
    for (let i = 0; i < 200; i++) C.update(PV, 1 / 60, false);
    expect(C.cam.position.x).toBeCloseTo(-6 * W, 3); expect(C.cam.position.z).toBeCloseTo(0, 3);
  });

  it('look-back flips to the front and hood mode rides on the car', () => {
    const C = new ChaseCamera(new THREE.PerspectiveCamera()); const PV = car(0, 0, 0); C.reset(PV);
    C.lookBack = true; C.update(PV, 1 / 60, false);
    expect(C.cam.position.z).toBeCloseTo(6 * W, 3);
    C.lookBack = false; C.mode = 2; C.update(PV, 1 / 60, false);
    expect(C.cam.position.z).toBeCloseTo(.4 * W, 3); expect(C.cam.position.y).toBeCloseTo(1.18 * W, 3);
  });

  it('shake decays and the nitrous fov kick widens the view', () => {
    const C = new ChaseCamera(new THREE.PerspectiveCamera(62)); const PV = car(0, 0, 0); C.reset(PV); C.shake = 1;
    for (let i = 0; i < 120; i++) C.update(PV, 1 / 60, true);
    expect(C.shake).toBe(0); expect(C.cam.fov).toBeGreaterThan(69);
  });

  it('a shake moves the picture as much at any number of pictures a second, and not at all while the game stands still', () => {
    const thrown = (hz: number) => { let worst = 0, rnd = 1; const one = Math.random; Math.random = () => { rnd = (rnd * 16807) % 2147483647; return rnd / 2147483647; }; try { for (let k = 0; k < 60; k++) { const C = new ChaseCamera(new THREE.PerspectiveCamera()), PV = car(0, 0, 0); C.reset(PV); const at = C.cam.position.clone(); C.shake = 1; for (let i = 0; i < hz * .5; i++) { C.update(PV, 1 / hz, false); worst += C.cam.position.distanceTo(at) / (hz * .5 * 60); } } } finally { Math.random = one; } return worst; };
    const [a, b, c] = [30, 60, 240].map(thrown); expect(a).toBeGreaterThan(0); expect(a / b).toBeGreaterThan(.8); expect(a / b).toBeLessThan(1.25); expect(c / b).toBeGreaterThan(.8); expect(c / b).toBeLessThan(1.25);
    const C = new ChaseCamera(new THREE.PerspectiveCamera()), PV = car(0, 0, 0); C.reset(PV); C.shake = 1; C.update(PV, 1 / 60, true); const at = C.cam.position.clone(); for (let i = 0; i < 600; i++) C.update(PV, 0, true); expect(C.cam.position.distanceTo(at)).toBe(0);
  });

  it('lags a slide: the yaw settles half a slip angle toward the way the car is travelling', () => {
    const C = new ChaseCamera(new THREE.PerspectiveCamera()); const PV = car(10, 20, 0); C.reset(PV);
    PV.u = 20; PV.v = 20 * Math.tan(.4); PV.beta = .4;
    for (let i = 0; i < 200; i++) C.update(PV, 1 / 60, false);
    expect(Math.abs(C.yaw - (PV.h + .2))).toBeLessThan(.01);
  });

  it('takes the same path however many pictures a second: pulling away into a bend, and with the nitrous on', () => {
    const chance = vi.spyOn(Math, 'random').mockReturnValue(.5); // (without the nitrous' shake, which is chance and has a test of its own above)
    const go = (hz: number) => {
      const C = new ChaseCamera(new THREE.PerspectiveCamera(62)); const PV = car(0, 0, 0); C.reset(PV); const out: number[][] = [];
      for (let i = 1; i <= hz * 6; i++) { const t = i / hz, v = 9 * t; PV.h = Math.max(0, t - 2) * .5; PV.u = v; PV.vx = v * Math.sin(PV.h); PV.vz = v * Math.cos(PV.h); PV.beta = .1; PV.x = 40 * Math.sin(t / 2); PV.z = 4.5 * t * t; C.update(PV, 1 / hz, t > 4); if (i % (hz / 2) === 0) out.push([C.cam.position.x / W, C.cam.position.z / W, C.yaw, C.cam.fov]); }
      return out;
    };
    const a = go(144), b = go(30); expect(a).toHaveLength(12); a.forEach((p, i) => { expect(Math.hypot(p[0] - b[i][0], p[1] - b[i][1])).toBeLessThan(.01); expect(Math.abs(p[2] - b[i][2])).toBeLessThan(.005); expect(Math.abs(p[3] - b[i][3])).toBeLessThan(.6); }); chance.mockRestore();
  });
  it('keeps the distance it always had at 60 pictures a second, and stays put in a picture with no time in it', () => {
    const C = new ChaseCamera(new THREE.PerspectiveCamera(62)); const PV = car(0, 0, 0); C.reset(PV); PV.u = PV.vz = 40;
    for (let i = 0; i < 600; i++) { PV.z += 40 / 60; C.update(PV, 1 / 60, false); }
    expect(PV.z - C.cam.position.z / W).toBeCloseTo(6 + 1 + 40 * .11688, 1); const was = C.cam.position.clone(); C.update(PV, 0, false); expect(C.cam.position.distanceTo(was)).toBe(0);
  });

  it('the countdown flyover starts 28 m up and lands exactly on the chase camera', () => {
    const C = new ChaseCamera(new THREE.PerspectiveCamera(62)); const PV = car(0, 0, 0), route = buildRoute([[0, 0], [0, 400]], false);
    C.preview(route, 0, PV); expect(Math.abs(C.cam.position.y - 28 * W)).toBeLessThan(.01);
    C.preview(route, 1, PV); const got = C.cam.position.clone(); C.reset(PV);
    expect(got.distanceTo(C.cam.position)).toBeLessThan(.01 * W);
  });

  it('low motion: a crash, nitrous, a slide and speed move nothing but the distance, and the countdown shows the start pose', () => {
    const C = new ChaseCamera(new THREE.PerspectiveCamera(62)); C.calm = true; const PV = car(0, 0, 0), route = buildRoute([[0, 0], [0, 400]], false);
    for (const t of [0, .3, 1]) { C.preview(route, t, PV); expect(C.cam.fov).toBe(68); expect(C.cam.position.distanceTo(new THREE.Vector3(0, 2 * W, -6 * W))).toBeLessThan(1e-6); }
    PV.vz = PV.u = 40; PV.beta = .6;
    for (let i = 0; i < 300; i++) { C.shake = 1; C.update(PV, 1 / 60, true); expect(C.cam.fov).toBeCloseTo(68, 6); expect(C.yaw).toBe(0); expect(C.cam.position.x).toBe(0); }
    expect(C.cam.position.z).toBeCloseTo(-7 * W, 3); expect(C.cam.position.y).toBeCloseTo(2 * W, 6); // 6 m and 40 m/s x .025
    C.mode = 2; C.update(PV, 1 / 60, true); expect(C.cam.fov).toBeCloseTo(68, 6);
  });
});
