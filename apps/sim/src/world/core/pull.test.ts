// The foot goes down and the car goes: every car of the game, as a player has it, pulls away on full gas and runs where
// the wheel points, on the road and on the grass beside it. Nothing here compares a figure with a book; it is what
// anybody who sits down and presses the gas expects, and once it was not so (a player's recording, 26 December 2026).
import { mulberry32 } from '@micar/engine';
import { describe, expect, it } from 'vitest';
import { STOCK_CFG, TUNE_DEF, driveSpecFor } from '../data';
import type { DriveOpts } from '../driver';
import { NO_INPUT, type Input, type PerfCfg } from '../physics';
import { axlesOf, standOn, type GroundMap, type SurfaceId } from '../surface';
import { TEST_CARS, makeTestCar } from '../tester';
import type { AssistPreset } from './assists';
import { CoreDriver } from './driver';

const DEG = 180 / Math.PI;
type Def = (typeof TEST_CARS)[number];
const nameOf = (d: Def): string => `${d.make} ${d.model}`;
const every = (id: SurfaceId): GroundMap => ({ at: () => id, edge: () => (id === 'asphalt' ? 99 : -99) });
const parts = (tier: number): PerfCfg => Object.fromEntries(Object.keys(STOCK_CFG.perf).map(k => [k, tier])) as unknown as PerfCfg;

/** A car of the game rolling at `speed` m/s, with every Garage part at a tier, on one kind of ground. */
function car(def: Def, tier: number, id: SurfaceId, speed: number, preset: AssistPreset = 'standard'): (I: Partial<Input>, seconds: number, each?: () => void) => CoreDriver {
  const c = makeTestCar('p', def, 0), spec = driveSpecFor(c);
  const d = new CoreDriver(c, spec, { cfg: { ...STOCK_CFG, perf: parts(tier) }, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 }, { preset });
  const ground = every(id), axles = axlesOf(d.V.P);
  const o: DriveOpts = { drift: false, fuel: () => 100, burn: () => {}, collide: () => 0, ground: V => standOn(V, ground, axles) };
  d.V.nos = 0; d.V.u = speed; d.V.vz = speed;                          // set rolling from outside, as a respawn at speed would be
  const go = (I: Partial<Input>, seconds: number, each?: () => void): CoreDriver => {
    for (let f = 0; f < Math.round(seconds * 60); f++) { d.stepFrame(1 / 60, { ...NO_INPUT, ...I }, o); each?.(); }
    return d;
  };
  go({ fwd: 0.3 }, 0.5);                                               // the wheels catch the road and the box finds its gear
  return go;
}

type Pull = { gained: number; off: number; spun: number };
/** Full gas for some seconds with the wheel straight: m/s gained, the most the car turned by itself after the first second (degrees), and how long its wheels spun past the road by more than half. */
function fullGas(go: ReturnType<typeof car>, seconds: number, each?: () => void): Pull {
  const d = go({}, 0), u0 = d.V.u; let t = 0, h = 0, off = 0, spun = 0;
  go({ fwd: 1 }, seconds, () => {
    t += 1 / 60; if (t < 1) h = d.V.h; else off = Math.max(off, Math.abs(d.V.h - h) * DEG);
    if (d.V.spinR > 0.5 || d.V.spinF > 0.5) spun += 1 / 60;
    each?.();
  });
  return { gained: d.V.u - u0, off, spun };
}

const italia = TEST_CARS.find(d => nameOf(d) === 'Ferrori F458 Italia')!;

describe('the gas pressed after a turn, the wheel let go', () => {
  it('the player\'s own drive: a rear-drive supercar with every part in it pulls straight away, on grass and on the road', () => {
    // As it was: 84 degrees round by itself on grass and 116 on the road, its wheels spinning at the limiter for six seconds.
    for (const [ground, least] of [['grass', 10], ['asphalt', 35]] as const) {
      const go = car(italia, 3, ground, 14); go({ steer: -1 }, 2);
      const r = fullGas(go, 6);
      expect(r.off, ground).toBeLessThan(3);
      expect(r.spun, ground).toBeLessThan(0.5);
      expect(r.gained, ground).toBeGreaterThan(least);
    }
  });

  it('every car in the game, with every part and as it left the factory, on the road and on grass', () => {
    const bad: string[] = [];
    for (const def of TEST_CARS) for (const [tier, ground] of [[3, 'asphalt'], [3, 'grass'], [0, 'grass']] as const) {
      const go = car(def, tier, ground, 14); go({ steer: -1 }, 1);
      const r = fullGas(go, 4);
      if (!(r.off < 4 && r.spun < 1.5 && r.gained > 1.5)) bad.push(`${nameOf(def)}, parts ${tier}, ${ground}: turned ${r.off.toFixed(1)} degrees, wheels spinning ${r.spun.toFixed(1)} s, gained ${r.gained.toFixed(1)} m/s`);
    }
    expect(bad).toEqual([]);
  });
});

describe('with the gas held', () => {
  it('small corrections at 60 and 100 mph leave every car, with every part in it, running straight on', () => {
    const bad: string[] = [];
    for (const def of TEST_CARS) for (const v of [27, 44]) {
      const go = car(def, 3, 'asphalt', v), d = go({ fwd: 1 }, 0.5), u0 = d.V.u;
      if (u0 < v - 2) continue;                                        // it does not go that fast
      go({ fwd: 1, steer: 0.5 }, 0.25); go({ fwd: 1, steer: -0.5 }, 0.25); go({ fwd: 1, steer: 0.5 }, 0.2);
      const r = fullGas(go, 3);
      if (!(r.off < 4 && d.V.u > u0 - 1)) bad.push(`${nameOf(def)} at ${v} m/s: turned ${r.off.toFixed(1)} degrees, ${u0.toFixed(1)} to ${d.V.u.toFixed(1)} m/s`);
    }
    expect(bad).toEqual([]);
  });

  it('and the wheel held still, no car weaves: neither its nose nor its front wheels swing to and fro by themselves', () => {
    // The steering aid and stability control used to fight each other: the front wheels of the car above swung from 1
    // degree left to 8 right every three quarters of a second while the player held the stick at two fifths.
    const bad: string[] = [];
    for (const def of TEST_CARS) {
      const go = car(def, 3, 'asphalt', 22), r: number[] = [], d = go({ fwd: 1, steer: -0.4 }, 1.5);
      go({ fwd: 1, steer: -0.4 }, 3, () => { r.push(d.s.r * DEG); });
      const n = r.length, mid = (n - 1) / 2, mean = r.reduce((a, b) => a + b, 0) / n;
      const slope = r.reduce((a, x, i) => a + (i - mid) * (x - mean), 0) / r.reduce((a, _x, i) => a + (i - mid) ** 2, 0);
      const swing = Math.sqrt(r.reduce((a, x, i) => a + (x - mean - slope * (i - mid)) ** 2, 0) / n);
      if (!(swing < 4)) bad.push(`${nameOf(def)}: its turning swings ${swing.toFixed(1)} degrees a second about its course`);
    }
    expect(bad).toEqual([]);
  });
});

describe('rough driving', () => {
  it('three seconds of anything, then the wheel let go: every car runs straight within a second, and the brakes nobody pressed take next to nothing', () => {
    const bad: string[] = [], KEYS = [-1, -1, 1, 1, 0, 0.5, -0.5, 0.25, -0.25];
    TEST_CARS.forEach((def, i) => {
      const rand = mulberry32(i + 1), tier = i % 3 === 0 ? 0 : 3, ground = i % 4 === 0 ? 'grass' : 'asphalt';
      const go = car(def, tier, ground, 12 + rand() * (ground === 'grass' ? 20 : 38));
      for (let t = 0; t < 3;) {
        const len = 0.1 + 0.9 * rand(), p = rand();
        go({ steer: KEYS[Math.floor(rand() * KEYS.length)], fwd: p < 0.7 ? 1 : p < 0.8 ? 0.4 : 0, back: p > 0.9 ? 1 : p > 0.8 ? 0.5 : 0 }, len); t += len;
      }
      const d = go({}, 0); let braked = 0;
      const off = fullGas(go, 4, () => { for (let k = 0; k < 4; k++) braked += d.s.wheelBrake[k] * Math.abs(d.s.wheelOmega[k]) / 60 / (d.s.model.chassis.mass * Math.max(5, d.s.u)); }).off;
      if (!(off < 8 && braked < 2.5)) bad.push(`${nameOf(def)}, parts ${tier}, ${ground}: turned ${off.toFixed(1)} degrees, braked ${braked.toFixed(1)} m/s`);
    });
    expect(bad).toEqual([]);
  });
});

describe('Pure', () => {
  it('leaves a car without the systems to its driver: full gas in the same supercar spins its wheels', () => {
    const go = car(italia, 3, 'asphalt', 14, 'pure');
    expect(fullGas(go, 3).spun).toBeGreaterThan(1);
  });
});
