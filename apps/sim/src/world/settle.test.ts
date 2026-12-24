import { describe, expect, it } from 'vitest';
import { RUNS_KEPT, isRunKey, onRecord, rewardOf, withRun, type SettledRun } from './settle';

const run = (n: number): SettledRun => ({ key: 'run-key-' + String(n).padStart(6, '0'), ev: 'royal_drag', at: n, outcome: 'finished', pos: 1, time: 9, score: 0, rules: 'classic-2-x.y', cash: 100 + n, octane: 1, rep: 2, stamps: ['strip:drag'] });
describe('the record of settled runs', () => {
  it('a run on record is found by its key, with what it paid', () => {
    const runs = withRun(withRun(undefined, run(1)), run(2));
    expect(rewardOf(onRecord(runs, run(1).key)!)).toEqual({ cash: 101, octane: 1, rep: 2, stamps: ['strip:drag'] });
    expect(onRecord(runs, run(3).key)).toBeUndefined(); expect(onRecord(runs, undefined)).toBeUndefined(); expect(onRecord(undefined, run(1).key)).toBeUndefined();
  });
  it('the newest are kept, and the list given is not changed', () => {
    let runs: SettledRun[] | undefined; for (let i = 0; i < 40; i++) runs = withRun(runs, run(i));
    expect(runs!).toHaveLength(RUNS_KEPT); expect(runs![0].at).toBe(40 - RUNS_KEPT); expect(runs!.at(-1)!.at).toBe(39);
    const before = [run(1)]; withRun(before, run(2)); expect(before).toHaveLength(1);
  });
  it('only a plain name of 12 to 40 characters is a key', () => {
    expect(isRunKey('a'.repeat(12))).toBe(true); expect(isRunKey('9f'.repeat(16))).toBe(true);
    for (const bad of ['short', 'a'.repeat(41), 'has space in it', '__proto__ {}', 7, null, undefined, {}]) expect(isRunKey(bad)).toBe(false);
  });
});
