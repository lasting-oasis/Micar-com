/* Every researched car driven through its own published test three times, beside what was published: with the figures of its record alone, with
   what the fit finds for its tyres and its power, and with what it found when the cars were last fitted, which is what the game drives (vehicles.json). */
import { NEAR_PAD, fitRecord, nearSixty, nearStop, skidpad, stopFt } from '../../fit';
import { predict } from '../../predict';
import { RECORDS, recordSpec, type RecordFit } from '../../vehicleRecords';
import table from '../../vehicles.json';
import { stock } from '../cars';
import { Report, type Suite } from '../suite';

export const suite: Suite = {
  id: 'records',
  about: 'Do the researched cars do in the game what their own published tests measured?',
  run() {
    const R = new Report(), missed: string[] = [], old: string[] = [], had = table.records as unknown as Record<string, { fit: RecordFit }>; let far = 0;
    for (const rec of RECORDS) {
      const f = rec.figures, { fit, misses } = fitRecord(rec), [from, feet] = f.stop?.[0] ?? [60, null];
      const test = (found?: RecordFit) => { const P = stock(recordSpec(rec, found, f.testLb?.[0])), p = predict(P); return { sixty: p.t60, stop: stopFt(P, from), pad: skidpad(P), quarter: p.slip && p.slip.rollout + p.slip.quarter, foot: p.slip && p.slip.quarter, trap: p.slip && p.slip.trapMph, hp: p.hp }; }, bare = test(), fitted = test(fit), driven = test(had[rec.id]?.fit);
      /** `by`: what was moved to meet it */
      const row = (figure: string, k: keyof typeof bare, listed: number | null, by = 'nothing'): number => {
        const off = listed && fitted[k] ? fitted[k]! / listed - 1 : NaN; R.row({ car: rec.id, figure, listed, unfitted: bare[k] && +bare[k]!.toFixed(3), fitted: fitted[k] && +fitted[k]!.toFixed(3), 'in the game': driven[k] && +driven[k]!.toFixed(3), 'off %': listed && +(off * 100).toFixed(1), 'fitted by': listed ? by : '' }); return Math.abs(off);
      };
      row('0-60 mph s', 'sixty', f.sixty[0], `launch ${fit.launch}, power ${fit.power}`); row(`stop from ${from} mph ft`, 'stop', feet, `stop ${fit.stop}`); row('skidpad g', 'pad', f.skidpadG?.[0] ?? null, `grip ${fit.gripMul}`);
      // a magazine's clock starts at the first move or a foot later, and seldom says which: the quarter mile has to hold either way
      far = Math.max(far, row('quarter mile s', 'quarter', f.quarter[0]), row('quarter mile after the first foot s', 'foot', f.quarter[0])); row('quarter mile at mph', 'trap', f.trapMph[0]); row('power hp', 'hp', rec.power === 'combustion' ? rec.figures.hp[0] : null, `power ${fit.power}`);
      for (const m of misses) missed.push(`${rec.id} ${m}`);
      if (Math.abs((driven.sixty ?? 99) - f.sixty[0]) > nearSixty(f.sixty[0])) old.push(`${rec.id} 0-60`); if (feet && Math.abs(driven.stop - feet) > nearStop(feet)) old.push(`${rec.id} stop`); if (f.skidpadG && Math.abs(driven.pad - f.skidpadG[0]) > NEAR_PAD) old.push(`${rec.id} skidpad`);
    }
    R.check('the furthest a quarter mile is from its test, which nothing was fitted to (%)', far <= .04, far * 100, '4 or less'); R.check('0-60s, stops and skidpads that miss the test they were fitted to', !missed.length, missed.join(', ') || 'none', 'none');
    R.check('the same of the cars as the game has them (when not: pnpm vehicles fits them again)', !old.length, old.join(', ') || 'none', 'none');
    return R;
  },
};
