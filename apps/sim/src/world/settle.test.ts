import { describe, expect, it } from 'vitest';
import type { EventEntry } from './payout';
import { ASIDE_KEPT, HOLD_MS, RUNS_KEPT, askAgain, isRunKey, onRecord, rewardOf, setAside, stillAsked, withRun, type SettledRun } from './settle';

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
  it('a row goes once no page can ask for its run any more, which is as long as a page keeps a result', () => {
    const at = 1_800_000_000_000, old = { ...run(1), at }, runs = [old, { ...run(2), at: at + 60_000 }];
    expect(withRun(runs, { ...run(3), at: at + HOLD_MS }).map(r => r.key)).toEqual([run(1), run(2), run(3)].map(r => r.key));
    expect(withRun(runs, { ...run(3), at: at + HOLD_MS + 1 }).map(r => r.key)).toEqual([run(2), run(3)].map(r => r.key)); expect(runs).toHaveLength(2);
    expect(stillAsked(runs, at + HOLD_MS + 60_001)).toEqual([]); expect(stillAsked(runs, at + HOLD_MS)).toEqual(runs); expect(stillAsked(undefined, at)).toBeUndefined();
    for (const junk of ['x', 7, { 0: run(1) }]) expect(stillAsked(junk as never, at)).toBeUndefined(); // (a save edited by hand)
  });
  it('only a plain name of 12 to 40 characters is a key', () => {
    expect(isRunKey('a'.repeat(12))).toBe(true); expect(isRunKey('9f'.repeat(16))).toBe(true);
    for (const bad of ['short', 'a'.repeat(41), 'has space in it', '__proto__ {}', 7, null, undefined, {}]) expect(isRunKey(bad)).toBe(false);
  });
});

describe('the entries set aside', () => {
  const T = 1_800_000_000_000, e = (n: number, startedAt = T): EventEntry => ({ eventId: 'royal_drag', startedAt, carId: 'c', key: 'entry-key-' + String(n).padStart(4, '0') });
  it('are those that have a name, with the moment the next one took their place', () => {
    const live = e(1), was = setAside(undefined, [live], T + 5000); expect(was).toEqual([{ ...live, until: T + 5000 }]); expect(live.until).toBeUndefined();
    expect(setAside(was, [e(2, T + 5000)], T + 9000).map(x => x.until)).toEqual([T + 5000, T + 9000]);
    expect(setAside(undefined, [undefined, { ...e(1), key: undefined }], T)).toEqual([]); // (an old page's run has no name to be asked for by)
  });
  it('are there once: the run an account is in and the one of this connection are the same', () => {
    expect(setAside(undefined, [e(1), { ...e(1) }], T)).toHaveLength(1); const was = setAside(undefined, [e(1)], T + 1000); expect(setAside(was, [e(1)], T + 9000)).toEqual(was); // the moment it was replaced stays the first one
  });
  it('are a few, and none older than a race may take', () => {
    let all: EventEntry[] = []; for (let i = 0; i < 9; i++) all = setAside(all, [e(i, T + i)], T + i + 1); expect(all).toHaveLength(ASIDE_KEPT); expect(all.at(-1)!.key).toBe(e(8).key);
    expect(setAside([e(1), e(2, T + 60_000)], [], T + HOLD_MS + 1).map(x => x.key)).toEqual([e(2).key]);
  });
});

describe('a refusal that is not for good', () => {
  it('is one that time alone cures: too early on this clock, or too soon after the last prize', () => {
    expect(['too early', 'too soon after the last paid event', 'no live entry', 'entry expired', 'impossible time'].map(askAgain)).toEqual([true, true, false, false, false]);
  });
});
