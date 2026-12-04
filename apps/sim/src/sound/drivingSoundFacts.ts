import { realNameOf } from '../carModels';
import { getCarSpec } from '../carSpecs';
import { soundFactsFor } from './carSound';

// These model lines have an identified engine even though their performance cards still use class figures.
// https://pressroom.toyota.com/toyota-announces-pricing-on-all-new-2022-gr86/
// https://usa.nissannews.com/en-US/releases/2024-nissan-gt-r-press-kit
const modelEngines = new Map([
  ['Toyota GR86', '2.4L Flat-4'],
  ['Nissan GT-R', '3.8L Twin-Turbo V6'],
]);

/** Look up the engine under the model's real name, including when the garage displays its game name. */
export function drivingSoundFacts(car: { make?: string; model?: string }, bodyStyle: string, redline: number) {
  const name = realNameOf(car.make ?? '', car.model ?? '') ?? car;
  const engine = modelEngines.get(name.make + ' ' + name.model) ?? getCarSpec(name, bodyStyle).engine;
  return soundFactsFor({ engine, bodyStyle, redline });
}
