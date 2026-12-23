// What a finishing place pays: one rule for the race menu, the counter, the results card, the Garage's quick races and
// the server's payout (payout.ts applyPayout), so no page shows a prize that is not the one paid. Pure, and it loads no
// track data, so the menu can import it without the server's event checks.
import { EVENTS, prizeFor, type EventDef } from './data';

/** The id an outrun pays under (payout.ts outrunEvent): one flat prize, to the winner only. */
export const OUTRUN_ID = 'outrun';

/** What a place pays: the event's prize at the driver's stage, the style bonus a win adds, `cash` (their sum: what
 *  reaches the wallet), REP and Octane. A failed run pays nothing. */
export type Award = { prize: number; styleBonus: number; cash: number; rep: number; octane: number };
export function awardFor(ev: EventDef, pos: number, stage: number, style: number, failed = false): Award {
  if (ev.id === OUTRUN_ID) { // its prize has the stage in it already; a car's style adds nothing
    const won = !failed && pos === 1, cash = won ? ev.prize : 0, rep = won ? ev.rep : 0;
    return { prize: cash, styleBonus: 0, cash, rep, octane: Math.round(25 * rep / 100) };
  }
  const p = prizeFor(ev, pos, stage, style, failed);
  return { prize: p.cash, styleBonus: p.styleBonus, cash: p.cash + p.styleBonus, rep: p.rep, octane: p.octane };
}

/** The places of a grid, best first: what the menu lists. */
export const PLACES = [1, 2, 3, 4] as const;
/** What a race means for the wallet. `price`: the car's rental still to pay (0: rented already, or the driver's own);
 *  `left`: on hand once it is paid (never below 0); `short`: what is missing to pay it; and for each place, what it pays
 *  and what is on hand after it. */
export type Quote = { price: number; left: number; short: number; places: { pos: number; award: Award; wallet: number }[] };
export function raceQuote(ev: EventDef, o: { stage: number; style: number; wallet: number; price?: number }): Quote {
  const price = o.price ?? 0, short = Math.max(0, price - o.wallet), left = Math.max(0, o.wallet - price);
  return { price, left, short, places: PLACES.map(pos => { const award = awardFor(ev, pos, o.stage, o.style); return { pos, award, wallet: left + award.cash }; }) };
}

/** The smallest and the largest win open at a stage, for the counter: what a rental could bring in. */
export function winRange(stage: number, style = 0): { low: number; high: number } {
  const wins = EVENTS.filter(e => e.stage <= stage).map(e => awardFor(e, 1, stage, style).cash);
  return { low: Math.min(...wins), high: Math.max(...wins) };
}
