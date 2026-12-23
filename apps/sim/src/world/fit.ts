/* How the published figures of a real car become a car on the road. Its weight, driven wheels and power are taken as they are listed; its
   torque curve from the kind of engine it has; its gearing and its limiter from its top speed. That leaves the launch: the listed 0-60 is
   met with the grip its tyres have for pulling, and only when that is not enough, or the car is too quick without any, with a little more
   or less power, inside a band. What still cannot be met is said (`misses`), never hidden in some other figure.
   A car's figures make its row of vehicles.json (scripts/build-vehicles.ts), so nothing is fitted while somebody waits. */
import type { CarSpec } from '../carSpecs';
import { carParams, type Params, type PerfCfg, type Tune, type VehicleSpec } from './physics';
import { MPH, peaks, predict, timeTo, topSpeed } from './predict';

/** Raise it when the rules below change: every row is then out of date. */
export const FIT_VERSION = 2;
/** The most a launch may ask of the tyres, and how far from the listed power a car may go. */
export const MOST_LAUNCH = 1.6, POWER_BAND: readonly [number, number] = [.85, 1.2];
/** How near the road has to come to a listed 0-60: the larger of 0.3 s and 7%. */
export const nearSixty = (listed: number): number => Math.max(.3, listed * .07);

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

/** What the car does on the road, beside its listing. */
export type Got = { hp: number; t60: number; quarter: number; trapMph: number; topMph: number };
export type Fitted = { spec: VehicleSpec; /** what its launch asks of the tyres (1: nothing extra) */ launch: number; /** its power against the listed one */ power: number; got: Got; /** the listed figures it does not meet */ misses: ('0-60' | 'top speed')[] };

export function fitCar(base: VehicleSpec, real: CarSpec): Fitted {
  const fam = engineFamily(real.engine), curve = CURVES[fam === 'electric' ? 'turbo' : fam], redline = REDLINE[fam] ?? base.redline, vmax = round(real.topSpeedMph * MPH, 3), goal = real.zeroToSixty;
  const shape: VehicleSpec = { ...base, mass: round(real.weightLb * .4536, 1), drive: real.drive === '4WD' ? 'AWD' : real.drive, redline, vmax, tq: curve.map(([r, f]) => [Math.round(r * redline), f]) };
  const reach = redline * .97 * 2 * Math.PI / 60 / (base.gears[base.gears.length - 1] * base.fin) * base.r; if (reach < vmax) shape.fin = round(base.fin * reach / vmax, 3); // its last gear has to reach its top speed
  const peak = real.hp / peaks(stock(shape)).hp; let cd = base.cd;
  const car = (launch: number, power: number): VehicleSpec => ({ ...shape, cd, launch: round(launch, 3), tq: shape.tq.map(([r, f]) => [r, round(f * peak * power, 1)]) });
  const quick = (launch: number, power: number): boolean => (timeTo(stock(car(launch, power)), 60 * MPH, 30) ?? Infinity) <= goal;
  const meet = (): [launch: number, power: number] => {
    if (quick(1, 1)) return [1, quick(1, POWER_BAND[0]) ? POWER_BAND[0] : least(POWER_BAND[0], 1, p => quick(1, p))];
    if (quick(MOST_LAUNCH, 1)) return [least(1, MOST_LAUNCH, l => quick(l, 1)), 1];
    const all = timeTo(stock(car(MOST_LAUNCH, 1)), 60 * MPH) ?? Infinity, none = timeTo(stock(car(1, 1)), 60 * MPH) ?? Infinity, launch = none - all < .05 ? 1 : MOST_LAUNCH; // more grip is no help to a car that never spins its wheels
    return [launch, quick(launch, POWER_BAND[1]) ? least(1, POWER_BAND[1], p => quick(launch, p)) : POWER_BAND[1]];
  };
  let [launch, power] = meet();
  const fast = (): boolean => topSpeed({ ...stock(car(launch, power)), vmax: Infinity }) >= vmax;
  if (!fast()) { const most = base.cd; cd = most * .6; if (fast()) { cd = round(most * .6 + most * .4 * (1 - least(0, 1, x => { cd = most * (1 - .4 * x); return fast(); })), 3); } else cd = round(cd, 3); [launch, power] = meet(); } // less drag than its body style's, when its own power could not reach the listed top speed
  const spec = car(launch, power), R = predict(stock(spec)), t60 = R.t60 ?? 99, topMph = R.topMs / MPH, misses: Fitted['misses'] = [];
  if (Math.abs(t60 - goal) > nearSixty(goal)) misses.push('0-60'); if (Math.abs(topMph - real.topSpeedMph) > 1) misses.push('top speed');
  return { spec, launch: spec.launch!, power: round(power, 3), misses, got: { hp: Math.round(R.hp), t60: round(t60, 2), quarter: round(R.slip?.quarter ?? 99, 2), trapMph: round(R.slip?.trapMph ?? 0, 1), topMph: round(topMph, 1) } };
}

/** One row of vehicles.json: what it was made from, what the fit changed of the body style's car, and what that does. */
export type VehicleRow = { from: string; spec: Pick<VehicleSpec, 'mass' | 'drive' | 'redline' | 'fin' | 'cd' | 'tq' | 'vmax' | 'launch'> } & Omit<Fitted, 'spec'>;
/** What a row depends on, in 14 characters: another chassis, another figure or another FIT_VERSION gives another. (The physics is not in it: the test that fits every row again finds that.) */
export function madeFrom(base: VehicleSpec, real: CarSpec): string {
  const s = JSON.stringify([FIT_VERSION, { ...base, id: '', name: '' }, real.engine, real.hp, real.weightLb, real.zeroToSixty, real.topSpeedMph, real.drive]);
  let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(16).padStart(14, '0');
}
export function rowOf(base: VehicleSpec, real: CarSpec): VehicleRow { const { spec: s, ...rest } = fitCar(base, real); return { from: madeFrom(base, real), spec: { mass: s.mass, drive: s.drive, redline: s.redline, fin: s.fin, cd: s.cd, tq: s.tq, vmax: s.vmax, launch: s.launch }, ...rest }; }
