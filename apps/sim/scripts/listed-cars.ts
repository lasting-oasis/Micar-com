/* The thirteen of the 36 listed cars (src/carCatalog.ts) that are not in CAR_MODELS, which has the game's renamed ones: which record of the
   fueleconomy.gov register each is in every model year. The car table (src/carSpecs.ts) has one definite trim of each, a V8 Mustang and a
   four-wheel drive Silverado 5.3, where the first name on that year's list is a V6 or a rear-drive one: so each line here names the trim nearest
   to the table's, by engine and then by driven wheels, over a span of years. `voice` is its engine in words, with its layout and its turbo, which the
   valuation snapshot of the register leaves out: common knowledge of these engines, not a figure off the register. */
import { readFileSync, writeFileSync } from 'node:fs';

type Row = Record<string, string>;
type Span = [from: number, to: number, /** the register's name for it */ model: string, litres: string, voice: string];
export const LISTED: Record<string, { make: string; spans: Span[] }> = {
  'toyota-rav4': { make: 'Toyota', spans: [[2005, 2008, 'RAV4 4WD', '2.4', '2.4L I4'], [2009, 2012, 'RAV4 4WD', '2.5', '2.5L I4'], [2013, 2025, 'RAV4 AWD', '2.5', '2.5L I4'], [2026, 2026, 'RAV4 AWD SE & LE', '2.5', '2.5L I4']] },
  'toyota-prius': { make: 'Toyota', spans: [[2005, 2009, 'Prius', '1.5', '1.5L I4'], [2010, 2022, 'Prius', '1.8', '1.8L I4'], [2023, 2027, 'Prius', '2.0', '2.0L I4']] },
  'toyota-supra': { make: 'Toyota', spans: [[2020, 2026, 'GR Supra', '3.0', '3.0L Turbo I6']] },
  'ford-ranger': { make: 'Ford', spans: [[2005, 2009, 'Ranger Pickup 4WD', '4.0', '4.0L V6'], [2010, 2011, 'Ranger 4WD', '4.0', '4.0L V6'], [2019, 2026, 'Ranger 4WD', '2.3', '2.3L Turbo I4']] },
  'ford-mustang': { make: 'Ford', spans: [[2005, 2010, 'Mustang', '4.6', '4.6L V8'], [2011, 2026, 'Mustang', '5.0', '5.0L V8']] },
  'ford-explorer': { make: 'Ford', spans: [[2005, 2010, 'Explorer 4WD', '4.0', '4.0L V6'], [2011, 2011, 'Explorer 4WD', '3.5', '3.5L V6'], [2012, 2015, 'Explorer AWD', '3.5', '3.5L V6'], [2016, 2027, 'Explorer AWD', '2.3', '2.3L Turbo I4']] },
  'honda-accord': { make: 'Honda', spans: [[2005, 2017, 'Accord', '2.4', '2.4L I4'], [2018, 2026, 'Accord', '1.5', '1.5L Turbo I4']] },
  'honda-pilot': { make: 'Honda', spans: [[2005, 2016, 'Pilot 4WD', '3.5', '3.5L V6'], [2017, 2026, 'Pilot AWD', '3.5', '3.5L V6']] },
  'chevrolet-silverado': { make: 'Chevrolet', spans: [[2005, 2006, 'Silverado 1500 4WD', '5.3', '5.3L V8'], [2007, 2018, 'Silverado K15 4WD', '5.3', '5.3L V8'], [2019, 2019, 'Silverado K10 4WD', '5.3', '5.3L V8'], [2020, 2026, 'Silverado 4WD', '5.3', '5.3L V8'], [2027, 2027, 'Silverado 4WD', '5.7', '5.7L V8']] },
  'chevrolet-colorado': { make: 'Chevrolet', spans: [[2005, 2006, 'Colorado 4WD', '3.5', '3.5L I5'], [2007, 2012, 'Colorado 4WD', '3.7', '3.7L I5'], [2015, 2022, 'Colorado 4WD', '3.6', '3.6L V6'], [2023, 2027, 'Colorado 4WD', '2.7', '2.7L Turbo I4']] },
  'chevrolet-corvette': { make: 'Chevrolet', spans: [[2005, 2007, 'Corvette', '6.0', '6.0L V8'], [2008, 2026, 'Corvette', '6.2', '6.2L V8'], [2027, 2027, 'Corvette', '6.7', '6.7L V8']] },
  'bmw-x5': { make: 'BMW', spans: [[2005, 2006, 'X5', '3.0', '3.0L I6'], [2007, 2008, 'X5 3.0si', '3.0', '3.0L I6'], [2009, 2010, 'X5 xDrive30i', '3.0', '3.0L I6'], [2011, 2018, 'X5 xDrive35i', '3.0', '3.0L Turbo I6'], [2019, 2026, 'X5 xDrive40i', '3.0', '3.0L Turbo I6'], [2027, 2027, 'X5 40 xDrive', '3.0', '3.0L Turbo I6']] },
  'bmw-m4': { make: 'BMW', spans: [[2015, 2027, 'M4 Coupe', '3.0', '3.0L Turbo I6']] },
};

/** Its record in each model year, oldest first. Of several, one without a clutch pedal, as most were sold; then the one with last year's kind of gearbox. A year of a span that the register does not have stops the build. */
export function listedYears(id: string, records: readonly Row[]): { year: number; record: Row; voice: string }[] {
  const { make, spans } = LISTED[id], out: { year: number; record: Row; voice: string }[] = [];
  for (const [from, to, model, litres, voice] of spans) for (let year = from; year <= to; year++) {
    const mine = records.filter(r => Number(r.year) === year && r.make === make && r.model === model && r.displ === litres && r.fuelType1 !== 'Diesel');
    if (!mine.length) throw new Error(`${id}: the register has no ${year} ${model} ${litres}`);
    const cost = (r: Row): number => (/^Manual/.test(r.trany) ? 2 : 0) + (r.trany === out.at(-1)?.record.trany ? 0 : 1);
    mine.sort((a, b) => cost(a) - cost(b) || Number(a.id) - Number(b.id)); out.push({ year, record: mine[0], voice });
  }
  return out;
}

/** What catalogVoices.json has of a car: the metres between its model's axles, and its engine from a model year on, with the record. */
export function listedVoice(id: string, records: readonly Row[]): [number, [number, string, number][]] {
  const changes: [number, string, number][] = [];
  for (const { year, record, voice } of listedYears(id, records)) if (changes.at(-1)?.[1] !== voice) changes.push([year, voice, Number(record.id)]);
  return [wheelbaseOf(id), changes];
}

/** The metres between the axles of the game's model of a car. */
export function wheelbaseOf(id: string): number {
  const b = readFileSync(new URL('../public/cars/' + id + '.glb', import.meta.url));
  const body = JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12))).nodes.find((n: { name: string }) => n.name === 'body'), { wheels } = JSON.parse(body.extras.micar);
  return Number((wheels.rear.z - wheels.front.z).toFixed(3));
}

/** Writes catalogVoices.json: a car a line. */
export function writeVoices(voices: Record<string, unknown>): void {
  writeFileSync(new URL('../src/sound/catalogVoices.json', import.meta.url), '{\n' + Object.entries(voices).map(([k, v]) => '  ' + JSON.stringify(k) + ': ' + JSON.stringify(v)).join(',\n') + '\n}\n');
}
