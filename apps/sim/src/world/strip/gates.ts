/* Gates across a route: the checkpoints and the finish line, each a segment on the ground. A gate counts when a car's
   path goes over it along the route, inside its width; where on the step it did is a fraction, so a crossing is timed
   between two physics ticks. Pure: no THREE, no DOM. */
import { routePoint, type Route } from './routes';

/** The line across the route at (x, z): (tx, tz) is the way through it, `half` its reach to each side, metres. */
export type Gate = { x: number; z: number; tx: number; tz: number; half: number };

/** A gate reaches this far past each edge of the tarmac. The walls stand about 4 m off it on every circuit, so no car can
 *  get round one there; and the nearest other leg of a route is 19 m from any gate (Harbour), so none reaches across it. */
export const GATE_OVER_M = 5;

export function gateAt(route: Route, s: number, half: number): Gate { const p = routePoint(route, s); return { x: p.x, z: p.z, tx: p.tx, tz: p.tz, half }; }

/** One lap's gates in the order they are driven: a loop's checkpoints and then its line (the start line, at its first
 *  point); an open route's checkpoints, the last of them its finish. */
export function gatesOf(route: Route, half: number): Gate[] {
  const g = route.cps.slice(1).map(s => gateAt(route, s, half));
  return route.loop ? [...g, gateAt(route, 0, half)] : g;
}

/** Where on the way from (x0, z0) to (x1, z1) the gate was crossed, 0..1; null when it was not: short of it, over it
 *  already, against the route, or round its end. Being exactly on the line counts as over it. */
export function crossGate(g: Gate, x0: number, z0: number, x1: number, z1: number): number | null {
  const d0 = (x0 - g.x) * g.tx + (z0 - g.z) * g.tz, d1 = (x1 - g.x) * g.tx + (z1 - g.z) * g.tz;
  if (!(d0 < 0 && d1 >= 0)) return null;
  const f = d0 / (d0 - d1), lat = (z0 + (z1 - z0) * f - g.z) * g.tx - (x0 + (x1 - x0) * f - g.x) * g.tz;
  return Math.abs(lat) <= g.half ? f : null;
}
