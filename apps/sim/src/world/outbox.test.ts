import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HELD_KEY, HOLD_MS, Outbox, noteOf, runKey, stillOwed, type HeldRun, type RunAnswer, type Settling } from './outbox';
import { isRunKey } from './settle';

const run = (key: string, at = Date.now()): HeldRun => ({ key, at, eventId: 'royal_drag', pos: 1, time: 9.1, score: 0, failed: false });
const shelf = (start: Record<string, string> = {}) => { const m = { ...start }; return { m, getItem: (k: string) => m[k] ?? null, setItem: (k: string, v: string) => { m[k] = v; } }; };
beforeEach(() => { vi.useFakeTimers(); }); afterEach(() => { vi.useRealTimers(); });

describe('results on their way to the server', () => {
  it('a run is kept until the server says it is saved, and asked again when no answer comes', () => {
    const sent: string[] = [], told: (RunAnswer | null)[] = [], S = shelf(); let answer: ((a: unknown) => void) | null = null;
    const o = new Outbox(S, (r, a) => { sent.push(r.key); answer = a; return true; }, (_r, a) => { told.push(a); });
    o.put(run('a')); o.send();
    expect(sent).toEqual(['a']);
    vi.advanceTimersByTime(2000); expect(sent).toEqual(['a', 'a']);
    vi.advanceTimersByTime(5000); expect(sent).toHaveLength(3);
    answer!({ ok: true, saved: false, reward: { cash: 5, octane: 0, rep: 0, stamps: [] } });
    expect(o.list()).toHaveLength(1); // paid, but not on its disk: still ours to ask about
    vi.advanceTimersByTime(10_000); expect(sent).toHaveLength(4);
    answer!({ ok: true, again: true, saved: true });
    expect(o.list()).toEqual([]); expect(JSON.parse(S.m[HELD_KEY])).toEqual([]);
    vi.advanceTimersByTime(120_000); expect(sent).toHaveLength(4);
    expect(told.map(a => a && a.saved)).toEqual([null, null, false, null, true]); // unanswered twice, on no disk yet, asked again, saved
  });
  it('a page closed at the line sends its run on the next visit; one too old for the server is let go', () => {
    const S = shelf(); new Outbox(S, () => false, () => {}).put(run('a'));
    const sent: string[] = [], o = new Outbox(S, r => { sent.push(r.key); return true; }, () => {});
    o.send(); expect(sent).toEqual(['a']); o.stop();
    vi.setSystemTime(Date.now() + HOLD_MS);
    expect(new Outbox(S, () => true, () => {}).list()).toEqual([]);
  });
  it('without a connection it says so, and a refusal ends it', () => {
    let up = false, answer: ((a: unknown) => void) | null = null; const told: (RunAnswer | null)[] = [];
    const o = new Outbox(null, (_r, a) => { answer = a; return up; }, (_r, a) => { told.push(a); });
    o.put(run('a')); o.send(); expect(told).toEqual([null]);
    up = true; o.send(); answer!({ ok: false, why: 'no live entry' });
    expect(o.list()).toEqual([]); expect(told[1]).toMatchObject({ ok: false });
    answer!({ ok: true, saved: true }); for (const junk of [null, 'x', {}, 7]) answer!(junk); // late, or no answer at all: nothing more is said
    expect(told).toHaveLength(2);
  });
  it('storage that throws, or holds junk, loses nothing of this visit', () => {
    const bad = { getItem: () => { throw new Error('closed'); }, setItem: () => { throw new Error('full'); } }, o = new Outbox(bad, () => true, () => {});
    o.put(run('a')); expect(o.list()).toHaveLength(1);
    for (const junk of ['{', '7', '[null,{"key":3}]', '{"a":1}']) expect(new Outbox(shelf({ [HELD_KEY]: junk }), () => true, () => {}).list()).toEqual([]);
  });
  it('what the card says of it', () => {
    expect([noteOf(null, true), noteOf({ ok: true, saved: false }, true), noteOf({ ok: true, saved: true }, true)]).toEqual(['held', 'saving', null]);
    expect([noteOf({ ok: false, why: 'no live entry' }, true), noteOf({ ok: false, why: 'no live entry' }, false), noteOf({ ok: false, why: 'entry expired' }, true), noteOf({ ok: false, why: 'impossible time' }, true)]).toEqual(['late', 'guestLost', 'late', 'refused']);
  });
  it('the card promises the prize only while it can still come', () => {
    const owed: Settling[] = [null, 'saving', 'held'], not: Settling[] = ['late', 'guestLost', 'refused', 'noEntry'];
    expect(owed.map(stillOwed)).toEqual([true, true, true]); expect(not.map(stillOwed)).toEqual([false, false, false, false]);
  });
  it('every run has a name of its own, one the server takes', () => {
    const keys = new Set(Array.from({ length: 200 }, runKey));
    expect(keys.size).toBe(200); expect([...keys].every(isRunKey)).toBe(true);
  });
});
