/* How the published figures of a real car become a car on the road. Its weight, driven wheels and power are taken as they are listed; its
   torque curve from the kind of engine it has; its gearing and its limiter from its top speed; its drag from what holds cars like it back at
   70 mph in the EPA's coast-downs. That leaves the launch: the listed 0-60 is
   met with the grip its tyres have for pulling, and only when that is not enough, or the car is too quick without any, with a little more
   or less power, inside a band. What still cannot be met is said (`misses`), never hidden in some other figure.
   A car somebody has researched (vehicleRecords.ts) brings its own gears and torque, so only its tyres are fitted: to the skidpad, the
   0-60 and the stop of its own published test. The quarter mile of that test is not looked at here, which makes it the proof.
   A car's figures make its row of vehicles.json (scripts/build-vehicles.ts), so nothing is fitted while somebody waits. */
import type { CarSpec } from '../carSpecs';
import { STEP } from './driver';
import { MOST_STOP, NO_INPUT, carParams, makeVehicle, stepVehicle, type Params, type PerfCfg, type Tune, type VehicleSpec } from './physics';
import { FT, MPH, peaks, predict, timeTo, topSpeed, type Prediction } from './predict';
import { SCHEMA, recordSpec, type RecordFit, type VehicleRecord } from './vehicleRecords';

/** Raise it when the rules below change: every row is then out of date. */
export const FIT_VERSION = 4;
/** The most a launch may ask of the tyres, and how far from the listed power a car may go. */
export const MOST_LAUNCH = 1.6, POWER_BAND: readonly [number, number] = [.85, 1.2];
export { MOST_STOP };
/** How near the road has to come to a listed 0-60: the larger of 0.3 s and 7%. */
export const nearSixty = (listed: number): number => Math.max(.3, listed * .07);
/** How near it has to come to a tested stop, and to a skidpad's grip (g). */
export const nearStop = (ft: number): number => ft * .07, NEAR_PAD = .04;

export type EngineFamily = 'four' | 'six' | 'eight' | 'turbo' | 'hybrid' | 'electric';
export function engineFamily(engine: string): EngineFamily {
  return /electric|motor|kwh/i.test(engine) ? 'electric' : /hybrid/i.test(engine) ? 'hybrid' : /turbo|ecoboost/i.test(engine) ? 'turbo' : /[VWH](8|10|12)\b/i.test(engine) ? 'eight' : /[VIHF]6\b/i.test(engine) ? 'six' : 'four';
}
/** The shape of a family's torque: how much of its peak it makes at a part of its redline. An engine without a turbo peaks past the middle; a turbo makes all it has from low down, then holds its power. */
const CURVES: Record<Exclude<EngineFamily, 'electric'>, [number, number][]> = {
  four: [[.15, .62], [.3, .8], [.45, .92], [.6, 1], [.75, .98], [.88, .92], [1, .8]], six: [[.15, .68], [.3, .85], [.45, .94], [.65, 1], [.8, .97], [.92, .91], [1, .82]],
  eight: [[.15, .72], [.3, .87], [.45, .95], [.65, 1], [.8, .95], [.92, .87], [1, .77]], turbo: [[.15, .45], [.23, .85], [.27, 1], [.68, 1], [.77, .9], [.92, .76], [1, .64]],
  hybrid: [[.15, .9], [.4, 1], [.6, 1], [.8, .9], [1, .75]],
};
const REDLINE: Partial<Record<EngineFamily, number>> = { hybrid: 6000, eight: 6200, turbo: 6500 };

const STOCK: PerfCfg = { engine: 0, ecu: 0, turbo: 0, trans: 0, susp: 0, nos: 0, tires: 0, brakes: 0, weight: 0 }, LEVEL: Tune = { turbo: 0, nitrous: 0, aero: 0, bias: 0, ride: 0, stiff: 0, steer: 0, gears: 0 };
const stock = (s: VehicleSpec): Params => carParams(s, STOCK, LEVEL);
const round = (v: number, places: number): number => Math.round(v * 10 ** places) / 10 ** places;
/** The least x from lo to hi at which `ok` holds (it holds from some x on), to about a thousandth; hi if that is where it starts. */
function least(lo: number, hi: number, ok: (x: number) => boolean): number { for (let i = 0; i < 10; i++) { const m = (lo + hi) / 2; if (ok(m)) hi = m; else lo = m; } return hi; }

/** The drag with which a stock car is held back at 70 mph by this many pounds, what the game takes for its tyres among them. */
function dragOf(s: VehicleSpec, lbf: number): number { const P = stock({ ...s, cd: 1 }), v = 70 * MPH; return round((lbf * 4.4482216 - P.roll) / (P.cdA * v * v), 3); }

/** What the car does on the road, beside its listing. More digits than anybody is shown: a figure rounded twice can come out another than the Garage's own. */
export type Got = { hp: number; t60: number; quarter: number; trapMph: number; topMph: number };
const gotOf = (R: Prediction): Got => ({ hp: Math.round(R.hp), t60: round(R.t60 ?? 99, 3), quarter: round(R.slip?.quarter ?? 99, 2), trapMph: round(R.slip?.trapMph ?? 0, 1), topMph: round(R.topMs / MPH, 3) });
export type Fitted = { spec: VehicleSpec; /** what its launch asks of the tyres (1: nothing extra) */ launch: number; /** its power against the listed one */ power: number; got: Got; /** the listed figures it does not meet */ misses: ('0-60' | 'top speed')[] };

/** The launch, and the part of its power, that a listed 0-60 is met with: the grip its tyres have for pulling first, then power. */
function meet(car: (launch: number, power: number) => VehicleSpec, goal: number): [launch: number, power: number] {
  const quick = (launch: number, power: number): boolean => (timeTo(stock(car(launch, power)), 60 * MPH, 30) ?? Infinity) <= goal;
  if (quick(1, 1)) return [1, quick(1, POWER_BAND[0]) ? POWER_BAND[0] : least(POWER_BAND[0], 1, p => quick(1, p))];
  if (quick(MOST_LAUNCH, 1)) return [least(1, MOST_LAUNCH, l => quick(l, 1)), 1];
  const all = timeTo(stock(car(MOST_LAUNCH, 1)), 60 * MPH) ?? Infinity, none = timeTo(stock(car(1, 1)), 60 * MPH) ?? Infinity, launch = none - all < .05 ? 1 : MOST_LAUNCH; // more grip is no help to a car that never spins its wheels
  return [launch, quick(launch, POWER_BAND[1]) ? least(1, POWER_BAND[1], p => quick(launch, p)) : POWER_BAND[1]];
}
export function fitCar(base: VehicleSpec, real: CarSpec): Fitted {
  const fam = engineFamily(real.engine), curve = CURVES[fam === 'electric' ? 'turbo' : fam], redline = REDLINE[fam] ?? base.redline, vmax = round(real.topSpeedMph * MPH, 3), goal = real.zeroToSixty;
  const shape: VehicleSpec = { ...base, mass: round(real.weightLb * .4536, 1), drive: real.drive === '4WD' ? 'AWD' : real.drive, redline, vmax, tq: curve.map(([r, f]) => [Math.round(r * redline), f]) };
  const reach = redline * .97 * 2 * Math.PI / 60 / (base.gears[base.gears.length - 1] * base.fin) * base.r; if (reach < vmax) shape.fin = round(base.fin * reach / vmax, 3); // its last gear has to reach its top speed
  const peak = real.hp / peaks(stock(shape)).hp, most = real.heldAt70 ? dragOf(shape, real.heldAt70) : base.cd; let cd = most;
  const car = (launch: number, power: number): VehicleSpec => ({ ...shape, cd, launch: round(launch, 3), tq: shape.tq.map(([r, f]) => [r, round(f * peak * power, 1)]) });
  let [launch, power] = meet(car, goal);
  const fast = (): boolean => topSpeed({ ...stock(car(launch, power)), vmax: Infinity }) >= vmax;
  if (!fast()) { cd = most * .6; if (fast()) { cd = round(most * .6 + most * .4 * (1 - least(0, 1, x => { cd = most * (1 - .4 * x); return fast(); })), 3); } else cd = round(cd, 3); [launch, power] = meet(car, goal); } // less than that, when its own power could not reach the listed top speed
  const spec = car(launch, power), R = predict(stock(spec)), t60 = R.t60 ?? 99, topMph = R.topMs / MPH, misses: Fitted['misses'] = [];
  if (Math.abs(t60 - goal) > nearSixty(goal)) misses.push('0-60'); if (Math.abs(topMph - real.topSpeedMph) > 1) misses.push('top speed');
  return { spec, launch: spec.launch!, power: round(power, 3), misses, got: gotOf(R) };
}

/** The feet a car needs to stop from this speed (mph). */
export function stopFt(P: Params, mph: number): number {
  const V = makeVehicle(P), I = { ...NO_INPUT, back: 1 }; V.u = V.vz = mph * MPH; V.gear = P.gears.length; let d = 0;
  while (V.u > .05 && d < 600) { const u = V.u; stepVehicle(V, I, STEP, false); d += (u + Math.max(0, V.u)) / 2 * STEP; } return d / FT;
}
/** The most a car holds round a skidpad (g): 20 m/s, with the wheel wound on over 20 seconds. */
export function skidpad(P: Params): number {
  const V = makeVehicle(P), I = { ...NO_INPUT }; V.u = V.vz = 20; V.gear = Math.min(3, P.gears.length); let g = 0, most = 0;
  for (let t = 0; t < 20; t += STEP) { I.fwd = V.u < 20 ? Math.min(1, (20 - V.u) * 1.5) : 0; I.steer = t / 20; stepVehicle(V, I, STEP, false); g += (Math.abs(V.w * V.u) / 9.81 - g) * STEP * 2; most = Math.max(most, g); } return most;
}
/** A researched car in vehicles.json: what was found for it; what it does on the road; its own test driven again, by a car of the tested one's weight, with the quarter mile timed from the moment it moves; and what of that test it misses. */
export type RecordRow = { from: string; fit: RecordFit; got: Got; test: { t60: number; quarter: number; trapMph: number; stopFt: number | null; skidpadG: number }; misses: ('0-60' | 'stop' | 'skidpad')[] };
export function fitRecord(rec: VehicleRecord): RecordRow {
  const f = rec.figures, lb = f.testLb?.[0], fit: RecordFit = { gripMul: recordSpec(rec).gripMul!, launch: 1, stop: 1, power: 1 }, car = (now: Partial<RecordFit>): VehicleSpec => recordSpec(rec, { ...fit, ...now }, lb), misses: RecordRow['misses'] = [];
  if (f.skidpadG) { const want = f.skidpadG[0]; fit.gripMul = round(least(.6, 1.4, gripMul => skidpad(stock(car({ gripMul }))) >= want), 3); } // first: the launch and the stop come on top of it
  const [launch, power] = meet((l, p) => car({ launch: round(l, 3), power: round(p, 3) }), f.sixty[0]); fit.launch = round(launch, 3); fit.power = round(power, 3);
  if (f.stop) { const [from, ft] = f.stop[0], met = (stop: number): boolean => stopFt(stock(car({ stop })), from) <= ft; fit.stop = met(1) ? 1 : round(least(1, MOST_STOP, met), 3); }
  const P = stock(car({})), R = predict(P), own = predict(stock(recordSpec(rec, fit))), t60 = R.t60 ?? 99, pad = skidpad(P), stop = f.stop ? stopFt(P, f.stop[0][0]) : null;
  if (Math.abs(t60 - f.sixty[0]) > nearSixty(f.sixty[0])) misses.push('0-60'); if (f.stop && Math.abs(stop! - f.stop[0][1]) > nearStop(f.stop[0][1])) misses.push('stop'); if (f.skidpadG && Math.abs(pad - f.skidpadG[0]) > NEAR_PAD) misses.push('skidpad');
  return { from: recordFrom(rec), fit, got: gotOf(own), test: { t60: round(t60, 2), quarter: round(R.slip ? R.slip.rollout + R.slip.quarter : 99, 2), trapMph: round(R.slip?.trapMph ?? 0, 1), stopFt: stop && round(stop, 1), skidpadG: round(pad, 3) }, misses };
}

/** One row of vehicles.json: what it was made from, what the fit changed of the body style's car, and what that does. */
export type VehicleRow = { from: string; spec: Pick<VehicleSpec, 'mass' | 'drive' | 'redline' | 'fin' | 'cd' | 'tq' | 'vmax' | 'launch'> } & Omit<Fitted, 'spec'>;
/** What a row depends on, in 14 characters: another chassis, another figure or another FIT_VERSION gives another. (The physics is not in it: the test that fits every row again finds that.) */
export const madeFrom = (base: VehicleSpec, real: CarSpec): string => print([FIT_VERSION, { ...base, id: '', name: '' }, real.engine, real.hp, real.weightLb, real.zeroToSixty, real.topSpeedMph, real.drive, real.heldAt70]);
/** The same for a researched car: its figures as they drive, and its test. */
export const recordFrom = (rec: VehicleRecord): string => { const f = rec.figures; return print([FIT_VERSION, SCHEMA, rec.version, recordSpec(rec), f.sixty[0], f.stop?.[0], f.skidpadG?.[0], f.testLb?.[0]]); };
function print(of: unknown): string {
  const s = JSON.stringify(of);
  let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(16).padStart(14, '0');
}
export function rowOf(base: VehicleSpec, real: CarSpec): VehicleRow { const { spec: s, ...rest } = fitCar(base, real); return { from: madeFrom(base, real), spec: { mass: s.mass, drive: s.drive, redline: s.redline, fin: s.fin, cd: s.cd, tq: s.tq, vmax: s.vmax, launch: s.launch }, ...rest }; }
