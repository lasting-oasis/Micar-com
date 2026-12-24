/* What a connection would take with it. A page names itself with a key of its own, made when it is opened and told to nobody
   but the server, and says it each time it joins (store.ts). When its connection drops, the server keeps what was only the
   connection's: a guest's whole record, and for an account the rental in its hands (its money and the race it is in are on
   the account already, so this survives a restart too). The same page joining again goes on where it was, its race
   included; any other page, a reload among them, starts anew as before. Pure. */
import type { Car, Player } from '../types';
import type { SavedPlayer } from './accounts';
import { ENTRY_TTL_MS, type EventEntry } from './payout';
import { fleetOf } from './rental';
import type { SettledRun } from './settle';

export type Visit = {
  page: string; at: number;
  /** a guest's own: the record, the runs settled for them, the race they are in and those set aside for it (settle.ts) */
  guest?: { rec: SavedPlayer; runs?: SettledRun[]; run?: EventEntry; aside?: EventEntry[]; tester?: boolean };
  /** the rental in hand (never one lent for a challenge: the room gives and takes that), whether a race or an outrun was begun in it, and the car last driven */
  car?: Car; raced?: boolean; driven?: string;
  /** when an outrun and an event were last paid: joining again makes neither sooner */
  outrunAt?: number; paidAt?: number;
  /** its driver goes on in another page: this one is told when it is back */
  moved?: true;
};
/** How long a visit is kept: as long as a race may take; and how many (the oldest go first). */
export const VISIT_MS = ENTRY_TTL_MS, VISITS_KEPT = 500;

/** The guests whose connection dropped. */
export class Visits {
  private readonly held = new Map<string, Visit>();
  get size(): number { return this.held.size; }
  hold(v: Visit): void {
    this.held.delete(v.page); this.held.set(v.page, v);
    for (const [page, old] of this.held) { if (this.held.size <= VISITS_KEPT && v.at - old.at <= VISIT_MS) break; this.held.delete(page); }
  }
  /** This page's visit, once. */
  take(page: string | undefined, now: number): Visit | undefined {
    const v = page === undefined ? undefined : this.held.get(page); if (!v) return undefined;
    this.held.delete(v.page); return now - v.at <= VISIT_MS ? v : undefined;
  }
  /** What a guest had in this page, for another page of theirs to go on with, once (a tester's stays a tester's); this page is told so when it joins again. */
  moveOut(page: string | undefined, now: number): Visit | undefined {
    const v = page === undefined ? undefined : this.held.get(page); if (!v?.guest || v.guest.tester || now - v.at > VISIT_MS) return undefined;
    this.hold({ page: v.page, at: now, moved: true }); return v;
  }
}
/** The visit goes on: `p` holds the rental again, unless the race it is in (`run`) is too old to go on, which ends it as if the page had stayed. An old race in another car, of an earlier visit, is nothing to this one.
 *  Returns the race to go on with, when there is one and its car is in hand. */
export function takeUp(p: Player, v: Visit, run: EventEntry | undefined, now: number): EventEntry | undefined {
  const live = run && now - run.startedAt <= ENTRY_TTL_MS ? run : undefined;
  if (v.car && (!run || live || run.carId !== v.car.id) && !p.inventory.some(c => c.id === v.car!.id)) p.inventory.push({ ...v.car, ownerId: p.id });
  return live && p.inventory.some(c => c.id === live.carId) ? live : undefined;
}
/** What an account gets back when its driver comes in as another page (this one was closed or loaded again): the price of a rental that nobody raced. One that was
 *  raced (entered in the race it is in, `run`, or in one before, or in an outrun) is settled with it, and a car that cost nothing gives nothing back. */
export function leftUnraced(v: Visit | undefined, run: EventEntry | undefined): number {
  const car = v?.car; return car && !v.raced && !car.practice && !car.loan && car.id !== run?.carId ? fleetOf(car)?.price ?? 0 : 0;
}
