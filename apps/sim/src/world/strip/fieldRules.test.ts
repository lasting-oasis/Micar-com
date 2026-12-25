import { describe, expect, it } from 'vitest';
import { looksOf, outOfTouch, type FieldCar, type Look } from './fieldRules';
import { LOST_MS, QUIET_MS } from './remote';

const car = (dist: number, was: Look = 'far', quiet: number | null = 50, hidden = false): FieldCar => ({ dist, was, quiet, hidden });
describe('how each other car is drawn', () => {
  it('the closest are whole, no more than the limit, and the rest are far', () => {
    expect(looksOf([5, 200, 10, 30, 1].map(d => car(d)), 80, 90, 2)).toEqual(['near', 'far', 'far', 'far', 'near']);
  });
  it('one that was whole stays whole a little further out', () => {
    expect(looksOf([car(85, 'near'), car(85, 'far'), car(91, 'near'), car(80, 'far')], 80, 90, 6)).toEqual(['near', 'far', 'far', 'near']);
  });
  it('a silent one is see-through, then gone; one still waiting on the grid is whole', () => {
    expect(looksOf([car(5, 'near', QUIET_MS - 1), car(5, 'near', QUIET_MS), car(5, 'near', LOST_MS), car(5, 'none', null), car(5, 'near', 50, true)], 80, 90, 6)).toEqual(['near', 'ghost', 'none', 'near', 'none']);
  });
  it('a silent car takes no place from the whole ones', () => {
    expect(looksOf([car(1, 'near', QUIET_MS), car(5), car(6)], 80, 90, 2)).toEqual(['ghost', 'near', 'near']);
  });
  it('out of touch is said of one still racing only', () => {
    expect([outOfTouch(QUIET_MS, false), outOfTouch(QUIET_MS - 1, false), outOfTouch(9e9, true), outOfTouch(null, false), outOfTouch(undefined, false)]).toEqual([true, false, false, false, false]);
  });
});
