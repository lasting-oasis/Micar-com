// The game's way onto the physics core (packages/physics DESIGN.md section 13): which driver a car gets, by the switch.
// With the old model asked for (switch.ts) makeDriver builds world/driver.ts's Driver exactly as the scene always has, and
// nothing of the core is fetched. It is a file of its own either way, asked for by the World: a visitor to the counter
// has no use for it.
import type { Actions } from '../actions';
import { Driver, type DriveState } from '../driver';
import type { Params, PerfCfg, Tune, VehicleSpec } from '../physics';
import { PHYSICS } from '../rules';
import type { Rides } from '../strip/racer';
import type { TyreView } from '../tyreView';
import type { CoreCar, CoreSource } from './model';
import { assistsChosen, coreChosen, corePhysics, type DrivingMode } from './switch';

type Core = typeof import('./all');
let core: Core | null = null, coming: Promise<boolean> | null = null, missed = false;
/** Fetches the core; true once it is here. A fetch that fails is tried again at the next call. */
export function loadCore(): Promise<boolean> {
  return coming ??= import('./all').then(m => { core = m; return true; }, () => { coming = null; missed = true; return false; });
}
/** Whether it is here. */
export const coreHere = (): boolean => core !== null;
/** Whether a car to be got into has to wait for the core: it is chosen and on its way (asked for here, if nobody has). Not once a fetch has failed: the old model is better than no car, and it is asked for again. */
export function corePending(): boolean {
  if (core || !coreChosen()) return false;
  if (!coming) void loadCore();
  return !missed;
}

/** A driver for a car got into at `start` (metres, h): the core's when the switch is on, with the assists chosen, else the old model's. The switch is read here only: the car being driven never changes its model. A core that has not arrived yet leaves this car on the old model, and is fetched for the next. */
export function makeDriver(car: CoreCar, spec: VehicleSpec, state: DriveState, start: { x: number; z: number; h: number },
  actions?: Actions, notice?: (txt: string) => void, wanted: boolean = coreChosen()): Driver {
  if (wanted && core) return new core.CoreDriver(car, spec, state, start, { actions, notice, preset: assistsChosen() });
  if (wanted) void loadCore();
  return new Driver(spec, state, start, actions);
}

/** A car on the new physics as the Garage asks after it: a set-up's Params with its figures (core/works.ts), under the aids of `key`; `source`: what its figures rest on. */
export type Works = { key: string; source: CoreSource; params: (perf: PerfCfg, tune: Tune) => Params };
/** The same choice as makeDriver's, for the Garage: null when the next car is the old model's, or the core is not here (yet). */
export function worksOf(car: CoreCar, spec: VehicleSpec): Works | null {
  if (!coreChosen() || !core) return null;
  const c = core, aids = assistsChosen(); return { key: 'core|' + aids, source: c.sourceOf(car), params: (perf, tune) => c.worksFor(car, spec, perf, tune, aids) };
}

/** A car's engine in words, and what its figures rest on, as the core has it. Only once the core is here. */
export const engineWordsOf = (car: CoreCar): string => core!.engineWordsOf(car);
export const sourceIn = (car: CoreCar): CoreSource => core!.sourceOf(car);

/** Which model a driver drives on (null: none). */
export function driverKind(d: Driver | null | undefined): DrivingMode | null {
  return d ? (core?.isCoreDriver(d) ? 'core' : 'classic') : null;
}

/** The physics this car's results are set under (rules.ts stampNow). */
export const physicsOf = (d: Driver | null | undefined): string => core?.isCoreDriver(d) ? corePhysics(d.preset) : PHYSICS;

/** The cars of this car's rivals: on the core as it is, or null for the old model's. */
export const ridesOf = (d: Driver | null | undefined): Rides | null => core?.isCoreDriver(d) ? d.rides : null;

/** The tyres the HUD shows: null on the old model, whose have no temperature. */
export const tyresOf = (d: Driver | null | undefined): TyreView | null => core?.isCoreDriver(d) ? d.tyres : null;

/** Whether the shift light may show (driver.ts shiftCue): on the old model, whenever the driver shifts by hand. */
export const shiftCue = (d: Driver | null, manual: boolean): boolean => core ? core.shiftCue(d, manual) : manual;
