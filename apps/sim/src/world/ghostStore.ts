/* The driver's best solo runs on this device, to drive against: the entry (bests.ts) with what the run was worth at each cut,
   its grid place and its trace (strip/ghost.ts). One text per driver and event, some 3 to 9 kB; a trace is only kept with the
   last two rules', as it cannot be raced under others (two: a driver may go back and forth between two models of physics). When the browser will not keep it, it lasts until the page goes. */
import { withBest, type EventBest } from './bests';
import { EVENTS, type EventDef, type StripRecord } from './data';

/** `cuts`: the run's value at each cut (strip/splits.ts); `slot`: its grid place; `style`: the body it was driven in; `g`: its trace. */
export type KeptRun = EventBest & { cuts?: number[]; slot?: number; style?: string; g?: string };
export type Shelf = Pick<Storage, 'getItem' | 'setItem'>;
const HEAD = 'micar.best.v1.', GUEST = 'guest';
const page = new Map<string, string>();
const device = (): Shelf | null => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };
const keyOf = (who: string | null | undefined, ev: string): string => HEAD + (who || GUEST) + '.' + ev;
const read = (k: string, shelf: Shelf | null): string | null => { if (page.has(k)) return page.get(k)!; try { return shelf?.getItem(k) ?? null; } catch { return null; } };

/** Whose runs a player's are, on this device: the account's, the guest's (null), or the tester's, whose cars and parts are lent: theirs are nobody's bests, and stay apart. */
export const runsOf = (me: { accountId?: string | null; tester?: boolean } | null | undefined): string | null => me?.tester ? 'tester' : me?.accountId ?? null;
/** `who`: whose they are (runsOf). */
export function keptRuns(who: string | null | undefined, ev: string, shelf: Shelf | null = device()): KeptRun[] {
  try { const l = JSON.parse(read(keyOf(who, ev), shelf) ?? '[]'); return Array.isArray(l) ? l.filter(b => b && typeof b.r === 'string') : []; } catch { return []; }
}
function write(k: string, all: readonly KeptRun[], shelf: Shelf | null): void {
  const last = all.length - 2, slim = all.map(({ g, cuts, slot, style, ...b }, i): KeptRun => i < last ? b : { ...b, cuts, slot, style, g }), bare = slim.map(({ g: _, ...b }) => b);
  page.delete(k);
  for (const l of [slim, bare]) { try { if (!shelf) break; shelf.setItem(k, JSON.stringify(l)); if (l === slim) return; break; } catch { /* full, or not allowed: once more without the trace */ } }
  page.set(k, JSON.stringify(slim));
}
/** Keeps a finished solo run when it is the best under its rules. */
export function keepRun(who: string | null | undefined, ev: EventDef, run: KeptRun, shelf: Shelf | null = device()): boolean {
  const all = keptRuns(who, ev.id, shelf), now = withBest(all, ev, run); if (now === all) return false;
  write(keyOf(who, ev.id), now, shelf); return true;
}
/** The best run under `stamp`, to drive against. */
export const keptRun = (who: string | null | undefined, ev: string, stamp: string, shelf: Shelf | null = device()): KeptRun | null => keptRuns(who, ev, shelf).find(b => b.r === stamp) ?? null;
/** A guest who signs in keeps what they drove: the better of the two runs, rules by rules. The runs move: the next one to sign in on this device did not drive them (and the old place is emptied first, so there is room). */
export function adoptRuns(from: string | null, to: string, shelf: Shelf | null = device()): void {
  for (const ev of EVENTS) {
    const mine = keptRuns(from, ev.id, shelf); if (!mine.length) continue;
    let all: readonly KeptRun[] = keptRuns(to, ev.id, shelf); for (const r of mine) all = withBest(all, ev, r);
    write(keyOf(from, ev.id), [], shelf); write(keyOf(to, ev.id), all, shelf);
  }
}
/** The record with this device's runs in it, for the menus: a guest's bests are only here. */
export function withDevice(rec: StripRecord, who: string | null | undefined, evs: readonly EventDef[] = EVENTS, shelf: Shelf | null = device()): StripRecord {
  const bests = { ...rec.bests };
  for (const ev of evs) { let all: readonly EventBest[] = bests[ev.id] ?? []; for (const { g: _g, cuts: _c, slot: _s, style: _b, ...b } of keptRuns(who, ev.id, shelf)) all = withBest(all, ev, b); if (all.length) bests[ev.id] = all as EventBest[]; }
  return { ...rec, bests };
}
