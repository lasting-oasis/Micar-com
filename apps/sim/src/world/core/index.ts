// The game's way onto the physics core (packages/physics DESIGN.md section 13): which driver a car gets, by the switch.
// With the switch off (the default) makeDriver builds world/driver.ts's Driver exactly as the scene always has.
import type { Actions } from '../actions';
import { Driver, type DriveState } from '../driver';
import type { VehicleSpec } from '../physics';
import { CoreDriver, isCoreDriver } from './driver';
import type { CoreCar } from './model';
import { PHYSICS } from '../rules';
import { assistsChosen, coreChosen, corePhysics, type DrivingMode } from './switch';

export { CoreDriver, isCoreDriver, shiftCue } from './driver';
export { coreModelFor, type CoreCar } from './model';
export { assistsChosen, coreChosen, drivingMode, type DrivingMode } from './switch';

/** A driver for a car got into at `start` (metres, h): the core's when the switch is on, with the assists chosen, else the old model's. The switch is read here only: the car being driven never changes its model. */
export function makeDriver(car: CoreCar, spec: VehicleSpec, state: DriveState, start: { x: number; z: number; h: number },
  actions?: Actions, notice?: (txt: string) => void, core: boolean = coreChosen()): Driver {
  return core ? new CoreDriver(car, spec, state, start, { actions, notice, preset: assistsChosen() }) : new Driver(spec, state, start, actions);
}

/** Which model a driver drives on (null: none). */
export function driverKind(d: Driver | null | undefined): DrivingMode | null {
  return d ? (isCoreDriver(d) ? 'core' : 'classic') : null;
}

/** The physics this car's results are set under (rules.ts stampNow). */
export const physicsOf = (d: Driver | null | undefined): string => isCoreDriver(d) ? corePhysics(d.preset) : PHYSICS;
