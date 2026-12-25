/* What a car on the new physics does, for the Garage: driven, not looked up. The same CoreDriver the road has, with the driving aids chosen,
   goes flat out from a standstill, brakes from two speeds, is staged at a strip and held flat out until it gains no more, and is steered into a
   long bend until it holds no more. All of it is cut into slices (predict.ts's Predictor), and the power is read off its engine.
   Reached only through core/index.ts: nothing of this is in the page before the new model is chosen. */
import { enginePeaks } from '@micar/physics';
import type { VehicleModel } from '@micar/physics';
import { STEP } from '../driver';
import { NO_INPUT, type Input, type Params, type PerfCfg, type Tune, type VehicleSpec } from '../physics';
import { FT, LEVELS, MARKS, ownFigures, slipOf, type Figures, type Prediction } from '../predict';
import { STOCK_CFG, TUNE_DEF } from '../data';
import type { AssistPreset } from './assists';
import { CoreDriver } from './driver';
import { coreModelFor, coreSheetFor, type CoreCar, type CoreCarModel, type CoreSource } from './model';
import { RPM, paramsFor } from './params';

const HP = 745.7, GRAVITY = 9.80665;
/** Top speed: it gains less than this in a second (m/s), or this long has gone by (s). */
const SETTLED = .01, LONGEST = 180;
/** The bend: taken at this speed (m/s), the wheel turned in over this long (s); what counts is the most its course was bent by for a whole second. */
const BEND = 80 / 3.6, TURN_IN = 8, HELD = Math.round(1 / STEP);
const flat: Input = { ...NO_INPUT, fwd: 1 }, brakes: Input = { ...NO_INPUT, back: 1 };

type Build = { car: CoreCar; spec: VehicleSpec; perf: PerfCfg; tune: Tune; aids: AssistPreset };
const fresh = (b: Build): CoreDriver => new CoreDriver(b.car, b.spec, { cfg: { ...STOCK_CFG, perf: b.perf }, tune: b.tune }, { x: 0, z: 0, h: 0 }, { preset: b.aids });

/** The whole of it, giving way every `chunk` steps. */
function* drive(b: Build, power: Pick<Prediction, 'hp' | 'hpRpm' | 'nm' | 'nmRpm'>, chunk: number): Generator<void, Prediction> {
  let n = 0;
  // the road: flat out from a standstill, as it is when the pedal goes down
  const when: (number | null)[] = LEVELS.map(() => null); let D = fresh(b), V = D.V, t = 0;
  while (when[when.length - 1] === null && t < 60) {
    const u0 = V.u; D.subStep(flat, false, false);
    for (let i = 0; i < LEVELS.length; i++) if (when[i] === null && V.u >= LEVELS[i]) when[i] = t + (LEVELS[i] - u0) / (V.u - u0) * STEP;
    t += STEP; if (++n % chunk === 0) yield;
  }
  // the stops, each from its speed as the car gets there
  const dist: number[] = [];
  for (const i of [1, 4]) {
    D = fresh(b); V = D.V; let s = 0, from = 0;
    for (t = 0; V.u < LEVELS[i] && t < 60; t += STEP) { D.subStep(flat, false, false); if (++n % chunk === 0) yield; }
    from = V.u;
    while (V.u > .05 && s < 400) { const u0 = V.u; D.subStep(brakes, false, false); s += (u0 + Math.max(0, V.u)) / 2 * STEP; if (++n % chunk === 0) yield; }
    dist.push(from > 0 ? s * (LEVELS[i] / from) ** 2 : 0);
  }
  // the bend: the wheel turned in slowly at a steady speed
  D = fresh(b); V = D.V; const lately = new Float64Array(HELD); let sum = 0, grip = 0, k = 0, turn = 0, lx = 0, ly = 0;
  while (V.u < BEND && k++ < 60 / STEP) { D.subStep(flat, false, false); if (++n % chunk === 0) yield; }
  for (k = 0; k < (TURN_IN + 2) / STEP; k++) {
    turn = Math.min(1, k * STEP / TURN_IN); const x0 = D.s.x, y0 = D.s.y, vx = lx, vy = ly;
    D.subStep({ ...NO_INPUT, steer: turn, fwd: Math.max(0, Math.min(1, .3 + (BEND - V.u) * .5)) }, false, false);
    lx = (D.s.x - x0) / STEP; ly = (D.s.y - y0) / STEP; // (the way it goes, not the way it points: a tail stepping out is no grip)
    const g = k ? Math.abs(vx * ly - vy * lx) / Math.hypot(lx, ly) / STEP / GRAVITY : 0; sum += g - lately[k % HELD]; lately[k % HELD] = g; if (k >= HELD && sum / HELD > grip) grip = sum / HELD;
    if (++n % chunk === 0) yield;
  }
  // the strip: staged with the foot down, over the marks, then on until it gains no more
  D = fresh(b); V = D.V; for (k = 0; k < 1 / STEP; k++) { D.subStep(flat, false, true); if (++n % chunk === 0) yield; }
  const at: number[] = [], second = Math.round(1 / STEP), was = new Float64Array(second); let d = 0, top = 0, calm = 0; t = 0;
  for (k = 0; t < LONGEST; k++) {
    const u0 = V.u, d0 = d; D.subStep(flat, false, false); d += (u0 + V.u) / 2 * STEP;
    while (at.length < MARKS.length && d >= MARKS[at.length]) at.push(t + (MARKS[at.length] - d0) / (d - d0) * STEP);
    t += STEP; if (V.u > top) top = V.u;
    calm = D.s.shiftTimer > 0 ? 0 : calm + 1; const gained = V.u - was[k % second]; was[k % second] = V.u;
    if (k > second && calm > second && gained < SETTLED && at.length >= MARKS.length) break;
    if (++n % chunk === 0) yield;
  }
  const [t50, t60, t70, k80, k100, k120] = when, gap = (a: number | null, z: number | null) => a === null || z === null ? null : z - a;
  return { t60, t100: k100, roll5070: gap(t50, t70), roll80120: gap(k80, k120), topMs: top, stop60Ft: dist[0] / FT, stop100M: dist[1], ...power, grip, slip: slipOf(at) };
}

/** The engine on the dyno: [rev/min, N m, hp] flat out with its boost up, from 1,000 rev/min (a motor: from rest) to the red line. */
export function dynoOf(m: VehicleModel): [rpm: number, nm: number, hp: number][] {
  const e = m.engine, lo = e.kind === 'electric' ? 0 : 1000 * RPM, out: [number, number, number][] = [];
  for (let i = 0; i <= 48; i++) {
    const w = lo + (e.redline - lo) * i / 48, x = w / e.dOmega, j = Math.min(e.n - 2, Math.floor(x)), T = e.wot[j] + (e.wot[j + 1] - e.wot[j]) * (x - j);
    out.push([w / RPM, T, T * w / HP]);
  }
  return out;
}

/** Where the car's figures came from. */
export const sourceOf = (car: CoreCar): CoreSource => coreSheetFor(car).source;
/** A set-up of a car on the new physics, as the Garage reads one: its Params, with its figures filed under them (predict.ts). */
export function worksFor(car: CoreCar, spec: VehicleSpec, perf: PerfCfg, tune: Tune, aids: AssistPreset): Params {
  const c: CoreCarModel = coreModelFor(car, perf, tune), P = paramsFor(c.model, spec, perf, tune, coreModelFor(car, STOCK_CFG.perf, TUNE_DEF).model);
  const pk = enginePeaks(c.model.engine), power = { hp: pk.power / HP, hpRpm: pk.powerOmega / RPM, nm: pk.torque, nmRpm: pk.torqueOmega / RPM };
  const figures: Figures = { power, dyno: dynoOf(c.model), driverKg: c.source === 'rental' || c.source === 'style' ? 0 : 75, run: chunk => drive({ car, spec, perf, tune, aids }, power, chunk) };
  return ownFigures(P, figures);
}
