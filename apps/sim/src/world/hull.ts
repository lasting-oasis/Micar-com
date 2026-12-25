/* The size of a car to what it touches: walls, other cars, and the ground under each wheel. It is measured from the model that is drawn
   (scripts/build-hulls.ts) and read from a file and not from the loaded model, so that a car is the same size on the road, in a test, and when
   its drive is driven again; and before its model has arrived. */
import { modelIdOf, rowByGameName } from '../carModels';
import { HULL_BOX, type Hull } from './contact';
import table from './hulls.json';

/** by model id, then by body style: the length, half the width at the tyres, and the axles ahead of and behind the middle (cm) */
const ROWS = table as unknown as Record<string, [number, number, number, number] | undefined>;
const sizeOf = (id: string | null | undefined): Hull | null => { const r = id ? ROWS[id] : undefined; return r ? { hl: r[0] / 200, hw: r[1] / 100, f: r[2] / 100, r: r[3] / 100 } : null; };

/** The size of a car by its make and model (the real ones or the game's), or by the id of the model it is drawn with; failing those, of the body built for its style. */
export function hullFor(car: { make?: string | null; model?: string | null; bodyStyle?: string | null; meshId?: string | null }): Hull {
  const { make, model } = car, own = make && model ? sizeOf(modelIdOf('rental', `${make} ${model}`)) ?? sizeOf(modelIdOf(make.trim().toLowerCase() === 'chevy' ? 'Chevy' : make, model)) ?? sizeOf(rowByGameName(make, model)?.id) : null;
  return sizeOf(car.meshId) ?? own ?? sizeOf(car.bodyStyle) ?? HULL_BOX;
}
