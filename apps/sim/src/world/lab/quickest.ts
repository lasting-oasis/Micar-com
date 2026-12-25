/* The quickest honest runs there are: a car with every part the shop has, set up for the time and nothing else, and driven without a fault. The server's
   floors (payout.ts raceFloor) are set under them, and the suite `endings` holds every one of them to that. No THREE, no DOM. */
import { CAR_CATALOG } from '../../carCatalog';
import { FLEET_SPECS, STOCK_CFG, TUNE_DEF, driveSpecFor } from '../data';
import { NO_INPUT, type PerfCfg, type Tune, type VehicleSpec } from '../physics';
import { LabWorld } from './race';

const ALL: PerfCfg = { engine: 3, ecu: 3, turbo: 3, trans: 3, susp: 3, nos: 3, tires: 3, brakes: 3, weight: 3 }, cfg = { ...STOCK_CFG, perf: ALL };
/** The set-up of a drag. 72,000 runs over the six quickest cars, with any set-up and any driving, came down to it: the very quickest were .1 s under these, and .014 s in the quickest car. */
const DRAG: Tune = { ...TUNE_DEF, gears: -1, turbo: 1, nitrous: 1, aero: 1, ride: -1 };
/** Every gear held to just under the revs that cut the engine out, and the bottle opened at the best of these speeds (m/s). */
const HOLD = 130, FROM = [24, 28, 32, 36, 40];

/** The best run of this drag in this car. */
export function quickestDrag(event: string, car: VehicleSpec): LabWorld {
  let best: LabWorld | null = null;
  for (const from of car.motor ? [0] : FROM) {
    const w = new LabWorld({ event, car, cfg, tune: DRAG, stage: 5, seed: 3 }), V = w.D.V, P = V.P, last = P.gears.length;
    w.hands = () => ({ ...NO_INPUT, fwd: V.gear === last && V.rpm > P.redline + 95 ? 0 : 1, manual: true, nos: V.u >= from, shiftUp: V.gear > 0 && V.gear < last && V.shift <= 0 && V.rpm > P.redline + HOLD });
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
