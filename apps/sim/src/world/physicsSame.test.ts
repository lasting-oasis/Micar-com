import { describe, expect, it } from 'vitest';
import { FLEET_SPECS, STOCK_CFG, TUNE_DEF } from './data';
import { NO_INPUT, carParams, makeVehicle, resetVehicle, stepVehicle, type Input, type PerfCfg, type Vehicle } from './physics';
import type { RentalKey } from './rental';

/** A fingerprint of a drive (FNV-1a): any change bigger than a ten-thousandth of anything gives another. Not the last bits, so that another version of Node, which may round a sine otherwise, gives the same. */
class Print {
  private h = 0x811c9dc5; private readonly f = new Float64Array(1); private readonly b = new Uint8Array(this.f.buffer);
  add(v: number): void { this.f[0] = Math.round(v * 1e4) + 0; for (let i = 0; i < 8; i++) this.h = Math.imul(this.h ^ this.b[i], 0x01000193); }
  get hex(): string { return (this.h >>> 0).toString(16).padStart(8, '0'); }
}
const FULL: PerfCfg = { engine: 2, ecu: 1, turbo: 2, trans: 1, susp: 1, nos: 2, tires: 1, brakes: 1, weight: 1 };
/** Twenty seconds with everything in it: a launch, corners both ways, the hand brake, a stop, reverse, gears by hand, the bottle. */
const script = (t: number): Partial<Input> => t < 5 ? { fwd: 1, steer: Math.sin(t * 1.3) * .4 } : t < 6 ? { fwd: .3, steer: .9, hb: true } : t < 9 ? { fwd: 1, steer: -.35, nos: true } : t < 11 ? { back: 1, steer: .1 }
  : t < 13 ? { back: 1 } : t < 18 ? { fwd: .9, manual: true, shiftUp: Math.round(t * 120) % 150 === 0, steer: Math.cos(t) * .3 } : { steer: .5 };
const drive = (key: RentalKey, perf: PerfCfg): string => {
  const V: Vehicle = makeVehicle(carParams(FLEET_SPECS[key], perf, TUNE_DEF)), p = new Print(); resetVehicle(V, 10, -20, .7);
  for (let i = 0; i < 2400; i++) { stepVehicle(V, { ...NO_INPUT, ...script(i / 120) }, 1 / 120, false); if (i % 10 === 0) for (const v of [V.x, V.z, V.h, V.u, V.v, V.w, V.ax, V.rpm, V.gear, V.boost, V.nos, V.Fdrive, V.spinF, V.spinR]) p.add(v); }
  return p.hex;
};

describe('the engine cars on the road', () => {
  // Taken before the motor, the speed limiter, the ground under the wheels and the later drift split were added; the tuned cars' again when better brakes began to hold the tires nearer their best. A change here changes every best time: if it is meant, and a release is out with the old value, PHYSICS_VERSION goes up with it.
  it('drive as they did', () => {
    expect(Object.fromEntries((Object.keys(FLEET_SPECS) as RentalKey[]).map(k => [k, [drive(k, STOCK_CFG.perf), drive(k, FULL)]]))).toMatchInlineSnapshot(`
      {
        "brute": [
          "7f6e7c11",
          "7d8ffa81",
        ],
        "civet": [
          "ca8d3d20",
          "e2d4c2fe",
        ],
        "kanjo": [
          "b65be745",
          "4b9eeb23",
        ],
        "ronin": [
          "5aeac182",
          "84266e1e",
        ],
        "tsubasa": [
          "230ee5fe",
          "db7917bc",
        ],
      }
    `);
  });
});
