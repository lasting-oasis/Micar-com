import { describe, expect, it } from 'vitest';
import { FLEET_SPECS, STOCK_CFG, TUNE_DEF } from './data';
import { carParams, makeVehicle, NO_INPUT, NOS_REARM, NOS_REST, resetVehicle, startVehicle, stepVehicle, torqueAt, type Input, type PerfCfg, type Vehicle } from './physics';

const DT = 1 / 120;
const car = (nos: 0 | 1 | 2 | 3 = 1): Vehicle => makeVehicle(carParams(FLEET_SPECS.ronin, { ...STOCK_CFG.perf, nos } as PerfCfg, TUNE_DEF));
const at = (o: Partial<Input>): Input => ({ ...NO_INPUT, ...o });
/** Hold the pedal for `seconds`, the bottle's button down while `held(V, t)`; seconds of flow, distance and how often it fired. */
function pull(V: Vehicle, seconds: number, held: (V: Vehicle, t: number) => boolean, dt = DT) {
  let flow = 0, n = Math.round(seconds / dt); const fires0 = V.nosFires;
  for (let i = 0; i < n; i++) { const was = V.nos; stepVehicle(V, at({ fwd: 1, nos: held(V, i * dt) }), dt, false); if (V.nosOn) flow += was - V.nos; }
  return { flow, z: V.z, fires: V.nosFires - fires0 };
}

describe('nitrous is paid for by the second', () => {
  // the review: held for 25 s it was active 15.8 s on a 4 s bottle and gained 45.4 m over letting go when empty
  it('holding the button on an empty bottle gains nothing over letting go of it', () => {
    for (const tier of [1, 2, 3] as const) {
      const held = pull(car(tier), 25, () => true);
      let spent = false; const released = pull(car(tier), 25, V => { if (V.nosDry) spent = true; return !spent; });
      expect(held.z).toBeCloseTo(released.z, 6);
      expect(held.flow).toBeCloseTo(car(tier).P.nos.cap, 9); expect(held.fires).toBe(1);
      expect(held.z - pull(car(tier), 25, () => false).z).toBeGreaterThan(10 * tier); // and a bottle is still worth having
    }
  });

  it('the last of the charge pushes only as long as it lasts', () => {
    const push = (nos: number): number => { const V = car(); for (let i = 0; i < 240; i++) stepVehicle(V, at({ fwd: 1 }), DT, false); V.nos = nos; stepVehicle(V, at({ fwd: 1, nos: true }), DT, false); return V.Fdrive; };
    const none = push(0), full = push(1), half = push(DT / 2), crumb = push(DT / 1000);
    expect((full - none) / none).toBeCloseTo(car().P.nos.pow, 9);
    expect((half - none) / (full - none)).toBeCloseTo(.5, 9);
    expect((crumb - none) / (full - none)).toBeCloseTo(.001, 9);
  });

  it('uses the same charge for the same pull whatever the step', () => {
    for (const dt of [1 / 30, 1 / 60, 1 / 120, 1 / 240]) expect(pull(car(2), 20, () => true, dt).flow).toBeCloseTo(6, 6);
  });

  it('an empty bottle fires again only after the button is let go and a quarter of it is back', () => {
    const V = car(), cap = V.P.nos.cap; pull(V, 10, () => true);
    expect([V.nosDry, V.nosOn]).toEqual([true, false]);
    pull(V, 60, () => true); // held all along: it has refilled, and still does not fire
    expect(V.nosDry).toBe(true); expect(V.nos).toBeCloseTo(cap, 6);
    const W = car(); pull(W, 10, () => true); const t0 = W.nos;
    pull(W, 2, () => false); expect(W.nos).toBeGreaterThan(t0); expect(W.nosDry).toBe(true);
    expect(pull(W, .5, () => true).flow).toBe(0); // let go, but not yet a quarter back
    const wait = cap * NOS_REARM / W.P.nos.regen; pull(W, wait + NOS_REST, () => false);
    expect(W.nos).toBeGreaterThanOrEqual(cap * NOS_REARM); expect(W.nosDry).toBe(false);
    expect(pull(W, .5, () => true).flow).toBeCloseTo(.5, 6);
  });

  it('a bottle that has not run out can be used again at once, and refills only when it has rested', () => {
    const V = car(3), cap = V.P.nos.cap; pull(V, 2, () => true); const left = V.nos;
    expect(left).toBeLessThan(cap); pull(V, NOS_REST - .05, () => false); expect(V.nos).toBe(left);
    V.shift = 0; expect(pull(V, DT, () => true).flow).toBeCloseTo(DT, 9); // no wait: the very next step
    pull(V, NOS_REST + 5, () => false); expect(V.nos).toBeCloseTo(left - DT + 5 * V.P.nos.regen, 2);
  });

  it('does not refill or fire anew at a gear change in the middle of a pull', () => {
    const V = car(3); let shifts = 0, last = 1;
    for (let i = 0; i < 120 * 7; i++) { const before = V.nos; stepVehicle(V, at({ fwd: 1, nos: true }), DT, false); expect(V.nos).toBeLessThanOrEqual(before); if (V.gear !== last) { shifts++; last = V.gear; } }
    expect(shifts).toBeGreaterThan(1); expect(V.nosFires).toBe(1);
    for (let i = 0; i < 60; i++) stepVehicle(V, at({ fwd: 1 }), DT, false);
    stepVehicle(V, at({ fwd: 1, nos: true }), DT, false); expect(V.nosFires).toBe(2); // let go and pressed again: a new one
  });

  it('a car without a bottle never fires, and a car whose bottle was taken off holds nothing', () => {
    const V = car(0); expect(pull(V, 3, () => true)).toMatchObject({ flow: 0, fires: 0 }); expect(V.nosOn).toBe(false); expect(V.nos).toBe(0);
  });
});

describe('put somewhere, and started', () => {
  /** Every number, flag and spring of a car changed from what a new one has. */
  const used = (): Vehicle => {
    const V = car(2); for (let i = 0; i < 600; i++) stepVehicle(V, at({ fwd: 1, steer: .3, nos: i > 300 }), DT, false);
    const o = V as unknown as Record<string, unknown>;
    for (const k of Object.keys(o)) { if (k === 'P' || k === 'hyd') continue; if (typeof o[k] === 'number') o[k] = (o[k] as number) + .7; else if (typeof o[k] === 'boolean') o[k] = !o[k]; }
    V.gear = 4; V.nos = 1.5; V.nosDry = true; V.nosFires = 9; V.perfectN = 2; V.perfectT = .8; V.revHold = .2; V.placed = 3;
    for (const k of Object.keys(V.hyd) as (keyof Vehicle['hyd'])[]) V.hyd[k] = .4;
    V.on.fill('gravel'); Object.assign(V.ground, { f: .5, r: .5, drag: .15 });
    return V;
  };
  /** the fields in which `a` differs from a car fresh from the factory standing at the same place */
  const left = (a: Vehicle): string[] => { const b = makeVehicle(a.P); b.x = a.x; b.z = a.z; b.h = a.h; return Object.keys(a).filter(k => k !== 'P' && JSON.stringify(a[k as keyof Vehicle]) !== JSON.stringify(b[k as keyof Vehicle])).sort(); };

  it('a start leaves nothing of the run before it: a new car with a full bottle, its lights as the driver set them', () => {
    const V = used(); startVehicle(V, 3, 4, 1);
    expect(left(V)).toEqual(['high', 'lights', 'odo', 'placed']);
    expect([V.x, V.z, V.h, V.nos, V.nosDry, V.perfectN, V.perfectT, V.revHold]).toEqual([3, 4, 1, V.P.nos.cap, false, 0, 0, 0]);
  });
  it('a tow back to the road keeps the charge that is left and the run\'s count, and nothing that moves the car', () => {
    const V = used(); resetVehicle(V, 3, 4, 1);
    expect(left(V)).toEqual(['high', 'lights', 'nos', 'nosDry', 'nosFires', 'nosFree', 'odo', 'perfectN', 'placed', 'top']);
    expect([V.nos, V.nosDry, V.nosFree, V.perfectN]).toEqual([1.5, true, false, 2]); // a spent bottle still wants the button let go
    expect([V.perfectT, V.revHold, V.shift, V.bov, V.boost]).toEqual([0, 0, 0, 0, 0]);
  });
  it('a tow is no way to refill the bottle', () => {
    const V = car(); pull(V, 10, () => true); const n = V.nos; for (let i = 0; i < 5; i++) resetVehicle(V, 0, 0, 0);
    expect(V.nos).toBe(n); expect(pull(V, 1, () => true).flow).toBe(0);
  });
  it('a start twice in a row, or after any run, drives exactly the same', () => {
    const go = (V: Vehicle): number[] => { startVehicle(V, 0, 0, 0); for (let i = 0; i < 1200; i++) stepVehicle(V, at({ fwd: 1, steer: Math.sin(i / 90) * .4, nos: i % 400 > 200 }), DT, false); return [V.x, V.z, V.h, V.u, V.v, V.w, V.rpm, V.gear, V.nos]; };
    expect(go(used())).toEqual(go(car(2)));
  });
  it('counts every time it is put somewhere, so that whatever follows the car can start again too', () => {
    const V = car(); const n = V.placed; resetVehicle(V, 0, 0, 0); startVehicle(V, 0, 0, 0); expect(V.placed).toBe(n + 2);
  });
  it('the torque curve itself is untouched', () => { const P = car().P; expect(torqueAt(P, 5000, 0)).toBeGreaterThan(0); });
});
