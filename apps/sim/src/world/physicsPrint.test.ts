// When the car physics changes, records made before it no longer compare with new ones. This file is what notices: it
// drives a fixed script and compares what the cars did with the code in rules.ts, which is part of every record's stamp.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { hashString } from '@micar/engine';
import { describe, expect, it } from 'vitest';
import { PHYSICS_PRINT } from './rules';
import { ARCHETYPES, FLEET_SPECS } from './data';
import { NO_INPUT, carParams, makeVehicle, resetVehicle, stepVehicle, type Input, type PerfCfg, type Tune, type VehicleSpec } from './physics';
import { collideCar, collideWalls, makeAI, setWallZone, stepAI } from './strip/ai';
import { axlesOf, standOn, type SurfaceId } from './surface';

const STEP = 1 / 120, specs: Record<string, VehicleSpec> = { ...FLEET_SPECS, ...ARCHETYPES };
/** the cars it drives, by name: a car added to the game later is no change of rules, a change to one of these is */
const CARS = ['civet', 'kanjo', 'ronin', 'tsubasa', 'brute', 'hatchback', 'coupe', 'sedan', 'sports', 'truck', 'suv', 'van'];
const tier = (n: number) => ({ engine: n, ecu: n, turbo: n, trans: n, susp: n, nos: n, tires: n, brakes: n, weight: n }) as PerfCfg;
const tune = (k: number): Tune => ({ turbo: -k, nitrous: .4 * k, aero: .6 * k, bias: .3 * k, ride: .2 * k, stiff: -.4 * k, steer: .5 * k, gears: -.3 * k });
/** what the driver does, leg by leg: every branch of stepVehicle that can change a lap time is reached by some line of it, and what the ground, a wall (on its right), a car that stands in its way and a wall across it do to the car */
const SCRIPT: { t: number; drift?: boolean; on?: SurfaceId; meets?: 'wall' | 'car' | 'across'; I: Partial<Input> }[] = [
  { t: 7, I: { fwd: 1 } }, { t: 1.2, I: { fwd: .5, steer: .6 } }, { t: 1.2, I: { fwd: 1, steer: -1 } }, { t: 1, I: { back: .5, steer: .4 } }, { t: 1, I: { fwd: 1, nos: true } }, { t: 1.5, I: {} },
  { t: 1.2, drift: true, I: { fwd: 1, steer: 1 } }, { t: .5, drift: true, I: { steer: -.8, hb: true } }, { t: 1.5, drift: true, I: { fwd: .35, steer: -.5 } }, { t: .4, I: { hb: true, steer: 1 } },
  { t: 1, I: { fwd: 1, manual: true, shiftDn: true } }, { t: 2.2, I: { fwd: 1, manual: true, shiftUp: true } }, { t: 3.5, I: { back: 1 } }, { t: 1.2, I: { back: 1, steer: .7 } }, { t: 1.2, I: { fwd: 1, steer: -.3 } },
  { t: 2.5, I: { hb: true } }, { t: .7, I: { fwd: 1, back: .1 } }, { t: 1.5, I: { hb: true } }, { t: .5, drift: true, I: { fwd: 1, steer: .8 } }, { t: .5, drift: true, I: { fwd: 1, steer: -.8 } }, // off the line with both pedals down, and with the drift switch on
  { t: 1.2, on: 'kerb', I: { fwd: 1, steer: .5 } }, { t: 1.2, on: 'grass', I: { fwd: 1, steer: -.5 } }, { t: 1.2, on: 'gravel', I: { fwd: .6, steer: .5 } }, { t: 1, on: 'grass', I: { back: 1 } }, { t: 2, I: { fwd: 1 } }, { t: 1.5, meets: 'wall', I: { fwd: 1, steer: .4 } }, { t: 1.5, meets: 'car', I: { fwd: 1 } }, { t: 1.5, I: { fwd: 1 } }, { t: 1, meets: 'across', I: { fwd: 1 } },
];
function drive(): { out: number[]; met: number } {
  const out: number[] = []; let met = 0;
  for (const id of CARS) for (const n of [0, 1, 2, 3]) {
    const V = makeVehicle(carParams(specs[id], tier(n), tune(n / 3))); resetVehicle(V, 0, 0, 0);
    for (const leg of SCRIPT) {
      const G = leg.on ? { at: () => leg.on!, edge: () => -1 } : null, s = Math.sin(V.h), c = Math.cos(V.h), by = V.P.hull.hw + .2, wall = (on: number, off = by): [number, number] => [V.x - c * off + s * on, V.z + s * off + c * on], A = leg.meets === 'car' ? makeAI({ x: V.x + s * 8, z: V.z + c * 8, h: V.h + .4, hold: true }) : null;
      setWallZone(leg.meets === 'wall' ? [[wall(-5), wall(200)]] : leg.meets === 'across' ? [[wall(4, 3), wall(34, -9)]] : []); let hit = 0;
      for (let i = 0; i < Math.round(leg.t / STEP); i++) {
        const I = { ...NO_INPUT, ...leg.I }, shift = i % 60 === 0; I.shiftUp &&= shift; I.shiftDn &&= shift; standOn(V, G, axlesOf(V.P)); stepVehicle(V, I, STEP, !!leg.drift); hit += collideWalls(V); if (A) { hit += collideCar(V, A); stepAI(A, STEP); }
        if (i % 30 === 29) out.push(V.x, V.z, V.h, V.u, V.v, V.w, V.rpm / 100, V.nos, V.boost);
      }
      if (hit > 0) met++;
    }
  }
  return { out, met };
}
const code = (v: string) => hashString(v).toString(36);
/** the files a lap time comes from, without comments and spaces */
const SOURCES = ['physics.ts', 'driver.ts', 'contact.ts', 'surface.ts'], SOURCE_PRINT = '1wza3pd';
const source = () => code(SOURCES.map(f => readFileSync(path.resolve(process.cwd(), 'src/world', f), 'utf8').replace(/\/\*[\s\S]*?\*\/|(^|[^:'"`])\/\/[^\n]*/g, '$1').replace(/\s+/g, '')).join('|'));

describe('the car physics', () => {
  it('does what the code in rules.ts says', () => {
    const { out, met } = drive(), now = code(out.map(q => Math.round(q * 1000) / 1000 + 0).join()); expect(met).toBe(3 * 4 * CARS.length); // every car has met the wall, the other car and the wall across its way
    expect(now, `The cars drive differently. That is a change of rules: set PHYSICS_PRINT in src/world/rules.ts to '${now}'. Every driver's bests up to now are then kept and shown as "Earlier rules", and new ones start. If a release is out with the old value, raise PHYSICS_VERSION in physics.ts too.`).toBe(PHYSICS_PRINT);
  }, 30_000);
  it('has not changed where the script does not look', () => {
    const now = source();
    expect(now, `${SOURCES.join(' or ')} changed. If a lap time can change, the test above should have failed: add a leg to SCRIPT that shows it, and follow what that test then says. If none can, set SOURCE_PRINT here to '${now}'.`).toBe(SOURCE_PRINT);
  });
});
