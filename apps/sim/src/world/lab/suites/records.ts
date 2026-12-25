/* Every researched car driven through its own published test, beside what was published: with the figures of its record alone, with what the fit finds
   for its tyres and its power, with what it found when the cars were last fitted, which is what the game drives (vehicles.json); and as the car of its
   body that everybody gets whose model nobody has looked up. The first and the last are the held-out test: nothing in them knows of the results.
   Nothing is fitted to the EPA's list of tested cars either: what holds a car back as it rolls, and how fast its engine turns in top gear.
   The 36 listed cars have their drag from the same lists, from what holds cars like them back at 70 mph; every other speed is held out. */
import { NEAR_PAD, fitRecord, nearSixty, nearStop, skidpad, stopFt } from '../../fit';
import type { Params } from '../../physics';
import { MPH, predict } from '../../predict';
import { RECORDS, recordSpec, type RecordFit } from '../../vehicleRecords';
import { resolveVehicle } from '../../vehicle';
import table from '../../vehicles.json';
import { stock } from '../cars';
import { heldBack } from '../coastDowns';
import { Report, type Suite } from '../suite';

const LBF = 4.4482216152605;
/** What air and tyres hold a car back with at this speed (lbf), and the turns of its engine for each mph in top gear. */
const held = (P: Params, mph: number): number => (P.cdA * (mph * MPH) ** 2 + P.roll) / LBF, topRevs = (P: Params): number => P.gears[P.gears.length - 1] * P.fin / P.r * MPH * 30 / Math.PI;

export const suite: Suite = {
  id: 'records',
  about: 'Do the researched cars do in the game what their own published tests measured, and is a listed car held back as the real ones are?',
  run() {
    const R = new Report(), missed: string[] = [], old: string[] = [], had = table.records as unknown as Record<string, { fit: RecordFit }>; let far = 0, off = 0, rolls = 0, turns = 0;
    for (const rec of RECORDS) {
      const f = rec.figures, { fit, misses } = fitRecord(rec), [from, feet] = f.stop?.[0] ?? [60, null];
      const run = (P: ReturnType<typeof stock>) => { const p = predict(P); return { sixty: p.t60, stop: stopFt(P, from), pad: skidpad(P), quarter: p.slip && p.slip.rollout + p.slip.quarter, foot: p.slip && p.slip.quarter, trap: p.slip && p.slip.trapMph, hp: p.hp }; }, test = (found?: RecordFit) => run(stock(recordSpec(rec, found, f.testLb?.[0]))), bare = test(), fitted = test(fit), driven = test(had[rec.id]?.fit);
      const known = resolveVehicle({ make: rec.make, model: rec.model, year: rec.years[0] }), any = run(stock(resolveVehicle({ make: '', model: 'one that nobody has looked up', bodyStyle: known.style }).spec));
      /** `by`: what was moved to meet it */
      const row = (figure: string, k: keyof typeof bare, listed: number | null, by = 'nothing'): number => {
        const miss = (one: typeof bare): number => (listed && one[k] ? one[k]! / listed - 1 : NaN), show = (one: typeof bare) => one[k] && +one[k]!.toFixed(3), pct = (one: typeof bare) => listed && +(miss(one) * 100).toFixed(1); if (['pad', 'foot', 'trap'].includes(k) && listed) off = Math.max(off, Math.abs(miss(bare)));
        R.row({ car: rec.id, figure, listed, unfitted: show(bare), 'unfitted off %': pct(bare), fitted: show(fitted), 'in the game': show(driven), 'off %': pct(fitted), 'fitted by': listed ? by : '', 'as any car of its body': show(any), 'that off %': pct(any) }); return Math.abs(miss(fitted));
      };
      row('0-60 mph s', 'sixty', f.sixty[0], `launch ${fit.launch}, power ${fit.power}`); row(`stop from ${from} mph ft`, 'stop', feet, `stop ${fit.stop}`); row('skidpad g', 'pad', f.skidpadG?.[0] ?? null, `grip ${fit.gripMul}`);
      // a magazine's clock starts at the first move or a foot later, and seldom says which: the quarter mile has to hold either way
      far = Math.max(far, row('quarter mile s', 'quarter', f.quarter[0]), row('quarter mile after the first foot s', 'foot', f.quarter[0])); row('quarter mile at mph', 'trap', f.trapMph[0]); row('power hp', 'hp', rec.power === 'combustion' ? rec.figures.hp[0] : null, `power ${fit.power}`);
      const [a, b, c] = f.coast[0], own = stock(recordSpec(rec)), style = stock(resolveVehicle({ make: '', model: 'one that nobody has looked up', bodyStyle: known.style }).spec);
      const plain = (figure: string, listed: number, of: (P: Params) => number): number => { const by = of(own) / listed - 1; R.row({ car: rec.id, figure, listed: +listed.toFixed(1), unfitted: +of(own).toFixed(1), 'unfitted off %': +(by * 100).toFixed(1), fitted: +of(own).toFixed(1), 'in the game': +of(own).toFixed(1), 'off %': +(by * 100).toFixed(1), 'fitted by': 'nothing', 'as any car of its body': +of(style).toFixed(1), 'that off %': +((of(style) / listed - 1) * 100).toFixed(1) }); return Math.abs(by); };
      for (const mph of [30, 50, 70]) { const by = plain(`held back at ${mph} mph lbf`, a + b * mph + c * mph * mph, P => held(P, mph)); if (mph === 70) rolls = Math.max(rolls, by); }
      turns = Math.max(turns, plain('turns per mph in top gear', f.topRevs[0], topRevs));
      for (const m of misses) missed.push(`${rec.id} ${m}`);
      if (Math.abs((driven.sixty ?? 99) - f.sixty[0]) > nearSixty(f.sixty[0])) old.push(`${rec.id} 0-60`); if (feet && Math.abs(driven.stop - feet) > nearStop(feet)) old.push(`${rec.id} stop`); if (f.skidpadG && Math.abs(driven.pad - f.skidpadG[0]) > NEAR_PAD) old.push(`${rec.id} skidpad`);
    }
    const by: Record<number, number[]> = { 30: [], 50: [], 70: [], 100: [] }, less: string[] = []; let at70 = 0, short = 0;
    for (const key of Object.keys(table.rows)) {
      const [name, bodyStyle] = key.split('|'), i = name.indexOf(' '), known = resolveVehicle({ make: name.slice(0, i), model: name.slice(i + 1), bodyStyle }), own = stock(known.spec), style = stock(resolveVehicle({ make: '', model: 'one that nobody has looked up', bodyStyle }).spec);
      for (const mph of [30, 50, 70, 100]) { const listed = heldBack(name, mph), off = held(own, mph) / listed - 1; by[mph].push(Math.abs(off)); R.row({ car: name, figure: `held back at ${mph} mph lbf`, listed: +listed.toFixed(1), 'in the game': +held(own, mph).toFixed(1), 'off %': +(off * 100).toFixed(1), 'fitted by': mph === 70 ? `drag ${known.spec.cd}` : 'nothing', 'as any car of its body': +held(style, mph).toFixed(1), 'that off %': +((held(style, mph) / listed - 1) * 100).toFixed(1) }); if (mph === 70) { if (off < -.01) { less.push(`${name} ${(off * 100).toFixed(1)}%`); short = Math.max(short, -off); } else at70 = Math.max(at70, Math.abs(off)); } }
    }
    const mean = (mph: number): number => by[mph].reduce((a, b) => a + b, 0) / by[mph].length;
    R.check('the furthest what holds a listed car back at 70 mph is from the EPA\'s lists, which its drag was fitted to (%)', at70 <= .01, at70 * 100, '1 or less'); R.check('listed cars that are held back less than that, because their power would not reach their listed top speed', less.length <= 1 && short <= .06, less.join(', ') || 'none', 'one at the most, by 6% at the most');
    R.check('held out: how far a listed car is from the lists on average at 50 mph and at 100, the worse of the two (%)', Math.max(mean(50), mean(100)) <= .07, Math.max(mean(50), mean(100)) * 100, '7 or less');
    R.check('the furthest a quarter mile is from its test, which nothing was fitted to (%)', far <= .04, far * 100, '4 or less'); R.check('0-60s, stops and skidpads that miss the test they were fitted to', !missed.length, missed.join(', ') || 'none', 'none');
    R.check('the same of the cars as the game has them (when not: pnpm vehicles fits them again)', !old.length, old.join(', ') || 'none', 'none');
    R.check('held out: the furthest a skidpad, a quarter mile after the first foot or the speed at its end is from the test with the record alone, nothing fitted (%)', off <= .06, off * 100, '6 or less');
    R.check('held out: the furthest what holds a car back at 70 mph is from the EPA\'s coast-down (%)', rolls <= .1, rolls * 100, '10 or less'); R.check('held out: the furthest the turns of its engine in top gear are from the EPA\'s list (%)', turns <= .04, turns * 100, '4 or less');
    return R;
  },
};
