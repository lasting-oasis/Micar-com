import { describe, expect, it } from 'vitest';
import { CATS, EVENTS, STAGE_REP, STOCK_CFG, TUNE_DEF, freshStrip, stageOf, visualRating, withV, type CarCfg } from './data';
import { applyPayout, outrunEvent } from './payout';
import { OUTRUN_ID, awardFor, raceQuote, winRange } from './prizes';
import { eventViews, prizeView } from './raceMenu';
import { guestPlayer } from './stripFlow';

/** One build for every style rating a car can reach, part by part (visualRating). */
const BUILDS: Map<number, CarCfg> = (() => {
  let at = new Map<number, CarCfg>([[visualRating(STOCK_CFG), STOCK_CFG]]);
  for (const k in CATS) {
    if (CATS[k].perf) continue;
    const next = new Map(at);
    for (const cfg of at.values()) for (const part of CATS[k].items) { const c = withV(cfg, k, part.v), r = visualRating(c); if (!next.has(r)) next.set(r, c); }
    at = next;
  }
  return at;
})();
/** A driver at a stage with some money, in a car of a build. */
const driver = (stage: number, money: number, cfg: CarCfg) => {
  const p = guestPlayer('p', 'P', 0);
  p.money = money; p.strip = { ...freshStrip(), rep: STAGE_REP[stage - 1], cars: { car: { cfg, tune: TUNE_DEF, owned: [] } } };
  return p;
};
const dollars = (n: number) => '$' + n.toLocaleString('en-US');

describe('the prize shown is the prize paid', () => {
  it('for every event, stage, place and style rating: the menu, the quote and the wallet agree with the payout to the dollar', () => {
    expect(BUILDS.size).toBe(91); // 0, 0.1 … 9.0: a new part that adds a rating belongs in this count
    const wrong: string[] = []; let compared = 0;
    for (const ev of EVENTS) for (let stage = 1; stage <= STAGE_REP.length; stage++) for (const [style, cfg] of BUILDS) {
      const q = raceQuote(ev, { stage, style, wallet: 1234 });
      for (const pos of [1, 2, 3, 4, 'failed'] as const) {
        const p = driver(stage, 1234, cfg), failed = pos === 'failed', place = failed ? 1 : pos;
        const paid = applyPayout(p, ev, place, failed, { time: 100, carId: 'car' }), a = failed ? awardFor(ev, 1, stage, style, true) : q.places[pos - 1].award;
        compared++;
        if (a.cash !== paid.cash || a.rep !== paid.rep || a.octane !== paid.octane || (!failed && q.places[pos - 1].wallet !== p.money)) wrong.push(`${ev.id} stage ${stage} place ${pos} style ${style}: shown ${a.cash}, paid ${paid.cash}`);
        // the menu's card: the win at this driver's stage (one still locked shows the stage that opens it)
        if (pos === 1 && stage >= ev.stage) {
          const rec = driver(stage, 0, cfg).strip!, card = eventViews(ev.track, 'en', rec, 'kmh', style).find(v => v.id === ev.id)!.prize;
          if (card !== dollars(paid.cash)) wrong.push(`${ev.id} stage ${stage} style ${style}: the card says ${card}, paid ${paid.cash}`);
        }
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]); expect(compared).toBe(EVENTS.length * 5 * 91 * 5);
  });
  it('a rental: the wallet after it and after each place is the one the guest ends with', () => {
    const ev = EVENTS.find(e => e.id === 'harbour_gp')!;
    // a guest's $500 and the Civet's $300
    expect(raceQuote(ev, { stage: 1, style: 0, wallet: 500, price: 300 })).toMatchObject({ price: 300, left: 200, short: 0, places: [{ wallet: 1700 }, { wallet: 800 }, { wallet: 500 }, { wallet: 200 }] });
    expect(raceQuote(ev, { stage: 1, style: 0, wallet: 200, price: 300 })).toMatchObject({ left: 0, short: 100 });
  });
  it('an outrun pays its flat prize, to the winner only', () => {
    for (let stage = 1; stage <= 5; stage++) for (const pos of [1, 2]) {
      const p = driver(stage, 0, STOCK_CFG), ev = outrunEvent(stage), r = applyPayout(p, ev, pos, false);
      expect(awardFor(ev, pos, stage, 9)).toMatchObject({ cash: r.cash, rep: r.rep, octane: r.octane });
    }
    expect(outrunEvent(1).id).toBe(OUTRUN_ID);
  });
  it('the counter names the smallest and the largest win open at a stage', () => {
    expect(winRange(1)).toEqual({ low: 1300, high: 1800 });
    expect(winRange(5)).toEqual({ low: 2600, high: 10000 });
  });
});

describe("the race menu's prize table", () => {
  const ev = (id: string) => EVENTS.find(e => e.id === id)!, at = (rep: number) => ({ ...freshStrip(), rep });
  it("in a rental: the prizes at the driver's stage and what is on hand after each", () => {
    expect(prizeView(ev('harbour_gp'), 'en', at(0), { style: 0, wallet: 200 })).toEqual({ line: 'Prizes at stage 1. You have $200.', places: [
      { pos: 1, prize: '$1,500', hand: '$1,700' }, { pos: 2, prize: '$600', hand: '$800' }, { pos: 3, prize: '$300', hand: '$500' }, { pos: 4, prize: '—', hand: '$200' }] });
    expect(prizeView(ev('harbour_gp'), 'en', at(400), { style: 0, wallet: 200 }).places.map(p => p.prize)).toEqual(['$1,875', '$750', '$375', '—']);
  });
  it('in a practice car: what renting the same car costs, and the wallet after it', () => {
    const v = prizeView(ev('harbour_gp'), 'es', at(0), { style: 0, wallet: 500, price: 300 });
    expect(v.line).toBe('La práctica no paga. Si alquila este auto por $300, paga:'); expect(v.places[0]).toEqual({ pos: 1, prize: '$1,500', hand: '$1,700' });
  });
  it('a rental the wallet cannot pay says what is short, and no wallet after', () => {
    const v = prizeView(ev('harbour_gp'), 'en', at(0), { style: 0, wallet: 200, price: 300 });
    expect(v.line).toContain('$100 short'); expect(v.places.every(p => p.hand === null)).toBe(true); expect(v.places[0].prize).toBe('$1,500');
  });
  it('no wallet after for a driver whose money moves by more than the race (a dealer, a tester)', () => {
    const v = prizeView(ev('harbour_gp'), 'en', at(0), { style: 0, wallet: null });
    expect(v.line).toBe('Prizes at stage 1.'); expect(v.places.map(p => p.hand)).toEqual([null, null, null, null]); expect(v.places[0].prize).toBe('$1,500');
  });
  it('a locked event shows what it will pay at the stage that opens it', () => {
    const v = prizeView(ev('figure8_gp'), 'en', at(0), { style: 0, wallet: 500 });
    expect(v.line).toBe('Opens at stage 3. It will pay:'); expect(v.places[0]).toEqual({ pos: 1, prize: '$4,500', hand: null }); expect(stageOf(1100)).toBe(3);
  });
});
