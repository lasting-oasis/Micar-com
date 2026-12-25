/* Fewer pixels for a device that cannot keep up, so that the car still answers in time. It looks at how long frames take, two
   seconds at a time: when too many are late it draws smaller, one step after the other, and goes back up only after a long
   calm, a longer one each time that proves too early. Where drawing less brings nothing (the processor is what is slow, or the
   screen shows thirty pictures a second) it goes back to full and stays there, in that place. The clock is handed in; no DOM. */

/** the share of the usual width and height that is drawn, step by step */
export const SCALES = [1, .85, .72, .6] as const;
/** how long it looks and how long a calm must be, s; late is this much over the target; too many late, hardly any; what counts as a gain; longer is a hitch, not a pace, ms */
const LOOK_S = 2, CALM_S = 20, LATE = 1.25, MANY = .3, FEW = .03, GAIN = .92, HITCH_MS = 250;

export class Shed {
  level = 0;
  private t = 0; private n = 0; private late = 0; private calm = 0; private wait = CALM_S; private full = 0; private tried = false; private done = false;
  /** `target`: how long a frame may take, ms */
  constructor(private target: number) {}
  get scale(): number { return SCALES[this.level]; }
  /** Looks anew: something else is drawn now, or nothing was for a while. */
  clear(): void { this.t = this.n = this.late = 0; }
  /** The car is somewhere else (the town, the hub, another circuit): what was slow there may not be here. It goes on from the size it has; what the pace here is measured by is the first look at it, unless the picture is too small by then to tell. */
  elsewhere(): void { this.clear(); this.done = this.tried = false; this.wait = CALM_S; this.calm = 0; this.full = Infinity; }
  /** One drawn frame of `ms`. True when the scale has changed. */
  frame(ms: number): boolean {
    if (this.done) return false;
    if (ms > HITCH_MS) { this.clear(); return false; }
    this.t += ms; this.n++; if (ms > this.target * LATE) this.late++;
    if (this.t < LOOK_S * 1000) return false;
    const mean = this.t / this.n, late = this.late / this.n; this.clear();
    if (late > MANY) {
      this.calm = 0; if (this.tried) { this.wait *= 2; this.tried = false; }
      if (this.level === 0 || this.level === 1 && this.full === Infinity) this.full = mean;
      if (this.level < SCALES.length - 1) { this.level++; return true; }
      if (mean > this.full * GAIN) { this.level = 0; this.done = true; return true; }
      return false;
    }
    this.calm = late < FEW ? this.calm + LOOK_S : 0; if (this.calm >= CALM_S) this.tried = false;
    if (!this.level || this.calm < this.wait) return false;
    this.level--; this.calm = 0; this.tried = true; return true;
  }
}
