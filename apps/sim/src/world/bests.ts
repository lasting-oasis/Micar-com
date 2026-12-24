/* A driver's best results, each kept with the rules it was set under (rules.ts). New physics, a new road or new scoring starts
   an entry of its own beside the old ones, and none is ever dropped. The first saves had one number per event, its lowest
   time, a drift's too: it stays where it is, and is read as the entry of the rules of its day. Pure: the server writes the
   account's, ghostStore.ts the device's, the menus read both. */
import type { EventDef, StripRecord } from './data';
import { raceCapS } from './raceResult';
import { underRules } from './rules';
import { TRACKS } from './strip/district';
import type { Secs } from './strip/splits';

/** `r`: the stamp; `t`: seconds; `p`: a drift's points; `sec`: what each third of the lap took, or earned; `car`: driven in. */
export type EventBest = { r: string; t?: number; p?: number; sec?: Secs; car?: string };
/** the stamp of a result saved before results had one */
export const UNSTAMPED = 'classic-1';

const isDrift = (ev: Pick<EventDef, 'type'>): boolean => ev.type === 'drift';
/** What an entry is worth, by the event's own measure; null for one that has none (a drift's old time). */
export const worthOf = (ev: Pick<EventDef, 'type'>, b: EventBest): number | null => (isDrift(ev) ? b.p : b.t) ?? null;
/** Whether `v` beats `best`: more points, or less time. */
export const beats = (ev: Pick<EventDef, 'type'>, v: number, best: number | null): boolean => best === null || (isDrift(ev) ? v > best : v < best);

/** The list with `run` as its stamp's entry, when it is the better one there; the same list when it is not. */
export function withBest<T extends EventBest>(all: readonly T[], ev: Pick<EventDef, 'type'>, run: T): readonly T[] {
  const v = worthOf(ev, run); if (v === null || !Number.isFinite(v) || v <= 0) return all;
  const i = all.findIndex(b => b.r === run.r); if (i >= 0 && !beats(ev, v, worthOf(ev, all[i]))) return all;
  return [...all.filter((_, k) => k !== i), run]; // the newest rules last
}
/** Saves `run` when it is the best under its rules. */
export function keepBest(rec: StripRecord, ev: EventDef, run: EventBest): boolean {
  const all = rec.bests?.[ev.id] ?? [], now = withBest(all, ev, run); if (now === all) return false;
  (rec.bests ??= {})[ev.id] = now as EventBest[]; return true;
}
/** The first saves timed a car that had only sat there until the race ended by itself (raceResult.ts), just over the cap: such a time stays in the save and is read as none. */
const sat = (ev: Pick<EventDef, 'id' | 'type' | 'track' | 'laps' | 'loop'>, t: number): boolean => ev.type !== 'drag' && ev.type !== 'drift' && t > raceCapS((TRACKS.find(k => k.id === ev.track)?.routeLenM?.[ev.id] ?? Infinity) * (ev.loop ? ev.laps || 1 : 1));
/** The best under `stamp`, and those of earlier rules, the latest first. */
export function bestsFor(rec: Pick<StripRecord, 'best' | 'bests'>, ev: Pick<EventDef, 'id' | 'type' | 'track' | 'laps' | 'loop'>, stamp: string): { now: EventBest | null; earlier: EventBest[] } {
  const all = (rec.bests?.[ev.id] ?? []).slice().reverse(), now = all.find(b => underRules(b.r, stamp)) ?? null, old = rec.best[ev.id];
  return { now, earlier: [...all.filter(b => b !== now), ...(old != null && !sat(ev, old) ? [{ r: UNSTAMPED, t: old }] : [])] };
}
/** Three sectors from a message: kept when they are numbers that add up to the result. */
export function readSecs(x: unknown, total: number, points: boolean): Secs | undefined {
  if (!Array.isArray(x) || x.length !== 3 || !x.every(v => typeof v === 'number' && Number.isFinite(v) && v >= 0)) return undefined;
  const r = (v: number) => points ? Math.round(v) : Math.round(v * 1000) / 1000;
  return Math.abs(x[0] + x[1] + x[2] - total) <= (points ? 3 : .05) ? [r(x[0]), r(x[1]), r(x[2])] : undefined;
}
/** Entries that are entries: what a save may hold under `bests`. */
export function cleanBests(x: unknown): Record<string, EventBest[]> | undefined {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return undefined;
  const out: Record<string, EventBest[]> = {};
  for (const [id, l] of Object.entries(x)) { const ok = Array.isArray(l) ? l.filter((b): b is EventBest => !!b && typeof b === 'object' && typeof b.r === 'string' && (Number.isFinite(b.t) || Number.isFinite(b.p))) : []; if (ok.length) out[id] = ok; }
  return Object.keys(out).length ? out : undefined;
}
