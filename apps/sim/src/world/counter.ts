// The rental counter's model (DriveLayer.tsx draws it): its three tabs, which one it opens on, and what each car costs
// and leaves. Pure: the screen and its tests share it.
import { RENTAL_FLEET, isVisitor, type RentalKey } from './rental';
import type { Player } from '../types';

/** Free practice, a rental for one paid event, or a race against people (nothing to pay, nothing to win). */
export type CounterMode = 'practice' | 'prize' | 'online';
/** The tabs a player is shown: a dealer has a car of their own to practise in, and `lends`: the server has cars for it (store.ts Caps). */
export const counterModes = (player: Pick<Player, 'guest' | 'accountId'>, lends: boolean): CounterMode[] => isVisitor(player) && lends ? ['practice', 'prize', 'online'] : ['prize', 'online'];

export const CHEAPEST = Math.min(...RENTAL_FLEET.map(f => f.price));
/** The tab the counter opens on: the one last used, but never the paid one for a wallet that can rent nothing; the first
 *  time, free practice for a driver with no REP or no money for a car, else the paid cars. */
export function openingMode(last: CounterMode | null, rep: number, money: number, modes: readonly CounterMode[]): CounterMode {
  const broke = money < CHEAPEST;
  if (last && modes.includes(last) && !(last === 'prize' && broke && modes.includes('practice'))) return last;
  return modes.includes('practice') && (broke || rep <= 0) ? 'practice' : 'prize';
}

/** Each fleet car's price with what renting it leaves on hand, or what is missing to rent it. */
export const rentRows = (money: number): { key: RentalKey; price: number; left: number; short: number }[] =>
  RENTAL_FLEET.map(f => ({ key: f.key, price: f.price, left: Math.max(0, money - f.price), short: Math.max(0, f.price - money) }));
