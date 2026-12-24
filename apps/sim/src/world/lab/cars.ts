/* The cars every question about the driving is asked of: the 41 baselines, stock. They are the five rentals and the 36 real models that have
   figures of their own (carSpecs.ts), each with those figures beside it. */
import { CAR_CATALOG } from '../../carCatalog';
import { getCarSpec, hasModelSpec, type CarSpec } from '../../carSpecs';
import { FLEET_SPECS, STOCK_CFG, TUNE_DEF, driveSpecFor } from '../data';
import { carParams, type Params, type PerfCfg, type VehicleSpec } from '../physics';

/** `listed`: what the car's panel says it does (for a rental, the figures of its own row) */
export type Baseline = { name: string; fleet: boolean; spec: VehicleSpec; listed: CarSpec };

let all: Baseline[] | null = null;
export function baselines(): Baseline[] {
  if (all) return all;
  const out: Baseline[] = Object.values(FLEET_SPECS).map(({ name }) => { const [make, model] = name.split(' '); return { name, fleet: true, spec: driveSpecFor({ make, model, rental: true }), listed: getCarSpec({ make, model }) }; });
  for (const [make, list] of Object.entries(CAR_CATALOG)) for (const { model, style } of list) { const car = { make, model, bodyStyle: style }; if (hasModelSpec(car)) out.push({ name: `${make} ${model}`, fleet: false, spec: driveSpecFor(car), listed: getCarSpec(car) }); }
  return all = out;
}
export const stock = (spec: VehicleSpec, perf: PerfCfg = STOCK_CFG.perf): Params => carParams(spec, perf, TUNE_DEF);
