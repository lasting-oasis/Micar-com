// The foot goes down and the car goes: every car of the game, as a player has it, pulls away on full gas and runs where
// the wheel points, on the road and on the grass beside it. Nothing here compares a figure with a book; it is what
// anybody who sits down and presses the gas expects, and once it was not so (a player's recording, 26 December 2026).
import { mulberry32 } from '@micar/engine';
import { describe, expect, it } from 'vitest';
import { engineDrive } from '../audio';
import { skidLevel, smokeLevel } from '../carFeel';
import { STOCK_CFG, TUNE_DEF, driveSpecFor } from '../data';
import type { DriveOpts } from '../driver';
import { NO_INPUT, type Input, type PerfCfg } from '../physics';
import { axlesOf, standOn, type GroundMap, type SurfaceId } from '../surface';
import { TEST_CARS, makeTestCar } from '../tester';
import type { AssistPreset } from './assists';
import { CoreDriver } from './driver';

const DEG = 180 / Math.PI;
const BLOWN_S = 1.5;                                                   // strip/events.ts: a drag race's engine is blown past this
type Def = (typeof TEST_CARS)[number];
const nameOf = (d: Def): string => `${d.make} ${d.model}`;
/** One kind of ground everywhere, or, given the line it starts from, only to the right of it with asphalt on the left (the car faces +z, its left is +x). */
type Ground = { id: SurfaceId; from?: number };
const lie = (g: Ground): GroundMap => ({ at: x => (g.from !== undefined && x > g.from ? 'asphalt' : g.id), edge: () => (g.id === 'asphalt' ? 99 : -99) });
const parts = (tier: number): PerfCfg => Object.fromEntries(Object.keys(STOCK_CFG.perf).map(k => [k, tier])) as unknown as PerfCfg;

/** A car of the game rolling at `speed` m/s, with every Garage part at a tier, on one kind of ground. */
function car(def: Def, tier: number, id: SurfaceId | Ground, speed: number, preset: AssistPreset = 'standard'): (I: Partial<Input>, seconds: number, each?: () => void) => CoreDriver {
  const c = makeTestCar('p', def, 0), spec = driveSpecFor(c);
  const d = new CoreDriver(c, spec, { cfg: { ...STOCK_CFG, perf: parts(tier) }, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 }, { preset });
  const ground = lie(typeof id === 'string' ? { id } : id), axles = axlesOf(d.V.P);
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

describe('full gas from a standstill with the wheel held over', () => {
  // As anybody turns round after a crash. The inner and the rear wheels go a shorter way than the outer front one, but are geared to
  // it; traction control took that for wheelspin and held the engine back at walking pace, and so did Casual's easing of the gas. In
  // five seconds the slowest cars covered 6 m on the road, 2 m on grass and 1 m on gravel; now 18, 13 and 4 m.
  it.each(['standard', 'casual'] as const)('gets every car going, on the road, on grass and on gravel (%s)', preset => {
    for (const [id, least, half] of [['asphalt', 14, 24], ['grass', 9, 15], ['gravel', 3, 11]] as const) {
      const slow: string[] = [], ways: number[] = [];
      for (const [i, def] of TEST_CARS.entries()) {
        if (i % 6 !== (id === 'asphalt' ? 0 : id === 'grass' ? 2 : 4)) continue;
        for (const tier of [0, 3]) {
          const go = car(def, tier, id, 0, preset), d = go({}, 0); let way = 0;
          go({ fwd: 1, steer: i % 4 < 2 ? 1 : -1 }, 5, () => { way += Math.hypot(d.V.u, d.V.v) / 60; });
          ways.push(way); if (way < least) slow.push(`${nameOf(def)}, parts ${tier}: ${way.toFixed(1)} m`);
        }
      }
      ways.sort((a, b) => a - b);
      expect(slow, id).toEqual([]);
      expect(ways[ways.length >> 1], id).toBeGreaterThan(half);
    }
  });
});

describe('full gas in a tight turn', () => {
  it('keeps every four-wheel drive going: into it at 10 to 14 mph, two seconds later it does 10 at least', () => {
    // On the keys, the wheel hard over. With every part in them half of these were down to 8 or 9: the front wheels go much the longest way, and
    // traction control took the others for spinning, cut the engine and put a brake on. Weaving on the keys after a crash, some never got away from there.
    const slow: string[] = []; let cars = 0;
    TEST_CARS.forEach((def, i) => { if (i % 3) return; for (const tier of [0, 3]) {
      const go = car(def, tier, 'asphalt', 6.3), d = go({}, 0); if (d.V.P.drive !== 'AWD') return;
      const lock = i % 2 ? 1 : -1; go({ fwd: 0.3, steer: lock }, 1); const u = d.V.u; go({ fwd: 1, steer: lock }, 2); cars++;
      if (d.V.u < 4.5) slow.push(`${nameOf(def)}, parts ${tier}: ${(u * 2.237).toFixed(0)} to ${(d.V.u * 2.237).toFixed(0)} mph`);
    } });
    expect(cars).toBeGreaterThan(60); expect(slow).toEqual([]);
  });
});

describe('full gas in an ordinary bend', () => {
  it.each(['standard', 'casual'] as const)('spins no wheel: no smoke, and no black marks for longer than a moment (%s)', preset => {
    // 30 mph, the wheel half over. With the wheels judged at this speed as they are at a walk, 354 of the 380 cars smoked all through it.
    const smoky: string[] = [];
    TEST_CARS.forEach((def, i) => { if (i % 5 !== 2) return; for (const tier of [0, 3]) {
      const go = car(def, tier, 'asphalt', 13.4, preset), d = go({ fwd: 0.3, steer: 0.5 }, 1); let smoke = 0, marks = 0, n = 0;
      go({ fwd: 1, steer: 0.5 }, 2, () => { n++; smoke += smokeLevel(d.V); if (skidLevel(d.V) > 0) marks += 1 / 60; });
      if (smoke / n > 0.3 || marks > 0.5) smoky.push(`${nameOf(def)}, parts ${tier}: ${(smoke / n).toFixed(2)}, ${marks.toFixed(1)} s`);
    } });
    expect(smoky).toEqual([]);
  });
});

describe('backing up at full gas with the wheel held over', () => {
  it('whips no car round on grass: it backs up in a bend', () => {
    // Every third car for four seconds, on 60% of the lock and on all of it. With the wheels judged backing up as they are pulling away, a third of the front-drive cars turned at up to 120 degrees a second.
    const bad: string[] = [];
    TEST_CARS.forEach((def, i) => { if (i % 3) return; for (const [tier, most] of [[0, 110], [3, 75]] as const) for (const lock of [0.6, 1]) {
      const go = car(def, tier, 'grass', 0.01), d = go({}, 0); let w = 0; go({ back: 1, steer: i % 2 ? lock : -lock }, 4.2, () => { w = Math.max(w, Math.abs(d.V.w) * DEG); });
      const speed = Math.hypot(d.V.u, d.V.v);
      if (!(w < most && speed > 1.5)) bad.push(`${nameOf(def)}, parts ${tier}, lock ${lock}: ${w.toFixed(0)} degrees a second, ${speed.toFixed(1)} m/s`);
    } });
    expect(bad).toEqual([]);
  });
});

describe('knocked askew with the foot down', () => {
  it('on gravel most rear-drive cars still come straight again, the wheel let go', () => {
    // Turning at 90 degrees a second and sliding, as after a hit at 35 or 60 mph. Before 26 December two in three went right round.
    let runs = 0, round = 0;
    TEST_CARS.forEach((def, i) => { if (i % 5) return; for (const tier of [0, 3]) for (const speed of [15.6, 26.8]) {
      const go = car(def, tier, 'gravel', speed), d = go({}, 0); if (d.V.P.drive !== 'RWD') return; d.V.w = 1.6; d.V.v = -3; let back = false;
      go({ fwd: 1 }, 4, () => { if (d.V.u < 0 && Math.hypot(d.V.u, d.V.v) > 2.5) back = true; }); runs++; if (back) round++;
    } });
    expect(runs).toBeGreaterThan(100); expect(round / runs).toBeLessThan(0.2);
  });
});

describe('full gas in a gravel trap', () => {
  it.each(['standard', 'casual'] as const)('drives every car out of it: 11 mph after ten seconds, as it left the factory and with every part (%s)', preset => {
    // These crawled at 3 to 10 mph with the pedal down: traction control aimed for the slip of a hard road, too little for loose ground.
    const crawled = ['Porshe Panamara', 'Minni Kooper', 'Cadillax ATZ-V', 'Infinidi QZ30', 'Mitsubashi Owtlander', 'Minni Clubmann'];
    const stuck: string[] = [];
    for (const [i, def] of TEST_CARS.entries()) {
      if (i % 8 !== 3 && !crawled.includes(nameOf(def))) continue;
      for (const tier of [0, 3]) { const d = car(def, tier, 'gravel', 0, preset)({ fwd: 1 }, 10); if (d.V.u < 5) stuck.push(`${nameOf(def)}, parts ${tier}: ${d.V.u.toFixed(1)} m/s`); }
    }
    expect(stuck).toEqual([]);
  });
});

describe('full brakes with two wheels off the road and no hand on the wheel', () => {
  // The steering aid's hold against the pull was read as the driver's, and let more of the pull through: at 63 mph with two
  // wheels on gravel 125 of 127 cars with every part in them came round by more than 10 degrees, and half of those by more than 30.
  it('stop every car about where it was pointing, the loose side gravel or grass', () => {
    for (const id of ['gravel', 'grass'] as const) {
      const wild: string[] = []; let n = 0, most = 0;
      for (const [i, def] of TEST_CARS.entries()) {
        if (i % 5 !== (id === 'grass' ? 1 : 0)) continue;
        const ground: Ground = { id: 'asphalt' }, go = car(def, 3, ground, 28), d = go({}, 0), x = d.V.x; ground.id = id; ground.from = x;
        go({ fwd: 0.3 }, 0.3); const h = d.V.h; let off = 0;
        for (let t = 0; t < 8 && d.V.u > 0.8; t++) go({ back: 1 }, 1, () => { if (d.V.u > 0.8) off = Math.max(off, Math.abs(d.V.h - h) * DEG); });
        n++; most = Math.max(most, off); if (off > 12) wild.push(`${nameOf(def)} ${off.toFixed(0)}`);
      }
      expect(n).toBeGreaterThan(70); expect(wild, `${id}, worst ${most.toFixed(1)}`).toEqual([]);
    }
  });
});

describe('the rev limiter', () => {
  it('in top gear never ends a drag race: there is no gear left to take, and it is still heard; held in a gear below, it does', () => {
    // Eleven cars with every part in them ran into it in their last gear on the half mile, and the race was over: "Engine blown".
    const rx = TEST_CARS.find(d => nameOf(d) === 'Mazdo RZ-8')!, top = car(rx, 3, 'asphalt', 66)({ fwd: 1 }, 8);
    expect(top.V.gear).toBe(top.s.model.driveline.gears.length); expect(top.V.rpm).toBeGreaterThan(top.V.P.redline + 100);
    expect(top.V.overRev).toBeLessThan(BLOWN_S); expect(engineDrive(top.V).limit).toBe(1);
    const mustang = TEST_CARS.find(d => nameOf(d) === 'Ford Mustang')!, first = car(mustang, 3, 'asphalt', 3)({ fwd: 1, manual: true }, 8);
    expect(first.V.gear).toBe(1); expect(first.V.overRev).toBeGreaterThan(BLOWN_S);
  });

  it('nor in reverse, nor in a box without steps, whatever is fitted: neither has a gear to change up to', () => {
    // Holding the brake key after the green blew every petrol car's engine backwards; a tuned Nizzan Kube on Pure went 16 mph off the line.
    const bad: string[] = [];
    TEST_CARS.forEach((def, i) => { if (i % 12) return; const d = car(def, 0, 'asphalt', 0)({ back: 1, manual: true }, 9); if (d.V.gear !== -1 || d.V.overRev > BLOWN_S) bad.push(`${nameOf(def)} backwards: gear ${d.V.gear}, ${d.V.overRev.toFixed(1)}`); });
    let boxes = 0;
    for (const def of TEST_CARS) {
      const c = makeTestCar('p', def, 0), perf = { ...STOCK_CFG.perf, engine: 3, ecu: 3, turbo: 3, nos: 3 } as PerfCfg;
      const d = new CoreDriver(c, driveSpecFor(c), { cfg: { ...STOCK_CFG, perf }, tune: { ...TUNE_DEF, turbo: 1, nitrous: 1, gears: 1 } }, { x: 0, z: 0, h: 0 }, { preset: 'pure' }), box = d.s.model.driveline.transmission;
      if (box !== 'cvt' && box !== 'ecvt') continue;
      boxes++; let most = 0; const o: DriveOpts = { drift: false, fuel: () => 100, burn: () => {}, collide: () => 0, ground: V => standOn(V, lie({ id: 'asphalt' }), axlesOf(V.P)) };
      for (let f = 0; f < 30 * 60; f++) { d.stepFrame(1 / 60, { ...NO_INPUT, fwd: 1, nos: true }, o); most = Math.max(most, d.V.overRev); }
      if (most > BLOWN_S) bad.push(`${nameOf(def)}: ${most.toFixed(1)}`);
    }
    expect(boxes).toBeGreaterThan(20); expect(bad).toEqual([]);
  });
});

describe('Pure', () => {
  it('leaves a car without the systems to its driver: full gas in the same supercar spins its wheels', () => {
    const go = car(italia, 3, 'asphalt', 14, 'pure');
    expect(fullGas(go, 3).spun).toBeGreaterThan(1);
  });
});
