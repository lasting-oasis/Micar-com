import { describe, expect, it } from 'vitest';
import { REJOIN_S, WITHDRAW_S, afterAway, onHide } from './away';
import { LOAD_TIMEOUT_MS } from './race';
import { STILL_S } from './strip/events';

describe('a racer who was away', () => {
  it('drives on after a glance, starts again from standing after longer, and is out past the limit', () => {
    expect([0, 1, REJOIN_S, REJOIN_S + .1, 20, WITHDRAW_S, WITHDRAW_S + .1, 600].map(afterAway)).toEqual(['drive', 'drive', 'drive', 'rejoin', 'rejoin', 'rejoin', 'withdraw', 'withdraw']);
  });
  it('is not put back sooner than R would let the car go again: hiding the page is no cheaper R', () => { expect(REJOIN_S).toBeGreaterThanOrEqual(STILL_S); });
  it('everything else on the Strip waits for its driver: a race against the computer, an outrun, a drive in between', () => {
    const on = { people: false, strip: true, results: false, held: false };
    expect(onHide(on)).toBe('pause'); expect(onHide({ ...on, people: true })).toBe('count'); expect(onHide({ ...on, people: true, results: true })).toBe('count');
    expect(onHide({ ...on, results: true })).toBeNull(); expect(onHide({ ...on, held: true })).toBeNull(); expect(onHide({ ...on, strip: false })).toBeNull(); // a card is up already; the town has no pause
  });
  it('has the patience the room already has for a page that does not load, and less than the 45 s after which a silent connection is dropped', () => {
    expect(WITHDRAW_S * 1000).toBe(LOAD_TIMEOUT_MS); expect(WITHDRAW_S).toBeLessThan(45);
  });
});
