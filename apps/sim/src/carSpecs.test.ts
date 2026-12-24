import { describe, it, expect } from 'vitest';
import { carParams, simStats } from './world/physics';
import { FLEET_SPECS, STOCK_CFG, TUNE_DEF } from './world/data';
import { predict } from './world/predict';
import { getCarSpec, specLine } from './carSpecs';

const PAIRS: [keyof typeof FLEET_SPECS, string, string][] = [['civet', 'Civet', 'R'], ['kanjo', 'Kanjo', 'S'], ['ronin', 'Ronin', 'GT'], ['tsubasa', 'Tsubasa', 'R4'], ['brute', 'Brute', '440']];

describe('fleet car panel specs', () => {
  for (const [k, make, model] of PAIRS) it(`${make} ${model} panel matches its physics`, () => {
    const c = getCarSpec({ make, model }); const st = simStats(carParams(FLEET_SPECS[k], STOCK_CFG.perf, TUNE_DEF)); const t100 = st.t100 ?? 99;
    expect(Math.abs(c.hp - st.hp) / st.hp).toBeLessThanOrEqual(0.1);
    expect(Math.abs(c.zeroToSixty - (t100 - 0.3)) / (t100 - 0.3)).toBeLessThanOrEqual(0.1);
    expect(Math.abs(c.zeroToSixty - predict(carParams(FLEET_SPECS[k], STOCK_CFG.perf, TUNE_DEF)).t60!)).toBeLessThanOrEqual(0.3); // the time the Garage shows for the same car
  });
  it('the line says what its time is a time to', () => { expect(specLine(getCarSpec({ make: 'Civet', model: 'R' }))).toMatch(/ · \d+ hp · 0–60 mph \d+\.\d s$/); });
});
