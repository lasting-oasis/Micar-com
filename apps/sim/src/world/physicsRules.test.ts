import { describe, expect, it } from 'vitest';
import { FLEET_SPECS, STOCK_CFG, TUNE_DEF } from './data';
import { STEP } from './driver';
import { baselines, stock } from './lab/cars';
import { NO_INPUT, carParams, makeVehicle, motorTorque, simStats, stepVehicle, torqueAt, type Input, type Motor, type Params, type PerfCfg, type Vehicle, type VehicleSpec } from './physics';
import { SURFACES, type SurfaceId } from './surface';
import { RECORDS, recordSpec, type RecordFit } from './vehicleRecords';
import table from './vehicles.json';

/** the researched cars as the game has them */
const researched = () => RECORDS.map(r => ({ name: r.id, spec: recordSpec(r, (table.records as unknown as Record<string, { fit: RecordFit }>)[r.id].fit) }));
const MPH = .44704, QUARTER = 402.336, DEG = 180 / Math.PI, FLAT = { ...NO_INPUT, fwd: 1 };
/** A standing start: the time to 60 mph and over a quarter mile. `steer`: the wheel, by the time. */
function run(P: Params, drift = false, steer: (t: number) => number = () => 0): { t60: number; quarter: number } {
  const V = makeVehicle(P); let t60 = NaN, i = 0; for (; V.odo < QUARTER && i < 60 / STEP; i++) { stepVehicle(V, { ...FLAT, steer: steer(i * STEP) }, STEP, drift); if (Number.isNaN(t60) && V.u >= 60 * MPH) t60 = i * STEP; }
  return { t60, quarter: i * STEP };
}
/** the highest speed of a car flat out for two minutes (m/s) */
const highest = (P: Params): number => { const V = makeVehicle(P); let most = 0; for (let i = 0; i < 120 / STEP; i++) { stepVehicle(V, FLAT, STEP, false); most = Math.max(most, V.u); } return most; };

describe('a speed limiter', () => {
  it('holds every car that has figures to its listed top speed, and changes nothing below it', () => {
    const cars = baselines().filter(c => !c.fleet); expect(cars).toHaveLength(36);
    for (const c of cars) {
      const P = stock(c.spec), top = highest(P), listed = c.listed.topSpeedMph * MPH;
      expect(top, c.name).toBeLessThanOrEqual(listed + .5 * MPH); expect(top, c.name).toBeGreaterThan(listed - MPH);
      const free = run({ ...P, vmax: Infinity }), held = run(P); if (free.quarter < 60 && listed > 120 * MPH) expect(Math.abs(held.quarter - free.quarter), c.name).toBeLessThan(.001);
      expect(held.t60, c.name).toBe(free.t60);
    }
  });
  it('is lifted by an ECU tune, and no rental has one', () => {
    const f150 = baselines().find(c => c.name === 'Ford F-150')!; expect(highest(stock(f150.spec, { ...STOCK_CFG.perf, ecu: 1 }))).toBeGreaterThan(110 * MPH);
    for (const s of Object.values(FLEET_SPECS)) expect(stock(s).vmax).toBe(Infinity);
  });
});

describe('the drift switch', () => {
  it('is never a faster car, held straight or weaving', () => {
    const quicker: string[] = [];
    for (const c of baselines()) {
      const P = stock(c.spec), weave = (t: number) => .15 * Math.sin(4 * t);
      if (run(P, true).quarter < run(P).quarter - .005) quicker.push(c.name + ' straight'); if (run(P, true, weave).quarter < run(P, false, weave).quarter - .02) quicker.push(c.name + ' weaving');
    }
    expect(quicker).toEqual([]);
  });
  it('nor off the line, however the wheel is worked at walking pace', () => {
    const quicker: string[] = [];
    for (const c of baselines()) for (const [name, wheel] of [['weaving', (t: number) => t < 3 ? .5 * Math.sin(5 * t) : 0], ['tapping', (t: number) => t < 3 ? (Math.floor(t * 3) % 2 ? .35 : -.35) : 0]] as const) {
      const P = stock(c.spec); if (run(P, true, wheel).quarter < run(P, false, wheel).quarter - .02) quicker.push(`${c.name} ${name}`);
    }
    expect(quicker).toEqual([]);
  });
  /** seconds above 12 degrees of slip in four: a pull on the hand brake into a corner, then the wheel answering the slide */
  const slid = (P: Params, thr: number): number => {
    const V = makeVehicle(P); V.u = V.vz = 18; V.gear = 2; let t = 0;
    for (let i = 0; i < 480; i++) { const hb = i > 24 && i < 66; stepVehicle(V, { ...NO_INPUT, fwd: hb ? 0 : thr, steer: i < 66 ? .8 : Math.max(-1, Math.min(1, .8 - Math.abs(V.beta) * 1.2)), hb }, STEP, true); if (Math.abs(V.beta) * DEG > 12 && V.u > 4) t += STEP; }
    return t;
  };
  it('still lets a rear-drive car hold a slide', () => { const P = stock(FLEET_SPECS.ronin); expect(slid(P, .6)).toBeGreaterThan(1.5); expect(slid(P, 1)).toBeGreaterThan(1.5); });
});

describe('both pedals at once', () => {
  it('a touch of the brake at full throttle takes a little off the launch, and never adds to it: the tyres that pull are not held to the road by the brakes', () => {
    const gone = (P: Params, back: number): number => { const V = makeVehicle(P); for (let i = 0; i < 3 / STEP; i++) stepVehicle(V, { ...FLAT, back }, STEP, false); return V.odo; }, further: string[] = [];
    for (const c of [...baselines(), ...researched()]) for (const brakes of [0, 3] as const) { const P = stock(c.spec, { ...STOCK_CFG.perf, brakes }), plain = gone(P, 0); for (const touch of [.051, .1, .2, .4]) if (gone(P, touch) > plain) further.push(`${c.name} ${brakes} ${touch}`); }
    expect(further).toEqual([]);
  });
});

describe('what the wheels stand on', () => {
  const on = (V: Vehicle, s: SurfaceId): void => { V.on.fill(s); const S = SURFACES[s]; V.ground.f = V.ground.r = S.grip; V.ground.drag = S.drag; };
  it('a car that stops shorter than its corners would say does so on the hard ground: grass and gravel give way under any tyre, and any brakes', () => {
    for (const c of researched().filter(c => c.spec.stop! > 1)) {
      const P = stock(c.spec), better = stock(c.spec, { ...STOCK_CFG.perf, brakes: 3 }), plain = (Q: Params): Params => ({ ...Q, stop: 1 });
      for (const s of ['grass', 'gravel'] as const) for (const Q of [P, better]) expect(stop(Q, s), `${c.name} ${s}`).toBeCloseTo(stop(plain(Q), s), 9);
      for (const s of ['asphalt', 'kerb'] as const) expect(1 - stop(P, s) / stop(plain(P), s), `${c.name} ${s}`).toBeGreaterThan(.05);
    }
  });
  const stop = (P: Params, s: SurfaceId): number => { const V = makeVehicle(P); on(V, s); V.u = V.vz = 60 * MPH; V.gear = P.gears.length; for (let i = 0; i < 20 / STEP && V.u > 0; i++) stepVehicle(V, { ...NO_INPUT, back: V.u > 1 ? 1 : .2 }, STEP, false); return V.odo; };
  it('a car stops longer the less a surface grips, and every car leaves every surface under its own power and reverses off it', () => {
    for (const c of baselines()) {
      const P = stock(c.spec); expect(stop(P, 'kerb'), c.name).toBeGreaterThan(stop(P, 'asphalt')); expect(stop(P, 'grass'), c.name).toBeGreaterThan(stop(P, 'kerb'));
      for (const s of ['grass', 'gravel'] as const) for (const I of [FLAT, { ...NO_INPUT, back: 1 }]) { const V = makeVehicle(P); for (let i = 0; i < 12 / STEP; i++) { on(V, s); stepVehicle(V, I, STEP, false); } expect(Math.abs(V.u), `${c.name} on ${s}`).toBeGreaterThan(I.back ? 1.5 : 5); }
    }
  });
});

describe('an electric car', () => {
  const M: Motor = { nm: 493, kW: 324, maxRpm: 18000, regenG: .2, regenKW: 85 };
  const car: VehicleSpec = { ...FLEET_SPECS.tsubasa, id: 'ev', name: 'EV', mass: 1903, gears: [1], fin: 9.03, r: .334, vmax: 125 * MPH, motor: M };
  const FULL: PerfCfg = { engine: 0, ecu: 0, turbo: 3, trans: 3, susp: 0, nos: 3, tires: 0, brakes: 0, weight: 0 };
  const P = carParams(car, STOCK_CFG.perf, TUNE_DEF);
  const drive = (V: Vehicle, I: Input, s: number, each?: () => void): void => { for (let i = 0; i < s / STEP; i++) { stepVehicle(V, I, STEP, false); each?.(); } };

  it('never makes more than its torque or its power', () => {
    for (let i = 0; i <= 200; i++) { const rpm = i * M.maxRpm / 200, T = motorTorque(M, rpm); expect(T).toBeLessThanOrEqual(M.nm * 1.001); expect(T * rpm * Math.PI / 30).toBeLessThanOrEqual(M.kW * 1001); expect(torqueAt(P, rpm, 0)).toBe(T); }
    expect(motorTorque(M, M.maxRpm)).toBe(0);
  });
  it('has one gear: nothing is shifted, boosted, over-revved or scored on the way to its limit, whatever is pressed', () => {
    const V = makeVehicle(P); let load = 0;
    drive(V, { ...FLAT, manual: true, shiftUp: true, nos: true }, 40, () => { expect([V.gear, V.shift, V.boost, V.bov, V.overRev, V.perfectT, V.nosOn]).toEqual([1, 0, 0, 0, 0, 0, false]); load = Math.max(load, V.mot); });
    expect(V.u / MPH).toBeGreaterThan(124); expect(V.u / MPH).toBeLessThan(126); expect(load).toBeCloseTo(1, 3); expect(V.blown).toBe(false);
  });
  it('slows as the pedal is lifted, gives back less and less below walking pace, and never rolls backwards', () => {
    const V = makeVehicle(P); V.u = V.vz = 30; drive(V, NO_INPUT, .5); const u = V.u; drive(V, NO_INPUT, .5); expect(V.mot).toBeLessThan(0); const g = (u - V.u) / .5 / 9.81; expect(g).toBeGreaterThan(.1); expect(g).toBeLessThan(.3);
    let was = V.Fdrive, jump = 0; drive(V, NO_INPUT, 60, () => { jump = Math.max(jump, Math.abs(V.Fdrive - was) / P.mass); was = V.Fdrive; expect(V.u).toBeGreaterThanOrEqual(0); });
    expect(V.u).toBeLessThan(.5); expect(V.mot).toBeCloseTo(0, 9); expect(jump).toBeLessThan(.02);
  });
  it('reverses by the brake pedal, slowly, and comes out of it by the other', () => {
    const V = makeVehicle(P); drive(V, { ...NO_INPUT, back: 1 }, 6); expect(V.gear).toBe(-1); expect(V.u).toBeLessThan(-6); expect(V.u).toBeGreaterThan(-9.5);
    drive(V, FLAT, 6); expect(V.gear).toBe(1); expect(V.u).toBeGreaterThan(10);
  });
  it('gains nothing from parts that do not fit it: a turbo, a gearbox, a final drive, nitrous', () => {
    const Q = carParams(car, FULL, { ...TUNE_DEF, gears: 1, turbo: 1, nitrous: 1 }); expect([Q.turbo, Q.nos.cap, Q.gears, Q.fin]).toEqual([null, 0, [1], 9.03]);
    expect(run(Q)).toEqual(run(P)); expect(run(carParams(car, { ...STOCK_CFG.perf, engine: 3 }, TUNE_DEF)).t60).toBeLessThan(run(P).t60);
  });
  it('shows its power on the dyno', () => { expect(simStats(P).hp).toBeGreaterThan(420); expect(simStats(P).hp).toBeLessThan(440); });
});
