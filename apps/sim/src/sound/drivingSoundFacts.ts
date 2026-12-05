import { modelIdOf, realNameOf } from '../carModels';
import { getCarSpec, hasModelSpec } from '../carSpecs';
import { soundFactsFor } from './carSound';
import catalogData from './catalogVoices.json';

// Each change gives the first model year, its representative engine and its fueleconomy.gov
// vehicle ID. The wheelbase is measured on the game's model, in metres.
type CatalogVoice = [number, [number, string, number][]];
const catalog = catalogData as unknown as Record<string, CatalogVoice | undefined>;

export function drivingSoundFacts(car: { make?: string; model?: string; year?: number }, bodyStyle: string, redline: number) {
  const name = realNameOf(car.make ?? '', car.model ?? '') ?? car;
  const spec = getCarSpec(name, bodyStyle);
  const entry = catalog[modelIdOf(name.make ?? '', name.model ?? '')];
  // Keep hand-specified trims (including the five rentals) consistent with their performance cards.
  let engine = spec.engine;
  if (entry && !hasModelSpec(name)) {
    const year = car.year ?? 2024;
    let selected = entry[1][0];
    for (const change of entry[1]) {
      if (change[0] > year) break;
      selected = change;
    }
    engine = selected[1];
  }
  if (engine === 'electric') return 'electric' as const;
  return soundFactsFor({ engine, bodyStyle, redline, wheelbaseM: entry?.[0] });
}
