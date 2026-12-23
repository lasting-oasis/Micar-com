import { describe, expect, it } from 'vitest';
import { REJOIN_S, WITHDRAW_S, afterAway } from './away';
import { LOAD_TIMEOUT_MS } from './race';

describe('a racer who was away', () => {
  it('drives on after a glance, starts again from standing after longer, and is out past the limit', () => {
    expect([0, 1, REJOIN_S, REJOIN_S + .1, 20, WITHDRAW_S, WITHDRAW_S + .1, 600].map(afterAway)).toEqual(['drive', 'drive', 'drive', 'rejoin', 'rejoin', 'rejoin', 'withdraw', 'withdraw']);
  });
  it('has the patience the room already has for a page that does not load, and less than the 45 s after which a silent connection is dropped', () => {
    expect(WITHDRAW_S * 1000).toBe(LOAD_TIMEOUT_MS); expect(WITHDRAW_S).toBeLessThan(45);
  });
});
