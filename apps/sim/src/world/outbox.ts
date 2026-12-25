/* Finished runs on their way to the server. Each is kept on this device from the line until the server says that it is on
   record, and sent again on a new connection or when no answer comes; the server settles a key once (settle.ts), so sending
   twice is safe. An account's runs lie on a shelf that every tab of the browser reads: whichever is connected as theirs brings them in.
   A guest's can only be paid to the page that drove it, so it stays in its own tab. Pure: the storage, the socket and the
   clock are given. */
import type { Outcome } from './raceResult';
import { HOLD_MS, TOO_EARLY } from './settle';
import type { Secs } from './strip/splits';

export type HeldRun = { key: string; at: number; /** the account it was driven on; none: a guest's */ who?: string; eventId: string; pos: number; time: number | null; score: number; failed: boolean; outcome?: Outcome; /** a finish: the rules it was driven under, and its sectors (rules.ts, splits.ts) */ rules?: string; sec?: Secs };
/** The server's answer: `saved`: the money and the record are on its disk; `why`: refused for good. */
export type RunAnswer = { ok: boolean; saved?: boolean; again?: boolean; why?: string; reward?: { cash: number; octane: number; rep: number; stamps: string[] } };
/** What the results card says of a run: kept on this device, not on the server's disk yet, too late to be paid, a guest's
 *  that went with the connection, one the server did not believe, one begun without a connection, which it never knew of, or
 *  one it would not enter (both said at the start too). Null: nothing to say, it is paid and saved. */
export type Settling = 'held' | 'saving' | 'late' | 'guestLost' | 'refused' | 'noEntry' | 'notEntered' | null;
export const noteOf = (a: RunAnswer | null, signedIn: boolean): Exclude<Settling, 'noEntry' | 'notEntered'> =>
  !a ? 'held' : a.ok ? (a.saved ? null : 'saving') : a.why === 'no live entry' || a.why === 'entry expired' ? (signedIn ? 'late' : 'guestLost') : 'refused';
/** Whether the prize can still come: the card promises none for a run the server never heard of, or will not pay any more. */
export const stillOwed = (s: Settling): boolean => s === null || s === 'saving' || s === 'held';
/** The answer to the run on the card is still to come: until then nobody races again from it, as the next race would be entered in a rental that goes back with this one. `settles`: whether this
 *  server answers at all; one it never heard of waits for a server that does. */
export const awaiting = (u: { resultKey: string | null; reward: unknown; settling: Settling }, settles: boolean): boolean =>
  u.resultKey !== null && !u.reward && (settles ? stillOwed(u.settling) : u.settling === 'held');
export const RETRY_MS = [2000, 5000, 10_000, 30_000] as const, HELD_KEY = 'micar.runs';

type Shelf = Pick<Storage, 'getItem' | 'setItem'> | null;
/** What lies on a shelf now, the runs too old to be paid left out. */
const onShelf = (s: Shelf | undefined, now: number): HeldRun[] => { try { const a = JSON.parse(s?.getItem(HELD_KEY) ?? '[]'); return Array.isArray(a) ? a.filter(r => r && typeof r.key === 'string' && typeof r.at === 'number' && now - r.at < HOLD_MS) : []; } catch { return []; } };
const without = (runs: HeldRun[], key: string) => runs.filter(r => r.key !== key);

export class Outbox {
  private tries = 0; private timer: ReturnType<typeof setTimeout> | null = null;
  /** put here and not answered yet, whatever the shelves say (they may be full or closed, or another tab brought the run in); and the one no server has heard of */
  private own: HeldRun[] = []; private news: string | null = null;
  /** done with here, though a shelf that takes nothing more may still hold them */
  private readonly gone = new Set<string>();
  /** `shelves`: this browser's, and this tab's. `whose`: whose page this is on the server, now: an account's, a guest's (null), or
   *  not known, as its join has no answer yet (undefined). `emit` sends one run and says whether there was a connection; `told` hears each
   *  answer, and null when a run is still here for want of a connection. `settles`: whether the server answers a run by its name. */
  constructor(private readonly shelves: { all?: Shelf; tab?: Shelf }, private readonly whose: () => string | null | undefined, private readonly emit: (run: HeldRun, answer: (a: unknown) => void) => boolean,
    private readonly told: (run: HeldRun, a: RunAnswer | null) => void, private readonly settles: () => boolean = () => true, private readonly now: () => number = Date.now) {}
  /** Whether this page speaks for a run's driver: it is in on its connection, and theirs. The server knows only who is there: a run said for somebody else is refused, and that refusal is no word on it. (A guest's is its tab's, whoever signs in there.) */
  private speaks(run: HeldRun): boolean { const w = this.whose(); return w !== undefined && (!run.who || run.who === w); }
  /** The runs still to be settled. */
  list(): HeldRun[] { const now = this.now(); return [...new Map([...onShelf(this.shelves.all, now), ...onShelf(this.shelves.tab, now), ...this.own.filter(r => now - r.at < HOLD_MS)].filter(r => !this.gone.has(r.key)).map(r => [r.key, r])).values()]; }
  /** One run on or off a shelf: what the other tabs have put there stays (it is read again each time). */
  private shelve(s: Shelf | undefined, key: string, run?: HeldRun): void { try { s?.setItem(HELD_KEY, JSON.stringify([...without(onShelf(s, this.now()), key), ...(run ? [run] : [])])); } catch { /* full or closed: kept for this visit */ } }
  put(run: HeldRun): void { this.own = [...without(this.own, run.key), run]; this.news = run.key; this.shelve(run.who ? this.shelves.all : this.shelves.tab, run.key, run); }
  drop(key: string): void { this.own = without(this.own, key); this.gone.add(key); for (const s of [this.shelves.all, this.shelves.tab]) if (onShelf(s, this.now()).some(r => r.key === key)) this.shelve(s, key); }
  /** Send every run kept, and again after a while if any is still here: at the results, and on each new connection. */
  send(fresh = true): void {
    const news = this.news, settles = this.settles(); this.news = null; if (fresh) this.tries = 0;
    if (this.timer) clearTimeout(this.timer); this.timer = null;
    for (const run of this.list()) {
      if (!settles && run.key !== news) continue; // a server from before runs had names: it answers none, and refuses one it has no entry for, with the race that is on
      const up = this.speaks(run) && this.emit(run, a => this.answered(run, a));
      if (!up) this.told(run, null); else if (!settles) this.drop(run.key); else if (!fresh && this.list().some(r => r.key === run.key)) this.told(run, { ok: true, saved: false }); // on its way, though no answer has come yet
    }
    if (settles && this.list().length) this.timer = setTimeout(() => this.send(false), RETRY_MS[Math.min(this.tries++, RETRY_MS.length - 1)]);
  }
  private answered(run: HeldRun, a: unknown): void {
    const r = a as RunAnswer | null;
    if (!r || typeof r !== 'object' || typeof r.ok !== 'boolean' || !this.list().some(k => k.key === run.key)) return; // junk, or answered already
    if (!r.ok && r.why === TOO_EARLY) return; // the line stood still while the race was driven: its time on the server's clock has to pass first
    if (!r.ok && !this.speaks(run)) return; // the page has changed hands on the way: the run waits for its driver
    if (!r.ok || r.saved) this.drop(run.key);
    this.told(run, r);
  }
  stop(): void { if (this.timer) clearTimeout(this.timer); this.timer = null; }
}
/** A run's own name: 32 random hexadecimal digits. */
export const runKey = (): string => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
/** This browser's storage and this tab's, or none where it is blocked. */
export const shelves = (): { all: Shelf; tab: Shelf } => { const get = (f: () => Storage) => { try { return f(); } catch { return null; } }; return { all: get(() => window.localStorage), tab: get(() => window.sessionStorage) }; };
