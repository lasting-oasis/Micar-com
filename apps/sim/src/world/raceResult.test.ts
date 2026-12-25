import { describe, expect, it } from 'vitest';
import { OUTCOMES, raceCapS, readFinish } from './raceResult';

describe('raceCapS', () => { it('is 600 s, or a minute and a second per 8 m for a long race', () => { expect(raceCapS(402)).toBe(600); expect(raceCapS(4313)).toBe(600); expect(raceCapS(13938)).toBeCloseTo(1802.25, 6); }); });

describe('readFinish', () => {
  const old = { eventId: 'harbour_gp', pos: 1, time: 95.5, score: 0, failed: false };
  it('a page from before the contract: a finish and a failure are read as they were meant', () => {
    expect(readFinish(old, 883)).toEqual({ ...old, outcome: 'finished' });
    expect(readFinish({ ...old, time: null, pos: 3, failed: true }, 883)).toEqual({ eventId: 'harbour_gp', pos: 4, time: null, score: 0, failed: true, outcome: 'failed' });
  });
  it('an older page finished a car that ran out of time, just over the cap: that is a timeout, without a time or a place', () => {
    for (const pos of [1, 4]) expect(readFinish({ ...old, pos, time: 883.17 }, 883.158)).toEqual({ eventId: 'harbour_gp', pos: 4, time: null, score: 0, failed: true, outcome: 'timedOut' });
    expect(readFinish({ ...old, time: 883.158 }, 883.158).outcome).toBe('finished'); // on the cap itself the line was still open
  });
  it('a new page names the outcome; it can talk its run down, never up', () => {
    for (const outcome of OUTCOMES) expect(readFinish({ ...old, outcome, failed: outcome !== 'finished', time: outcome === 'finished' ? 95.5 : null }, 883).outcome).toBe(outcome);
    expect(readFinish({ ...old, outcome: 'finished', failed: true }, 883).outcome).toBe('failed'); expect(readFinish({ ...old, outcome: 'timedOut' }, 883)).toMatchObject({ failed: true, time: null, pos: 4 });
    expect(readFinish({ ...old, outcome: 'won' }, 883)).toMatchObject({ outcome: 'failed', failed: true, time: null });
  });
  it('never throws and never yields a payable finish from junk', () => {
    const odd = { toString: 1, valueOf: 1 }; const junk: unknown[] = [undefined, null, 'x', 7, [], {}, () => 0, { eventId: odd, pos: odd, time: odd, score: odd, failed: odd, outcome: odd }, { time: NaN }, { time: Infinity }, { time: '95.5' }, { time: 1e308 }, { score: 'x', time: 3, pos: '1' }, Object.create(null), { outcome: '__proto__' }, { outcome: 'constructor' }];
    for (const j of junk) { const r = readFinish(j, 883); expect(typeof r.eventId).toBe('string'); expect(typeof r.score).toBe('number'); expect(r.time === null || (Number.isFinite(r.time) && r.time <= 883)).toBe(true); expect(r.failed).toBe(r.outcome !== 'finished'); }
    expect(readFinish({ eventId: 'harbour_gp', pos: 1, time: null, failed: false }, 883)).toMatchObject({ outcome: 'finished', time: null }); // no time: validateFinish refuses it
  });
});
