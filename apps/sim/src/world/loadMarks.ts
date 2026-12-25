/* How long a visitor waits, milestone by milestone, the first time and every time after: the way into the world, and each
   circuit. The clock is handed in; no DOM. What it gathers is read by the load smoke (__micar.loads()). */
import { percentile } from './loadStats';

/** `data`: its road is known. `drivable`: there is a road to drive on. `model`: the real scenery is up. `dressed`: with all its pictures. */
export type Mark = 'data' | 'drivable' | 'model' | 'dressed';
export type Part = 'data' | 'model' | 'texture';
/** Times in ms from its start. `warm`: it was loaded before in this visit. `longest`: the longest frame until it was dressed, given up or left. */
export type Load = { what: string; warm: boolean; at: Partial<Record<Mark, number>>; failed: Part[]; longest: number; open: boolean };

export class LoadMarks {
  readonly list: Load[] = [];
  private t0 = new WeakMap<Load, number>(); private known = new Set<string>();
  constructor(private now: () => number) {}
  begin(what: string): Load { const l: Load = { what, warm: this.known.has(what), at: {}, failed: [], longest: 0, open: true }; this.t0.set(l, this.now()); this.list.push(l); if (this.list.length > 60) this.list.shift(); return l; }
  /** The first time a milestone is reached counts; the last one closes the load, and the next of its kind is a warm one. */
  mark(l: Load, m: Mark): void { if (!l.open || l.at[m] !== undefined) return; l.at[m] = this.now() - this.t0.get(l)!; if (m === 'dressed') { l.open = false; if (!l.failed.length) this.known.add(l.what); } }
  /** A part of it did not come. Without its data there is nothing to drive on and it is over; without its model or a picture it goes on. */
  fail(l: Load, p: Part): void { if (!l.open) return; if (!l.failed.includes(p)) l.failed.push(p); if (p === 'data') l.open = false; }
  /** The player left before it was done. */
  leave(l: Load): void { l.open = false; }
  /** One drawn frame of `ms`: it counts towards every load under way. */
  frame(ms: number): void { for (const l of this.list) if (l.open && ms > l.longest) l.longest = ms; }
}
/** The median and the 95th percentile of a milestone over the loads that reached it, cold and warm apart; null for none. */
export function waits(list: readonly Load[], m: Mark): Record<'cold' | 'warm', { n: number; p50: number; p95: number } | null> {
  const of = (warm: boolean) => { const v = list.filter(l => l.warm === warm && l.at[m] !== undefined).map(l => l.at[m]!); return v.length ? { n: v.length, p50: percentile(v, 50)!, p95: percentile(v, 95)! } : null; };
  return { cold: of(false), warm: of(true) };
}
