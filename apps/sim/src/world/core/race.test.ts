import { describe, expect, it } from 'vitest';
import { LabWorld } from '../lab/race';
import { readTrackSync } from '../strip/districtNode';
import { CoreDriver } from './driver';

const camry = { make: 'Toyota', model: 'Camry', bodyStyle: 'sedan' }, ronin = { make: 'Ronin', model: 'GT', rental: true };
const race = (core: typeof camry | typeof ronin, event: string, frame: number) => { const w = new LabWorld({ event, seed: 7, stage: 3, core }); w.pilot(); w.finish(400, frame); return w; };

describe('a whole race on the new physics', () => {
  readTrackSync('interlagos');
  it('is the same race to the last digit at 30 and at 144 frames a second', () => {
    const told = (w: LabWorld) => JSON.stringify([w.doneAt, w.results.map(r => [r.pos, r.failed, r.time, r.list.map(p => [p.name, p.ft])])]);
    const a = race(camry, 'lagoons_sprint', 1 / 30); expect(a.D).toBeInstanceOf(CoreDriver); expect(a.results).toHaveLength(1);
    expect(told(race(camry, 'lagoons_sprint', 1 / 144))).toBe(told(a));
  }, 30000);
  it('is a race: held on the line until the green, finished, and won or lost by seconds against rivals on tyres like its own', () => {
    const w = new LabWorld({ event: 'lagoons_sprint', seed: 7, stage: 3, core: ronin }); w.pilot();
    const x = w.D.V.x, z = w.D.V.z; w.play(1); expect(w.S.runner.active!.state).toBe('count'); expect(Math.hypot(w.D.V.x - x, w.D.V.z - z)).toBeLessThan(0.05);
    w.finish(400, 1 / 60); const r = w.results[0]; expect(r.failed).toBeNull();
    const others = r.list.filter(p => p.name !== 'You').map(p => p.ft!); expect(Math.abs(r.time! - Math.min(...others)) / r.time!).toBeLessThan(0.08);
  }, 30000);
});
