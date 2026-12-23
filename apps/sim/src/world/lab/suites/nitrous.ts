import { FLEET_SPECS, STOCK_CFG, TUNE_DEF } from '../../data';
import { carParams, makeVehicle, NO_INPUT, stepVehicle } from '../../physics';
import { STEP } from '../../driver';
import { Report, type Suite } from '../suite';

export const suite: Suite = {
  id: 'nitrous',
  about: 'Is a held nitrous button ever worth more than one let go when the bottle is empty?',
  run(full) {
    const R = new Report(); let most = -Infinity, least = Infinity;
    for (const [car, spec] of Object.entries(FLEET_SPECS)) for (const tier of [1, 2, 3] as const) {
      const P = carParams(spec, { ...STOCK_CFG.perf, nos: tier }, TUNE_DEF);
      // let go when it runs out, and pressed again when it is back: the last of these can be a second, short push that holding never gets
      const go = (mode: 'held' | 'let go' | 'none') => { const V = makeVehicle(P); let on = 0; for (let i = 0; i < 25 / STEP; i++) { stepVehicle(V, { ...NO_INPUT, fwd: 1, nos: mode === 'held' || (mode === 'let go' && !V.nosDry) }, STEP, false); if (V.nosOn) on++; } return { m: V.z, on: on * STEP }; };
      const held = go('held'), rel = go('let go'), none = go('none'), gain = held.m - rel.m; most = Math.max(most, gain); least = Math.min(least, rel.m - none.m);
      R.row({ car, tier, 'held m': +held.m.toFixed(2), 'let go m': +rel.m.toFixed(2), 'none m': +none.m.toFixed(2), 'bottle s': P.nos.cap, 'pushed s': +held.on.toFixed(3) });
      if (!full && tier === 3 && car === 'ronin') break;
    }
    R.check('the most metres gained in 25 s by holding the button', most < .01, most, '0 or less'); R.check('metres a bottle is worth', least > 1, least, 'more than 1');
    return R;
  },
};
