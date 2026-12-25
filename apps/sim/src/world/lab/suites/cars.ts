/* The 41 baselines driven flat out on the road and worked out by the garage's own predictor (predict.ts), beside what each is listed with; then a stop, with
   every tier of the brakes; and the drag strip's card of a car with one gear beside the garage's slip (a drag is shifted by hand, and a driver who hits every
   shift beats the automatic the garage reckons with, so only a car with nothing to shift can be held to the hundredth). */
import { STOCK_CFG, TUNE_DEF, driveSpecFor } from '../../data';
import { Driver, STEP } from '../../driver';
import { POWER_BAND, nearSixty, stopFt } from '../../fit';
import { NO_INPUT } from '../../physics';
import { MPH, predict } from '../../predict';
import { routeFor } from '../../strip/district';
import { readSlip } from '../../strip/dragSlip';
import { baselines, stock } from '../cars';
import { LabWorld } from '../race';
import { Report, type Suite } from '../suite';

const TIERS = [0, 1, 2, 3] as const, ONE_GEAR = [['Tezla', 'Modell 3', 'sedan'], ['Tezla', 'Modell Y', 'suv'], ['BNW', 'j3', 'hatchback']].map(([make, model, bodyStyle]) => ({ make, model, bodyStyle, year: 2024 }));

export const suite: Suite = {
  id: 'cars',
  about: 'Does every car do on the road what its listing and its garage say?',
  run(full) {
    const R = new Report(); let apart = 0, near = 0, all = 0, slow = 0, power = 0, stops = 0, card = 0; const worse: string[] = [];
    for (const c of baselines()) {
      const P = stock(c.spec), p = predict(P), D = new Driver(c.spec, { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 }); let t = 0, was = 0, t60 = NaN, ft = 0, from = 0;
      const collide = (V: { u: number }): number => { t += STEP; if (Number.isNaN(t60) && V.u >= 60 * MPH) t60 = t - STEP * (V.u - 60 * MPH) / (V.u - was); if (from) ft += Math.max(0, V.u) * STEP / .3048; was = V.u; return 0; }, opts = { drift: false, fuel: () => 100, burn: () => {}, collide };
      while (Number.isNaN(t60) && t < 30) D.stepFrame(1 / 60, { ...NO_INPUT, fwd: 1 }, opts); from = D.V.u; while (D.V.u > .05 && t < 60) D.stepFrame(1 / 60, { ...NO_INPUT, back: 1 }, opts); ft *= (60 * MPH / from) ** 2;
      apart = Math.max(apart, Math.abs(t60 - p.t60!)); stops = Math.max(stops, Math.abs(ft - p.stop60Ft)); const off = t60 - c.listed.zeroToSixty, top = p.topMs / MPH - c.listed.topSpeedMph, hp = p.hp / c.listed.hp;
      for (const tires of [0, 3] as const) { const ft = TIERS.map(brakes => stopFt(stock(c.spec, { ...STOCK_CFG.perf, tires, brakes }), 60)); for (const b of [1, 2, 3]) if (ft[b] > ft[b - 1] - 1) worse.push(`${c.name} ${b}`); }
      if (!c.fleet) { all++; if (Math.abs(off) <= nearSixty(c.listed.zeroToSixty)) near++; slow = Math.max(slow, Math.abs(top)); power = Math.max(power, Math.abs(hp - 1)); }
      R.row({ car: c.name, rental: c.fleet, 'listed 0-60 s': c.listed.zeroToSixty, 'road 0-60 s': +t60.toFixed(3), 'garage 0-60 s': +p.t60!.toFixed(3), 'listed hp': c.listed.hp, 'road hp': +p.hp.toFixed(1), 'listed top mph': c.listed.topSpeedMph, 'road top mph': +(p.topMs / MPH).toFixed(1),
        'first 60 ft s': +(p.slip?.card.sixty ?? 0).toFixed(3), 'quarter mile s': +(p.slip?.card.quarter ?? 0).toFixed(3), 'trap mph': +(p.slip?.trapMph ?? 0).toFixed(1), 'road stop from 60 ft': +ft.toFixed(1), 'garage stop from 60 ft': +p.stop60Ft.toFixed(1), launch: P.launch });
    }
    for (const car of ONE_GEAR) {
      const w = new LabWorld({ seed: 3, event: 'royal_drag', car: driveSpecFor(car) }), g = predict(stock(driveSpecFor(car))); w.hands = () => ({ ...NO_INPUT, fwd: 1 }); w.finish(60);
      const s = readSlip(w.results[0].slip!, w.results[0].time, routeFor('royal_drag').len); for (const [strip, garage] of [[s.ft60, g.slip!.card.sixty], [s.eighth, g.slip!.card.eighth], [s.et, g.slip!.card.quarter]]) card = Math.max(card, strip == null ? Infinity : Math.abs(strip - garage!));
      R.row({ car: `${car.make} ${car.model}, on the strip`, rental: false, 'garage 0-60 s': +g.t60!.toFixed(3), 'first 60 ft s': +(s.ft60 ?? 0).toFixed(3), 'quarter mile s': +(s.et ?? 0).toFixed(3), 'trap mph': +((s.trap ?? 0) / MPH).toFixed(1), 'garage stop from 60 ft': +g.stop60Ft.toFixed(1) });
    }
    R.check('the most the garage and the road differ on 0-60 (s)', apart <= .05, apart, '0.05 or less'); R.check('the most the garage\'s slip and the strip\'s own card differ on a mark, in a car with one gear (s)', card <= .03, card, '0.03 or less'); R.check('the most the garage and the road differ on a stop from 60 mph (ft)', stops <= 1, stops, '1 or less');
    R.check('tiers of the brakes that shorten the stop by less than a foot, on stock tires or the best', !worse.length, worse.join(', ') || 'none', 'none'); R.check('real cars within 0.3 s or 7% of their listed 0-60', near === all, `${near} of ${all}`, 'all of them');
    R.check('the most a real car misses its listed top speed by (mph)', slow <= 1, slow, '1 or less'); R.check('the furthest a real car is from its listed power', power <= POWER_BAND[1] - .99, power, `${(POWER_BAND[1] - 1).toFixed(2)} or less`);
    void full; return R;
  },
};
