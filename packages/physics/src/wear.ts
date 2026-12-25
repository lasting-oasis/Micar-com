// Heat and wear (DESIGN.md stage 5): tyres that want warming, overheat when they are slid, and wear with the work done
// sliding; brakes that fade when they are too hot. A race turns it on (setWear); it is off for every car otherwise, so
// that a test drive, a drag run and the bench measure the car its sheet describes, on tyres at their best.
// Runs inside the step: plain arithmetic, nothing allocated.
import type { TyreParams, VehicleState } from './types';

/** Ambient and track temperature, C. */
export const AMBIENT = 25;
/** Share of the sliding work that goes into the tyre's tread; the road and the air take the rest. */
export const TREAD_HEAT_SHARE = 0.5;
/**
 * From this temperature, C, rubber sheared off as smoke takes sliding heat away with it, and past the span after it all
 * of it: however long it is slid, a tread stays under the sum. (Without this a held power slide went on past 500 C.)
 */
export const SMOKE_FROM = 120;
export const SMOKE_SPAN = 100;
/** Heat capacity of the tread that warms and cools in a lap, J/K for each metre of tyre width (0.225 m: about 5 kJ/K). */
export const TREAD_CAPACITY = 22000;
/** Cooling of a tyre, W/K at rest, and more for each m/s of air and road going by. */
export const TYRE_COOLING = 25;
export const TYRE_COOLING_PER_MS = 2.2;
/** Grip lost one spread away from the tyre's best temperature. It goes with the square of the distance... */
export const HEAT_LOSS = 0.06;
/** ...and never takes grip below this share. */
export const HEAT_FLOOR = 0.70;
/** Grip lost evenly as a tyre wears from new to the wear bars... */
export const WEAR_LOSS = 0.08;
/** ...and the last of its life, in which grip falls away quickly by as much as this more. */
export const WEAR_CLIFF = 0.15;
export const WEAR_CLIFF_LOSS = 0.25;
/** Cooling of a brake disc, W/K at rest, and more for each m/s. */
export const DISC_COOLING = 12;
export const DISC_COOLING_PER_MS = 2.4;
/** The brakes keep this share of their force however hot they are... */
export const FADE_FLOOR = 0.55;
/** ...reached this many degrees past the temperature where fade starts. */
export const FADE_SPAN = 250;

/**
 * Turns heat and wear on (rate 1: real; 2: twice as fast, for a short race) or off (0), and gives the car new tyres at
 * a temperature (the default: their best, as from warmers) and cold brakes.
 */
export function setWear(s: VehicleState, rate: number, tyreTemp?: number): void {
  s.wearRate = rate > 0 ? rate : 0;
  for (let i = 0; i < 4; i++) {
    s.tyreTemp[i] = tyreTemp !== undefined ? tyreTemp : (i < 2 ? s.model.tyreFront : s.model.tyreRear).tempBest;
    s.tyreLife[i] = 1; s.brakeTemp[i] = AMBIENT;
  }
}

/** The grip a tyre has at a temperature (C) and with this much of its life left (1 new, 0 worn out), over a new one at its best. */
export function conditionGrip(p: TyreParams, temp: number, life: number): number {
  const d = (temp - p.tempBest) / p.tempSpread;
  const heat = 1 - HEAT_LOSS * d * d;
  let g = (heat > HEAT_FLOOR ? heat : HEAT_FLOOR) * (1 - WEAR_LOSS * (1 - life));
  if (life < WEAR_CLIFF) g *= 1 - WEAR_CLIFF_LOSS * (1 - life / WEAR_CLIFF);
  return g;
}

/** The share of its force a brake keeps at a disc temperature, C. */
export function fade(fadeTemp: number, temp: number): number {
  const over = temp - fadeTemp;
  if (!(over > 0)) return 1;
  return over < FADE_SPAN ? 1 - (1 - FADE_FLOOR) * over / FADE_SPAN : FADE_FLOOR;
}

/**
 * Warms, cools and wears the car's tyres and brakes for one substep, from the forces and wheel speeds it ended with.
 * slipX and slipY: each contact patch's sliding speed, m/s.
 */
export function wearStep(s: VehicleState, slipX: Float64Array, slipY: Float64Array, h: number): void {
  const m = s.model, u = s.u < 0 ? -s.u : s.u;
  for (let i = 0; i < 4; i++) {
    const p = i < 2 ? m.tyreFront : m.tyreRear;
    const slide = Math.abs(s.wheelFx[i] * slipX[i]) + Math.abs(s.wheelFy[i] * slipY[i]);
    const T = s.tyreTemp[i];
    const kept = T <= SMOKE_FROM ? 1 : T >= SMOKE_FROM + SMOKE_SPAN ? 0 : 1 - (T - SMOKE_FROM) / SMOKE_SPAN;
    s.tyreTemp[i] = T + h * (TREAD_HEAT_SHARE * kept * slide - (TYRE_COOLING + TYRE_COOLING_PER_MS * u) * (T - AMBIENT)) / (TREAD_CAPACITY * p.width);
    const life = s.tyreLife[i] - s.wearRate * slide * h / p.wearEnergy;
    s.tyreLife[i] = life > 0 ? life : 0;
    const B = s.brakeTemp[i], cap = i < 2 ? m.brakes.heatFront : m.brakes.heatRear;
    if (cap > 0) s.brakeTemp[i] = B + h * (s.wheelBrake[i] * Math.abs(s.wheelOmega[i]) - (DISC_COOLING + DISC_COOLING_PER_MS * u) * (B - AMBIENT)) / cap;
  }
}
