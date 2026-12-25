/* An outrun with a rival in the hub (pure, metres). The two agree on a road the moment it starts: straight on at every fork
   from where the rival is, OUTRUN.LEN metres to a finish. The lead is measured along that road and nowhere else: a car off
   to the side, however far, leads by nothing. Won: OUTRUN.LEAD ahead along the road, or first over the finish. Lost: as far
   behind, second over the finish, or off the road for OUTRUN.OFF_S seconds (contact lost). */
import { sendOn, type AI } from './ai';
import type { EventFx } from './events';
import { eyes, type Eyes } from './eyes';
import { paceOf, type Reach } from './pace';
import { roadAhead } from './roadGraph';
import { buildRoute, routeProgress, type Pt, type Route } from './routes';

/** LEAD that decides it; LEN of the agreed road, with BACK metres behind the rival and RUNOUT past the finish; OFF_M from its
 *  middle a car is off it, OFF_S for how long it may be (JOIN_S to get onto it at the start); SHORTEST road worth an outrun.
 *  What a short cut saves over the metres driven is not lead: SLACK of it is let go (a bend's inside), and the place it comes
 *  back to is looked for up to SKIP times as far on as was driven. */
export const OUTRUN = { LEAD: 300, LEN: 1500, BACK: 40, RUNOUT: 250, OFF_M: 12, OFF_S: 8, JOIN_S: 12, SHORTEST: 600, SKIP: 1.5, SLACK: 10 };
export type Outrun = {
  A: AI; t: number; state: 'run' | 'done'; t2: number;
  /** what the rival sees of the others on the road, and means to do about it */
  eyes: Eyes;
  /** the agreed road, and how far along it the finish is */
  route: Route; finish: number;
  /** the player: metres along the road (null before the first step), metres of short cut taken off them, seconds off the road (0: on it; it starts below 0, with longer to get onto it) and metres driven since */
  at: number | null; cut: number; off: number; drove: number;
  /** the player's lead along the road, m (negative: behind); how it was decided */
  gap: number; why?: 'lead' | 'finish' | 'route';
};
type Fx = Pick<EventFx, 'banner' | 'sfx'>;

/** Drops the points where a line doubles back on itself, the sharpest turn first, until none is over 50 degrees: the hub's centre line has a small knot at each of its four corners. */
function unknot(pts: Pt[]): Pt[] {
  const p = pts.slice(), turn = (i: number) => { const ax = p[i][0] - p[i - 1][0], az = p[i][1] - p[i - 1][1], bx = p[i + 1][0] - p[i][0], bz = p[i + 1][1] - p[i][1]; return Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz)); };
  for (;;) { let most = .87, k = -1; for (let i = 1; i < p.length - 1; i++) { const t = turn(i); if (t > most) { most = t; k = i; } } if (k < 0) return p; p.splice(k, 1); }
}
/** The road an outrun with this rival would be run on. */
export function outrunRoute(A: { x: number; z: number; h: number }): Route {
  const at: Pt = [A.x, A.z];
  return buildRoute(unknot([...roadAhead(at, A.h + Math.PI, OUTRUN.BACK).slice(1).reverse(), ...roadAhead(at, A.h, OUTRUN.LEN + OUTRUN.RUNOUT)]), false);
}
/** Whether that road will do: long enough (the paddock's own road ends after 60 m), and the rival is on it. */
export const openRoad = (A: { x: number; z: number }, r: Route): boolean => r.len >= OUTRUN.SHORTEST && routeProgress(r, A.x, A.z, OUTRUN.BACK, 45).d <= OUTRUN.OFF_M;

/** What a stage's rival asks of its car, from the player's own: level with a driver who uses about .4 g of grip in the bends at stage 1, .5, .6, .8 and .9 g at stage 5. */
export const rivalReach = (topMs: number, accel: number, mu: number, stage: number): Reach => ({ top: topMs * (.72 + .05 * stage), acc: accel * (.8 + .04 * stage), brk: 6 + .4 * stage, lat: 9.81 * mu * (.42 + .08 * stage) });

/** `mu` the player's tyres, `v` the player's speed: the rival is already moving when the flag drops, so a flying start is worth nothing. */
export function startOutrun(A: AI, topMs: number, accel: number, stage: number, fx?: Fx, o: { mu?: number; v?: number; route?: Route } = {}): Outrun {
  const route = o.route ?? outrunRoute(A), r = rivalReach(topMs, accel, o.mu ?? 1, stage), s = routeProgress(route, A.x, A.z, OUTRUN.BACK, 45).s;
  sendOn(A, route, s); A.lane = 0; // down the middle: between the two lanes of the traffic
  const had = A.v; A.pace = paceOf(route, r); A.vmax = r.top; A.acc = r.acc; A.brk = r.brk + 2; A.v = Math.max(had, Math.min(o.v ?? 0, A.pace.at(s))); // (what it cannot use of that for the others on the road it sees at its first look: eyes.ts)
  fx?.banner('Outrun: get 300 m ahead'); fx?.sfx('go');
  return { A, t: 0, state: 'run', t2: 0, eyes: eyes(had), route, finish: Math.max(0, Math.min(route.len - 50, s + OUTRUN.LEN)), at: null, cut: 0, off: OUTRUN.OFF_S - OUTRUN.JOIN_S, drove: 0, gap: 0 };
}
/** 'won' or 'lost' on the step that decides it, 'done' 2.2 s later (the scene then sends the rival on its way), 'run' otherwise. */
export function updateOutrun(o: Outrun, PV: { x: number; z: number; vx: number; vz: number }, dt: number, fx?: Fx): 'run' | 'won' | 'lost' | 'done' {
  o.t += dt; if (o.state === 'done') { o.t2 += dt; return o.t2 > 2.2 ? 'done' : 'run'; }
  const step = Math.hypot(PV.vx, PV.vz) * dt; o.drove += step;
  const first = o.at === null, away = !first && o.off !== 0, from = o.at ?? o.A.s, reach = away ? OUTRUN.SKIP * o.drove : 0;
  const q = routeProgress(o.route, PV.x, PV.z, from + reach / 2, reach / 2 + 45), on = q.d <= OUTRUN.OFF_M;
  if (first || (on && q.s - from <= (away ? reach + 45 : 1.5 * step + 2))) {
    if (away) o.cut += Math.max(0, q.s - from - o.drove - OUTRUN.SLACK);
    o.at = on ? q.s : Math.min(q.s, o.A.s); o.drove = 0; if (on) o.off = 0; // beside the road at the start is not ahead
  } else o.off += dt;
  const mine = o.at! - o.cut, theirs = o.A.s; o.gap = mine - theirs;
  const end = (won: boolean, why: NonNullable<Outrun['why']>) => { o.state = 'done'; o.why = why; fx?.banner(won ? 'Outrun won' : why === 'route' ? 'Outrun lost: off the route' : 'Outrun lost', !won); fx?.sfx(won ? 'finish' : 'no'); return won ? 'won' as const : 'lost' as const; };
  if (o.off === 0 && o.gap >= OUTRUN.LEAD) return end(true, 'lead');
  if (o.off === 0 && mine >= o.finish && (theirs < o.finish || o.gap > 0)) return end(true, 'finish'); // (both in one step: the one ahead was first)
  if (o.gap <= -OUTRUN.LEAD) return end(false, 'lead');
  if (theirs >= o.finish) return end(false, 'finish');
  if (o.off >= OUTRUN.OFF_S) return end(false, 'route');
  return 'run';
}
/** Seconds left to get back on the road; null while the player is on it. */
export const backIn = (o: Outrun): number | null => o.state === 'run' && o.at !== null && o.off !== 0 ? Math.max(0, Math.ceil(OUTRUN.OFF_S - o.off)) : null;
