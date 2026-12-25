import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FLEET_SPECS } from '../data';
import { seedWorld } from '../random';
import { trackOfEvent } from '../strip/district';
import { readTrackSync, setTrackDir } from '../strip/districtNode';
import { LabWorld } from './race';

beforeAll(() => { setTrackDir(path.resolve(process.cwd(), 'public/strip/tracks')); });
afterAll(() => { seedWorld(null); });

describe("the lab's test driver", () => {
  // the front of these two washes wide under power; the last bend in each stretch is one of the tightest there are
  it.each([['harbour_gp', 'kanjo', 520], ['harbour_gp', 'civet', 1240], ['airfield_sprint', 'kanjo', 1760], ['lagoons_sprint', 'kanjo', 1620]] as const)('%s in the %s: it comes out of the tight bends on its line, not in the wall', (event, car, until) => {
    readTrackSync(trackOfEvent(event)); const w = new LabWorld({ event, car: FLEET_SPECS[car], rivals: false }), p = w.pilot({ effort: .75 }); let off = 0, hit = 0;
    w.play(150, undefined, () => { if (p.s > 60) off = Math.max(off, p.d); hit = Math.max(hit, w.D.V.hit); return p.s > until; });
    expect(p.s).toBeGreaterThan(until); expect(hit).toBe(0); expect(off).toBeLessThan(5);
  });
});
