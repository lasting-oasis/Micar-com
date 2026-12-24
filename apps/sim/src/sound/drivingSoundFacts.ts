import { resolveVehicle, type CarRef } from '../world/vehicle';
import { soundFactsFor } from './carSound';

/** What a car's sound is made from: the engine it drives with that year, or 'electric'. */
export function drivingSoundFacts(car: CarRef, bodyStyle: string, redline: number) {
  const v = resolveVehicle({ ...car, bodyStyle });
  return v.power === 'electric' ? 'electric' as const : soundFactsFor({ engine: v.engine, bodyStyle, redline, wheelbaseM: v.wheelbaseM });
}
