// The new model's own guard, as physicsPrint.test.ts is the old one's: records made before a change of the core, its
// aids or its cars' figures no longer compare with new ones, and this notices.
import { hashString } from '@micar/engine';
import { describe, expect, it } from 'vitest';
import { STOCK_CFG, TUNE_DEF, driveSpecFor } from '../data';
import { NO_INPUT, type Input } from '../physics';
import { PHYSICS, rulesStamp, stampNow } from '../rules';
import { EVENTS } from '../data';
import { runOf } from '../payout';
import { routeFor } from '../strip/district';
import { readTrackSync } from '../strip/districtNode';
import type { SurfaceId } from '../surface';
import { CoreDriver } from './driver';
import { CORE_PRINT, corePhysics } from './switch';

// a rental, a researched car, one of the car table's, one off the register, an electric one
const CARS = [{ make: 'Ronin', model: 'GT', rental: true }, { make: 'Ford', model: 'Mustang', bodyStyle: 'sports' }, { make: 'Toyota', model: 'Corolla', bodyStyle: 'sedan' }, { make: 'Mazdo', model: 'CY-5', bodyStyle: 'suv' }, { make: 'Tezla', model: 'Modell S', bodyStyle: 'sedan' }];
const SCRIPT: { t: number; on?: SurfaceId; drift?: boolean; I: Partial<Input> }[] = [
  { t: 5, I: { fwd: 1 } }, { t: 1.5, I: { fwd: 0.4, steer: 0.6 } }, { t: 1.5, I: { fwd: 0.6, steer: -1 } }, { t: 1, I: { fwd: 1, nos: true } }, { t: 1, on: 'kerb', I: { fwd: 0.5, steer: 0.3 } }, { t: 1, on: 'grass', I: { back: 0.6 } },
  { t: 1, on: 'gravel', I: { fwd: 1 } }, { t: 1.2, drift: true, I: { fwd: 1, steer: 1 } }, { t: 0.6, I: { hb: true, steer: -0.5 } }, { t: 3, I: { back: 1 } }, { t: 1, I: { fwd: 1 } },
];
const perf = { ...STOCK_CFG.perf, engine: 2, turbo: 1, tires: 2, brakes: 1, nos: 1, susp: 1 } as typeof STOCK_CFG.perf;

describe('the new model\'s stamp', () => {
  it('does what the code in switch.ts says', () => {
    const out: number[] = [];
    for (const car of CARS) for (const preset of ['casual', 'standard', 'pure'] as const) for (const cfg of [STOCK_CFG, { ...STOCK_CFG, perf }]) {
      const d = new CoreDriver(car, driveSpecFor(car), { cfg, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 }, { preset });
      for (const leg of SCRIPT) for (let i = 0; i < Math.round(leg.t * 60); i++) {
        d.stepFrame(1 / 60, { ...NO_INPUT, ...leg.I }, { drift: !!leg.drift, fuel: () => 100, burn: () => {}, collide: () => 0, ground: V => { V.on.fill(leg.on ?? 'asphalt'); } });
        if (i % 30 === 29) out.push(d.V.x, d.V.z, d.V.h, d.V.u, d.V.rpm / 100);
      }
    }
    const now = hashString(out.map(q => Math.round(q * 1000) / 1000 + 0).join()).toString(36);
    expect(now, `The cars drive differently on the new model. Set CORE_PRINT in src/world/core/switch.ts to '${now}': bests up to now are then kept and shown as "Earlier rules".`).toBe(CORE_PRINT);
  });
  it('keeps the two models\' bests apart, and the aids\': the server pays a run on the new model and never files it as a classic best', () => {
    readTrackSync('interlagos'); const ev = EVENTS.find(e => e.id === 'lagoons_sprint')!, core = stampNow(ev, corePhysics('standard')), old = rulesStamp(ev, routeFor(ev.id));
    expect(new Set([core, old, stampNow(ev, corePhysics('pure')), stampNow(ev, PHYSICS)]).size).toBe(3);
    expect(runOf(ev, { time: 150, score: 0, rules: old })).not.toBeNull(); expect(runOf(ev, { time: 150, score: 0, rules: core })).toBeNull();
  });
});
