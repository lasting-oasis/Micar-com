/* What a Strip run pays, and the checks the server makes before paying it.
   Pure (no I/O): the server calls these on its own player records; applyPayout mutates the Player it is given. */
import { CATS, EVENTS, TUNES, TUNE_DEF, freshStrip, getV, okey, pruneStrip, stageOf, visualRating, withV, type EventDef, type EventType, type PartValue, type StripRecord } from './data';
import { OUTRUN_ID, awardFor } from './prizes';
import { cleanBests, keepBest, readSecs, type EventBest } from './bests';
import { rulesStamp } from './rules';
import { TOO_EARLY, TOO_SOON } from './settle';
import { routeFor } from './strip/district';
import { driftCeiling } from './strip/drift';
import type { Tune } from './physics';
import { NOT_ELECTRIC, partFits, resolveVehicle } from './vehicle';
import type { Car, Player } from '../types';

export type FinishMsg = { eventId: string; pos: number; time: number | null; score: number; failed: boolean };
/** `key`: the page's own name for the run (settle.ts); `car`, `style`: its car's name and style rating as it entered; `until`: when the next entry took its place (settle.ts setAside). */
export type EventEntry = { eventId: string; startedAt: number; carId?: string; car?: string; key?: string; style?: number; until?: number };
export type Reward = { cash: number; octane: number; rep: number; stamps: string[] };

/** Faster than any car goes round an event of this type, on average, m/s: with every part there is the quickest one averages under 47. */
export const VMAX: Readonly<Record<Exclude<EventType, 'drag'>, number>> = { sprint: 65, circuit: 65, streetx: 65, drift: 65 };
/** Harder than any car can pull from a standstill to the end of a drag, on average, m/s²: with every part there is, the best gear always in, boost and nitrous full all the way and the tyres at
 *  the edge of their grip the whole time, the quickest one would still pull no more than 17.6 over the quarter mile (6.77 s) and 14.4 over the half mile (10.59 s). The best drives that a search
 *  has found take 7.16 and 11.2 s. The lab drives every car, and says when one comes near (lab/suites/endings.ts). */
export const DRAG_PULL = 18;
/** The countdown before the green light (EventRunner counts 3.6 → 0.6, so 3.0 s of wall clock): on the server's clock, but not in the run's time. */
export const COUNTDOWN_S = 3.0;
/** Paid events are at least this far apart per socket (a finish sooner pays nothing). */
export const PAID_COOLDOWN_MS = 10 * 1000;
/** An entry older than this is abandoned (above the longest race cap, raceCapS: about 30 min on the Ardennes GP). */
export const ENTRY_TTL_MS = 45 * 60 * 1000;
export { OUTRUN_ID };
/** A won outrun takes well over this long; one is paid at most this often, starting from entering the Strip. */
export const OUTRUN_MIN_MS = 20 * 1000;

/** An outrun pays only from inside the Strip (lastAt is set on entering it), outside an event, and not sooner than OUTRUN_MIN_MS after the last one or the entry. */
export function validateOutrun(lastAt: number | undefined, now: number, hasEntry: boolean): { ok: true } | { ok: false; reason: string } {
  if (lastAt == null) return { ok: false, reason: 'not in the Strip' };
  if (hasEntry) return { ok: false, reason: 'an event is live' };
  if (now - lastAt < OUTRUN_MIN_MS) return { ok: false, reason: 'too soon' };
  return { ok: true };
}

const routeLen = new Map<string, number>();
/** The distance an event covers, in metres: one route length, times the laps on a loop. */
export function eventDistance(ev: EventDef): number {
  let len = routeLen.get(ev.id);
  if (len == null) { len = routeFor(ev.id).len; routeLen.set(ev.id, len); }
  return ev.loop ? len * (ev.laps || 1) : len;
}

/** The least time an event can take, in seconds from the green light: its distance at VMAX, or a drag's at DRAG_PULL all the way from a standstill. */
export function raceFloor(ev: EventDef): number { const d = eventDistance(ev); return ev.type === 'drag' ? Math.sqrt(2 * d / DRAG_PULL) : d / VMAX[ev.type]; }
/** The most a drift can score: every metre of its route at the best angle under the highest multiplier. */
export const scoreCap = (ev: EventDef): number => driftCeiling(eventDistance(ev));

/** An event is entered only from inside the Strip, and only once the stage has opened it. */
export function validateEnter(district: string | undefined, ev: EventDef, stage: number): { ok: true } | { ok: false; reason: string } {
  if (district !== 'strip') return { ok: false, reason: 'not in the Strip' };
  if (ev.stage > stage) return { ok: false, reason: `${ev.name} opens at stage ${ev.stage}.` };
  return { ok: true };
}

/** A finish is paid against a live entry, after the countdown plus the race floor on the server's clock, with a run
 *  time no faster than the floor, and not sooner than PAID_COOLDOWN_MS after this socket's last paid event (lastPaidAt).
 *  One set aside had only the time until the next entry: too little of that is none, as no waiting adds to it.
 *  A run without a finish pays nothing, so only its entry and its place are checked. */
export function validateFinish(entry: EventEntry | undefined, msg: FinishMsg, now: number, lastPaidAt?: number): { ok: true; pos: number } | { ok: false; reason: string } {
  if (!entry) return { ok: false, reason: 'no live entry' };
  if (!msg || entry.eventId !== msg.eventId) return { ok: false, reason: 'wrong event' };
  const ev = EVENTS.find(e => e.id === msg.eventId);
  if (!ev) return { ok: false, reason: 'unknown event' };
  if (now - entry.startedAt > ENTRY_TTL_MS) return { ok: false, reason: 'entry expired' };
  const pos = msg.pos;
  if (typeof pos !== 'number' || !Number.isInteger(pos) || pos < 1 || pos > 4) return { ok: false, reason: 'bad position' };
  if (!msg.failed) {
    const floor = raceFloor(ev);
    if (typeof msg.time !== 'number' || !Number.isFinite(msg.time) || msg.time < floor) return { ok: false, reason: 'impossible time' };
    if ((Math.min(now, entry.until ?? now) - entry.startedAt) / 1000 < COUNTDOWN_S + floor) return { ok: false, reason: entry.until === undefined ? TOO_EARLY : 'no live entry' };
    if (ev.type === 'drift' && !(msg.score >= 0 && msg.score <= scoreCap(ev))) return { ok: false, reason: 'impossible score' };
    if (lastPaidAt != null && now - lastPaidAt < PAID_COOLDOWN_MS) return { ok: false, reason: TOO_SOON };
  }
  return { ok: true, pos };
}

/** The synthetic event an outrun pays as: 800 + 250 per stage above 1, rep 60. */
export function outrunEvent(stage: number): EventDef {
  return { id: OUTRUN_ID, type: 'sprint', name: 'Outrun', track: 'hub', prize: 800 + 250 * (Math.max(1, stage) - 1), rep: 60, stage: 1 };
}

/** Fills the Strip fields on a player saved before they existed, and drops wins and bests of events no longer in the library. */
export function ensureStrip(p: Player): Player {
  const s = p.strip as Partial<NonNullable<Player['strip']>> | undefined;
  if (!s || typeof s !== 'object') p.strip = freshStrip();
  else {
    if (typeof s.rep !== 'number' || !Number.isFinite(s.rep)) s.rep = 0;
    if (!s.cars || typeof s.cars !== 'object') s.cars = {};
    if (!s.wins || typeof s.wins !== 'object') s.wins = {};
    if (!s.best || typeof s.best !== 'object') s.best = {};
    // wins and bests of events no longer in the library (the old grid's) are dropped
    const pr = pruneStrip(s as StripRecord);
    if (Object.keys(pr.wins).length !== Object.keys(s.wins).length) s.wins = pr.wins;
    if (Object.keys(pr.best).length !== Object.keys(s.best).length) s.best = pr.best;
    if ('bests' in s) { const b = cleanBests(pr.bests); if (b) s.bests = b; else delete s.bests; }
  }
  if (typeof p.octane !== 'number' || !Number.isFinite(p.octane)) p.octane = 0;
  if (!Array.isArray(p.stamps)) p.stamps = [];
  return p;
}

/** The entry a finish asks for (bests.ts); null when it was not driven under this server's rules: a page from before a change of rules is paid, and its result compares with nothing. */
export function runOf(ev: EventDef, msg: { time: number | null; score: number; rules?: unknown; sec?: unknown }, car?: string): EventBest | null {
  const r = rulesStamp(ev, routeFor(ev.id)), drift = ev.type === 'drift', v = drift ? Math.round(msg.score) : msg.time;
  if (msg.rules !== r || typeof v !== 'number' || !Number.isFinite(v)) return null;
  const sec = readSecs(msg.sec, v, drift);
  return { r, ...(drift ? { p: v } : { t: v }), ...(sec ? { sec } : {}), ...(car ? { car } : {}) };
}

/** `run`: the result with its rules, kept as the best there when it is; `time`: that of a page that sends no rules;
 *  `style`: the car's style rating as it entered (a result that comes late finds the rental gone). */
export function applyPayout(player: Player, ev: EventDef, pos: number, failed: boolean, opts: { time?: number | null; carId?: string; run?: EventBest | null; style?: number } = {}): Reward {
  ensureStrip(player);
  const rec = player.strip!;
  const stage = stageOf(rec.rep);
  const won = !failed && pos === 1;
  const cfg = opts.carId ? rec.cars[opts.carId]?.cfg : undefined;
  const { cash, rep, octane } = awardFor(ev, pos, stage, opts.style ?? (cfg ? visualRating(cfg) : 0), failed); // the rule every preview reads (prizes.ts)
  const stamps: string[] = [];
  if (won) {
    const firstEver = !Object.values(rec.wins).some(n => n > 0);
    if (firstEver) stamps.push('strip:first-win');
    if (ev.id === OUTRUN_ID) stamps.push('strip:outrun');
    else if (ev.type === 'drag') stamps.push('strip:drag');
    else if (ev.type === 'drift') stamps.push('strip:drift');
    rec.wins[ev.id] = (rec.wins[ev.id] || 0) + 1;
  }
  if (!failed && opts.run) keepBest(rec, ev, opts.run);
  else if (!failed && ev.type !== 'drift' && typeof opts.time === 'number' && Number.isFinite(opts.time)) {
    const prev = rec.best[ev.id];
    if (prev == null || opts.time < prev) rec.best[ev.id] = opts.time;
  }
  player.money += cash;
  if (cash && player.balanceSheet) { player.balanceSheet.totalIncome += cash; player.balanceSheet.lastTickIncome += cash; }
  player.octane += octane;
  rec.rep += rep;
  const fresh = stamps.filter(s => !player.stamps.includes(s));
  player.stamps.push(...fresh);
  return { cash, octane, rep, stamps: fresh };
}

/** The catalog price of part key=v, or why it can't be bought at this stage. */
export function partPrice(key: string, v: PartValue, stage: number): { ok: true; price: number } | { ok: false; reason: string } {
  if (!Object.prototype.hasOwnProperty.call(CATS, key)) return { ok: false, reason: 'Unknown part.' };
  const cat = CATS[key];
  const it = cat.items.find(i => i.v === v);
  if (!it) return { ok: false, reason: 'Unknown part.' };
  if ((it.stage ?? 1) > stage) return { ok: false, reason: `Needs stage ${it.stage}.` };
  return { ok: true, price: it.p };
}

/** Why this part cannot go on this car, or null when it can: `code` is what the page has words for in the visitor's language, `reason` what a page loaded before there was one shows. */
export type Unfit = { reason: string; code: string };
export const unfitFor = (car: Car, key: string, v: PartValue): Unfit | null => partFits(resolveVehicle(car).power, key, v) ? null : { reason: 'That part does not fit an electric car.', code: 'part.notElectric' };

/** Takes the parts that do nothing for this car off it and pays their catalogue price back: electric cars used to drive with an engine, and were sold turbos, gearboxes and nitrous. Gives back what it paid; asked again, there is nothing left to pay for. */
export function refundUnfit(player: Player, car: Car): number {
  const c = player.strip?.cars?.[car.id]; if (!c?.cfg?.perf || !Array.isArray(c.owned)) return 0; let paid = 0;
  for (const key of NOT_ELECTRIC) for (const { v, p } of CATS[key].items) {
    if (!unfitFor(car, key, v)) continue; const fitted = getV(c.cfg, key) === v, owned = c.owned.includes(okey(key, v)); if (!fitted && !owned) continue;
    paid += p; c.owned = c.owned.filter(o => o !== okey(key, v)); if (fitted) c.cfg = withV(c.cfg, key, 0);
  }
  player.money += paid; if (paid && player.balanceSheet) { player.balanceSheet.totalIncome += paid; player.balanceSheet.lastTickIncome += paid; }
  return paid;
}

/** Each slider clamped to -1..1 in 0.1 steps; anything missing or not a number is 0. */
export function clampTune(t: unknown): Tune {
  const src = (t && typeof t === 'object' ? t : {}) as Record<string, unknown>;
  const out: Tune = { ...TUNE_DEF };
  for (const { k } of TUNES) {
    const n = src[k];
    out[k] = typeof n === 'number' && Number.isFinite(n) ? (Math.round(Math.max(-1, Math.min(1, n)) * 10) / 10 || 0) : 0;
  }
  return out;
}
