import { hashWalls, hitWalls, noTouch } from '../../contact';
import { EVENTS } from '../../data';
import { STEP } from '../../driver';
import { copyState, makeVehicle, resetVehicle, syncBody, type Vehicle } from '../../physics';
import { makeAI } from '../../strip/ai';
import { bends } from '../../strip/bends';
import { courseOf, spot } from '../../strip/course';
import { routeFor, trackLoaded, trackOfEvent } from '../../strip/district';
import { Pack, seat, steerFor, type Rival } from '../../strip/racer';
import { zoneGround, zoneWalls } from '../../strip/zone';
import { axlesOf, standOn } from '../../surface';
import { STOCK } from '../field';
import { Report, type Suite } from '../suite';

/** Where the wall used to pay most, before a knock into one cost speed along it as well: 1.27 and 1.32 s (events and metres along them). */
const PAID = [['drylagoon_x', 3108], ['harbour_gp', 3007]] as const, paidOnce = (event: string, a: number): boolean => PAID.some(([e, at]) => trackOfEvent(e) === trackOfEvent(event) && Math.abs(a - at) < 2);
/** The computer's best driver uses 96% of the grip. Who brakes later is 0.4 to 0.6 s quicker without a wall at each of the three bends where one comes nearest to paying, so a ride that beats that driver by less than this (s) beats nobody. */
const SPARE = .35;
/** How it is ridden: from `lead` m before the bend to `tail` m after it, `over` m beyond the road's edge on the outside, the wheel turned towards the wall by `push` while the car touches it, and at `cap` m/s at most where the bend begins. */
type Ride = { a: number; b: number; o: number; cap: number; slow: number; push: number };

export const suite: Suite = {
  id: 'walls',
  about: 'Is the wall on the outside of a bend ever a quicker way round it than the brakes?',
  run(full) {
    const R = new Report(), roads = new Map(EVENTS.filter(e => e.loop && e.type !== 'drift').map(e => [trackOfEvent(e.id), e.id])), T = noTouch(), aim = { x: 0, z: 0 }, K = { effort: .96, wander: 0, slip: 0, line: 1, react: 0, guard: false }, P = STOCK; let n = 0, most = -Infinity, where = '', before = Infinity;
    for (const event of full ? roads.values() : PAID.map(p => p[0])) {
      const zone = { kind: 'track', track: trackLoaded(trackOfEvent(event))! } as const, route = routeFor(event), half = zone.track.centre.width / 2, c = courseOf(route, half * 2), G = zoneGround(zone), W = hashWalls(zoneWalls(zone));
      // the best of the computer's drivers, alone; on a ride another hand has the wheel: at the wall, and the gas down but for a touch of the brakes before the bend
      const drive = (from: Vehicle | null, s: number, to: number, w?: Ride) => {
        const A = makeAI({ s }), M: Rival = { ...seat(A, P, 5), K, grip: 1, wait: 0, V: { ...(from ?? makeVehicle(P)) } }, V = M.V; if (from) Object.assign(V, copyState(from)); else { spot(c, s, 0, aim); resetVehicle(V, aim.x, aim.z, Math.atan2(c.tx[Math.round(s / c.ds)], c.tz[Math.round(s / c.ds)])); } A.x = V.x; A.z = V.z; A.v = M.v = V.u; let t = 0;
        const pack = new Pack(c, [M], {
          ground: () => { if (w && A.s >= w.a && A.s < w.b) { const v = Math.max(0, V.u), brakes = A.s < w.slow && v > w.cap; spot(c, A.s + 5 + v * .42, w.o, aim); M.I.steer = Math.max(-1, Math.min(1, steerFor(P, V, 2 * Math.sin(Math.atan2(aim.x - V.x, aim.z - V.z) - V.h) / Math.max(4, Math.hypot(aim.x - V.x, aim.z - V.z))) + (V.hit > 0 ? Math.sign(w.o) * w.push : 0))); M.I.fwd = brakes ? 0 : 1; M.I.back = brakes ? 1 : 0; } standOn(V, G, axlesOf(P)); },
          road: () => { V.hit = hitWalls(V, P.hull, W, noTouch(T)); if (V.hit > 0) syncBody(V); return V.hit; } });
        for (; A.s < to && t < 60; t += STEP) pack.step(STEP, null); return { t: A.s < to ? Infinity : t, V };
      };
      for (const B of bends(route)) {
        const once = paidOnce(event, B.a); if (full ? Math.abs(B.turn) < .7 : !once) continue;
        const lap = B.a < 800 ? route.len : 0, a = B.a + lap, len = (B.b - B.a + route.len) % route.len, from = a - 200, to = a + len + 260, { V } = drive(null, from - 600, from), clean = drive(V, from, to).t; let wall = Infinity, how = '';
        for (const cap of [28, 36, 80]) for (const lead of [90, 50]) for (const tail of [0, 35]) for (const over of [2.6, 4.5]) for (const push of [0, .2]) { const { t } = drive(V, from, to, { a: a - lead, b: a + len + tail, o: -Math.sign(B.turn) * (half + over), cap, slow: a + len * .3, push }); if (t < wall) { wall = t; how = `${lead} m before to ${tail} m after, ${over} m over the edge, push ${push}, at most ${cap} m/s`; } }
        n++; const late = wall - clean; if (once) before = Math.min(before, late); if (-late > most) { most = -late; where = `${event} at ${Math.round(B.a)} m`; }
        R.row({ event, 'bend at m': Math.round(B.a), 'radius m': Math.round(B.r), 'turns by': Math.round(B.turn * 57.3), 'on the road s': +clean.toFixed(2), 'along the wall s': Number.isFinite(wall) ? +wall.toFixed(2) : null, 'later by the wall s': Number.isFinite(late) ? +late.toFixed(2) : null, ride: how });
      }
    }
    R.check('bends searched', full ? n >= 100 : n === PAID.length, n, full ? '100 or more' : String(PAID.length));
    R.check('where it used to pay most: what a ride along the wall loses against the brakes (s)', before > .1 && before < 30, before, 'over 0.1');
    R.check(`the most a ride along a wall wins over the computer's best driver (s): ${where}`, most < SPARE, most, `under ${SPARE}`);
    return R;
  },
};
