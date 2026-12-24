/* Finished runs on their way to the server. Each is kept on this device from the line until the server says that it is on
   record, and sent again on a new connection or when no answer comes; the server settles a key once (settle.ts), so sending
   twice is safe. Pure: the storage, the socket and the clock are given. */
import type { Outcome } from './raceResult';
import type { Secs } from './strip/splits';

export type HeldRun = { key: string; at: number; /** the account it was driven on; none: a guest's */ who?: string; eventId: string; pos: number; time: number | null; score: number; failed: boolean; outcome?: Outcome; /** a finish: the rules it was driven under, and its sectors (rules.ts, splits.ts) */ rules?: string; sec?: Secs };
/** The server's answer: `saved`: the money and the record are on its disk; `why`: refused for good. */
export type RunAnswer = { ok: boolean; saved?: boolean; again?: boolean; why?: string; reward?: { cash: number; octane: number; rep: number; stamps: string[] } };
/** What the results card says of a run: kept on this device, not on the server's disk yet, too late to be paid, a guest's
 *  that went with the connection, one the server did not believe, or one begun without a connection, which it never knew of
 *  (said at the start too). Null: nothing to say, it is paid and saved. */
export type Settling = 'held' | 'saving' | 'late' | 'guestLost' | 'refused' | 'noEntry' | null;
export const noteOf = (a: RunAnswer | null, signedIn: boolean): Exclude<Settling, 'noEntry'> =>
  !a ? 'held' : a.ok ? (a.saved ? null : 'saving') : a.why === 'no live entry' || a.why === 'entry expired' ? (signedIn ? 'late' : 'guestLost') : 'refused';
/** Whether the prize can still come: the card promises none for a run the server never heard of, or will not pay any more. */
export const stillOwed = (s: Settling): boolean => s === null || s === 'saving' || s === 'held';
/** Kept no longer than the server keeps an entry (payout.ts ENTRY_TTL_MS). */
export const HOLD_MS = 45 * 60_000, RETRY_MS = [2000, 5000, 10_000, 30_000] as const, HELD_KEY = 'micar.runs';

export class Outbox {
  private tries = 0; private timer: ReturnType<typeof setTimeout> | null = null;
  /** `emit` sends one run and says whether there was a connection; `told` hears each answer, and null when a run is still
   *  here for want of one (no connection, or no answer to the first try). */
  constructor(private readonly store: Pick<Storage, 'getItem' | 'setItem'> | null, private readonly emit: (run: HeldRun, answer: (a: unknown) => void) => boolean,
    private readonly told: (run: HeldRun, a: RunAnswer | null) => void, private readonly now: () => number = Date.now) {}
  private kept: HeldRun[] | null = null;
  /** The runs still to be settled, the ones too old to be paid left out. */
  list(): HeldRun[] {
    if (!this.kept) { try { const a = JSON.parse(this.store?.getItem(HELD_KEY) ?? '[]'); this.kept = Array.isArray(a) ? a.filter(r => r && typeof r.key === 'string' && typeof r.at === 'number') : []; } catch { this.kept = []; } }
    return this.kept = this.kept.filter(r => this.now() - r.at < HOLD_MS);
  }
  private keep(runs: HeldRun[]): void { this.kept = runs; try { this.store?.setItem(HELD_KEY, JSON.stringify(runs)); } catch { /* full or closed: kept for this visit */ } }
  put(run: HeldRun): void { this.keep([...this.list().filter(r => r.key !== run.key), run]); }
  drop(key: string): void { this.keep(this.list().filter(r => r.key !== key)); }
  /** Send every run kept, and again after a while if any is still here: at the results, and on each new connection. */
  send(fresh = true): void {
    if (fresh) this.tries = 0;
    if (this.timer) clearTimeout(this.timer); this.timer = null;
    for (const run of this.list()) { const up = this.emit(run, a => this.answered(run, a)); if (!up || !fresh) this.told(run, null); }
    if (this.list().length) this.timer = setTimeout(() => this.send(false), RETRY_MS[Math.min(this.tries++, RETRY_MS.length - 1)]);
  }
  private answered(run: HeldRun, a: unknown): void {
    const r = a as RunAnswer | null;
    if (!r || typeof r !== 'object' || typeof r.ok !== 'boolean' || !this.list().some(k => k.key === run.key)) return; // junk, or answered already
    if (!r.ok || r.saved) this.drop(run.key);
    this.told(run, r);
  }
  stop(): void { if (this.timer) clearTimeout(this.timer); this.timer = null; }
}
/** A run's own name: 32 random hexadecimal digits. */
export const runKey = (): string => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
/** This device's storage, or null where it is blocked. */
export const shelf = (): Storage | null => { try { return window.localStorage; } catch { return null; } };
