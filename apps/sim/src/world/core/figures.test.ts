import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CAR_MODELS } from '../../carModels';
import { getOptions } from '../options';
import { figuresFor, pumpFigures, wantFigures } from './figures';
import { loadCore } from './index';
import { STOCK_CFG, TUNE_DEF, driveSpecFor } from '../data';
import { predict } from '../predict';
import { worksFor } from './works';

const named = (id: string, year: number) => { const r = CAR_MODELS.find(x => x.id === id)!; return { make: r.gameMake, model: r.gameModel, bodyStyle: r.style, year }; };
const altima = named('nissan-altima', 2016), old = named('nissan-altima', 2005);
const finish = (): void => { for (let i = 0; i < 1000 && pumpFigures(50); i++); };

describe('what a list says of a car on the new physics', () => {
  beforeAll(async () => { vi.useFakeTimers(); await loadCore(); });
  afterEach(() => vi.unstubAllGlobals());
  it('nothing on the old model, nor before it is worked out; then what the Garage says of the same car', () => {
    vi.stubGlobal('location', { search: '?physics=classic' }); const done = wantFigures(altima); finish(); expect(figuresFor(altima)).toBeNull();
    vi.unstubAllGlobals(); expect(figuresFor(altima)).toBeNull(); finish(); const f = figuresFor(altima)!, g = predict(worksFor(altima, driveSpecFor(altima), STOCK_CFG.perf, TUNE_DEF, getOptions().assists));
    expect(f.zeroToSixty).toBeCloseTo(g.t60!, 6); expect(f.topSpeedMph).toBe(Math.round(g.topMs / .44704)); expect(f.hp).toBe(Math.round(g.hp)); expect(f).toMatchObject({ engine: '2.5L I4', source: 'register' });
    done();
  });
  it('a car of another year has that year\'s, and one nobody looks at any more is not worked out', () => {
    const a = wantFigures(old), b = wantFigures(named('ford-f-150', 2018)); pumpFigures(0); b(); finish(); a();
    expect(figuresFor(old)!.zeroToSixty).not.toBe(figuresFor(altima)!.zeroToSixty); expect(figuresFor(named('ford-f-150', 2018))).toBeNull(); expect(pumpFigures(0)).toBe(false);
  });
});
