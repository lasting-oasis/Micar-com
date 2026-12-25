/* A run against the driver's best (pure). The course is cut at every checkpoint and at the lines that split a lap in three;
   at each cut a run has a value, the race time or in a drift the points so far, read between two steps so that it does not
   depend on the frame rate. What a sector took is the difference of two cuts, so the three always add up to the result. */
import type { Route } from './routes';
import { SECTORS } from './timing';

/** What each third of a lap took, all laps together: seconds, or points. */
export type Secs = [number, number, number];
/** `s`: race metres; `sec`: the third of the lap that ends here, null at a checkpoint inside one. */
export type Cut = { s: number; sec: number | null };
/** seconds the HUD shows the difference after a cut */
export const CUE_S = 2.5;

export function cutsOf(route: Route, laps = 1): Cut[] {
  const L = route.len, lines = Array.from({ length: SECTORS }, (_, k) => L * (k + 1) / SECTORS), lap: Cut[] = lines.map((s, sec) => ({ s, sec }));
  for (const c of route.cps) if (c > 1 && !lines.some(s => Math.abs(s - c) < 1)) lap.push({ s: c, sec: null });
  lap.sort((p, q) => p.s - q.s);
  return Array.from({ length: route.loop ? laps : 1 }, (_, n) => lap.map(c => ({ ...c, s: n * L + c.s }))).flat();
}
export class Splits {
  /** the value at each cut passed */
  readonly at: number[] = [];
  private s = 0; private v = 0;
  constructor(readonly cuts: readonly Cut[]) {}
  /** The run is at `s` race metres with the value `v`. How many cuts it passed on the way here. */
  step(s: number, v: number): number {
    const had = this.at.length;
    for (let c = this.cuts[had]; c && c.s <= s; c = this.cuts[this.at.length]) this.at.push(this.v + (v - this.v) * (s > this.s ? Math.max(0, Math.min(1, (c.s - this.s) / (s - this.s))) : 1));
    this.s = s; this.v = v; return this.at.length - had;
  }
  /** Points that were counted are lost again (a drift's chain): nothing up to here is worth more than `v`. */
  lose(v: number): void { this.at.forEach((p, i) => { this.at[i] = Math.min(p, v); }); this.v = Math.min(this.v, v); }
  /** The run is home with the result `v`, which is what the last cut says. */
  home(v: number): void { this.step(Math.max(this.s, this.cuts[this.cuts.length - 1].s), v); this.at[this.cuts.length - 1] = v; }
  /** The three sectors; null until the run is home. */
  secs(): Secs | null {
    if (this.at.length < this.cuts.length) return null;
    const out: Secs = [0, 0, 0]; let was = 0; this.cuts.forEach((c, i) => { if (c.sec !== null) { out[c.sec] += this.at[i] - was; was = this.at[i]; } }); return out;
  }
}
/** A difference as text: seconds to a hundredth, or points; a true minus. Zero has no sign. */
export const diffText = (d: number, points: boolean): string => { const a = points ? Math.round(Math.abs(d)).toLocaleString('en-US') : Math.abs(d).toFixed(2); return (/[1-9]/.test(a) ? (d < 0 ? '−' : '+') : '') + a; };
/** Less time is better, and more points. */
export const isGain = (d: number, points: boolean): boolean => (points ? d > 0 : d < 0);
/** The HUD's word for `CUE_S` seconds after a cut (`since` it was passed): the difference from the best run there. */
export function splitCue(at: readonly number[], best: readonly number[] | undefined, since: number, points: boolean): { txt: string; good: boolean } | null {
  const i = at.length - 1; if (i < 0 || since > CUE_S || !best || best[i] === undefined) return null;
  const d = at[i] - best[i]; return { txt: diffText(d, points), good: isGain(d, points) };
}
/** Two runs sector by sector: the differences, and which sector gained and which lost the most (null: none by a hundredth, or a point). */
export function compareSecs(now: Secs, best: Secs, points: boolean): { diff: Secs; total: number; gained: number | null; lost: number | null } {
  const diff = now.map((v, k) => v - best[k]) as Secs, least = points ? 1 : .005, good = diff.map(d => (points ? d : -d));
  const max = Math.max(...good), min = Math.min(...good);
  return { diff, total: diff[0] + diff[1] + diff[2], gained: max >= least ? good.indexOf(max) : null, lost: min <= -least ? good.indexOf(min) : null };
}
