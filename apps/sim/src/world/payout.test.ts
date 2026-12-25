import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { applyPayout, validateEnter, validateFinish, validateOutrun, OUTRUN_MIN_MS, PAID_COOLDOWN_MS, COUNTDOWN_S, DRAG_PULL, VMAX, raceFloor, eventDistance, outrunEvent, clampTune, partPrice, ensureStrip, refundUnfit, runOf, scoreCap, ENTRY_TTL_MS } from './payout';
import { applyRecord, saveRecord } from './accounts';
import { bestsFor } from './bests';
import { rulesStamp } from './rules';
import { TOO_EARLY } from './settle';
import { EVENTS, freshStrip, carState, withV } from './data';
import { routeFor, TRACKS } from './strip/district';
import { readTrackSync, setTrackDir } from './strip/districtNode';
import { raceCapS, readFinish } from './raceResult';
import type { Car, Player } from '../types';

beforeAll(() => { setTrackDir(path.resolve(process.cwd(), 'public/strip/tracks')); for (const t of TRACKS) readTrackSync(t.id); });

const finish = (eventId: string, pos: number, time: number | null, failed = false) => ({ eventId, pos, time, score: 0, failed });
const player = (over: Partial<Player> = {}): Player => ({
  id: 'p1', name: 'Tester', money: 0, inventory: [], lotPosition: { x: 0, z: 0 }, partsInventory: {}, lotScale: 'Small', marketingTier: 'Craigslist',
  floorPlanDebt: 0, floorPlanRate: 0.005, contracts: [], customers: [], employees: { mechanic: false, salesperson: false, financeManager: false }, reputation: 50,
  balanceSheet: { totalIncome: 0, totalExpenses: 0, lastTickIncome: 0, lastTickExpense: 0 },
  strip: freshStrip(), octane: 0, stamps: [], ...over,
});

describe('validateFinish', () => {
  it('refuses a finish without a live entry or with the wrong event', () => { expect(validateFinish(undefined, finish('lagoons_sprint', 1, 60), 0).ok).toBe(false); expect(validateFinish({ eventId: 'harbour_gp', startedAt: 0 }, finish('lagoons_sprint', 1, 60), 1000).ok).toBe(false); });
  it('refuses an impossible time and a stale entry', () => { expect(validateFinish({ eventId: 'lagoons_sprint', startedAt: 0 }, finish('lagoons_sprint', 1, 2), 5000).ok).toBe(false); expect(validateFinish({ eventId: 'lagoons_sprint', startedAt: 0 }, finish('lagoons_sprint', 1, 80), 46 * 60 * 1000).ok).toBe(false); });
  it('a run that was set aside had only the time until the next one began', () => {
    const e = (until: number) => ({ eventId: 'royal_drag', startedAt: 0, key: 'run-one-of-two', until }), F = (COUNTDOWN_S + raceFloor(EVENTS.find(x => x.id === 'royal_drag')!)) * 1000;
    expect(validateFinish(e(F + 10), finish('royal_drag', 1, 9), F + 60_000)).toEqual({ ok: true, pos: 1 });
    expect(validateFinish(e(F - 10), finish('royal_drag', 1, 9), F + 60_000)).toEqual({ ok: false, reason: 'no live entry' }); // for good: no waiting gives it more
    expect(validateFinish(e(0), finish('royal_drag', 1, null, true), F)).toEqual({ ok: true, pos: 1 }); // (one without a finish pays nothing)
  });
  it('accepts a plausible finish', () => { expect(validateFinish({ eventId: 'lagoons_sprint', startedAt: 0 }, finish('lagoons_sprint', 2, 120), 130000)).toEqual({ ok: true, pos: 2 }); });
  it('refuses a position outside 1-4 and a missing time on a finished run', () => {
    expect(validateFinish({ eventId: 'lagoons_sprint', startedAt: 0 }, finish('lagoons_sprint', 0, 70), 80000).ok).toBe(false);
    expect(validateFinish({ eventId: 'lagoons_sprint', startedAt: 0 }, finish('lagoons_sprint', 5, 70), 80000).ok).toBe(false);
    expect(validateFinish({ eventId: 'lagoons_sprint', startedAt: 0 }, finish('lagoons_sprint', 1, null), 80000).ok).toBe(false);
  });
  it('accepts a failed run with no time (it pays nothing)', () => { expect(validateFinish({ eventId: 'harbour_drift', startedAt: 0 }, finish('harbour_drift', 1, null, true), 30000)).toEqual({ ok: true, pos: 1 }); });
  it('a run without a finish is never held back by the cooldown: it pays nothing', () => {
    expect(validateFinish({ eventId: 'royal_drag', startedAt: 0 }, finish('royal_drag', 4, null, true), 5000, 4000)).toEqual({ ok: true, pos: 4 });
  });
  it('counts every lap of a circuit in the time floor', () => { expect(validateFinish({ eventId: 'harbour_gp', startedAt: 0 }, finish('harbour_gp', 1, 12), 600000).ok).toBe(false); });
});

describe('a run that runs out of time', () => {
  it('pays nothing, wins nothing and saves no time, whichever page reports it, in every event', () => {
    for (const ev of EVENTS) { const cap = raceCapS(eventDistance(ev));
      for (const msg of [finish(ev.id, 1, cap + .02), { ...finish(ev.id, 1, cap + .02), outcome: 'timedOut' }, { ...finish(ev.id, 4, null, true), outcome: 'timedOut' }]) {
        const p = player({ money: 100 }), claim = readFinish(msg, cap), v = validateFinish({ eventId: ev.id, startedAt: 0 }, claim, (cap + 5) * 1000);
        expect(v, ev.id).toEqual({ ok: true, pos: 4 }); expect(applyPayout(p, ev, 4, claim.failed, { time: claim.time })).toEqual({ cash: 0, octane: 0, rep: 0, stamps: [] });
        expect(p.money).toBe(100); expect(p.strip!.best).toEqual({}); expect(p.strip!.wins).toEqual({}); expect(p.strip!.rep).toBe(0); }
    }
  });
  it('a time an older page saved for one stays in the save, and the first real finish of an old page takes its place', () => {
    const p = player({ strip: { ...freshStrip(), best: { lagoons_sprint: 600.017 } } }), e = EVENTS.find(x => x.id === 'lagoons_sprint')!; expect(ensureStrip(p).strip!.best).toEqual({ lagoons_sprint: 600.017 });
    applyPayout(p, e, 4, false, { time: 151.2 }); expect(p.strip!.best).toEqual({ lagoons_sprint: 151.2 });
  });
});

describe('validateEnter', () => {
  const lagoons = EVENTS.find(e => e.id === 'lagoons_sprint')!, airfield = EVENTS.find(e => e.id === 'airfield_sprint')!;
  it('refuses an entry from outside the Strip (the town, or no position yet)', () => {
    expect(validateEnter('town', lagoons, 1)).toEqual({ ok: false, reason: 'not in the Strip' });
    expect(validateEnter(undefined, lagoons, 1).ok).toBe(false);
  });
  it('accepts one from inside the Strip, and refuses an event above the stage', () => {
    expect(validateEnter('strip', lagoons, 1)).toEqual({ ok: true });
    expect(validateEnter('strip', airfield, 1).ok).toBe(false);
    expect(validateEnter('strip', airfield, 2).ok).toBe(true);
  });
});

describe('the time floor', () => {
  const royalDrag = EVENTS.find(e => e.id === 'royal_drag')!, harbourGp = EVENTS.find(e => e.id === 'harbour_gp')!, halfMile = EVENTS.find(e => e.id === 'mountain_drag')!;
  it('is the distance at 65 m/s, and a drag\'s from a standstill at 18 m/s² all the way', () => {
    expect(VMAX).toEqual({ sprint: 65, circuit: 65, streetx: 65, drift: 65 }); expect(DRAG_PULL).toBe(18);
    expect(raceFloor(royalDrag)).toBeCloseTo(6.68, 2); expect(raceFloor(halfMile)).toBeCloseTo(9.46, 2);
    expect(eventDistance(EVENTS.find(e => e.id === 'royal_gp')!)).toBe(routeFor('royal_gp').len * 2);
    expect(raceFloor(harbourGp)).toBeCloseTo(eventDistance(harbourGp) / 65, 5);
    expect(Math.abs(raceFloor(EVENTS.find(e => e.id === 'ardennes_gp')!) - 2 * 6969 / 65)).toBeLessThan(1);
    expect(ENTRY_TTL_MS).toBe(45 * 60 * 1000);
  });
  it('refuses a drag that no car could drive, and a finish sooner than the countdown plus the floor', () => {
    expect(validateFinish({ eventId: 'royal_drag', startedAt: 0 }, finish('royal_drag', 1, 6.6), 60000)).toEqual({ ok: false, reason: 'impossible time' });
    expect(validateFinish({ eventId: 'royal_drag', startedAt: 0 }, finish('royal_drag', 1, 8.5), 9600)).toEqual({ ok: false, reason: TOO_EARLY }); // 9.6 s < 3.0 + 6.68
    expect(validateFinish({ eventId: 'royal_drag', startedAt: 0 }, finish('royal_drag', 1, 8.5), (COUNTDOWN_S + 8.5) * 1000)).toEqual({ ok: true, pos: 1 });
  });
  it('pays the quickest honest runs that a search has found, and those that no drive can reach: 7.16 and 6.77 s over the quarter mile, 11.2 and 10.6 s over the half', () => {
    for (const [ev, t] of [['royal_drag', 7.16], ['royal_drag', 6.77], ['mountain_drag', 11.2], ['mountain_drag', 10.59]] as const) expect(validateFinish({ eventId: ev, startedAt: 0 }, finish(ev, 1, t), (COUNTDOWN_S + t) * 1000), ev).toEqual({ ok: true, pos: 1 });
    expect(validateFinish({ eventId: 'mountain_drag', startedAt: 0 }, finish('mountain_drag', 1, 9.4), 60000).ok).toBe(false);
  });
  it('holds a circuit to 65 m/s over every lap', () => {
    expect(validateFinish({ eventId: 'harbour_gp', startedAt: 0 }, finish('harbour_gp', 1, 90), 600000).ok).toBe(false);
    expect(validateFinish({ eventId: 'harbour_gp', startedAt: 0 }, finish('harbour_gp', 1, 110), 200000).ok).toBe(true);
  });
});

describe('the paid-event cooldown', () => {
  // the server's bookkeeping: lastPaidAt is set when a finish pays anything; a refused finish consumes the entry
  const server = () => { let entry: { eventId: string; startedAt: number } | undefined; let lastPaid: number | undefined; const p = player();
    return { p, enter: (now: number) => { entry = { eventId: 'royal_drag', startedAt: now }; },
      finish: (now: number, time = 10) => { const v = validateFinish(entry, finish('royal_drag', 1, time), now, lastPaid); entry = undefined; if (!v.ok) return null; const r = applyPayout(p, EVENTS[3], v.pos, false); if (r.cash || r.octane || r.rep) lastPaid = now; return r; },
      hasEntry: () => !!entry }; };
  it('refuses a paid finish within 10 s of the last one, consuming the entry', () => {
    expect(validateFinish({ eventId: 'royal_drag', startedAt: 0 }, finish('royal_drag', 1, 10), 20000, 20000 - PAID_COOLDOWN_MS + 1).ok).toBe(false);
    const s = server(); s.enter(0); expect(s.finish(14000)!.cash).toBe(1800);
    s.enter(0); expect(s.finish(20000)).toBeNull(); expect(s.hasEntry()).toBe(false); expect(s.p.money).toBe(1800);
  });
  it('pays again once 10 s have passed', () => {
    const s = server(); s.enter(0); s.finish(14000); s.enter(10000); expect(s.finish(24000)!.cash).toBe(1800); expect(s.p.money).toBe(3600);
  });
  it('a finish that paid nothing starts no cooldown', () => {
    expect(validateFinish({ eventId: 'royal_drag', startedAt: 0 }, finish('royal_drag', 1, 10), 14000, undefined).ok).toBe(true);
  });
});

describe('applyPayout', () => {
  it('pays a first win with cash, octane, rep and the first-win stamp', () => { const p = player(); const r = applyPayout(p, EVENTS[0], 1, false); expect(r.cash).toBe(1500); expect(p.money).toBe(1500); expect(p.octane).toBe(38); expect(p.strip!.rep).toBe(150); expect(p.stamps).toContain('strip:first-win'); expect(applyPayout(p, EVENTS[0], 1, false).stamps).not.toContain('strip:first-win'); });
  it('a failed run pays nothing', () => { const p = player(); applyPayout(p, EVENTS[3], 1, true); expect(p.money).toBe(0); expect(p.octane).toBe(0); });
  it('stamps a drag and a drift win, deduplicated', () => {
    const p = player(); const drag = EVENTS.find(e => e.type === 'drag')!, drift = EVENTS.find(e => e.type === 'drift')!;
    expect(applyPayout(p, drag, 1, false).stamps).toEqual(['strip:first-win', 'strip:drag']);
    expect(applyPayout(p, drift, 1, false).stamps).toEqual(['strip:drift']);
    applyPayout(p, drag, 1, false);
    expect(p.stamps.filter(s => s === 'strip:drag')).toHaveLength(1);
  });
  it('counts wins and keeps the best (lowest) time', () => {
    const p = player();
    applyPayout(p, EVENTS[0], 1, false, { time: 80 }); applyPayout(p, EVENTS[0], 2, false, { time: 70 }); applyPayout(p, EVENTS[0], 1, false, { time: 90 });
    expect(p.strip!.wins[EVENTS[0].id]).toBe(2); expect(p.strip!.best[EVENTS[0].id]).toBe(70);
  });
  it('adds the style bonus from the stored car on a win', () => {
    const p = player(); const c = carState(p.strip!, 'car1'); c.cfg = withV(withV(c.cfg, 'spoiler', 4), 'finish', 'candy');
    const r = applyPayout(p, EVENTS[0], 1, false, { carId: 'car1' });
    expect(r.cash).toBeGreaterThan(1500); expect(p.money).toBe(r.cash);
  });
  it('pays by the style the car had when it was entered, when the entry holds one: not one fitted during the run', () => {
    const p = player(), c = carState(p.strip!, 'car1'); c.cfg = withV(withV(c.cfg, 'spoiler', 4), 'finish', 'candy');
    expect(applyPayout(p, EVENTS[0], 1, false, { carId: 'car1', style: 0 }).cash).toBe(1500);
    expect(applyPayout(player(), EVENTS[0], 1, false, { carId: 'gone', style: 100 }).cash).toBeGreaterThan(1500); // the car has gone with the connection: the run has not
  });
  it('a stage-2 player is paid the stage multiplier', () => { const p = player({ strip: { ...freshStrip(), rep: 400 } }); expect(applyPayout(p, EVENTS[0], 1, false).cash).toBe(1875); });
  it('an outrun win pays 800 + 250 per stage above 1, rep 60, and the outrun stamp', () => {
    const p = player({ strip: { ...freshStrip(), rep: 1100 } }); const r = applyPayout(p, outrunEvent(3), 1, false);
    expect(r).toEqual({ cash: 1300, octane: 15, rep: 60, stamps: ['strip:first-win', 'strip:outrun'] });
    expect(p.money).toBe(1300);
  });
  it('a lost outrun pays nothing', () => { const p = player(); expect(applyPayout(p, outrunEvent(1), 2, true)).toEqual({ cash: 0, octane: 0, rep: 0, stamps: [] }); expect(p.money).toBe(0); });
});

describe('validateOutrun', () => {
  it('refuses outside the Strip and during a live event', () => { expect(validateOutrun(undefined, 1e6, false).ok).toBe(false); expect(validateOutrun(0, 1e6, true).ok).toBe(false); });
  it('a second outrun inside the window is refused and pays nothing; one after the window pays once', () => {
    const p = player(); let last = 0; const pay = (now: number) => { const v = validateOutrun(last, now, false); if (!v.ok) return null; last = now; return applyPayout(p, outrunEvent(1), 1, false); };
    expect(pay(OUTRUN_MIN_MS - 1)).toBeNull(); // the first one also needs time after entering
    expect(pay(OUTRUN_MIN_MS)!.cash).toBe(800);
    expect(pay(OUTRUN_MIN_MS + 5000)).toBeNull(); expect(p.money).toBe(800);
    expect(pay(2 * OUTRUN_MIN_MS)!.cash).toBe(800); expect(p.money).toBe(1600);
  });
});

describe('quit_event', () => {
  // the server's entry bookkeeping: enter sets it, quit_event deletes it on a matching id, finish needs it
  const server = () => { let entry: { eventId: string; startedAt: number } | undefined; let last: number | undefined = 0; const p = player();
    return { p, enter: (id: string, now: number) => { entry = { eventId: id, startedAt: now }; }, quit: (id: string) => { if (entry && entry.eventId === id) entry = undefined; },
      finish: (now: number) => { const v = validateFinish(entry, finish('royal_drag', 1, 12), now); entry = undefined; return v.ok ? applyPayout(p, EVENTS[3], v.pos, false) : null; },
      outrun: (now: number) => { const v = validateOutrun(last, now, !!entry); if (!v.ok) return null; last = now; return applyPayout(p, outrunEvent(1), 1, false); } }; };
  it('enter, quit, then an outrun after the window pays', () => { const s = server(); s.enter('royal_drag', 1000); expect(s.outrun(OUTRUN_MIN_MS)).toBeNull(); s.quit('royal_drag'); expect(s.outrun(OUTRUN_MIN_MS + 1000)!.cash).toBe(800); });
  it('enter, quit, then a finish is refused', () => { const s = server(); s.enter('royal_drag', 0); s.quit('royal_drag'); expect(s.finish(60000)).toBeNull(); expect(s.p.money).toBe(0); });
  it('a quit for another event leaves the entry', () => { const s = server(); s.enter('royal_drag', 0); s.quit('lagoons_sprint'); expect(s.finish(60000)!.cash).toBe(1800); });
});

describe('parts and tunes', () => {
  it('prices a part from the catalog and refuses one above the stage', () => {
    expect(partPrice('spoiler', 1, 1)).toEqual({ ok: true, price: 900 });
    expect(partPrice('perf.engine', 2, 1).ok).toBe(false);
    expect(partPrice('perf.engine', 2, 2)).toEqual({ ok: true, price: 4800 });
    expect(partPrice('spoiler', 9, 1).ok).toBe(false);
    expect(partPrice('nope', 1, 1).ok).toBe(false);
  });
  it('treats a key that is only on Object.prototype as an unknown part', () => {
    for (const k of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) expect(partPrice(k, 1, 1)).toEqual({ ok: false, reason: 'Unknown part.' });
  });
  it('clamps tune sliders to -1..1 in 0.1 steps and fills missing ones', () => {
    const t = clampTune({ turbo: 3, nitrous: -0.26, aero: 'x', bias: 0.44 });
    expect(t).toEqual({ turbo: 1, nitrous: -0.3, aero: 0, bias: 0.4, ride: 0, stiff: 0, steer: 0, gears: 0 });
  });
  it('defaults a saved player that predates the Strip', () => {
    const p = player(); delete (p as Partial<Player>).strip; (p as { octane?: number }).octane = undefined as never; (p as { stamps?: string[] }).stamps = undefined as never;
    ensureStrip(p); expect(p.strip).toEqual(freshStrip()); expect(p.octane).toBe(0); expect(p.stamps).toEqual([]);
  });
});

describe('ensureStrip on a saved record', () => {
  it('drops wins and bests of events that are no longer in the library', () => {
    const p = player({ strip: { ...freshStrip(), wins: { sp1: 2, royal_gp: 1 }, best: { ci1: 90, royal_gp: 80 } } });
    ensureStrip(p);
    expect(p.strip!.wins).toEqual({ royal_gp: 1 }); expect(p.strip!.best).toEqual({ royal_gp: 80 });
  });
});

describe('a run and its rules', () => {
  const drift = EVENTS.find(e => e.id === 'harbour_drift')!, gp = EVENTS.find(e => e.id === 'harbour_gp')!, stamp = (e: typeof gp) => rulesStamp(e, routeFor(e.id));
  it('refuses a drift score no run can have, and only on a drift that was finished', () => {
    const claim = (score: number, failed = false) => validateFinish({ eventId: drift.id, startedAt: 0 }, { ...finish(drift.id, 1, 60, failed), score }, 100_000);
    expect(claim(scoreCap(drift))).toEqual({ ok: true, pos: 1 }); for (const s of [scoreCap(drift) + 1, 1e12, -1, NaN]) expect(claim(s)).toEqual({ ok: false, reason: 'impossible score' }); expect(claim(1e12, true).ok).toBe(true);
    expect(validateFinish({ eventId: gp.id, startedAt: 0 }, { ...finish(gp.id, 1, 200), score: 1e12 }, 300_000).ok).toBe(true);
  });
  it('keeps the best points of a drift through a save and a load, not its time', () => {
    const p = player(), go = (score: number, time: number) => applyPayout(p, drift, 1, false, { time: null, run: runOf(drift, { time, score, rules: stamp(drift), sec: [score, 0, 0] }, 'Toyota Camry') });
    go(12000, 71.2); go(3000, 52.4); go(15000, 80.1); go(9000, 60);
    const again = player(); applyRecord(again, JSON.parse(JSON.stringify(saveRecord(p)))); ensureStrip(again);
    expect(bestsFor(again.strip!, drift, stamp(drift))).toEqual({ now: { r: stamp(drift), p: 15000, sec: [15000, 0, 0], car: 'Toyota Camry' }, earlier: [] }); expect(again.strip!.best).toEqual({});
  });
  it('never writes over a best of earlier rules', () => {
    const p = player({ strip: { ...freshStrip(), best: { [gp.id]: 150, [drift.id]: 52.4 } } }), msg = { time: 170, score: 0, rules: stamp(gp), sec: [50, 60, 60] };
    applyPayout(p, gp, 1, false, { run: runOf(gp, msg) }); applyPayout(p, gp, 1, false, { run: runOf(gp, { ...msg, time: 160, sec: [50, 50, 60] }) });
    expect(p.strip!.best).toEqual({ [gp.id]: 150, [drift.id]: 52.4 }); expect(p.strip!.bests![gp.id]).toEqual([{ r: stamp(gp), t: 160, sec: [50, 50, 60] }]);
  });
  it('keeps nothing under a stamp that is not this server\'s: the run is paid, its result compares with nothing', () => {
    expect(runOf(gp, { time: 170, score: 0, rules: 'classic-0-abc.x.x3' })).toBeNull(); expect(runOf(gp, { time: 170, score: 0 })).toBeNull(); const p = player(); expect(applyPayout(p, gp, 1, false, { time: null, run: null }).cash).toBeGreaterThan(0); expect(p.strip!.best).toEqual({}); expect(p.strip!.bests).toBeUndefined();
  });
  it('an old page\'s drift time is no best any more', () => { const p = player(); applyPayout(p, drift, 1, false, { time: 52.4 }); expect(p.strip!.best).toEqual({}); });
  it('a save with junk under bests loads without it', () => { const p = player({ strip: { ...freshStrip(), bests: { [gp.id]: [{ r: 'a', t: 3 }, null], ci1: [{ r: 'a', t: 1 }], x: 4 } as never } }); ensureStrip(p); expect(p.strip!.bests).toEqual({ [gp.id]: [{ r: 'a', t: 3 }] }); });
});

describe('parts an electric car cannot use', () => {
  const ev = { id: 'ev', make: 'Tezla', model: 'Modell 3', year: 2024, bodyStyle: 'sedan' } as Car, price = (key: string, v: number): number => { const q = partPrice(key, v, 5); return q.ok ? q.price : NaN; };
  /** a player whose car owns two turbos, a gearbox, tyres and a wing, and wears the best of each */
  const owner = (car: Car): Player => { const p = player({ money: 100, inventory: [car] }), c = carState(p.strip!, car.id); for (const [k, v] of [['perf.turbo', 1], ['perf.turbo', 2], ['perf.trans', 1], ['perf.tires', 1], ['spoiler', 3]] as const) { c.cfg = withV(c.cfg, k, v); c.owned.push(`${k}=${v}`); } return p; };
  it('are taken off and paid back at the catalogue price, once; the rest stays on', () => {
    const p = owner(ev), back = price('perf.turbo', 1) + price('perf.turbo', 2) + price('perf.trans', 1); expect(refundUnfit(p, ev)).toBe(back); expect(p.money).toBe(100 + back); expect(p.balanceSheet, 'and it is in the books').toMatchObject({ totalIncome: back, lastTickIncome: back });
    const c = p.strip!.cars.ev; expect(c.owned).toEqual(['perf.tires=1', 'spoiler=3']); expect(c.cfg.perf).toMatchObject({ turbo: 0, trans: 0, nos: 0, tires: 1 }); expect(c.cfg.spoiler).toBe(3); const settled = JSON.stringify(p); expect(refundUnfit(p, ev)).toBe(0); expect(JSON.stringify(p)).toBe(settled);
  });
  it('a part that is on the car but missing from its list of owned ones counts as bought', () => { const p = owner(ev); p.strip!.cars.ev.owned = []; expect(refundUnfit(p, ev)).toBe(price('perf.turbo', 2) + price('perf.trans', 1)); expect(p.strip!.cars.ev.owned).toEqual([]); });
  it('leaves a car with an engine, and a car that was never in the Garage, as they are', () => { const civic = { ...ev, make: 'Honda', model: 'Civic' } as Car, p = owner(civic), before = JSON.stringify(p); expect(refundUnfit(p, civic)).toBe(0); expect(JSON.stringify(p)).toBe(before); const none = player({ inventory: [ev] }); expect(refundUnfit(none, ev)).toBe(0); expect(none.strip!.cars).toEqual({}); });
});
