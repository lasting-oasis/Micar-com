import { describe, it, expect } from 'vitest';
import { FLEET_SPECS, FLEET_NAMES, specFor, specCacheSize } from './data';
import { hullFor } from './hull';
import { GUEST_STAKE, RENTAL_FLEET, priceOf, canPractice, canRent, fleetOf, rent, returnRental, heldPractice, heldRental, isVisitor, lend, lendPractice, heldLoan, returnLoan, returnPractice } from './rental';
const player = (money: number) => ({ id: 'p1', money, inventory: [] as any[], octane: 0, stamps: [] } as any);
describe('rental', () => {
  it('is the artifact five cars, priced by the car', () => {
    expect(RENTAL_FLEET.map(f => f.key)).toEqual(['civet', 'kanjo', 'ronin', 'tsubasa', 'brute']);
    expect(priceOf('civet')).toBe(300); expect(priceOf('brute')).toBe(900);
    expect(RENTAL_FLEET.map(f => `${f.make} ${f.model}`)).toEqual(['Civet R', 'Kanjo S', 'Ronin GT', 'Tsubasa R4', 'Brute 440']);
    expect(RENTAL_FLEET.map(f => f.bodyStyle)).toEqual(['hatchback', 'hatchback', 'coupe', 'sedan', 'sports']);
    expect(RENTAL_FLEET.map(f => f.blurb)).toEqual(RENTAL_FLEET.map(f => `strip.car.${f.key}`));
  });
  it('a guest with the stake can afford a $500 car', () => {
    expect(GUEST_STAKE).toBe(500); expect(canRent(player(GUEST_STAKE), 'ronin')).toEqual({ ok: true });
  });
  it('refuses a car you cannot afford, without charging', () => {
    const p = player(500);
    expect(canRent(p, 'brute')).toEqual({ ok: false, reason: 'Not enough money' });
    expect(p.money).toBe(500);
    expect(canRent(p, 'ronin')).toEqual({ ok: true });
  });
  it('with no key checks the cheapest car ($300)', () => {
    expect(canRent(player(299))).toEqual({ ok: false, reason: 'Not enough money' });
    expect(canRent(player(300))).toEqual({ ok: true });
  });
  it('refuses when a rental is already held', () => {
    const p = player(2000); rent(p, 'ronin', 1000);
    expect(canRent(p)).toEqual({ ok: false, reason: 'You already have a rental' });
    expect(canRent(p, 'civet')).toEqual({ ok: false, reason: 'You already have a rental' });
  });
  it('debits the price of the car and adds a stock rental car in the Strip', () => {
    const p = player(500); const car = rent(p, 'ronin', 1700000000000);
    expect(p.money).toBe(0); expect(p.inventory).toHaveLength(1);
    expect(car).toMatchObject({ make: 'Ronin', model: 'GT', rental: true, bodyStyle: 'coupe', district: 'strip', ownerId: 'p1', buyPrice: 0, fuel: 100 });
    expect(heldRental(p)).toBe(car);
    expect(car.vin).toHaveLength(17); expect(car.vin).toBe('RENTAL' + String(1700000000000 % 1e11).padStart(11, '0'));
    expect(rent(player(500), 'ronin', 7).vin).toBe('RENTAL00000000007');
    const q = player(1000); expect(rent(q, 'brute', 1).bodyStyle).toBe('sports'); expect(q.money).toBe(100);
  });
  it('return removes the rental and keeps winnings', () => {
    const p = player(500); rent(p, 'civet', 1); p.money += 1800;
    expect(returnRental(p)?.rental).toBe(true); expect(p.inventory).toHaveLength(0); expect(p.money).toBe(2000);
    expect(returnRental(p)).toBeUndefined();
  });
  it('FLEET_NAMES mirrors RENTAL_FLEET', () => {
    expect(RENTAL_FLEET.map(f => f.make + ' ' + f.model)).toEqual(Object.keys(FLEET_NAMES));
    expect(RENTAL_FLEET.map(f => f.key)).toEqual(Object.values(FLEET_NAMES));
  });
});

describe('a lent car', () => {
  it('costs nothing, is a rental, and carries the colour of its grid place and nothing that names its room', () => {
    const p = player(0); const car = lend(p, 'ronin', '#e8463c', 1700000000000);
    expect(p.money).toBe(0);
    // every player's cars are sent to everyone connected, and a room's code is its key: the car says only that it is lent
    expect(car).toMatchObject({ make: 'Ronin', model: 'GT', bodyStyle: 'coupe', rental: true, loan: true, color: '#e8463c', district: 'strip', fuel: 100, buyPrice: 0, ownerId: 'p1' });
    expect(car.vin).toHaveLength(17);
    expect(p.inventory).toEqual([car]);
    expect(heldLoan(p)).toBe(car); expect(heldRental(p)).toBe(car);
    // it blocks a second car at the counter, however much money there is
    expect(canRent({ ...p, money: 5000 } as any)).toEqual({ ok: false, reason: 'You already have a rental' });
    expect(specFor(car)).toEqual({ ...FLEET_SPECS.ronin, hull: hullFor(car) }); // it drives as the fleet's car, in its own size
  });
  it('goes back with its part record; a paid rental is not a loan', () => {
    const p = player(500); const car = lend(p, 'civet', '#ffd23f', 5);
    p.strip = { rep: 0, cars: { [car.id]: { cfg: {}, tune: {}, owned: [] } }, wins: {}, best: {} };
    expect(returnLoan(p)).toBe(car); expect(p.inventory).toEqual([]); expect(p.strip.cars).toEqual({});
    expect(p.money).toBe(500);
    expect(returnLoan(p)).toBeUndefined();
    const q = player(500); rent(q, 'civet', 6);
    expect(heldLoan(q)).toBeUndefined(); expect(returnLoan(q)).toBeUndefined(); expect(q.inventory).toHaveLength(1);
  });
});

describe('isVisitor', () => {
  it('is a guest or a Strip account holder, never a dealer', () => {
    expect(isVisitor({ guest: true })).toBe(true);
    expect(isVisitor({ guest: false, accountId: 'acct-1' })).toBe(true);
    expect(isVisitor({ guest: false })).toBe(false);
    expect(isVisitor({})).toBe(false);
    expect(isVisitor(undefined)).toBe(false);
  });
  it('the game drives the authored fleet specs, ungripped', () => {
    for (const f of RENTAL_FLEET) {
      const s = specFor(rent(player(2000), f.key, Date.now()));
      expect(s).toEqual({ ...FLEET_SPECS[f.key], hull: hullFor(f) }); expect(s.gripMul).toBeUndefined();
    }
  });
  it('specFor caches per car type', () => {
    const car = { make: 'Honda', model: 'Civic', bodyStyle: 'sedan' };
    const a = specFor(car); const n = specCacheSize();
    const t = performance.now(); const b = specFor(car); const dt = performance.now() - t;
    expect(b).toEqual(a); expect(b).not.toBe(a); expect(specCacheSize()).toBe(n); expect(dt).toBeLessThan(50);
  });
});

describe('a practice car', () => {
  const visitor = (money: number) => ({ ...player(money), guest: true });
  it('is any of the five cars, for nothing, for a visitor with no car in hand', () => {
    for (const f of RENTAL_FLEET) {
      const p = visitor(0);
      expect(canPractice(p)).toEqual({ ok: true });
      const car = lendPractice(p, f.key, 1_700_000_000_123);
      expect(p.money).toBe(0); expect(p.inventory).toEqual([car]);
      expect(car).toMatchObject({ make: f.make, model: f.model, rental: true, practice: true }); expect(car.loan).toBeUndefined(); expect(car.vin).toHaveLength(17);
      expect(heldPractice(p)).toBe(car); expect(heldRental(p)).toBe(car); expect(heldLoan(p)).toBeUndefined(); expect(fleetOf(car)?.key).toBe(f.key);
    }
  });
  it('is the one car in hand: no second one beside a rental, a loan, a practice car or a test car, and nothing rented until it is back', () => {
    const held = { ok: false, reason: 'You already have a rental' };
    for (const take of [(p: any) => rent(p, 'civet', 1), (p: any) => lend(p, 'civet', '#111111', 1), (p: any) => lendPractice(p, 'civet', 1), (p: any) => p.inventory.push({ id: 't', testCar: true })]) { const p = visitor(5000); take(p); expect(canPractice(p)).toEqual(held); }
    const p = visitor(5000); lendPractice(p, 'civet', 1); expect(canRent(p, 'civet')).toEqual(held); returnPractice(p); expect(canRent(p, 'civet')).toEqual({ ok: true });
  });
  it('is not for a dealer', () => { expect(canPractice(player(25000))).toEqual({ ok: false, reason: 'That car is not for rent.' }); });
  it('goes back with its part record; handing it back never takes a rental or a loan', () => {
    const p = visitor(500); const car = lendPractice(p, 'ronin', 1); p.strip = { cars: { [car.id]: {}, other: {} } };
    expect(returnPractice(p)).toBe(car); expect(p.inventory).toEqual([]); expect(Object.keys(p.strip.cars)).toEqual(['other']); expect(p.money).toBe(500); expect(returnPractice(p)).toBeUndefined();
    const l = visitor(500); const loan = lend(l, 'ronin', '#111111', 1); expect(returnPractice(l)).toBeUndefined(); expect(l.inventory).toEqual([loan]);
    const r = visitor(500); const rental = rent(r, 'civet', 1); expect(returnPractice(r)).toBeUndefined(); expect(r.inventory).toEqual([rental]);
  });
});
