/* Street X counts clean exits: out of a bend, from its sharpest point to 20 m past its end, with no contact and the car on
   the tarmac. Pure: no THREE, no DOM. A slide does not count against it: these cars slide at the limit in every bend. */
import type { Bend } from './bends';

/** The rules of a Street X, as a drift has its own (drift.ts): 2 has no nitrous. They are in the stamp of a run (rules.ts), so a time set with the bottle open is not compared with one without. */
export const STREETX_RULES = 2;

/** The exit runs on this far past the bend's end, metres (or to the next bend, if that comes first). */
export const EXIT_M = 20;
/** A touch harder than this, m/s into a wall or a car, is contact. */
export const TOUCH = 1;

export class CleanExits {
  clean = 0; done = 0; private k = 0; private ok = true;
  private readonly spans: { from: number; to: number }[];
  /** `len`: the lap, metres; `half`: half the tarmac's width. */
  constructor(bends: Bend[], len: number, readonly laps: number, private readonly half: number) {
    const lap = [...bends].sort((p, q) => p.s - q.s), start = (i: number) => lap[i % lap.length].a + (i >= lap.length ? len : 0);
    this.spans = lap.map((b, i) => ({ from: b.s, to: Math.min((b.b < b.s ? b.b + len : b.b) + EXIT_M, Math.max(b.s + 1, start(i + 1) < b.s ? start(i + 1) + len : start(i + 1))) }));
    this.len = len;
  }
  private readonly len: number;
  get of(): number { return this.spans.length * this.laps; }
  /** `s`: race metres (across laps); `off`: metres off the centre line; `hit`: the hardest touch since the last step. True or false on the step an exit ends, else null. */
  step(s: number, off: number, hit: number): boolean | null {
    if (!this.spans.length || this.done >= this.of) return null;
    const q = this.spans[this.k % this.spans.length], at = Math.floor(this.k / this.spans.length) * this.len;
    if (s < at + q.from) return null;
    if (Math.abs(off) > this.half || hit > TOUCH) this.ok = false;
    if (s < at + q.to) return null;
    const ok = this.ok; this.k++; this.done++; this.ok = true; if (ok) this.clean++;
    return ok;
  }
}
