/* One row for each run that was settled: a page names its run with a key of its own when it enters, and a result that comes
   again under a key on record is answered with what it paid the first time and pays nothing more. An account's rows are
   saved in the same write as its money, so after a crash either both are there or neither is. Pure. */
import type { Reward } from './payout';
import type { Outcome } from './raceResult';

/** The one refusal that is not for good: by the server's clock the run has had less time than its race takes. That is a run made
 *  up, or one whose entry and result came together over a line that had stood still: asked again a little later, it is paid. */
export const TOO_EARLY = 'too early';
/** How many settled runs are kept (a repeat comes within minutes, not dozens of races later). */
export const RUNS_KEPT = 30;
/** What a run paid, and the claim it was paid on. `rules`: the version of the rules it was raced and paid under. */
export type SettledRun = { key: string; ev: string; at: number; outcome: Outcome; pos: number; time: number | null; score: number; rules: string } & Reward;

export const isRunKey = (k: unknown): k is string => typeof k === 'string' && /^[\w-]{12,40}$/.test(k);
export const onRecord = (runs: readonly SettledRun[] | undefined, key: string | undefined): SettledRun | undefined => key === undefined ? undefined : runs?.find(r => r.key === key);
/** `runs` with one more, the oldest let go. */
export const withRun = (runs: readonly SettledRun[] | undefined, run: SettledRun): SettledRun[] => [...(runs ?? []), run].slice(-RUNS_KEPT);
/** When the newest of them that paid was settled; 0 with none. */
export const lastPaid = (runs: readonly SettledRun[] | undefined): number => (runs ?? []).reduce((at, r) => r.cash || r.octane || r.rep ? Math.max(at, r.at) : at, 0);
export const rewardOf = ({ cash, octane, rep, stamps }: SettledRun): Reward => ({ cash, octane, rep, stamps });
