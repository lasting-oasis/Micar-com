// The handling tests every change has to pass, on every researched car: a panic stop with one side on a slippery road,
// a lane change, a reverse turn, kerbs and crests, wet and loose ground, a long hot race and cars that touch. They ask
// what a test driver would: does it stay controllable, does it settle, and are the trades the right way round.
import { describe, expect, it } from 'vitest';
import type { Controls, SurfaceSample, VehicleModel, VehicleState, WorldQuery } from './types';
import { setRolling } from './bench';
import { collide, draftBehind } from './contact';
import type { Hull } from './contact';
import { SHEETS } from './data/sheets';
import { fixtureModel, fixtureTyre } from './fixtures';
import { proofSheet } from './golden';
import { G } from './math';
import { resolveModel } from './resolve';
import { wheelTravel } from './ride';
import { FLAT, createSurfaceSample, defaultControls } from './state';
import { SURFACE, setSurface, surfaceGrip } from './surfaces';
import type { SurfaceName } from './surfaces';
import { createVehicle, step, stepWith } from './vehicle';
import { SMOKE_FROM, SMOKE_SPAN, conditionGrip, fade, setWear } from './wear';

const DEG = 180 / Math.PI;
const CARS = SHEETS.map(s => ({ id: s.id, model: resolveModel(s).model }));
const on = (name: SurfaceName): WorldQuery => ({ surfaceAt(_x, _y, o) { setSurface(o, name); } });
const heights = (f: (x: number, y: number) => number): WorldQuery => ({ surfaceAt(x, y, o) { setSurface(o, 'asphalt'); o.height = f(x, y); } });
function rolling(m: VehicleModel, v: number): VehicleState { const s = createVehicle(m); setRolling(s, v, 0); return s; }
function hold(s: VehicleState, v: number, c: Controls): void { const t = (v - s.u) * 0.5; c.throttle = t > 0 ? Math.min(1, t) : 0; }
const total = (s: VehicleState): number => s.wheelLoad[0] + s.wheelLoad[1] + s.wheelLoad[2] + s.wheelLoad[3];

/** A full stop: how far, the most it turned and how far it left its line. The driver steers against the turn, or holds the wheel still. */
function stop(m: VehicleModel, world: WorldQuery, steers: boolean, v = 27, abs = true): { distance: number; yaw: number; off: number } {
  const s = rolling(m, v), c = defaultControls(); c.brake = 1; c.abs = abs;
  let yaw = 0, most = 0, off = 0;
  for (let i = 0; i < 6000 && s.u > 0.3; i++) {
    c.steer = steers ? Math.max(-1, Math.min(1, -(2.5 * yaw + 0.5 * s.r + 0.05 * s.y))) : 0;
    step(s, c, world);
    yaw += s.r / 120; most = Math.max(most, Math.abs(yaw)); off = Math.max(off, Math.abs(s.y));
  }
  return { distance: s.distance, yaw: most * DEG, off };
}
const SPLIT: WorldQuery = { surfaceAt(_x, y, o) { setSurface(o, 'asphalt'); if (y <= 0) o.grip = 0.4; } };
const MIRRORED: WorldQuery = { surfaceAt(_x, y, o) { setSurface(o, 'asphalt'); if (y >= 0) o.grip = 0.4; } };
const LOW: WorldQuery = { surfaceAt(_x, _y, o) { setSurface(o, 'asphalt'); o.grip = 0.4; } };

describe('a panic stop with one side slippery', () => {
  it.each(CARS)('$id: hands off it turns no more than 15 degrees; a driver keeps it in its lane', ({ model }) => {
    const free = stop(model, SPLIT, false), driven = stop(model, SPLIT, true);
    expect(free.yaw).toBeLessThan(15);
    expect(driven.yaw).toBeLessThan(7);
    expect(driven.off).toBeLessThan(0.6);
    // It uses what the good side gives: well short of a stop with both sides slippery, longer than a dry one.
    const dry = stop(model, FLAT, false).distance, low = stop(model, LOW, false).distance;
    expect(driven.distance).toBeLessThan(0.8 * low);
    expect(driven.distance).toBeGreaterThan(dry);
  });
  it('is the same either way round, and costs a dry stop nothing', () => {
    const m = CARS[0].model;
    expect(stop(m, MIRRORED, false).yaw).toBeCloseTo(stop(m, SPLIT, false).yaw, 6);
    const s = rolling(m, 27), c = defaultControls(); c.brake = 1;
    for (let i = 0; i < 300; i++) { step(s, c, FLAT); expect(s.absSplit).toBe(0); }
  });
});

describe('a lane change and a reverse turn', () => {
  it.each(CARS)('$id: a lane change at 55 mph settles straight', ({ model }) => {
    const s = rolling(model, 25), c = defaultControls();
    let peak = 0;
    for (let i = 0; i < 480; i++) { c.steer = i < 60 ? 0.12 : i < 120 ? -0.12 : 0; hold(s, 25, c); step(s, c, FLAT); peak = Math.max(peak, Math.abs(s.r)); }
    expect(peak * DEG).toBeGreaterThan(5);
    expect(Math.abs(s.r) * DEG).toBeLessThan(0.3);
    expect(Math.abs(s.v)).toBeLessThan(0.1);
  });
  it.each(CARS)('$id: reversing with the wheel to the left swings the tail left', ({ model }) => {
    const s = createVehicle(model), c = defaultControls(); c.gear = -1; c.throttle = 0.4; c.steer = 0.5;
    for (let i = 0; i < 360; i++) step(s, c, FLAT);
    expect(s.u).toBeLessThan(-1);
    expect(s.r).toBeLessThan(0);
    expect(Math.abs(s.v / s.u)).toBeLessThan(0.6);
  });
});

/**
 * Foot flat to the floor the whole way: at speed v the wheel goes left, right and left again (small corrections, each a
 * quarter of a second), then stays straight for four seconds. How far the car turned by itself from half a second after
 * the last of it, how much speed it gained, and how much the brakes nobody pressed took off it, m/s.
 */
function fullGas(m: VehicleModel, v: number, world: WorldQuery = FLAT): { off: number; gained: number; dragged: number } {
  const s = rolling(m, v), c = defaultControls(); c.throttle = 1;
  let turned = 0, off = 0, dragged = 0;
  for (let i = 0; i < 564; i++) {
    c.steer = i < 30 ? 0.5 : i < 60 ? -0.5 : i < 84 ? 0.5 : 0;
    step(s, c, world);
    if (i >= 144) { turned += s.r / 120; off = Math.max(off, Math.abs(turned)); }
    for (let k = 0; k < 4; k++) dragged += s.wheelBrake[k] * Math.abs(s.wheelOmega[k]) / 120 / (m.chassis.mass * s.u);
  }
  return { off: off * DEG, gained: s.u - v, dragged };
}
/** The fixture with three times the power and a limited-slip differential: 900 kW on two wheels. */
const FIERCE = ((): VehicleModel => {
  const plain = fixtureModel(), wot = plain.engine.wot.map(t => 3 * t);
  return fixtureModel({ engine: { wot, offBoost: wot }, driveline: { diffRear: { kind: 'limited-slip', preload: 80, lockPerTorque: 0.4 }, clutchCapacity: 2400 } });
})();

describe('the foot flat to the floor', () => {
  it.each(CARS)('$id: with the wheel let go it runs straight on, on the road and on grass', ({ model }) => {
    for (const [v, world] of [[27, FLAT], [40, FLAT], [20, on('grass')]] as const) expect(fullGas(model, v, world).off).toBeLessThan(3);
  });
  it('three times the power changes nothing about that: it does not swing round, and what holds it is the engine, not the brakes', () => {
    // With a brake on one front wheel as its only answer, stability control let this car turn 46 degrees by itself from
    // 40 m/s, and slowed it to 37 with the foot down.
    for (const [v, world, least] of [[27, FLAT, 14], [40, FLAT, 12], [20, on('grass'), 5]] as const) {
      const r = fullGas(FIERCE, v, world);
      expect(r.off).toBeLessThan(5);
      expect(r.dragged).toBeLessThan(2.5);
      expect(r.gained).toBeGreaterThan(least);
    }
  });
  it('without traction and stability control it does swing round, as it would in life', () => {
    const bare = { ...FIERCE, systems: { ...FIERCE.systems, tcs: false, esc: false } };
    expect(fullGas(bare, 27).off).toBeGreaterThan(15);
  });
});

describe('what lies under the tyres', () => {
  const family = resolveModel(proofSheet('sedan')).model, truck = resolveModel(proofSheet('pickup')).model;
  it('stops longer the worse the ground', () => {
    const order: SurfaceName[] = ['asphalt', 'asphalt-wet', 'asphalt-flooded', 'grass', 'snow', 'ice'];
    const d = order.map(n => stop(family, on(n), true, 20).distance);
    for (let i = 1; i < d.length; i++) expect(d[i], order[i]).toBeGreaterThan(d[i - 1]);
    expect(d[1] / d[0]).toBeGreaterThan(1.2); expect(d[1] / d[0]).toBeLessThan(1.7);
    expect(d[5] / d[0]).toBeGreaterThan(5);
  });
  it('a wet road grips less the faster the car, a dry one the same', () => {
    const p = fixtureTyre(), o = createSurfaceSample();
    setSurface(o, 'asphalt'); expect(surfaceGrip(p, o, 60)).toBe(1);
    setSurface(o, 'asphalt-flooded'); expect(surfaceGrip(p, o, 40)).toBeLessThan(0.9 * surfaceGrip(p, o, 10));
  });
  it('each tyre has its ground: track tyres lose most in the wet, winter tyres gain most on snow, all-terrains on gravel', () => {
    const o: SurfaceSample = createSurfaceSample(), at = (n: SurfaceName, wet: number, loose: number, snow: number) => { setSurface(o, n); return surfaceGrip(fixtureTyre({ wetGrip: wet, looseGrip: loose, snowGrip: snow }), o, 10); };
    expect(at('asphalt-flooded', 0.82, 1, 1)).toBeLessThan(at('asphalt-flooded', 1, 1, 1));
    expect(at('snow', 1, 1, 1.5)).toBeGreaterThan(at('snow', 1, 1, 1));
    expect(truck.tyreFront.looseGrip).toBeGreaterThan(family.tyreFront.looseGrip);
  });
  it('on gravel ABS stops longer than locked wheels, as it does in life, and on asphalt it does not', () => {
    expect(stop(truck, on('gravel-road'), false, 20, true).distance).toBeGreaterThan(stop(truck, on('gravel-road'), false, 20, false).distance);
    expect(stop(truck, FLAT, false, 20, true).distance).toBeLessThan(stop(truck, FLAT, false, 20, false).distance);
  });
  it.each(CARS)('$id: drives off every surface but deep ones without getting stuck, and a gravel trap slows it', ({ model }) => {
    for (const n of Object.keys(SURFACE) as SurfaceName[]) {
      if (n === 'sand' || n === 'gravel-trap') continue;
      const s = createVehicle(model), c = defaultControls(); c.throttle = 0.6;
      for (let i = 0; i < 480; i++) step(s, c, on(n));
      expect(s.u, n).toBeGreaterThan(1);
    }
    const coast = (n: SurfaceName): number => { const s = rolling(model, 25), c = defaultControls(); for (let i = 0; i < 240; i++) step(s, c, on(n)); return s.u; };
    expect(coast('gravel-trap')).toBeLessThan(coast('asphalt') - 1.5);
  });
});

describe('kerbs, crests and hills', () => {
  // An 80 mm kerb two metres long under the left wheels, with 0.3 m ramps.
  const kerb = heights((x, y) => (y > 0 && x > 10 && x < 12.6 ? 0.08 * Math.min(1, (x - 10) / 0.3, (12.6 - x) / 0.3) : 0));
  it.each(CARS)('$id: a kerb jolts the wheels that take it, and the car settles again', ({ model }) => {
    const s = rolling(model, 25), c = defaultControls(), rest = Float64Array.from(s.wheelLoad);
    let left = 0, travel = 0, yaw = 0;
    for (let i = 0; i < 480; i++) {
      hold(s, 25, c); step(s, c, kerb); yaw += s.r / 120;
      left = Math.max(left, s.wheelLoad[0] / rest[0]); travel = Math.max(travel, wheelTravel(s, 0));
      for (let k = 0; k < 4; k++) expect(s.wheelLoad[k]).toBeGreaterThanOrEqual(0);
    }
    expect(left).toBeGreaterThan(1.5); expect(left).toBeLessThan(12);
    expect(travel).toBeGreaterThan(0.02); expect(travel).toBeLessThan(model.chassis.bumpTravel + 0.05);
    expect(Math.abs(yaw) * DEG).toBeLessThan(6);
    expect(Math.abs(total(s) / (model.chassis.mass * G) - 1)).toBeLessThan(0.05);
    expect(Math.abs(s.r) * DEG).toBeLessThan(0.3);
  });
  it('standing on a hill, however high, adds nothing; a level road at height 0 is not worked out at all', () => {
    const m = CARS[0].model, hill = heights((x, y) => 120 + 0.05 * x + 0.02 * y), s = createVehicle(m), c = defaultControls(); c.brake = 1;
    const f = createVehicle(m);
    for (let i = 0; i < 240; i++) { step(s, c, hill); step(f, c, FLAT); }
    for (let k = 0; k < 4; k++) expect(s.wheelLoad[k]).toBeCloseTo(f.wheelLoad[k], 3);
    expect(f.ride[1]).toBe(0);
  });
  it('a dip presses a car down, and a crest taken too fast puts it in the air, to land and carry on', () => {
    const m = CARS[0].model;
    const crest = heights(x => (x < 40 ? 0.06 * x : x < 60 ? 2.4 - 0.06 * (x - 40) : 1.2));
    const ride = (v: number): { least: number; most: number; air: number; end: VehicleState } => {
      const s = rolling(m, v), c = defaultControls(); let least = Infinity, most = 0, air = 0;
      for (let i = 0; i < 200 / v * 120; i++) { hold(s, v, c); step(s, c, crest); const w = total(s) / (m.chassis.mass * G); least = Math.min(least, w); most = Math.max(most, w); if (w === 0) air++; }
      return { least, most, air, end: s };
    };
    const slow = ride(6), fast = ride(35);
    expect(slow.air).toBe(0);
    expect(fast.air / 120).toBeGreaterThan(0.2); expect(fast.air / 120).toBeLessThan(1.6);
    expect(fast.most).toBeGreaterThan(1.5);
    expect(Math.abs(total(fast.end) / (m.chassis.mass * G) - 1)).toBeLessThan(0.25);
  });
  it('does not depend on the substep', () => {
    const at = (n: number): VehicleState => { const s = rolling(CARS[1].model, 20), c = defaultControls(); for (let i = 0; i < 240; i++) stepWith(s, c, kerb, n); return s; };
    const a = at(4), b = at(16);
    expect(a.x).toBeCloseTo(b.x, 1); expect(Math.abs(a.y - b.y)).toBeLessThan(0.05); expect(Math.abs(a.r - b.r) * DEG).toBeLessThan(0.3);
  });
});

describe('tyre setup', () => {
  const s = proofSheet('sports'), grip = (setup: object): number => resolveModel(s, { parts: [], setup }).model.tyreFront.muY0;
  const long = (setup: object): number => { const t = resolveModel(s, { parts: [], setup }).model.tyreFront; return t.muY0 * t.muXRatio; };
  it('camber buys cornering grip up to a point and pays in braking', () => {
    expect(grip({ camberFront: 0.8 })).toBeCloseTo(grip({}), 12);
    expect(grip({ camberFront: 2.5 })).toBeGreaterThan(1.02 * grip({}));
    expect(grip({ camberFront: 5.8 })).toBeLessThan(grip({ camberFront: 3 }));
    expect(long({ camberFront: 3 })).toBeLessThan(long({}));
  });
  it('the recommended pressure grips best; more of it is stiffer', () => {
    expect(grip({ pressureFront: 1.2 })).toBeLessThan(grip({})); expect(grip({ pressureFront: 0.8 })).toBeLessThan(grip({}));
    expect(resolveModel(s, { parts: [], setup: { pressureFront: 1.2 } }).model.tyreFront.cAlpha0).toBeGreaterThan(resolveModel(s).model.tyreFront.cAlpha0);
  });
  it('a lowered car has less travel to its stops', () => {
    expect(resolveModel(s, { parts: [], setup: { rideHeightDrop: 0.03 } }).model.chassis.bumpTravel).toBeCloseTo(resolveModel(s).model.chassis.bumpTravel - 0.03, 12);
  });
});

describe('heat and wear', () => {
  const m = resolveModel(proofSheet('sports')).model;
  it('is off unless a race turns it on', () => {
    const s = rolling(m, 30), c = defaultControls(); c.steer = 0.4; c.throttle = 1;
    const heat = Float64Array.from(s.tyreTemp);
    for (let i = 0; i < 600; i++) step(s, c, FLAT);
    expect(s.tyreTemp).toEqual(heat); expect(s.tyreLife[0]).toBe(1);
  });
  it('hard cornering warms cold tyres into their window in a lap or so, and cools again on the straight', () => {
    const s = rolling(m, 25), c = defaultControls(); setWear(s, 1, 25);
    for (let i = 0; i < 90 * 120; i++) { c.steer = 0.16; hold(s, 25, c); step(s, c, FLAT); }
    const hot = Math.max(...s.tyreTemp);
    expect(hot).toBeGreaterThan(55); expect(hot).toBeLessThan(150);
    c.steer = 0;
    for (let i = 0; i < 30 * 120; i++) { hold(s, 25, c); step(s, c, FLAT); }
    expect(Math.max(...s.tyreTemp)).toBeLessThan(hot);
    expect(s.tyreLife[0]).toBeLessThan(1); expect(s.tyreLife[0]).toBeGreaterThan(0.9);
  });
  it('a tyre that is slid for minutes smokes: it stays far under what the work alone would make of it', () => {
    const s = rolling(m, 25), c = defaultControls(); setWear(s, 1); let hot = 0; c.steer = 1; c.throttle = 1; c.tcs = false; c.esc = false; c.handbrake = 0.4;
    for (let i = 0; i < 180 * 120; i++) { step(s, c, FLAT); hot = Math.max(hot, ...s.tyreTemp); }
    expect(hot).toBeGreaterThan(110); expect(hot).toBeLessThan(SMOKE_FROM + SMOKE_SPAN);
  });
  it('a tyre grips best at its own temperature and new', () => {
    const p = m.tyreFront;
    expect(conditionGrip(p, p.tempBest, 1)).toBe(1);
    expect(conditionGrip(p, 20, 1)).toBeLessThan(0.95); expect(conditionGrip(p, p.tempBest + 60, 1)).toBeLessThan(0.95);
    expect(conditionGrip(p, p.tempBest, 0.05)).toBeLessThan(0.9 * conditionGrip(p, p.tempBest, 0.5));
  });
  it('stop after stop from 100 mph fades the brakes, not the first one', () => {
    const s = rolling(m, 45), c = defaultControls(); setWear(s, 1);
    let first = 0;
    for (let k = 0; k < 10; k++) {
      const x = s.distance; setRolling(s, 45, 0); c.brake = 1;
      for (let i = 0; i < 1200 && s.u > 1; i++) step(s, c, FLAT);
      if (k === 0) { first = s.brakeTemp[0]; expect(s.distance - x).toBeGreaterThan(0); }
    }
    expect(fade(m.brakes.fadeTemp, first)).toBe(1);
    expect(fade(m.brakes.fadeTemp, s.brakeTemp[0])).toBeLessThan(0.97);
  });
});

describe('cars that meet', () => {
  const hull: Hull = { halfLength: 2.3, halfWidth: 0.92, ahead: 0 };
  const light = fixtureModel(), heavy = fixtureModel({ chassis: { mass: 3200, izz: 5500 } });
  const momentum = (s: VehicleState): number => s.model.chassis.mass * s.u, energy = (s: VehicleState): number => 0.5 * (s.model.chassis.mass * (s.u * s.u + s.v * s.v) + s.model.chassis.izz * s.r * s.r);
  it('a rear-ender keeps momentum, makes no energy and moves the light car more', () => {
    const a = rolling(heavy, 20), b = rolling(light, 10); b.x = 4.5;
    const p = momentum(a) + momentum(b), e = energy(a) + energy(b);
    expect(collide(a, hull, b, hull)).toBeGreaterThan(0);
    expect(momentum(a) + momentum(b)).toBeCloseTo(p, 6);
    expect(energy(a) + energy(b)).toBeLessThan(e);
    expect(b.u - 10).toBeGreaterThan(1.9 * (20 - a.u));
    expect(b.x - a.x).toBeGreaterThanOrEqual(4.6 - 1e-9);
    expect(collide(a, hull, b, hull)).toBe(0);
  });
  it('a tap on the rear corner turns the car in front', () => {
    const a = rolling(light, 22), b = rolling(light, 20); b.x = 4.55; b.y = -1.2;
    collide(a, hull, b, hull);
    expect(Math.abs(b.r) * DEG).toBeGreaterThan(3);
  });
  it('apart, they do nothing; and the tow is there behind, not beside or ahead', () => {
    const a = rolling(light, 40), b = rolling(light, 40); b.x = 12;
    expect(collide(a, hull, b, hull)).toBe(0);
    expect(draftBehind(a, hull, b, hull)).toBeGreaterThan(0.5);
    expect(draftBehind(b, hull, a, hull)).toBe(0);
    b.y = 4; expect(draftBehind(a, hull, b, hull)).toBe(0);
  });
  it('a tow is worth speed', () => {
    const run = (draft: number): number => { const s = rolling(light, 45), c = defaultControls(); c.throttle = 1; for (let i = 0; i < 1200; i++) { s.draft = draft; step(s, c, FLAT); } return s.u; };
    expect(run(1)).toBeGreaterThan(run(0) + 1);
  });
});

it('an electric car puts braking back in the battery, and stops the same', () => {
  const tesla = CARS.find(c => c.id.includes('tesla'))!.model, s = rolling(tesla, 25), c = defaultControls(); c.brake = 0.3;
  const kinetic = 0.5 * tesla.chassis.mass * 25 * 25;
  while (s.u > 1) step(s, c, FLAT);
  expect(-s.energyUsed / kinetic).toBeGreaterThan(0.5); expect(-s.energyUsed / kinetic).toBeLessThan(0.95);
});
