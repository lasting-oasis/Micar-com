/* What the driver has asked the car for and the car has not done yet: gear changes, the hydraulics' hop, and the phone's
   short pull on the hand brake. The screen draws frames and the car moves in steps of 1/120 s, and a frame may run several
   steps or, on a 144 or 240 Hz screen, none. So a press is kept here, in the order it was made, until a step takes it, and
   one step takes it once.

   Gear changes, with a manual box:
   - a press is taken by the next step, and is one gear;
   - while a change is under way (0.17 to 0.42 s) one more press waits for it to end. A press the other way takes the
     waiting one's place; another the same way is refused.
   With an automatic box a gear press is dropped, so that it cannot fire later when the option changes.

   A press the car cannot take (a gear above the top one, reverse at speed) is refused too. `refused` counts them, for the
   screen to show. `clear()` forgets everything waiting: the car was put somewhere, the game paused, the window lost focus. */
import type { Input } from './physics';

export class Actions {
  /** gear presses the car could not take, since this was made */
  refused = 0;
  /** the press waiting for the change under way to end: 1 up, -1 down, 0 none */
  waiting: -1 | 0 | 1 = 0;
  private readonly fresh: (-1 | 1)[] = [];
  private hops = false;
  private pulling = 0;

  /** a gear press: 1 up, -1 down */
  shift(dir: -1 | 1): void { this.fresh.push(dir); }
  hop(): void { this.hops = true; }
  /** the phone's Drift button: pull the hand brake for this many steps from the next one */
  pull(steps: number): void { this.pulling = steps; }
  /** one step of that pull: true while it lasts */
  takePull(): boolean { if (this.pulling <= 0) return false; this.pulling--; return true; }

  /** What the next step is asked for, written into its input. `shifting`: a gear change is under way. */
  take(I: Input, shifting: boolean): void {
    let now = 0;
    if (!I.manual) { this.fresh.length = 0; this.waiting = 0; }
    else {
      if (!shifting) { if (this.waiting) { now = this.waiting; this.waiting = 0; } else now = this.fresh.shift() ?? 0; }
      for (const dir of this.fresh) { if (dir === this.waiting) this.refused++; else this.waiting = dir; }
      this.fresh.length = 0;
    }
    I.shiftUp = now > 0; I.shiftDn = now < 0;
    I.hop = this.hops; this.hops = false;
  }

  clear(): void { this.fresh.length = 0; this.waiting = 0; this.hops = false; this.pulling = 0; }
}
