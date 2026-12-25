/* What the server saw of one racer's run. It follows the racer's poses along the race's own route and never takes the
   page's word for how far it has come (a pose's `s`): a pose moves a run on by no more than a car can drive in the time
   since the pose before, so a run that is at the line went all the way round, and was there when its poses say. Pure: no
   socket, and no clock of its own. */
import { crossGate, gatesOf, type Gate } from './strip/gates';
import { routeProgress, type Route } from './strip/routes';

/** Metres a second that no car a room lends reaches (they are stock, and top out under 67: runCheck.test.ts). */
export const RUN_V = 100;
/** Further from the route's line than this a car is off the circuit (the walls stand about 4 m off a tarmac at most 6 m
 *  to each side): its run stands still until it is back, and then takes up where a car could have got to. */
export const OFF_M = 14;
/** A run is seen whole while its poses come no further apart than this, and no later than this behind its quickest one. */
export const DENSE_MS = 1000;
/** How far a finish may be from what the poses show (two clocks, and half a metre in the reading of a place), ms. */
export const CLOCK_MS = 250;
/** A run whose poses end this short of the line, at their last speed, is home all the same, ms. */
export const CARRY_MS = 500;
/** The whole way back, or on, is searched for a car no more often than this (it costs a hundred times what following it does), ms. */
export const BEHIND_MS = 500;
/** How far past a checkpoint a run may be read before it has to have gone through its gate, and how much wider than the page's own the gate is here (between two poses a car swings out by less than this), m. */
export const GATE_M = 5, GATE_WIDER_M = 2;

export class RunCheck {
  /** race metres of the newest pose that counts, and its instant on the shared clock */
  s: number; t: number;
  /** when its poses reached the line; null until they have */
  home: number | null = null;
  /** poses that counted; the longest silence between two of them (ms); how late the latest-coming one was (ms) */
  n = 0; gap = 0; late = 0;
  private quickest = Infinity; private seenAt: number; private lookedAt = -Infinity;
  private x: number | null = null; private z = 0; private v = 0; // where the newest pose was, and its speed (m/s)
  private readonly gates: Gate[]; private k = 0; private inX: number | null = null; private inZ = 0; private blind = false; // a lap's gates; how many it went through; the newest pose in, counted or not; a silence that hides which way it went
  /** `at`: the race metres of its grid place (behind the line: negative). `finish`: the race metres a run is home at. `half`: how far a
   *  gate reaches to each side (strip/gates.ts), as on the page; 0: a race without any, a drag. */
  constructor(private readonly route: Route, readonly finish: number, readonly goAt: number, at: number, half = 0) { this.s = at; this.t = this.seenAt = goAt; this.gates = half > 0 ? gatesOf(route, half + GATE_WIDER_M) : []; }
  /** The race metres of the next gate. */
  private gateS(): number { const n = this.gates.length, L = this.route.len; return n ? Math.floor(this.k / n) * L + (this.route.cps[this.k % n + 1] ?? L) : Infinity; }

  /** A pose made at `t` on the shared clock, here at `now`. */
  pose(t: number, x: number, z: number, now: number): void {
    if (this.home !== null || !(t > this.seenAt) || t > now + CLOCK_MS) return; // home already; older than one that is in; from the future
    if (t - this.seenAt > DENSE_MS) this.blind = true;
    if (this.gates.length && this.inX !== null && crossGate(this.gates[this.k % this.gates.length], this.inX, this.inZ, x, z) !== null) this.k++;
    this.inX = x; this.inZ = z; this.seenAt = t; this.quickest = Math.min(this.quickest, now - t);
    const dt = t - this.t, q = this.find(x, z, RUN_V * dt / 1000 + 2, now);
    if (q === null) return;
    // past a checkpoint only through its gate; which way it went in a longer silence is taken on trust, and such a run is not `whole`
    if (this.blind) { while (q > this.gateS()) this.k++; this.blind = false; } else if (q > this.gateS() + GATE_M) return;
    const line = this.finish - .5, s0 = this.s; // (a place is read to half a metre: routeProgress)
    if (q >= line) this.home = t - dt * (q > s0 ? Math.max(0, q - line) / (q - s0) : 0);
    this.n++; this.gap = Math.max(this.gap, dt); this.late = Math.max(this.late, now - t - this.quickest);
    if (this.x !== null && dt >= 20) this.v = Math.min(RUN_V, Math.hypot(x - this.x, z - this.z) / dt * 1000);
    this.x = x; this.z = z; this.s = q; this.t = t;
  }
  /** Where on the race (x, z) is: near where the run was, and no further on than `reach`; else, after a silence of four
   *  seconds or more, further on than near is, by as much as it can have come; else, a car put back on the
   *  route, up to half a lap behind (more than that behind is less than that ahead: the far leg of a hairpin that was cut
   *  across, where the run stands still until the car is back). Null: off the circuit, or further on than it can be. */
  private find(x: number, z: number, reach: number, now: number): number | null {
    const near = Math.min(400, reach + 10), q = routeProgress(this.route, x, z, this.s, near);
    if (q.d <= OFF_M) return q.s <= this.s + reach ? q.s : null;
    if (!this.route.loop && this.s <= 0 && q.s <= .5) return 0; // on the grid of an open road, which begins at its start line
    if (now - this.lookedAt < BEHIND_MS) return null; this.lookedAt = now;
    let on: { s: number; d: number } | null = null; // the nearest road of all those, not the first (Harbour's hairpin has two within OFF_M). Only after a silence: a car whose poses come is near, or off the circuit
    if (this.blind) for (let a = this.s + near; a < Math.min(this.s + reach, this.finish + 50); a += 100) { const q = routeProgress(this.route, x, z, a, 50); if (q.d <= OFF_M && q.d < (on?.d ?? Infinity) && q.s > this.s && q.s <= this.s + reach) on = q; }
    if (on) return on.s;
    for (let back = this.s - near; back > this.s - this.route.len / 2 && back > -200; back -= 100) { const b = routeProgress(this.route, x, z, back, 50); if (b.d <= OFF_M) return b.s; }
    return null;
  }
  /** No more poses will come (the racer says so, or the connection is gone): a run a moment from the line is home, at its
   *  last speed. That is reckoned, not seen, so such a run is not `whole`. */
  cut(): void { const ms = this.home === null && this.v > 0 ? (this.finish - this.s) / this.v * 1000 : Infinity; if (ms <= CARRY_MS) { this.home = this.t + ms; this.gap = Infinity; } }
  /** Whether a finish at `at` (the shared clock) is the one that was seen. */
  fits(at: number): boolean { return this.home !== null && Math.abs(at - this.home) <= CLOCK_MS; }
  /** Seen whole up to a finish at `at`: every stretch of it, and on time. */
  whole(at: number): boolean { return this.fits(at) && this.gap <= DENSE_MS && this.late <= DENSE_MS; }
}
