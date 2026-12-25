/* One row for each run that was settled: a page names its run with a key of its own when it enters, and a result that comes
   again under a key on record is answered with what it paid the first time and pays nothing more. An account's rows are
   saved in the same write as its money, so after a crash either both are there or neither is. Pure. */
import type { EventEntry, Reward } from './payout';
import type { Outcome } from './raceResult';

/** Not for good: by the server's clock the run has had less time than its race takes. That is a run made up, or one whose entry
 *  and result came together over a line that had stood still: asked again a little later, it is paid. */
export const TOO_EARLY = 'too early';
/** Nor is this: two results that are owed come together after a lost connection, and the pause between two prizes has to pass (payout.ts PAID_COOLDOWN_MS). */
export const TOO_SOON = 'too soon after the last paid event';
export const askAgain = (why: string): boolean => why === TOO_EARLY || why === TOO_SOON;
/** How long a run can be asked for: a page keeps its result this long (outbox.ts), and the server its entry (payout.ts ENTRY_TTL_MS). */
export const HOLD_MS = 45 * 60_000;
/** How many settled runs are kept (a repeat comes within minutes, not dozens of races later). */
export const RUNS_KEPT = 30;
/** What a run paid, and the claim it was paid on. `rules`: the version of the rules it was raced and paid under. */
export type SettledRun = { key: string; ev: string; at: number; outcome: Outcome; pos: number; time: number | null; score: number; rules: string } & Reward;

export const isRunKey = (k: unknown): k is string => typeof k === 'string' && /^[\w-]{12,40}$/.test(k);
export const onRecord = (runs: readonly SettledRun[] | undefined, key: string | undefined): SettledRun | undefined => key === undefined ? undefined : runs?.find(r => r.key === key);
/** Those a page can still ask for. */
export const stillAsked = (runs: readonly SettledRun[] | undefined, now: number): SettledRun[] | undefined => Array.isArray(runs) ? runs.filter(r => r && now - r.at <= HOLD_MS) : undefined;
/** `runs` with one more; those nobody can ask for any more, and the oldest of too many, let go. */
export const withRun = (runs: readonly SettledRun[] | undefined, run: SettledRun): SettledRun[] => [...(stillAsked(runs, run.at) ?? []), run].slice(-RUNS_KEPT);
/** When the newest of them that paid was settled; 0 with none. */
export const lastPaid = (runs: readonly SettledRun[] | undefined): number => (runs ?? []).reduce((at, r) => r.cash || r.octane || r.rep ? Math.max(at, r.at) : at, 0);
export const rewardOf = ({ cash, octane, rep, stamps }: SettledRun): Reward => ({ cash, octane, rep, stamps });

/** How many entries are set aside for one driver. */
export const ASIDE_KEPT = 4;
/** `was`, and the entries (`left`) that a new one takes the place of, whose results may still be on their way: each with the moment it was replaced, by which its race
 *  had to be driven (payout.ts validateFinish). Else races opened all at once would each be paid after the time of one. */
export function setAside(was: readonly EventEntry[] | undefined, left: readonly (EventEntry | undefined)[], now: number): EventEntry[] {
  const all = new Map((Array.isArray(was) ? was as EventEntry[] : []).filter(e => e && now - e.startedAt <= HOLD_MS).map(e => [e.key, e]));
  for (const e of left) if (e?.key && !all.has(e.key)) all.set(e.key, { ...e, until: now });
  return [...all.values()].slice(-ASIDE_KEPT);
}
