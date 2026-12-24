import { describe, expect, it } from 'vitest';
import { FLEET_SPECS, STOCK_CFG, TUNE_DEF } from '../world/data';
import { NO_INPUT, carParams, makeVehicle, stepVehicle, type Input, type Vehicle } from '../world/physics';
import { CAMERA_MIX, hear, pickVoices, tyreLevels, weight, type Ear, type Source, type TyreLevels } from './mix';

const P = carParams(FLEET_SPECS.ronin, STOCK_CFG.perf, TUNE_DEF), none = (): TyreLevels => ({ scrub: 0, slide: 0, spin: 0, lock: 0 });
/** the loudest of each tyre noise over the last second of `secs` of driving */
const heard = (v: number, secs: number, input: (V: Vehicle, t: number) => Partial<Input>): TyreLevels => { const V = makeVehicle(P), top = none(), now = none(); V.u = V.vz = v; V.gear = v > 30 ? 4 : v > 17 ? 3 : v > 9 ? 2 : 1; for (let i = 0; i < secs * 120; i++) { stepVehicle(V, { ...NO_INPUT, ...input(V, i / 120) }, 1 / 120, false); if (i < secs * 120 - 120) continue; tyreLevels(V, now); for (const k of ['scrub', 'slide', 'spin', 'lock'] as const) top[k] = Math.max(top[k], now[k]); } return top; };

describe('what the tyres are saying', () => {
  it('nothing on a straight, nor in a bend taken easily', () => {
    for (const l of [heard(25, 3, V => ({ fwd: V.u < 25 ? .3 : 0 })), heard(20, 5, (V, t) => ({ steer: Math.min(.28, t * .1), fwd: V.u < 20 ? .4 : 0 }))]) for (const x of Object.values(l)) expect(x).toBeLessThan(.1);
  });
  it('the front lets go: scrub, not the rear\'s slide', () => { const l = heard(26, 2, () => ({ steer: 1, fwd: .2 })); expect(l.scrub).toBeGreaterThan(.5); expect(l.slide).toBeLessThan(l.scrub / 2); });
  it('the hand brake: the rear\'s slide', () => { const l = heard(20, 1.2, () => ({ steer: .6, hb: true })); expect(l.slide).toBeGreaterThan(.6); });
  it('full brakes: lock, never spin', () => { const l = heard(35, 1.2, () => ({ back: 1 })); expect(l.lock).toBeGreaterThan(.3); expect(l.spin).toBe(0); });
  it('nothing while backing out with the wheel turned: rolling backwards the steering works the other way round, and the front grips', () => {
    for (const back of [.35, 1]) for (const steer of [.2, .5, 1]) { const V = makeVehicle(P), l = none(); let top = 0; for (let i = 0; i < 8 * 120; i++) { stepVehicle(V, { ...NO_INPUT, back, steer }, 1 / 120, false); top = Math.max(top, tyreLevels(V, l).scrub); } expect(V.u).toBeLessThan(-7); expect(top, `pedal ${back}, wheel ${steer}`).toBeLessThan(.1); }
  });
  it('nothing from a car that stands still', () => { const l = none(); tyreLevels(makeVehicle(P), l); expect(l).toEqual(none()); });
});

describe('what each camera hears', () => {
  it('behind the car the mix is the one the game had; on the hood the engine bay and intake lead, from far away it is all quieter', () => {
    const [chase, far, hood] = CAMERA_MIX; expect([chase.exhaust, chase.intake, chase.bay, chase.wind, chase.road]).toEqual([1, .5, .3, 1, 1]);
    expect(hood.intake + hood.bay).toBeGreaterThan(hood.exhaust * 2); for (const k of ['exhaust', 'intake', 'bay', 'wind', 'road'] as const) expect(far[k]).toBeLessThan(chase[k]);
  });
});

describe('rivals near enough to hear', () => {
  const ear: Ear = { x: 0, z: 0, h: 0, vx: 0, vz: 30 }, at = (id: number, x: number, z: number, vz = 30): Source => ({ id, x, z, vx: 0, vz });
  it('the two that matter most, near ones first, one coming up before one dropping back', () => {
    const slots = [-1, -1]; pickVoices([at(1, 3, 60), at(2, 3, 12), at(3, -3, -20)], ear, slots); expect([...slots].sort()).toEqual([2, 3]);
    expect(weight(at(1, 3, -20, 45), ear)).toBeGreaterThan(weight(at(1, 3, -20, 15), ear)); expect(weight(at(1, 0, 91), ear)).toBe(0);
  });
  it('a slot keeps its car while another is only a little nearer, and lets go of one that is gone', () => {
    const slots = [-1]; pickVoices([at(1, 3, 20), at(2, 3, 24)], ear, slots); expect(slots).toEqual([1]);
    pickVoices([at(1, 3, 22), at(2, 3, 19)], ear, slots); expect(slots).toEqual([1]); pickVoices([at(1, 3, 40), at(2, 3, 10)], ear, slots); expect(slots).toEqual([2]); pickVoices([], ear, slots); expect(slots).toEqual([-1]);
  });
  it('passing on the right it comes from the right, higher while it nears and lower once it leaves, fainter with distance', () => {
    const v = { id: 0, gain: 0, pan: 0, pitch: 1, dull: 0 }, right = -6; // facing +z, the right hand points to -x
    expect(hear(at(1, right, 0), ear, v).pan).toBeGreaterThan(.8); expect(hear(at(1, -right, 0), ear, v).pan).toBeLessThan(-.8);
    expect(hear(at(1, right, -30, 45), ear, v).pitch).toBeGreaterThan(1.03); expect(hear(at(1, right, 30, 45), ear, v).pitch).toBeLessThan(.97);
    for (const [h, x, z] of [[0, right, 0], [Math.PI / 2, 0, 6], [Math.PI, 6, 0], [-Math.PI / 2, 0, -6]]) { // whichever way one faces: what is on the right hand, then the same behind one's back
      expect(hear(at(1, x, z), { ...ear, h }, v).pan, `facing ${h}`).toBeGreaterThan(.8); expect(hear(at(1, x, z), { ...ear, h: h + Math.PI }, v).pan).toBeLessThan(-.8); expect(hear(at(1, x, z), { ...ear, h: h + Math.PI / 2 }, v).pan).toBeCloseTo(0, 9);
    }
    const near = hear(at(1, right, 5), ear, v).gain; expect(hear(at(1, right, 40), ear, v).gain).toBeLessThan(near / 3); expect(hear(at(1, right, 95), ear, v).gain).toBe(0);
  });
});
