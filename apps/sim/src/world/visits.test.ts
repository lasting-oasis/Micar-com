import { describe, expect, it } from 'vitest';
import { saveRecord } from './accounts';
import { ENTRY_TTL_MS } from './payout';
import { heldRental, lend, lendPractice, rent } from './rental';
import { guestPlayer } from './stripFlow';
import { leftUnraced, takeUp, Visits, VISITS_KEPT, VISIT_MS, type Visit } from './visits';

const T = 1_800_000_000_000, key = (n: number) => 'page-key-' + String(n).padStart(8, '0');
const visit = (n: number, at = T): Visit => ({ page: key(n), at, guest: { rec: saveRecord(guestPlayer('a', 'Ana', T)) } });

describe('visits', () => {
  it('are given back to the page they belong to, once, and to no other', () => {
    const v = new Visits(); v.hold(visit(1)); v.hold(visit(2));
    expect(v.take(key(3), T)).toBeUndefined(); expect(v.take(undefined, T)).toBeUndefined();
    expect(v.take(key(1), T + 1000)?.page).toBe(key(1)); expect(v.take(key(1), T + 1000)).toBeUndefined(); expect(v.take(key(2), T + 1000)?.page).toBe(key(2));
  });
  it('are kept as long as a race may take, and no longer; the newest of one page counts', () => {
    const v = new Visits(); v.hold(visit(1)); expect(v.take(key(1), T + VISIT_MS + 1)).toBeUndefined();
    v.hold(visit(2)); v.hold(visit(2, T + 5000)); expect(v.size).toBe(1); expect(v.take(key(2), T + VISIT_MS + 4000)?.at).toBe(T + 5000);
  });
  it('what a guest had moves to another page once; the page it was is told, once', () => {
    const v = new Visits(); v.hold(visit(1)); expect(v.moveOut(key(2), T)).toBeUndefined(); expect(v.moveOut(undefined, T)).toBeUndefined();
    expect(v.moveOut(key(1), T + 1000)?.guest?.rec.name).toBe('Ana'); expect(v.moveOut(key(1), T + 1000)).toBeUndefined(); expect(v.take(key(1), T + 2000)).toEqual({ page: key(1), at: T + 1000, moved: true }); expect(v.take(key(1), T + 2000)).toBeUndefined();
  });
  it('an account\'s, a tester\'s and one that is too old stay where they are', () => {
    const v = new Visits(), t = visit(2); t.guest!.tester = true; v.hold({ page: key(1), at: T }); v.hold(t); v.hold(visit(3)); expect(v.moveOut(key(1), T)).toBeUndefined(); expect(v.moveOut(key(2), T)).toBeUndefined();
    expect(v.moveOut(key(3), T + VISIT_MS + 1)).toBeUndefined(); expect(v.take(key(2), T)?.guest?.tester).toBe(true);
  });
  it('never fill the memory: the old and the too many go as new ones come', () => {
    const v = new Visits(); for (let i = 0; i < VISITS_KEPT + 40; i++) v.hold(visit(i, T + i)); expect(v.size).toBe(VISITS_KEPT); expect(v.take(key(39), T + 600)).toBeUndefined(); expect(v.take(key(40), T + 600)).toBeDefined();
    v.hold(visit(9999, T + VISIT_MS + 10_000)); expect(v.size).toBe(1);
  });
});

describe('takeUp', () => {
  const at = () => { const was = guestPlayer('old', 'Ana', T), car = rent(was, 'civet', T); return { car, p: guestPlayer('new', 'Ana', T) }; };
  it('puts the rental back in the new player\'s hands, and names the race to go on with', () => {
    const { car, p } = at(), run = { eventId: 'royal_drag', startedAt: T, carId: car.id, key: key(1) };
    expect(takeUp(p, { page: key(1), at: T, car }, run, T + 60_000)).toBe(run);
    expect(p.inventory).toEqual([{ ...car, ownerId: 'new' }]); expect(heldRental(p)?.id).toBe(car.id);
  });
  it('a rental with no race goes on as well: free driving costs a rental too', () => {
    const { car, p } = at(); expect(takeUp(p, { page: key(1), at: T, car }, undefined, T + 60_000)).toBeUndefined(); expect(heldRental(p)?.id).toBe(car.id);
  });
  it('a race too old to go on has ended, and its rental with it', () => {
    const { car, p } = at(); expect(takeUp(p, { page: key(1), at: T, car }, { eventId: 'royal_drag', startedAt: T - 1000, carId: car.id, key: key(1) }, T + ENTRY_TTL_MS)).toBeUndefined(); expect(p.inventory).toEqual([]);
  });
  it('a race too old to go on in another car, of an earlier visit, takes nothing with it: not a rental nobody has raced, nor a practice car', () => {
    const old = { eventId: 'royal_drag', startedAt: T - ENTRY_TTL_MS - 60_000, carId: 'rental-of-an-earlier-day', key: key(1) }, { car, p } = at();
    expect(takeUp(p, { page: key(1), at: T, car }, old, T)).toBeUndefined(); expect(heldRental(p)?.id).toBe(car.id);
    const practice = lendPractice(guestPlayer('x', 'X', T), 'civet', T), q = guestPlayer('y', 'Y', T); takeUp(q, { page: key(1), at: T, car: practice }, old, T); expect(q.inventory).toHaveLength(1);
  });
  it('no race without its car, and no car twice', () => {
    const { car, p } = at(), run = { eventId: 'royal_drag', startedAt: T, carId: 'another', key: key(1) }; expect(takeUp(p, { page: key(1), at: T }, run, T)).toBeUndefined();
    p.inventory.push(car); takeUp(p, { page: key(1), at: T, car }, undefined, T); expect(p.inventory).toHaveLength(1);
  });
  it('a practice car is a rental like any other here; one lent for a challenge is the room\'s', () => {
    const p = guestPlayer('x', 'X', T), practice = lendPractice(p, 'civet', T); const q = guestPlayer('y', 'Y', T); takeUp(q, { page: key(1), at: T, car: practice }, undefined, T); expect(q.inventory[0].practice).toBe(true);
    const r = guestPlayer('z', 'Z', T); expect(lend(r, 'civet', '#fff', T).loan).toBe(true); // (server.ts visitOf leaves it out)
  });
});

describe('leftUnraced', () => {
  const left = (car: Visit['car']): Visit => ({ page: key(1), at: T, car }), ana = guestPlayer('a', 'Ana', T);
  it('is what the rental cost, if no race was begun in it', () => {
    const car = rent(ana, 'civet', T); expect(leftUnraced(left(car), undefined)).toBe(300); expect(leftUnraced(left(car), { eventId: 'royal_drag', startedAt: T, carId: 'another' })).toBe(300);
    expect(leftUnraced(left(car), { eventId: 'royal_drag', startedAt: T, carId: car.id })).toBe(0);
  });
  it('is nothing for one that was raced, though no race of it is open: an outrun, or a race begun again', () => {
    const car = rent(ana, 'civet', T); expect(leftUnraced({ ...left(car), raced: true }, undefined)).toBe(0);
  });
  it('is nothing for a car that cost nothing, or none', () => {
    expect(leftUnraced(left(lendPractice(guestPlayer('b', 'Bo', T), 'brute', T)), undefined)).toBe(0); expect(leftUnraced(left(lend(guestPlayer('c', 'Cy', T), 'brute', '#fff', T)), undefined)).toBe(0);
    expect(leftUnraced(left(undefined), undefined)).toBe(0); expect(leftUnraced(undefined, undefined)).toBe(0);
  });
});
