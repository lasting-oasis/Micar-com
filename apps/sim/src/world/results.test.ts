import { describe, expect, it } from 'vitest';
import { pauseCard, shownResults, splitCard } from './results';
import type { Secs } from './strip/splits';
import { buildRoute } from './strip/routes';
import { RaceTiming } from './strip/timing';
import type { ActiveEvent, EventResults, Standing } from './strip/events';
import { fmtT } from './hud';
import { EVENTS } from './data';

const ev = (id: string) => EVENTS.find(e => e.id === id)!;
const res = (o: Partial<EventResults> = {}): EventResults => ({
  pos: 1, failed: null, type: 'circuit', ev: ev('harbour_gp'), time: 160, score: 0,
  list: [
    { name: 'You', me: true, key: 'me', ft: 160, best: 52.4, gap: null },
    { name: 'Rico', key: 'r0', color: '#f00', ft: 161.25, best: 51.9, gap: 1.25 },
    { name: 'Nadia', key: 'r1', color: '#0f0', ft: 170.5, best: 55, gap: 10.5, estimated: true },
    { name: 'Vince', key: 'r2', ft: null, s: 900, best: null, gap: null },
  ],
  ...o,
});

describe('shownResults', () => {
  it("rows carry time, gap and best lap, and flag the race's fastest lap", () => {
    const r = shownResults(res(), 'en');
    expect(r.rows[0]).toMatchObject({ me: true, txt: fmtT(160), gap: '', best: fmtT(52.4), fastest: false });
    expect(r.rows[1]).toMatchObject({ gap: '+1.25', best: fmtT(51.9), fastest: true, color: '#f00' });
  });

  it('says what the finish pays by the prize rule; in practice, what a win in a prize race pays', () => {
    const paid = { stage: 2, style: 0, practice: false };
    expect(shownResults(res(), 'en', { paid })).toMatchObject({ practice: false, pays: 1875 });
    expect(shownResults(res({ pos: 2 }), 'en', { paid }).pays).toBe(750); expect(shownResults(res({ pos: 4 }), 'en', { paid }).pays).toBe(0);
    expect(shownResults(res({ pos: 1, failed: 'Gate missed' }), 'en', { paid }).pays).toBe(0);
    expect(shownResults(res({ pos: 4 }), 'en', { paid: { ...paid, practice: true } })).toMatchObject({ practice: true, pays: 1875 });
    expect(shownResults(res(), 'en').pays).toBeUndefined(); // a challenge: no prize to speak of
  });

  it('an estimated finish keeps its asterisk; no finish reads DNF', () => {
    const r = shownResults(res(), 'en');
    expect(r.rows[2].txt.endsWith('*')).toBe(true);
    expect(r.rows[3].txt).toBe('DNF');
    expect(r.rows[3].best).toBe('--');
  });

  it('a drift shows scores as today', () => {
    const r = shownResults(res({ type: 'drift', ev: ev('harbour_drift'), list: [{ name: 'You', me: true, score: 12345 }, { name: 'Rico', score: 9000 }] }), 'en');
    expect(r.rows[0].txt).toBe('12,345');
    expect(r.rows[0].best).toBeUndefined();
  });

  it('titles in Spanish', () => {
    expect(shownResults(res(), 'es').title).toBe('Ganaste');
    expect(shownResults(res({ pos: 2 }), 'es').title).toBe('Puesto 2');
    expect(shownResults(res({ pos: 2 }), 'en').title).toBe('2nd place');
  });

  it('pauseCard shows lap, position, last and best, and nothing outside a lap race', () => {
    const r = buildRoute([[0, 0], [0, 400], [300, 400], [300, 0]], true);
    const a = { type: 'circuit', state: 'race', route: r, laps: 3, pLap: 1, ev: ev('harbour_gp'), timing: new RaceTiming(r.len, true), time: 80 } as unknown as ActiveEvent;
    const st: Standing[] = [{ name: 'Rico', key: 'r0' }, { name: 'You', me: true, key: 'me' }, { name: 'A', key: 'r1' }, { name: 'B', key: 'r2' }];
    expect(pauseCard(a, st, 'Honda Civic')).toEqual({ event: ev('harbour_gp').name, lap: '2/3', pos: '2/4', last: '--', best: '--', car: 'Honda Civic' });
    expect(pauseCard({ ...a, type: 'drag' } as ActiveEvent, st, '')).toBeNull();
  });
});

describe('the run against the best', () => {
  const run = (sec: Secs, slot = 0) => ({ cuts: [], sec, slot }), lap = (time: number, sec: Secs) => res({ time, run: run(sec) });
  it('names the sector that gained the most in a better run, and shows all three', () => {
    const c = splitCard(lap(150, [50, 48, 52]), 'en', { now: { r: 'a', t: 152, sec: [50.5, 50, 51.5] }, earlier: null })!;
    expect(c.rows).toEqual([{ name: 'Sector 1', now: '50.00', best: '50.50', diff: '−0.50', good: true }, { name: 'Sector 2', now: '48.00', best: '50.00', diff: '−2.00', good: true }, { name: 'Sector 3', now: '52.00', best: '51.50', diff: '+0.50', good: false }].map(r => ({ ...r, now: fmtT(+r.now), best: fmtT(+r.best) })));
    expect(c.total).toMatchObject({ diff: '−2.00', good: true }); expect(c.word).toBe('New best. You gained the most in sector 2: −2.00.'); expect(c.earlier).toBeNull();
  });
  it('names the sector that lost the most in a worse one', () => { const c = splitCard(lap(155, [50, 53, 52]), 'es', { now: { r: 'a', t: 152, sec: [50.5, 50, 51.5] }, earlier: null })!; expect(c.word).toBe('Donde más perdió fue en el sector 2: +3.00.'); expect(c.head).toBe('Frente a su mejor marca'); });
  it('compares points in a drift, where more is better', () => { const c = splitCard(res({ type: 'drift', ev: ev('harbour_drift'), score: 9000, time: 60, run: run([4000, 3000, 2000]) }), 'en', { now: { r: 'a', p: 8000, sec: [2500, 3500, 2000] }, earlier: { r: 'classic-1', t: 52.4 } })!; expect(c.rows.map(r => [r.diff, r.good])).toEqual([['+1,500', true], ['−500', false], ['0', null]]); expect(c.word).toBe('New best. You gained the most in sector 1: +1,500.'); expect(c.earlier).toBe('Best under earlier rules: ' + fmtT(52.4)); });
  it('the first run under new rules is set against nothing, and says what the earlier best was', () => { const c = splitCard(lap(150, [50, 48, 52]), 'en', { now: null, earlier: { r: 'classic-1', t: 148 } })!; expect(c.rows.every(r => r.best === null && r.diff === null && r.good === null)).toBe(true); expect(c.word).toBe('Your first run under the new rules.'); expect(c.earlier).toBe('Best under earlier rules: ' + fmtT(148)); expect(splitCard(lap(150, [50, 48, 52]), 'en', { now: null, earlier: null })!.word).toBe('New best.'); });
  it('a failed run, a challenge and a run without sectors have no such part', () => { expect(shownResults(res(), 'en').split).toBeUndefined(); expect(shownResults(lap(150, [50, 48, 52]), 'en').split).toBeUndefined(); expect(shownResults(res({ failed: 'Engine blown', time: null, run: null }), 'en', { best: { now: null, earlier: null } }).split).toBeUndefined(); });
  it('a practice run is set against the best and is never called one; without a best there is nothing to say', () => {
    const now = { r: 'a', t: 152, sec: [50.5, 50, 51.5] as Secs };
    expect(splitCard(lap(150, [50, 48, 52]), 'en', { now, earlier: null, practice: true })!.word).toBe('You gained the most in sector 2: −2.00.');
    expect(splitCard(lap(150, [50, 48, 52]), 'en', { now: null, earlier: { r: 'classic-1', t: 148 }, practice: true })).toBeUndefined();
  });
});
