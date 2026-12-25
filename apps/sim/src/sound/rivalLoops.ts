/* The loops of the engines met on this visit. A pair takes the engine model some 50 ms here and four times that on a phone, so
   it is made a few milliseconds a frame, begun before anyone races (a race's rivals drive the player's car) or when an opponent comes
   near, and then kept. */
import { loopsOf, type Loops, type RivalEngine, type Steps } from './rivalLoop';

/** ms a frame may spend: the step that is under way when they are over (half a millisecond at most here, four times that on a phone) still has to end inside 4. */
export const WORK_MS = 2;
/** The first steps of a visit run before the browser has compiled their code: now and then one takes a millisecond here for that alone, four on a phone. While they last a frame stops at the first long one. */
export const COLD = 64, COLD_MS = .5;
/** Engines kept; a pair is 100 kB. More than this many different ones come near only over a long evening. */
export const KEEP = 8;

export class LoopShelf {
  /** the one asked for longest ago first */
  private readonly made = new Map<string, Loops>(); private readonly making = new Map<string, Steps<Loops>>(); private readonly keys = new WeakMap<object, string>();
  constructor(private readonly make: (e: RivalEngine, sampleRate: number) => Steps<Loops> = loopsOf, private readonly clock: () => number = () => performance.now(), private cold = COLD) {}
  private key(e: RivalEngine): string { if (e === 'electric') return e; let k = this.keys.get(e); if (!k) this.keys.set(e, k = JSON.stringify(e)); return k; }
  /** An engine's loops; null until they are made, and then this is what asks for them. */
  get(e: RivalEngine, sampleRate: number): Loops | null {
    const k = this.key(e), l = this.made.get(k); if (l) { this.made.delete(k); this.made.set(k, l); return l; }
    if (!this.making.has(k)) this.making.set(k, this.make(e, sampleRate)); return null;
  }
  get busy(): boolean { return this.making.size > 0; }
  /** Once a frame: goes on with what was asked for, for WORK_MS at most. */
  work(): void {
    if (!this.busy) return; const end = this.clock() + (this.cold > 0 ? COLD_MS : WORK_MS);
    for (const [k, g] of this.making) {
      for (;;) { const r = g.next(); this.cold--; if (r.done) { this.making.delete(k); this.made.set(k, r.value); if (this.made.size > KEEP) this.made.delete(this.made.keys().next().value!); break; } if (this.clock() >= end) return; }
      if (this.clock() >= end) return;
    }
  }
}
/** The page's own. */
export const RIVAL_LOOPS = new LoopShelf();
