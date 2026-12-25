/* How a run ends, once: the one contract the runner, the results card, the server's payout and the car's return share.
   Pure: no THREE, no DOM, no socket. */

/** finished: over the line, with a time. timedOut: the event's cap passed. failed: out on the track (`FailWhy`).
 *  withdrawn: the driver quit, restarted or left the Strip. disconnected: the connection went. Only a finish has a
 *  place, a time, a prize or a best; every one of them ends the entry and hands the car back once. */
export const OUTCOMES = ['finished', 'timedOut', 'failed', 'withdrawn', 'disconnected'] as const;
export type Outcome = typeof OUTCOMES[number];
/** Why a run failed: a blown engine, traffic (a drag), a start before the green (a drag, when the driver plays with false starts). */
export type FailWhy = 'engine' | 'traffic' | 'foul';

/** A race ends by itself after this many seconds: the larger of 600 s and 60 s plus 1 s per 8 m (Ardennes GP, 13.9 km: about 30 min). */
export function raceCapS(targetM: number): number { return Math.max(600, 60 + targetM / 8); }

/** What a page says about a run it drove. A page from before this contract sends no `outcome`, only `failed`. */
export type FinishClaim = { eventId: string; pos: number; time: number | null; score: number; failed: boolean; outcome: Outcome };

const isOutcome = (x: unknown): x is Outcome => typeof x === 'string' && (OUTCOMES as readonly string[]).includes(x);

/** A finish_event message as the server uses it, from anything a page may send; it never throws. The outcome can only be
 *  talked down: a finish needs both the page's word (`outcome`, or an older page's `failed: false`) and a time inside the
 *  event's cap. An older page finished a car that had only sat there, just over the cap: that is a timeout. A run without
 *  a finish has no time, and its place is not looked at. */
export function readFinish(msg: unknown, capS: number): FinishClaim {
  const m = (msg && typeof msg === 'object' ? msg : {}) as Record<string, unknown>;
  const time = typeof m.time === 'number' && Number.isFinite(m.time) ? m.time : null, score = typeof m.score === 'number' && Number.isFinite(m.score) ? m.score : 0;
  let outcome: Outcome = m.outcome === undefined ? (m.failed ? 'failed' : 'finished') : isOutcome(m.outcome) ? m.outcome : 'failed';
  if (outcome === 'finished' && m.failed) outcome = 'failed';
  if (outcome === 'finished' && time !== null && time > capS) outcome = 'timedOut';
  const home = outcome === 'finished', eventId = typeof m.eventId === 'string' ? m.eventId : '';
  return { eventId, pos: home ? m.pos as number : 4, time: home ? time : null, score, failed: !home, outcome };
}
