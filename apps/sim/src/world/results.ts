// What the results card shows for a finished event: the title, the event line and a row per car. Lap races
// (circuit, sprint, street X) add the gap to the winner, each car's best lap and the race's fastest lap.
// Pure, so it is tested without the scene.
import { EV_NAME } from './data';
import { fmtT, spdUnit } from './hud';
import { t, type Lang } from '../i18n';
import { eventName, say } from './words';
import { awardFor } from './prizes';
import { usesLights } from './strip/lights';
import { readSlip } from './strip/dragSlip';
import { routeFor } from './strip/district';
import type { ActiveEvent, EventResults, Standing } from './strip/events';
import { worthOf, type EventBest } from './bests';
import { compareSecs, diffText, isGain } from './strip/splits';
import type { ShownResults, SplitCard, SplitRow } from './driveUi';

const ordinal = (n: number) => n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');

/** What a run is set against: the driver's best under today's rules, and the latest best of earlier ones. `practice`: the run itself counts for nothing. */
export type Against = { now: EventBest | null; earlier: EventBest | null; practice?: boolean };
/** The run against the best under the same rules (`now`), sector by sector: which one gained the most, which lost the most. `earlier`: the latest best of other rules, shown beside it and compared with nothing. */
export function splitCard(r: EventResults, lang: Lang, best: Against): SplitCard | undefined {
  const run = r.run, points = r.type === 'drift', v = points ? r.score : r.time; if (!run || v === null || (best.practice && !best.now)) return undefined; // practice sets no best, so without one there is nothing to say
  const fmt = (x: number) => points ? Math.round(x).toLocaleString('en-US') : fmtT(x), b = best.now, w = b ? worthOf(r.ev, b) : null, cmp = b?.sec ? compareSecs(run.sec, b.sec, points) : null;
  const row = (name: string, now: number, was: number | null | undefined): SplitRow => { const d = was == null ? null : now - was, txt = d === null ? null : diffText(d, points); return { name, now: fmt(now), best: was == null ? null : fmt(was), diff: txt, good: txt === null || !/^[+−]/.test(txt) ? null : isGain(d!, points) }; };
  const total = row(t(lang, 'split.run'), v, w), say = (k: string, i: number) => t(lang, k).replace('{n}', String(i + 1)).replace('{d}', diffText(cmp!.diff[i], points)), isNew = !best.practice && (w === null || total.good === true);
  // the sentence is about the sector that decided it: the one that gained the most in a better run, the one that lost the most in a worse one
  const at = !cmp ? null : total.good === true ? cmp.gained : cmp.lost ?? cmp.gained;
  const word = [isNew ? t(lang, w === null && best.earlier ? 'split.first' : 'split.new') : '', at === null ? '' : say(at === cmp!.gained && (total.good === true || cmp!.lost === null) ? 'split.gained' : 'split.lost', at)].filter(Boolean).join(' ') || t(lang, 'split.same');
  const old = best.earlier && (points && best.earlier.p != null ? fmt(best.earlier.p) : best.earlier.t != null ? fmtT(best.earlier.t) : null);
  return { head: t(lang, 'split.title'), rows: run.sec.map((x, k) => row(t(lang, 'split.sector').replace('{n}', String(k + 1)), x, b?.sec?.[k])), total, word, earlier: old ? t(lang, 'split.earlier').replace('{v}', old) : null };
}

/** How the run went, in words: its place, or what ended it. */
function title(r: EventResults, lang: Lang): string {
  if (r.outcome !== 'finished') return r.failed ? say(lang, r.failed) : t(lang, 'strip.ch.dnf');
  return r.pos === 1 ? t(lang, 'res.won') : t(lang, 'res.place').replace('{n}', lang === 'en' ? ordinal(r.pos) : String(r.pos));
}
const thou = (x: number | null | undefined): string => x == null || !Number.isFinite(x) ? '--' : x.toFixed(3);
/** The mode's own readouts under the table: a drag's slip, a sprint's splits (when no best stands beside them), a Street X's clean exits. */
function stats(r: EventResults, lang: Lang, units: 'mph' | 'kmh', compared: boolean): { label: string; value: string }[] {
  const L = (k: string) => t(lang, k), out: { label: string; value: string }[] = [];
  if (r.slip) { const q = readSlip(r.slip, r.time, routeFor(r.ev.id).len), add = (k: string, v: string | null) => { if (v != null) out.push({ label: L(k), value: v }); };
    add('res.ft60', q.ft60 == null ? null : thou(q.ft60)); add('res.eighth', q.eighth == null ? null : thou(q.eighth)); add('res.quarter', q.quarter == null ? null : thou(q.quarter));
    add('res.trap', q.trap == null ? null : (q.trap * (units === 'mph' ? 2.236936 : 3.6)).toFixed(1) + ' ' + spdUnit(units).toLowerCase()); }
  for (const [i, x] of (compared ? [] : r.splits ?? []).entries()) if (x != null) out.push({ label: L('res.split').replace('{n}', String(i + 1)), value: fmtT(x) });
  if (r.exits) out.push({ label: L('res.cleanExits'), value: r.exits.clean + '/' + r.exits.of });
  return out;
}

/** What a card needs beside the race itself. `units`: the driver's speed units. `paid`: the driver's stage and the car's style as
 *  the race ended, and whether it was practice: with it the card says what the finish pays by the prize rule, or in practice what a
 *  win in a paid race pays (a rental has no style). `best`: what the run is set against (a solo race); without it the card has no such part. */
export type CardOpts = { units?: 'mph' | 'kmh'; paid?: { stage: number; style: number; practice: boolean }; best?: Against };
export function shownResults(r: EventResults, lang: Lang, { units = 'mph', paid, best }: CardOpts = {}): ShownResults {
  const laps = usesLights(r.type), drag = r.type === 'drag', split = best && splitCard(r, lang, best), own = stats(r, lang, units, !!split);
  const bests = r.list.map(p => p.best).filter((b): b is number => b != null && Number.isFinite(b));
  const fastest = bests.length ? Math.min(...bests) : null;
  return {
    title: title(r, lang), sub: `${eventName(lang, EV_NAME[r.type])} · ${r.ev.name}`, pos: r.pos, failed: r.failed,
    ...(paid ? { practice: paid.practice, pays: (paid.practice ? awardFor(r.ev, 1, paid.stage, 0) : awardFor(r.ev, r.pos, paid.stage, paid.style, r.outcome !== 'finished')).cash } : {}),
    ...(split ? { split } : {}),
    ...(drag ? { cols: [t(lang, 'res.reaction'), t(lang, 'res.elapsed')] } : {}), ...(own.length ? { stats: own } : {}), ...(r.list.some(p => p.estimated) ? { note: t(lang, 'res.estimated') } : {}),
    rows: r.list.map((p, i) => {
      const out = p.me ? r.outcome !== 'finished' : r.type !== 'drift' && p.ft == null; // no result, no place
      const txt = r.type === 'drift' && !out ? (p.score ?? 0).toLocaleString('en-US') : p.ft != null ? fmtT(p.ft) + (p.estimated ? '*' : '') : r.why === 'foul' && !p.me ? '--' : t(lang, 'strip.ch.dnf'); // after a false start nobody ran
      const name = p.me ? t(lang, 'res.you') : p.name, me = !!p.me;
      const est = { ...(p.estimated ? { est: true } : {}), ...(out ? { out } : {}) };
      if (drag) return { name, me, txt, ...est, cells: [thou(p.rt), p.ft != null && p.rt != null ? thou(p.ft - p.rt) + (p.estimated ? '*' : '') : '--'] };
      if (!laps) return { name, me, txt, ...est };
      const gap = i > 0 && p.gap != null && Number.isFinite(p.gap) && p.gap > 0 ? '+' + p.gap.toFixed(2) : '';
      return { name, me, txt, ...est, gap, ...(r.ev.loop ? { best: p.best != null ? fmtT(p.best) : '--', fastest: fastest != null && p.best === fastest } : {}), color: p.color }; // a sprint has no lap
    }),
  };
}

/** The pause screen's session card: the event, lap, position, the player's last and best laps, and the car. */
export type PauseCard = { event: string; lap: string; pos: string; last: string; best: string; car: string };
/** null unless a lap race is counting or racing (the card has nothing to say about drag, drift or free roam) */
export function pauseCard(a: ActiveEvent, standings: Standing[], car: string): PauseCard | null {
  if (!usesLights(a.type) || (a.state !== 'count' && a.state !== 'race')) return null;
  const me = standings.findIndex(p => p.me);
  return {
    event: a.ev.name, lap: a.route.loop ? Math.min(a.laps, a.pLap + 1) + '/' + a.laps : '—',
    pos: (me + 1) + '/' + standings.length, last: fmtT(a.timing?.last('me')), best: fmtT(a.timing?.best('me')), car,
  };
}
