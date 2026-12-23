import type { Car, Player } from '../types';
import { HUB } from './strip/district';

export const GUEST_STAKE = 500;

export type RentalKey = 'civet' | 'kanjo' | 'ronin' | 'tsubasa' | 'brute';

export const RENTAL_FLEET: ReadonlyArray<{ key: RentalKey; make: string; model: string; color: string; bodyStyle: 'hatchback' | 'coupe' | 'sedan' | 'sports'; price: number; blurb: string }> = [
  { key: 'civet', make: 'Civet', model: 'R', color: '#ffd23f', bodyStyle: 'hatchback', price: 300, blurb: 'strip.car.civet' },
  { key: 'kanjo', make: 'Kanjo', model: 'S', color: '#f3f6fb', bodyStyle: 'hatchback', price: 400, blurb: 'strip.car.kanjo' },
  { key: 'ronin', make: 'Ronin', model: 'GT', color: '#2a9df4', bodyStyle: 'coupe', price: 500, blurb: 'strip.car.ronin' },
  { key: 'tsubasa', make: 'Tsubasa', model: 'R4', color: '#e8463c', bodyStyle: 'sedan', price: 700, blurb: 'strip.car.tsubasa' },
  { key: 'brute', make: 'Brute', model: '440', color: '#0c0c0e', bodyStyle: 'sports', price: 900, blurb: 'strip.car.brute' },
];

export function priceOf(key: RentalKey): number {
  return RENTAL_FLEET.find(f => f.key === key)!.price;
}

export const RENTAL_BAY = HUB.rental.bay;
export const RENTAL_CAM = HUB.rental.cam;
export const RENTAL_KIOSK = HUB.rental.kiosk;

export function isRental(car: Car | undefined): boolean {
  return !!car?.rental;
}

/** A Strip visitor: a guest or a Strip account holder (no lot, no dealership): the Strip's UI only, never the town. */
export function isVisitor(player: Pick<Player, 'guest' | 'accountId'> | undefined): boolean {
  return !!player && (!!player.guest || !!player.accountId);
}

export function heldRental(player: Player): Car | undefined {
  return player.inventory.find(c => isRental(c));
}

export function canRent(player: Player, key?: RentalKey): { ok: true } | { ok: false; reason: 'Not enough money' | 'You already have a rental' } {
  if (heldRental(player)) return { ok: false, reason: 'You already have a rental' };
  if (player.money < (key ? priceOf(key) : Math.min(...RENTAL_FLEET.map(f => f.price)))) return { ok: false, reason: 'Not enough money' };
  return { ok: true };
}

/** A stock fleet car in the Strip, in the player's hands: a rental, whoever pays for it. */
function fleetCar(player: Player, key: RentalKey, now: number, vin: string): Car {
  const def = RENTAL_FLEET.find(f => f.key === key)!;
  const car: Car = {
    id: `rental-${now}-${key}`, make: def.make, model: def.model, year: 2026, bodyStyle: def.bodyStyle, color: def.color,
    condition: 100, bodyCondition: 100, mechanicCondition: 100, mileage: 0, buyPrice: 0,
    ownerId: player.id, daysOnLot: 0, titleStatus: 'Clean',
    vin, // 17 characters, like a real VIN
    isRegistered: true, fuel: 100, district: 'strip', rental: true,
  };
  player.inventory.push(car);
  return car;
}

export function rent(player: Player, key: RentalKey, now: number): Car {
  player.money -= priceOf(key);
  return fleetCar(player, key, now, 'RENTAL' + String(now % 1e11).padStart(11, '0'));
}

export function returnRental(player: Player): Car | undefined {
  const car = heldRental(player);
  if (car) player.inventory = player.inventory.filter(c => c !== car);
  return car;
}

/** The fleet car lent for a challenge race: a rental that costs nothing, in the colour of its grid place. It says that it
 *  is lent and not by which room: every player's cars are sent to everyone connected, and a room's code is its key. */
export function lend(player: Player, key: RentalKey, color: string, now: number): Car {
  const car = fleetCar(player, key, now, 'LOAN' + String(now % 1e13).padStart(13, '0'));
  car.color = color; car.loan = true;
  return car;
}

export function heldLoan(player: Pick<Player, 'inventory'>): Car | undefined {
  return player.inventory.find(c => !!c?.loan);
}

/** A lent car goes back, and its part record with it. */
function takeBack(player: Player, car: Car | undefined): Car | undefined {
  if (!car) return undefined;
  player.inventory = player.inventory.filter(c => c !== car);
  if (player.strip?.cars) delete player.strip.cars[car.id];
  return car;
}
export const returnLoan = (player: Player): Car | undefined => takeBack(player, heldLoan(player));

/** The fleet car lent to a Strip visitor to practise in: free, as often as they like. Nothing driven in it is paid or
 *  recorded, and the server knows it by the car alone (`practice`), never by what the page says: while one is held,
 *  enter_event, finish_outrun and refuel are refused (server.ts). `rental` too, so it can be neither sold, tuned nor
 *  saved to an account. It is kept from race to race, until it is handed back. */
export function lendPractice(player: Player, key: RentalKey, now: number): Car {
  const car = fleetCar(player, key, now, 'PRACTICE' + String(now % 1e9).padStart(9, '0'));
  car.practice = true;
  return car;
}
export function heldPractice(player: Pick<Player, 'inventory'>): Car | undefined {
  return player.inventory.find(c => !!c?.practice);
}
export const returnPractice = (player: Player): Car | undefined => takeBack(player, heldPractice(player));

/** A practice car is for a Strip visitor with no car in hand (a dealer practises in a car of their own, for free). */
export function canPractice(player: Player): { ok: true } | { ok: false; reason: 'That car is not for rent.' | 'You already have a rental' } {
  if (!isVisitor(player)) return { ok: false, reason: 'That car is not for rent.' };
  if (player.inventory.some(c => isRental(c) || !!c?.testCar)) return { ok: false, reason: 'You already have a rental' };
  return { ok: true };
}

/** The fleet's entry for a rental, a loan or a practice car. */
export function fleetOf(car: Pick<Car, 'make' | 'model'> | undefined): (typeof RENTAL_FLEET)[number] | undefined {
  return car && RENTAL_FLEET.find(f => f.make === car.make && f.model === car.model);
}
