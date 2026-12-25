// The handbrake at speed is how a player starts a slide (the space bar with the wheel all the way over). The steering limit and the
// stability control once held it to 7 to 15 degrees, and nobody could drift any more.
import { describe, expect, it } from 'vitest';
import { STOCK_CFG, TUNE_DEF, driveSpecFor } from '../data';
import { NO_INPUT } from '../physics';
import type { AssistPreset } from './assists';
import { CoreDriver } from './driver';
import type { CoreCar } from './model';

const CARS: CoreCar[] = [{ make: 'Ronin', model: 'GT', rental: true }, { make: 'Civet', model: 'GT', rental: true }, { make: 'Toyota', model: 'Corolla', bodyStyle: 'sedan', year: 2015 }, { make: 'Ford', model: 'Mustang', bodyStyle: 'sports', year: 2024 }, { make: 'Ford', model: 'F-150', bodyStyle: 'truck', year: 2018 }];
const OPTS = { drift: false, fuel: () => 100, burn: () => {}, collide: () => 0 };
/** At this speed (m/s) with the wheel all the way over: how far the car slides at most (degrees), and how far at the end, after `after` seconds on the straight. */
function turn(car: CoreCar, preset: AssistPreset, from: number, gas: number, lever: boolean, after = 2): { most: number; last: number; u: number } {
  const d = new CoreDriver(car, driveSpecFor(car), { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 }, { preset }), V = d.V;
  for (let i = 0; i < 3600 && V.u < from; i++) d.stepFrame(1 / 60, { ...NO_INPUT, fwd: 1 }, OPTS);
  let most = 0, last = 0;
  for (let i = 0; i < 120 + after * 60; i++) { d.stepFrame(1 / 60, { ...NO_INPUT, fwd: gas, steer: i < 120 ? 1 : 0, hb: lever && i < 60 }, OPTS); last = Math.abs(Math.atan2(V.v, Math.max(1, Math.abs(V.u)))) * 180 / Math.PI; if (i < 120) most = Math.max(most, last); }
  return { most, last, u: V.u };
}

describe('the handbrake at speed throws the car into a slide', () => {
  for (const preset of ['standard', 'casual'] as const) it(`with the gas down, in every kind of car, on ${preset}`, () => {
    for (const car of CARS) for (const from of [20, 30]) {
      const pulled = turn(car, preset, from, 1, true), plain = turn(car, preset, from, 1, false), name = `${car.make} ${car.model} from ${from} m/s`;
      expect(pulled.most, name).toBeGreaterThan(14); expect(plain.most, `${name}, no handbrake`).toBeLessThan(10); // no lever, no slide: the car still helps
      expect(pulled.last, `${name}, straightened`).toBeLessThan(8); expect(pulled.u, name).toBeGreaterThan(5);
    }
    expect(turn(CARS[0], preset, 25, 1, true).most).toBeGreaterThan(28); expect(turn(CARS[3], preset, 25, 1, true).most).toBeGreaterThan(20);
  });
  it('on Pure too, where the gas would keep the driven rear wheels turning', () => {
    for (const car of [CARS[0], CARS[2], CARS[3]]) expect(turn(car, 'pure', 25, 1, true).most, `${car.make} ${car.model}`).toBeGreaterThan(20);
  });
  it('is a parking brake at a walk', () => {
    const d = new CoreDriver(CARS[0], driveSpecFor(CARS[0]), { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 });
    for (let i = 0; i < 60 && d.V.u < 4; i++) d.stepFrame(1 / 60, { ...NO_INPUT, fwd: 1 }, OPTS);
    for (let i = 0; i < 120; i++) { d.stepFrame(1 / 60, { ...NO_INPUT, steer: 1, hb: true }, OPTS); expect(Math.abs(d.V.v)).toBeLessThan(1.5); }
    expect(Math.abs(d.V.u)).toBeLessThan(0.5);
  });
});
