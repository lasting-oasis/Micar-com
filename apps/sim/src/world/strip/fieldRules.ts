/* How each other car of a race of people is drawn, decided apart from the drawing: close ones whole, the rest as their far
   version, one whose browser has gone quiet see-through, and one gone for good (or out of the race) not at all. Pure. */
import { LOST_MS, QUIET_MS } from './remote';

export type Look = 'near' | 'far' | 'ghost' | 'none';
/** `dist`: from the camera, in the unit of nearAt / farAt; `was`: how it was drawn the frame before; `quiet`: ms since its
 *  newest pose was made, or since the green light if none has come (null: the race is not on, it stands on its grid place). A page stops sending at the line, so a car that is
 *  home goes the same way as one that is cut off: see-through, then gone. */
export type FieldCar = { dist: number; was: Look; quiet: number | null; hidden: boolean };

/** Near within nearAt (or within farAt if it was near), at most `maxNear` of them, the closest first. */
export function looksOf(cars: readonly FieldCar[], nearAt: number, farAt: number, maxNear: number): Look[] {
  const out = cars.map((c): Look => {
    if (c.hidden || (c.quiet !== null && c.quiet >= LOST_MS)) return 'none';
    if (c.quiet !== null && c.quiet >= QUIET_MS) return 'ghost';
    return c.dist <= nearAt || (c.was === 'near' && c.dist <= farAt) ? 'near' : 'far';
  });
  const near = out.flatMap((l, i) => (l === 'near' ? [i] : [])).sort((a, b) => cars[a].dist - cars[b].dist);
  for (const i of near.slice(maxNear)) out[i] = 'far';
  return out;
}
/** Out of touch, as the timing tower marks it: quiet, and still racing. */
export const outOfTouch = (quiet: number | null | undefined, done: boolean): boolean => !done && quiet != null && quiet >= QUIET_MS;
