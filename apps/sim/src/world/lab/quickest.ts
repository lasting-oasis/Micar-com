/* The quickest honest runs there are: a car with every part the shop has, set up for the time and nothing else, and driven without a fault. The server's
   floors (payout.ts raceFloor) are set under them, and the suite `endings` holds every one of them to that. No THREE, no DOM. */
import { CAR_CATALOG } from '../../carCatalog';
import { FLEET_SPECS, STOCK_CFG, TUNE_DEF, driveSpecFor } from '../data';
import { STEP } from '../driver';
import { NO_INPUT, copyState, stepVehicle, type Input, type PerfCfg, type Tune, type Vehicle, type VehicleSpec } from '../physics';
import { LabWorld } from './race';

const ALL: PerfCfg = { engine: 3, ecu: 3, turbo: 3, trans: 3, susp: 3, nos: 3, tires: 3, brakes: 3, weight: 3 }, cfg = { ...STOCK_CFG, perf: ALL };
/** The set-up of a drag; the gears' own (Tune.gears) goes with how the car leaves the line. */
const DRAG: Tune = { ...TUNE_DEF, turbo: 1, nitrous: 1, aero: 1, ride: -1 };
/** Ways off the line: in which gear, with the gears set how, and either with the pedal on the floor and the bottle opened at `from` (m/s), or, without `from`, with the pedal where the driven wheels just hold and the bottle open
 *  whenever they would hold on the floor too. The strongest cars go best from second or third, and all-wheel drive on the floor. A wide search (any set-up, any launch, any pedal and any gear change) drove the quickest
 *  car .06 s better than these do over the quarter mile, and .12 s over the half. */
const STARTS: { gear: number; gears: number; from?: number }[] = [...[24, 28, 32, 36, 40].map(from => ({ gear: 1, gears: -1, from })), { gear: 1, gears: -1 }, { gear: 2, gears: -1 }, { gear: 3, gears: 0 }], ONE_GEAR = [{ gear: 1, gears: 0, from: 0 }, { gear: 1, gears: 0 }];
/** Every gear is held to just under the revs that cut the engine out. */
const HOLD = 130;
/** Whether a driven wheel lets go with this much pedal, in the step to come. */
const spins = (V: Vehicle, I: Input, fwd: number): boolean => { const c = copyState(V); stepVehicle(c, { ...I, fwd }, STEP, false); return c.spinF > V.spinF || c.spinR > V.spinR; };
/** The most pedal at which none does. */
function holds(V: Vehicle, I: Input): number { if (!spins(V, I, 1)) return 1; let a = 0, b = 1; for (let i = 0; i < 12; i++) { const m = (a + b) / 2; if (spins(V, I, m)) b = m; else a = m; } return a; }

/** The best run of this drag in this car. */
export function quickestDrag(event: string, car: VehicleSpec): LabWorld {
  let best: LabWorld | null = null;
  for (const s of car.motor ? ONE_GEAR : STARTS) {
    const w = new LabWorld({ event, car, cfg, tune: { ...DRAG, gears: s.gears }, stage: 5, seed: 3 }), V = w.D.V, P = V.P, last = P.gears.length;
    w.hands = () => {
      const I: Input = { ...NO_INPUT, fwd: 1, manual: true }; if (w.S.runner.active?.state === 'count') { I.shiftUp = V.gear < s.gear && V.shift <= 0; return I; }
      if (V.gear === last && V.rpm > P.redline + 95) { I.fwd = 0; return I; }
      I.shiftUp = V.gear < last && V.shift <= 0 && V.rpm > P.redline + HOLD; I.nos = s.from === undefined ? !spins(V, I, 1) : V.u >= s.from; if (s.from === undefined) I.fwd = holds(V, I); return I;
    };
    w.finish(60); if (!best || (w.results[0]?.time ?? Infinity) < (best.results[0]?.time ?? Infinity)) best = w;
  }
  return best!;
}
/** Round a circuit or along a road at 95% of its grip, alone. */
export function quickestLap(event: string, car: VehicleSpec): LabWorld { const w = new LabWorld({ event, car, cfg, tune: { ...TUNE_DEF, aero: 1, stiff: 1, turbo: 1 }, stage: 5, seed: 3, rivals: false }); w.pilot({ effort: .95 }); w.finish(1500); return w; }

/** Every car that drives like no other before it in the catalogue, whatever its body looks like, and the five rentals. */
export function everyCar(): { name: string; spec: VehicleSpec }[] {
  const seen = new Set<string>(), out: { name: string; spec: VehicleSpec }[] = [];
  const add = (name: string, spec: VehicleSpec): void => { const k = JSON.stringify({ ...spec, id: '', name: '', hull: null }); if (!seen.has(k)) { seen.add(k); out.push({ name, spec }); } };
  for (const [make, list] of Object.entries(CAR_CATALOG)) for (const { model, style } of list) for (const year of [2024, 2010]) add(`${make} ${model}`, driveSpecFor({ make, model, bodyStyle: style, year }));
  for (const spec of Object.values(FLEET_SPECS)) add(spec.name, spec);
  return out;
}
