// What one step costs. It has a file of its own because it needs the machine to itself: beside other test files it timed
// their load too (the same code read 14 us in one CI run and 24 in the next), so "pnpm test" runs it alone, after the rest.
import { describe, expect, it } from 'vitest';
import { proofCoupeSheet, proofPickupSheet, proofSedanSheet, proofSportsSheet } from './golden';
import { resolveModel } from './resolve';
import { FLAT, defaultControls } from './state';
import { createVehicle, step } from './vehicle';

const SHEET = { sedan: proofSedanSheet, sports: proofSportsSheet, coupe: proofCoupeSheet, pickup: proofPickupSheet };
const NAMES = Object.keys(SHEET) as (keyof typeof SHEET)[];

// The host's clock, console and environment: not in the ES2020 library the package compiles against, so reached
// through globalThis.
type Host = { performance: { now(): number }; console: { log(...args: unknown[]): void }; process?: { env?: Record<string, string | undefined> } };
const host = globalThis as unknown as Host;

/**
 * The plan's budget for one step, microseconds (DESIGN.md 9; plan section 7: on the CI machine). A slow local machine
 * may loosen it only by setting PHYSICS_STEP_BUDGET_US explicitly; nothing loosens it by itself.
 */
function stepBudget(): number {
  const asked = Number(host.process?.env?.PHYSICS_STEP_BUDGET_US);
  return asked > 0 ? asked : 20;
}

describe('the cost of a step', () => {
  it('is 20 microseconds or less on each car (the fastest of twenty batches of 4,000 steps, after a warm-up)', () => {
    const budget = stepBudget(), results: string[] = [];
    for (const name of NAMES) {
      const s = createVehicle(resolveModel(SHEET[name]()).model), c = defaultControls();
      let k = 0;
      const drive = (): void => {
        c.throttle = k % 2400 < 1500 ? 1 : 0; c.brake = k % 2400 >= 1900 ? 0.6 : 0; c.steer = k % 900 < 450 ? 0.2 : -0.2;
        step(s, c, FLAT);
        k++;
      };
      for (let i = 0; i < 4000; i++) drive();   // warm the compiler
      // The fastest batch: the scheduler and the collector only ever add time, so the least is the step's own cost.
      let us = Infinity;
      for (let batch = 0; batch < 20; batch++) {
        const t0 = host.performance.now();
        for (let i = 0; i < 4000; i++) drive();
        us = Math.min(us, (host.performance.now() - t0) * 1000 / 4000);
      }
      results.push(`${name} ${us.toFixed(2)} us`);
      expect(us, `${name}: ${us} us a step against ${budget}`).toBeLessThanOrEqual(budget);
    }
    host.console.log(`step cost: ${results.join(', ')} (budget ${budget} us)`);
  }, 60_000);
});
