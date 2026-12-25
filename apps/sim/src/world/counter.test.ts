import { describe, expect, it } from 'vitest';
import { t } from '../i18n';
import { CHEAPEST, counterModes, openingMode, rentRows, type CounterMode } from './counter';

const ALL: CounterMode[] = ['practice', 'prize', 'online'];
describe('the rental counter', () => {
  it('a visitor may practise, race for a prize or race people; a dealer practises in a car of their own', () => {
    expect(counterModes({ guest: true }, true)).toEqual(ALL); expect(counterModes({ accountId: 'a' }, true)).toEqual(ALL);
    expect(counterModes({}, true)).toEqual(['prize', 'online']);
    expect(counterModes({ guest: true }, false)).toEqual(['prize', 'online']); // a server that lends no practice cars
  });
  it('opens on free practice for a newcomer and for a wallet that can rent nothing, else on the paid cars', () => {
    expect(CHEAPEST).toBe(300);
    expect(openingMode(null, 0, 500, ALL)).toBe('practice');  // a new guest
    expect(openingMode(null, 150, 1700, ALL)).toBe('prize');  // has won once
    expect(openingMode(null, 150, 299, ALL)).toBe('practice'); // cannot rent the cheapest
    expect(openingMode(null, 0, 25000, ['prize', 'online'])).toBe('prize'); // a dealer
  });
  it('remembers the tab last used, but a loss that leaves too little money opens practice', () => {
    expect(openingMode('prize', 0, 500, ALL)).toBe('prize'); expect(openingMode('online', 0, 500, ALL)).toBe('online');
    expect(openingMode('prize', 0, 200, ALL)).toBe('practice'); expect(openingMode('online', 0, 0, ALL)).toBe('online');
  });
  it('each car says what it leaves, or what is missing', () => {
    expect(rentRows(500).map(r => [r.key, r.price, r.left, r.short])).toEqual([['civet', 300, 200, 0], ['kanjo', 400, 100, 0], ['ronin', 500, 0, 0], ['tsubasa', 700, 0, 200], ['brute', 900, 0, 400]]);
  });
  it('its words are in both languages with the same blanks', () => {
    const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
    for (const key of ['strip.ways', 'strip.way.practice', 'strip.way.prize', 'strip.way.online', 'strip.free', 'strip.from', 'strip.practiceLine', 'strip.prizeLine', 'strip.onlineLine', 'strip.rentLeft', 'strip.rentShort',
      'practice.tag', 'practice.pays', 'practice.counter', 'races.practice', 'races.p1', 'races.p2', 'races.p3', 'races.p4', 'races.prize', 'races.after', 'races.now', 'races.have', 'races.then', 'races.rentFirst', 'races.rentShort', 'res.checking', 'res.returned']) {
      const en = t('en', key), es = t('es', key);
      expect(en, key).not.toBe(key); expect(es, key).not.toBe(key); expect(es, key).not.toBe(en); expect(holes(es), key).toEqual(holes(en));
    }
  });
});
