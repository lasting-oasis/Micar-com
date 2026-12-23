import { STOCK_CFG, TUNE_DEF } from '../../data';
import { Driver, STEP } from '../../driver';
import { POWER_BAND, nearSixty } from '../../fit';
import { NO_INPUT } from '../../physics';
import { MPH, predict } from '../../predict';
import { baselines, stock } from '../cars';
import { Report, type Suite } from '../suite';

export const suite: Suite = {
  id: 'cars',
  about: 'Does every car do on the road what its listing and its garage say?',
  run(full) {
    const R = new Report(); let apart = 0, near = 0, all = 0, slow = 0, power = 0;
    for (const c of baselines()) {
      const P = stock(c.spec), p = predict(P), D = new Driver(c.spec, { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 }); let t = 0, was = 0, t60 = NaN;
      const collide = (V: { u: number }): number => { t += STEP; if (Number.isNaN(t60) && V.u >= 60 * MPH) t60 = t - STEP * (V.u - 60 * MPH) / (V.u - was); was = V.u; return 0; };
      while (Number.isNaN(t60) && t < 30) D.stepFrame(1 / 60, { ...NO_INPUT, fwd: 1 }, { drift: false, fuel: () => 100, burn: () => {}, collide });
      apart = Math.max(apart, Math.abs(t60 - p.t60!)); const off = t60 - c.listed.zeroToSixty, top = p.topMs / MPH - c.listed.topSpeedMph, hp = p.hp / c.listed.hp;
      if (!c.fleet) { all++; if (Math.abs(off) <= nearSixty(c.listed.zeroToSixty)) near++; slow = Math.max(slow, Math.abs(top)); power = Math.max(power, Math.abs(hp - 1)); }
      R.row({ car: c.name, rental: c.fleet, 'listed 0-60 s': c.listed.zeroToSixty, 'road 0-60 s': +t60.toFixed(3), 'garage 0-60 s': +p.t60!.toFixed(3), 'listed hp': c.listed.hp, 'road hp': +p.hp.toFixed(1), 'listed top mph': c.listed.topSpeedMph, 'road top mph': +(p.topMs / MPH).toFixed(1),
        'first 60 ft s': +(p.slip?.sixty ?? 0).toFixed(3), 'quarter mile s': +(p.slip?.quarter ?? 0).toFixed(3), 'trap mph': +(p.slip?.trapMph ?? 0).toFixed(1), 'stop from 60 ft': +p.stop60Ft.toFixed(1), launch: P.launch });
    }
    R.check('the most the garage and the road differ on 0-60 (s)', apart <= .05, apart, '0.05 or less'); R.check('real cars within 0.3 s or 7% of their listed 0-60', near === all, `${near} of ${all}`, 'all of them');
    R.check('the most a real car misses its listed top speed by (mph)', slow <= 1, slow, '1 or less'); R.check('the furthest a real car is from its listed power', power <= POWER_BAND[1] - .99, power, `${(POWER_BAND[1] - 1).toFixed(2)} or less`);
    void full; return R;
  },
};
