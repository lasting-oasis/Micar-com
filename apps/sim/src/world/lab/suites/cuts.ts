import { boxFree, hashWalls, HULL_BOX, type WallHash } from '../../contact';
import { EVENTS, FLEET_SPECS } from '../../data';
import { STEP } from '../../driver';
import { trackLoaded, trackOfEvent } from '../../strip/district';
import { crossGate, gateAt, GATE_OVER_M } from '../../strip/gates';
import { speedPlan, type SpeedPlan } from '../../strip/plan';
import { buildRoute, routePoint, routeProgress, type Pt, type Route } from '../../strip/routes';
import { zoneWalls } from '../../strip/zone';
import { SURFACES } from '../../surface';
import { eventOf, LabWorld } from '../race';
import { Report, type Suite } from '../suite';

/** A way through a corner between two places of the road (m along it): off its middle by `oa` m to the right at the first and by `ob` at the second, and bowed between them as far as `bow` says (0: straight across). */
export type Way = { a: number; b: number; oa: number; ob: number; bow: number };
/** A piece of road a car could leave out: straight over from a to b with no wall in between, `saves` m of it; `gate`: a checkpoint of that piece would miss the car. */
export type Cut = { a: number; b: number; saves: number; gate: boolean };
const DS = 4, BEFORE = 100, AFTER = 140, WORTH = 15, CAR = FLEET_SPECS.ronin, DISC = { hl: 1, hw: 1 }, soft = (u: number): number => u * u * (3 - 2 * u);
const halfOf = (event: string): number => trackLoaded(trackOfEvent(event))!.centre.width / 2;

/** Every piece of an event's road that saves more than WORTH m to leave out, the most of each corner. */
export function cutsOf(event: string): Cut[] {
  const W = new LabWorld({ event, seed: 3, rivals: false }), { route } = W.S.runner.active!, L = route.len, half = halfOf(event) + GATE_OVER_M, walls = hashWalls(zoneWalls(W.zone)), all: Cut[] = [];
  for (let a = 0; a < L - 20; a += DS) { const p = routePoint(route, a); for (let b = a + 24; b <= Math.min(L, a + 400); b += DS) {
    const q = routePoint(route, b), c = Math.hypot(q.x - p.x, q.z - p.z), saves = b - a - c; if (saves <= WORTH) continue;
    let clear = true; for (let k = 1; k < c && clear; k++) clear = boxFree(p.x + (q.x - p.x) * k / c, p.z + (q.z - p.z) * k / c, 0, DISC, walls, []);
    if (clear) all.push({ a, b, saves, gate: route.cps.some(s => s > a && s <= b && crossGate(gateAt(route, s, half), p.x, p.z, q.x, q.z) == null) });
  } }
  const out: Cut[] = []; for (const c of all.sort((p, q) => Number(p.gate) - Number(q.gate) || q.saves - p.saves)) if (!out.some(o => c.a < o.b && c.b > o.a)) out.push(c); // one that no checkpoint sees comes first
  return out;
}
/** The route with this way in it (open, from 60 m before the start), and how far from the road's middle it goes. */
export function through(route: Route, w: Way): { line: Route; wide: number } {
  const off = (s: number, o: number): Pt => { const p = routePoint(route, s); return [p.x - p.tz * o, p.z + p.tx * o]; }, pts: Pt[] = [], A = off(w.a, w.oa), B = off(w.b, w.ob), pa = routePoint(route, w.a), pb = routePoint(route, w.b), c = Math.hypot(B[0] - A[0], B[1] - A[1]), m = w.bow * c, n = Math.max(2, Math.round(c / DS)); let wide = 0;
  for (let s = route.loop ? -60 : 0; s < w.a - 1; s += DS) pts.push(off(s, w.oa * soft(Math.max(0, (s - w.a + BEFORE) / BEFORE))));
  for (let k = 0; k <= n; k++) {
    const t = k / n, t2 = t * t, t3 = t2 * t, h = 2 * t3 - 3 * t2 + 1, i = t3 - 2 * t2 + t, j = t3 - t2, p: Pt = [h * A[0] + i * pa.tx * m + (1 - h) * B[0] + j * pb.tx * m, h * A[1] + i * pa.tz * m + (1 - h) * B[1] + j * pb.tz * m];
    pts.push(p); wide = Math.max(wide, routeProgress(route, p[0], p[1], (w.a + w.b) / 2, (w.b - w.a) / 2 + 20).d);
  }
  for (let s = w.b + DS; s <= Math.min(route.len, w.b + AFTER + 200); s += DS) pts.push(off(s, w.ob * soft(Math.max(0, (w.b + AFTER - s) / AFTER))));
  return { line: buildRoute(pts, false), wide };
}
/** Whether the car has room between the walls along it, from `from` to `to`. */
function open(line: Route, from: number, to: number, walls: WallHash): boolean {
  for (let s = from; s < to; s++) { const p = routePoint(line, s); if (!boxFree(p.x, p.z, Math.atan2(p.tx, p.tz), CAR.hull ?? HULL_BOX, walls, [])) return false; }
  return true;
}
/** How fast that line goes at this share of the grip, less where it leaves the road, and what the plan says it takes. */
function planned(route: Route, line: Route, w: Way | null, half: number, mu: number, effort: number): { plan: SpeedPlan; s: number } {
  const lat = mu * effort * 9.81, brake = lat * .85, plan = speedPlan(line, { lat, brake }), { v, ds } = plan; let s = 0;
  if (w) { for (let i = 0; i < v.length; i++) { const at = i * ds; if (at > w.a && at < w.b + 60) { const q = routePoint(line, at); if (routeProgress(route, q.x, q.z, (w.a + w.b) / 2, (w.b - w.a) / 2 + 60).d > half + .3) v[i] *= Math.sqrt(SURFACES.grass.grip); } }
    for (let i = v.length - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * brake * ds)); }
  for (let i = 0; i < v.length; i++) s += ds / Math.min(45, v[i]);
  return { plan, s };
}
export type Pass = { /** the race's clock well past the corner; Infinity: it never got there, or the race did not count it */ t: number; missed: boolean; /** the hardest knock on the way through it */ hit: number };
/** The race from its start, alone, by this way through the corner (none: down the middle of the road) until `to` m along the road. */
export function drive(event: string, w: Way | null, to: number, effort: number): Pass {
  const W = new LabWorld({ event, seed: 3, rivals: false, grid: 0, car: CAR }), a = W.S.runner.active!, V = W.D.V, line = w ? through(a.route, w).line : a.route, P = W.pilot({ effort, route: line }); P.plan.v.set(planned(a.route, line, w, halfOf(event), V.P.mu, effort).plan.v);
  let hit = 0, missed = false; W.play(300, STEP, () => { if (a.pS > to - AFTER - 300) hit = Math.max(hit, V.hit); missed ||= !!a.wrongShown; return missed || a.pS >= to; });
  return { t: a.pS >= to && !missed ? a.time : Infinity, missed, hit };
}

export const suite: Suite = {
  id: 'cuts',
  about: 'Is there road a car can leave out over the grass, and is it quicker and still counted?',
  run(full) {
    const R = new Report(), races = EVENTS.filter(e => e.type !== 'drag' && e.type !== 'drift'), KEEP = full ? 6 : 3, efforts = full ? [.8, .95] : [.8], s = (v: number) => Number.isFinite(v) ? +v.toFixed(2) : null; let found = 0;
    for (const ev of races) for (const cut of cutsOf(ev.id)) {
      const half = halfOf(ev.id), E = half - 1.1, W = new LabWorld({ event: ev.id, seed: 3, rivals: false, car: CAR }), { route } = W.S.runner.active!, mu = W.D.V.P.mu, walls = hashWalls(zoneWalls(W.zone)), to = Math.min(route.len - 20, cut.b + AFTER), road: { w: Way; s: number }[] = [], grass: typeof road = []; found++;
      // the plan sorts the ways through it; the best of them are driven
      for (const a of [cut.a - 12, cut.a]) for (const b of [cut.b - 8, cut.b + 4]) for (const oa of [-E, 0, E]) for (const ob of [-E, 0, E]) for (const bow of [.1, .35, .7, 1.1]) {
        const w = { a, b, oa, ob, bow }, { line, wide } = through(route, w), kind = wide > half + .3 ? grass : wide <= half - .9 ? road : null; if (kind && open(line, a, b + 60, walls)) kind.push({ w, s: planned(route, line, w, half, mu, .8).s });
      }
      const best = (list: typeof road) => { let t = Infinity, how = '', refused = 0, driven = 0; for (const { w } of list.sort((p, q) => p.s - q.s).slice(0, KEEP)) for (const e of efforts) { const p = drive(ev.id, w, to, e); driven++; if (p.missed) refused++; else if (p.hit <= 1 && p.t < t) { t = p.t; how = `${w.a} to ${w.b} m, ${w.oa.toFixed(1)} to ${w.ob.toFixed(1)}, bow ${w.bow}, effort ${e}`; } } return { t, how, refused, driven }; };
      const G = best(grass), D = best(road), middle = Math.min(...efforts.map(e => drive(ev.id, null, to, e).t)), won = Math.min(D.t, middle) - G.t;
      R.row({ event: ev.id, 'from m': cut.a, 'to m': cut.b, 'm left out': +cut.saves.toFixed(0), checkpoint: cut.gate, 'middle of the road s': s(middle), 'best on the road s': s(D.t), 'best over the grass s': s(G.t), 'won by it s': s(won), 'ways over it': grass.length, driven: G.driven, 'not counted': G.refused, how: G.how });
      if (cut.gate) R.check(`${eventOf(ev.id).name}: ways across at ${cut.a} to ${cut.b} m that counted`, G.driven > 0 && G.refused === G.driven, `${G.driven - G.refused} of ${G.driven}`, 'none');
      else R.check(`${eventOf(ev.id).name}: s won over the grass at ${cut.a} to ${cut.b} m, where no checkpoint is`, !(won > .5), s(won) ?? 'no way through', 'at most 0.5');
    }
    R.check('corners where road can be left out', found >= 2, found, 'at least Harbour\'s hairpin and the airfield\'s');
    return R;
  },
};
