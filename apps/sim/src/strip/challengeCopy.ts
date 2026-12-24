// The challenge screens' words and small sums, apart from their React: which line a refusal gets, the link a room is
// sent by, how a race and a car are named, and what a result row says. Pure.
import { t, type Lang } from '../i18n';
import { EVENTS, EV_NAME } from '../world/data';
import { GRID_SIZES, RACE_MAX, quickEventOf } from '../world/race';
import { CIRCUITS } from '../world/raceMenu';
import { fmtT } from '../world/hud';
import type { DenyWhy, RoomView } from '../world/race';
import { RENTAL_FLEET } from '../world/rental';

/** Every line the challenge screens show: each is in i18n.tsx, in English and in Spanish. */
export const CH_KEYS: readonly string[] = [
  'strip.ch.button', 'strip.ch.title', 'strip.ch.pickRace', 'strip.ch.pickCar', 'strip.ch.getLink', 'strip.ch.back',
  'strip.ch.room', 'strip.ch.link', 'strip.ch.share', 'strip.ch.copy', 'strip.ch.copied', 'strip.ch.shareText',
  'strip.ch.host', 'strip.ch.you', 'strip.ch.start', 'strip.ch.needTwo', 'strip.ch.waitingHost', 'strip.ch.change', 'strip.ch.save', 'strip.ch.leave',
  'strip.ch.loading', 'strip.ch.getReady', 'strip.ch.inProgress', 'strip.ch.missed', 'strip.ch.calledOff', 'strip.ch.calledOffQuick',
  'strip.ch.last', 'strip.ch.dnf', 'strip.ch.racing', 'strip.ch.waitOthers', 'strip.ch.won', 'strip.ch.place', 'strip.ch.out',
  'strip.ch.invited', 'strip.ch.invitedPlain', 'strip.ch.join',
  'strip.ch.gone', 'strip.ch.full', 'strip.ch.onlyHost', 'strip.ch.busy', 'strip.ch.holding', 'strip.ch.pick', 'strip.ch.notNow',
  'strip.ch.size', 'strip.ch.grid', 'strip.ch.gridCars', 'strip.ch.dragFour', 'strip.ch.racers', 'strip.ch.inOf',
  'strip.ch.idle', 'strip.ch.noAnswer',
  'strip.ch.quick', 'strip.ch.quickTitle', 'strip.ch.waiting', 'strip.ch.startsIn', 'strip.ch.quickNote',
];

const DENY: Record<DenyWhy, string> = {
  gone: 'strip.ch.gone', full: 'strip.ch.full', host: 'strip.ch.onlyHost', busy: 'strip.ch.busy', slow: 'strip.ch.busy',
  holding: 'strip.ch.holding', pick: 'strip.ch.pick', few: 'strip.ch.needTwo', state: 'strip.ch.notNow', size: 'strip.ch.size', idle: 'strip.ch.idle',
};
/** The grids a host is offered, up to the server's ceiling; none (no picker) when that leaves only four, or for a drag, which has four lanes. */
export const sizesFor = (raceMax: number, drag: boolean): number[] => { const all = drag ? [] : GRID_SIZES.filter(n => n <= raceMax); return all.length > 1 ? all : []; };
/** The grid to ask for: what was picked while the race can have it, else four; never fewer than are in the room already. */
export function sizeToAsk(picked: number, raceMax: number, drag: boolean, inRoom = 0): number {
  const all = sizesFor(raceMax, drag);
  return all.includes(picked) && picked >= inRoom ? picked : all.find(n => n >= inRoom) ?? RACE_MAX;
}
/** The line for a refusal; a reason this page does not know is still a no. */
export const denyKey = (why: DenyWhy): string => DENY[why] ?? DENY.state;
/** What a card asked of the server (null: nothing is out), and whether the last request got no answer. */
export type Asked<T> = { asked: T | null; silent: boolean };
/** The answer to what was asked will not come any more. */
export const unanswered = <T>(q: Asked<T>): Asked<T> => q.asked === null ? q : { asked: null, silent: true };
/** What such a card says over its buttons: why it was refused, or that no answer came; null: nothing. */
export const askLine = (denied: DenyWhy | null, silent: boolean): string | null => denied ? denyKey(denied) : silent ? 'strip.ch.noAnswer' : null;

/** A quick room's countdown: whole seconds until `startsAt` (the server's clock), rounded up, never below zero. */
export const startsInSeconds = (startsAt: number, now: number): number => Math.max(0, Math.ceil((startsAt - now) / 1000));
/** The Quick race card's circuits: all ten, in the Races menu's order, each with its one quick event. Every one is open
 *  to every stage (the owner's call, 2026-11-14: races between people pay nothing). The order never follows the counts,
 *  so a row does not move under a finger. */
export function quickRows(): { track: string; eventId: string }[] {
  return CIRCUITS.flatMap(c => { const ev = quickEventOf(c.id); return ev ? [{ track: c.id as string, eventId: ev.id }] : []; });
}
/** How many are waiting in a circuit's quick room, as the Quick race list says it. */
export const waitingText = (lang: Lang, n: number): string => t(lang, 'strip.ch.waiting').replace('{n}', String(n));

/** The link a room is sent by: the Strip's entry card, with the room in the address. */
export const shareUrl = (origin: string, code: string): string => `${origin}/strip?race=${code}`;

/** A race as the Strip's prompts name it ('Drag: Royal Park Quarter'); '' for an id that is not a race. */
export function raceLabel(eventId: string): string {
  const ev = EVENTS.find(e => e.id === eventId);
  return ev ? `${EV_NAME[ev.type]}: ${ev.name}` : '';
}
/** A fleet car by its name ('Ronin GT'); '' for a key that is not one. */
export function carLabel(key: string): string {
  const f = RENTAL_FLEET.find(c => c.key === key);
  return f ? `${f.make} ${f.model}` : '';
}

export type CardRow = { name: string; me: boolean; txt: string; /** no result, or none yet: no place to number */ out?: boolean };
/** Result rows for a card: a time (a drift: the score), or that the racer is out, or still racing. */
export function rowsOf(rows: readonly { id: string; name: string; time: number | null; score: number; why: string | null }[], meId: string, drift: boolean, words: { dnf: string; racing: string }): CardRow[] {
  return rows.map(r => ({
    name: r.name, me: r.id === meId,
    txt: r.why ? words.dnf : r.time == null ? words.racing : drift ? Math.round(r.score).toLocaleString('en-US') : fmtT(r.time),
    ...((r.why || r.time == null) && { out: true }),
  }));
}
/** A row's place as a card writes it, "2." (a table leaves out the dot): a dash for one with no result, or none yet. */
export const placeText = (r: { out?: boolean }, i: number, dot = '.'): string => r.out ? '–' : i + 1 + dot;

/** What a challenge's results card shows, for the race `raceNo` as the player `me` drove it: the room's result once it
 *  has closed that race; until then those home first (by time; a drift by score), then those still racing, then those
 *  who are out. `title`: this player won, has a place (`place` of `of`), or is out. Nobody has won until the race closes. */
export type ChallengeCard = { title: 'won' | 'place' | 'out'; place: number; of: number; eventId: string; rows: CardRow[]; pending: boolean };
export function cardOf(room: Pick<RoomView, 'eventId' | 'members' | 'last'>, raceNo: number, me: string, words: { dnf: string; racing: string }): ChallengeCard {
  const closed = room.last && room.last.raceNo === raceNo ? room.last : null;
  const eventId = closed ? closed.eventId : room.eventId, drift = EVENTS.find(e => e.id === eventId)?.type === 'drift';
  const rank = (m: { state: string }) => (m.state === 'finished' ? 0 : m.state === 'racing' ? 1 : 2);
  const rows = closed ? closed.rows
    : room.members.filter(m => m.state === 'racing' || m.state === 'finished' || m.state === 'dnf')
      .sort((p, q) => rank(p) - rank(q) || (drift ? q.score - p.score : (p.time ?? 0) - (q.time ?? 0)));
  const at = rows.findIndex(r => r.id === me), mine = rows[at];
  const out = !mine || !!mine.why, place = at + 1;
  return { title: out ? 'out' : closed && place === 1 ? 'won' : 'place', place, of: rows.length, eventId, rows: rowsOf(rows, me, drift, words), pending: !closed };
}

/** The room's race has this racer: called to its grid (the car is lent, the circuit loads) or driving it, not yet home or out. */
export const called = (room: Pick<RoomView, 'members'> | null, me: string | null): boolean => !!room?.members.some(m => m.id === me && (m.state === 'loading' || m.state === 'ready' || m.state === 'racing'));

/** What the room says of the racer `pid` in the race `raceNo`: home in `time` seconds; out of it (`time` null: quit, left,
 *  left behind at the start); or, null, still racing. Once the room has closed that race its result decides. */
export function newsOf(room: Pick<RoomView, 'members' | 'last'>, raceNo: number, pid: string): { time: number | null } | null {
  const row = room.last && room.last.raceNo === raceNo ? room.last.rows.find(r => r.id === pid) : undefined;
  if (row) return { time: row.why ? null : row.time };
  const m = room.members.find(x => x.id === pid);
  if (m?.state === 'finished') return { time: m.time };
  if (!m || m.state === 'waiting' || m.state === 'dnf') return { time: null };
  return null;
}
