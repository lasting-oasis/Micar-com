/* Which rules a result was set under, as one short text (pure): the car physics, the road, and for a drift or a Street X its own.
   Two results compare, and one replaces the other as a best, only under the same stamp. Nobody has to remember to change it:
   the road's part is read from the road, and physicsPrint.test.ts fails until PHYSICS_PRINT is what the physics really does. */
import { hashString } from '@micar/engine';
import type { EventDef } from './data';
import { PHYSICS_VERSION } from './physics';
import { STREETX_RULES } from './strip/cleanExits';
import { routeFor, trackLoaded } from './strip/district';
import { DRIFT_RULES } from './strip/drift';
import type { Route } from './strip/routes';

/** What the car physics does, as a code: physicsPrint.test.ts drives a fixed script and says the new one when it changes. */
export const PHYSICS_PRINT = '1055i19';
/** The physics of a run. A run on another model (H: the new core) passes its own version and print, and its driving help. */
export const PHYSICS = PHYSICS_VERSION + '-' + PHYSICS_PRINT;

const prints = new WeakMap<Route, string>();
/** The road as a code: its points from the first one, to the centimetre, and its checkpoints; moving a circuit elsewhere in the world is no change. */
export function routePrint(r: Route): string {
  let p = prints.get(r); if (p) return p;
  const [x0, z0] = r.pts[0], c = (v: number) => Math.round(v * 100) + 0;
  p = hashString([+r.loop, ...r.pts.map(q => c(q[0] - x0) + ',' + c(q[1] - z0)), ...r.cps.map(c)].join(';')).toString(36); prints.set(r, p); return p;
}
export const rulesStamp = (ev: Pick<EventDef, 'type' | 'laps'>, route: Route, physics = PHYSICS): string =>
  [physics, routePrint(route) + 'x' + (route.loop ? ev.laps || 1 : 1), ...(ev.type === 'drift' ? ['d' + DRIFT_RULES] : ev.type === 'streetx' ? ['x' + STREETX_RULES] : [])].join('.');
/** The stamp of a run of this event now. A circuit that has not loaded yet has no road to read: the text then ends in a dot and stands for any road (the menus, until it is mounted). */
export const stampNow = (ev: EventDef, physics = PHYSICS): string => trackLoaded(ev.track) ? rulesStamp(ev, routeFor(ev.id), physics) : physics + '.';
export const underRules = (r: string, stamp: string): boolean => stamp.endsWith('.') ? r.startsWith(stamp) : r === stamp;
