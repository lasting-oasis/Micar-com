import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HELD_KEY, Outbox, awaiting, noteOf, runKey, stillOwed, type HeldRun, type RunAnswer, type Settling } from './outbox';
import { HOLD_MS, isRunKey } from './settle';

const run = (key: string, at = Date.now(), who?: string): HeldRun => ({ key, at, ...(who ? { who } : {}), eventId: 'royal_drag', pos: 1, time: 9.1, score: 0, failed: false });
const shelf = (start: Record<string, string> = {}) => { const m = { ...start }; return { m, getItem: (k: string) => m[k] ?? null, setItem: (k: string, v: string) => { m[k] = v; } }; };
beforeEach(() => { vi.useFakeTimers(); }); afterEach(() => { vi.useRealTimers(); });

describe('results on their way to the server', () => {
  it('a run is kept until the server says it is saved, and asked again when no answer comes', () => {
    const sent: string[] = [], told: (RunAnswer | null)[] = [], S = shelf(); let answer: ((a: unknown) => void) | null = null;
    const o = new Outbox({ all: S }, (r, a) => { sent.push(r.key); answer = a; return true; }, (_r, a) => { told.push(a); });
    o.put(run('a', Date.now(), 'me')); o.send();
    expect(sent).toEqual(['a']);
    vi.advanceTimersByTime(2000); expect(sent).toEqual(['a', 'a']);
    vi.advanceTimersByTime(5000); expect(sent).toHaveLength(3);
    answer!({ ok: true, saved: false, reward: { cash: 5, octane: 0, rep: 0, stamps: [] } });
    expect(o.list()).toHaveLength(1); // paid, but not on its disk: still ours to ask about
    vi.advanceTimersByTime(10_000); expect(sent).toHaveLength(4);
    answer!({ ok: true, again: true, saved: true });
    expect(o.list()).toEqual([]); expect(JSON.parse(S.m[HELD_KEY])).toEqual([]);
    vi.advanceTimersByTime(120_000); expect(sent).toHaveLength(4);
    expect(told.map(a => a && a.saved)).toEqual([false, false, false, false, true]); // the connection is up all the while: being saved, not "no connection"; then saved
  });
  it('a page closed at the line sends its run on the next visit; one too old for the server is let go', () => {
    const S = shelf(); new Outbox({ all: S }, () => false, () => {}).put(run('a', Date.now(), 'me'));
    const sent: string[] = [], o = new Outbox({ all: S }, r => { sent.push(r.key); return true; }, () => {});
    o.send(); expect(sent).toEqual(['a']); o.stop();
    vi.setSystemTime(Date.now() + HOLD_MS);
    expect(new Outbox({ all: S }, () => true, () => {}).list()).toEqual([]);
  });
  it("two tabs of one browser: neither wipes the other's run, and a run settled by one is still answered in the tab whose card waits for it", () => {
    const S = shelf(), told: (RunAnswer | null)[] = [], sent: string[] = []; let answer: ((a: unknown) => void) | null = null;
    const one = new Outbox({ all: S }, () => false, () => {}), two = new Outbox({ all: S }, (r, a) => { sent.push(r.key); answer = a; return true; }, (_r, a) => { told.push(a); });
    one.list(); two.list(); // both open before either has a run
    one.put(run('a', Date.now(), 'me')); two.put(run('b', Date.now(), 'me'));
    expect(JSON.parse(S.m[HELD_KEY]).map((r: HeldRun) => r.key)).toEqual(['a', 'b']);
    two.send(); expect(sent.sort()).toEqual(['a', 'b']); two.stop(); two.drop('a'); // the second one is connected: it brings in both
    expect(JSON.parse(S.m[HELD_KEY]).map((r: HeldRun) => r.key)).toEqual(['b']); expect(one.list().map(r => r.key).sort()).toEqual(['a', 'b']); // the first still asks after its own
    one.drop('a'); expect(JSON.parse(S.m[HELD_KEY]).map((r: HeldRun) => r.key)).toEqual(['b']); answer!({ ok: true, saved: true }); expect(two.list()).toEqual([]);
  });
  it("a guest's run is its own tab's: no other tab sends it, and the same tab opened again can only be told that it is lost", () => {
    const S = shelf(), tab = shelf(), sent: string[] = [], up = (r: HeldRun) => { sent.push(r.key); return true; };
    const o = new Outbox({ all: S, tab }, () => false, () => {}); o.put(run('g')); expect(S.m[HELD_KEY]).toBeUndefined();
    new Outbox({ all: S, tab: shelf() }, up, () => {}).send(); expect(sent).toEqual([]); // another tab of the browser
    const told: (RunAnswer | null)[] = [], again = new Outbox({ all: S, tab }, (r, a) => { up(r); a({ ok: false, why: 'no live entry' }); return true; }, (_r, a) => { told.push(a); });
    again.send(); expect(sent).toEqual(['g']); expect(noteOf(told[0], false)).toBe('guestLost'); expect(again.list()).toEqual([]); expect(JSON.parse(tab.m[HELD_KEY])).toEqual([]);
  });
  it('a server from before runs had names hears of a run once, from the page that drove it and while it is new; one it missed waits for a server that answers', () => {
    const S = shelf(), sent: string[] = [], told: (RunAnswer | null)[] = []; let up = true, settles = true;
    new Outbox({ all: S }, () => false, () => {}).put(run('old', Date.now(), 'me')); // from another visit
    const o = new Outbox({ all: S }, r => { if (up) sent.push(r.key); return up; }, (_r, a) => { told.push(a); }, () => settles);
    settles = false; o.send(); expect(sent).toEqual([]); // never a run of before: that server would end the race that is on
    o.put(run('a', Date.now(), 'me')); o.send(); vi.advanceTimersByTime(120_000); expect(sent).toEqual(['a']); expect(told).toEqual([]); // once; what it paid comes in event_result, as it always did
    up = false; o.put(run('b', Date.now(), 'me')); o.send(); expect(told).toEqual([null]); // no connection at the line: kept
    up = true; o.send(); expect(sent).toEqual(['a']); // that server knew nothing of it any more
    settles = true; o.send(); expect(sent.slice(1).sort()).toEqual(['b', 'old']); o.stop();
  });
  it('a line that stood still while a short race was driven: the server asks for a little more time, and the run stays', () => {
    const told: (RunAnswer | null)[] = [], answers = [{ ok: false, why: 'too early' }, { ok: false, why: 'too early' }, { ok: true, saved: true }]; let n = 0;
    const o = new Outbox({}, (_r, a) => { a(answers[n++]); return true; }, (_r, a) => { told.push(a); }); o.put(run('a', Date.now(), 'me')); o.send();
    vi.advanceTimersByTime(60_000); expect(n).toBe(3); expect(o.list()).toEqual([]); expect(told).toEqual([{ ok: true, saved: false }, { ok: true, saved: true }]); // the card: being saved, and then paid
  });
  it('without a connection it says so, and a refusal ends it', () => {
    let up = false, answer: ((a: unknown) => void) | null = null; const told: (RunAnswer | null)[] = [];
    const o = new Outbox({}, (_r, a) => { answer = a; return up; }, (_r, a) => { told.push(a); });
    o.put(run('a')); o.send(); expect(told).toEqual([null]);
    up = true; o.send(); answer!({ ok: false, why: 'no live entry' });
    expect(o.list()).toEqual([]); expect(told[1]).toMatchObject({ ok: false });
    answer!({ ok: true, saved: true }); for (const junk of [null, 'x', {}, 7]) answer!(junk); // late, or no answer at all: nothing more is said
    expect(told).toHaveLength(2);
  });
  it('a shelf that takes nothing more: what is settled is not sent again', () => {
    const S = shelf(), sent: string[] = [], told: (RunAnswer | null)[] = []; let answer: ((a: unknown) => void) | null = null;
    const o = new Outbox({ all: S }, (r, a) => { sent.push(r.key); answer = a; return true; }, (_r, a) => { told.push(a); });
    o.put(run('a', Date.now(), 'me')); S.setItem = () => { throw new Error('closed'); };
    o.send(); answer!({ ok: true, saved: true }); expect(o.list()).toEqual([]); expect(JSON.parse(S.m[HELD_KEY])).toHaveLength(1);
    vi.advanceTimersByTime(120_000); o.send(); expect(sent).toEqual(['a']); expect(told).toHaveLength(1);
  });
  it('storage that throws, or holds junk, loses nothing of this visit', () => {
    const bad = { getItem: () => { throw new Error('closed'); }, setItem: () => { throw new Error('full'); } }, o = new Outbox({ all: bad, tab: bad }, () => true, () => {});
    o.put(run('a')); o.put(run('b', Date.now(), 'me')); expect(o.list()).toHaveLength(2);
    for (const junk of ['{', '7', '[null,{"key":3}]', '{"a":1}']) expect(new Outbox({ all: shelf({ [HELD_KEY]: junk }) }, () => true, () => {}).list()).toEqual([]);
  });
  it('what the card says of it', () => {
    expect([noteOf(null, true), noteOf({ ok: true, saved: false }, true), noteOf({ ok: true, saved: true }, true)]).toEqual(['held', 'saving', null]);
    expect([noteOf({ ok: false, why: 'no live entry' }, true), noteOf({ ok: false, why: 'no live entry' }, false), noteOf({ ok: false, why: 'entry expired' }, true), noteOf({ ok: false, why: 'impossible time' }, true)]).toEqual(['late', 'guestLost', 'late', 'refused']);
  });
  it('the card promises the prize only while it can still come', () => {
    const owed: Settling[] = [null, 'saving', 'held'], not: Settling[] = ['late', 'guestLost', 'refused', 'noEntry', 'notEntered'];
    expect(owed.map(stillOwed)).toEqual([true, true, true]); expect(not.map(stillOwed)).toEqual(not.map(() => false));
  });
  it('the answer to the run on the card is awaited until it is paid or will not be', () => {
    const card = (settling: Settling, reward: unknown = null, resultKey: string | null = 'a') => ({ settling, reward, resultKey }), paid = { cash: 5 };
    for (const s of [null, 'saving', 'held'] as const) { expect(awaiting(card(s), true)).toBe(true); expect(awaiting(card(s, paid), true)).toBe(false); expect(awaiting(card(s, null, null), true)).toBe(false); } // (no name: practice, or a race of people)
    for (const s of ['late', 'guestLost', 'refused', 'noEntry', 'notEntered'] as const) expect(awaiting(card(s), true)).toBe(false);
    expect([null, 'saving', 'held'].map(s => awaiting(card(s as Settling), false))).toEqual([false, false, true]); // a server from before runs had names answers none; one it never got is still here
  });
  it('every run has a name of its own, one the server takes', () => {
    const keys = new Set(Array.from({ length: 200 }, runKey));
    expect(keys.size).toBe(200); expect([...keys].every(isRunKey)).toBe(true);
  });
});
