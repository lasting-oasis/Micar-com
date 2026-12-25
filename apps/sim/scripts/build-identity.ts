// What drives each catalogue car in every model year: its drive, gearbox, gears and fuel, off the fueleconomy.gov record of
// that year, the one scripts/build-car-voices.ts takes its engine from. (Its engine list starts a new record only when the
// sound changes, so by itself it gave a 2016 Altima the four-speed of 2005.)
// Run in apps/sim: pnpm exec tsx scripts/build-identity.ts, and then scripts/build_testcars.py, which drops the years that
// changed nothing. Writes src/world/core/catalogYears.json (model id -> [[year, record], ...]) and identity.json.
import { readFileSync, writeFileSync } from 'node:fs';
import voices from '../src/sound/catalogVoices.json';
import { CAR_MODELS } from '../src/carModels';
import { MAKE_ALIAS, matches, norm, parseCsv } from '../../value/scripts/epa-shared';
import { sameLine } from './car-lines';
import { LISTED, listedYears } from './listed-cars';

const [columns, ...rows] = parseCsv(readFileSync(new URL('../../value/data/epa/vehicles.csv', import.meta.url), 'utf8'));
const col = (name: string): number => { const i = columns.indexOf(name); if (i < 0) throw new Error('Missing EPA column ' + name); return i; };
const ID = col('id'), DRIVE = col('drive'), BOX = col('trany'), FUEL = col('fuelType1'), TYPE = col('atvType'), byId = new Map(rows.map(r => [r[ID], r]));

const DRIVES: Record<string, string> = { 'Front-Wheel Drive': 'FWD', 'Rear-Wheel Drive': 'RWD', 'All-Wheel Drive': 'AWD', '4-Wheel or All-Wheel Drive': 'AWD', '4-Wheel Drive': '4WD', 'Part-time 4-Wheel Drive': '4WD' };
/** EPA's words for a gearbox: "Manual 6-spd", "Automatic (S8)", "(AM7)" and "(AM-S7)" automated manuals, "(AV-S6)" and "(variable gear ratios)" CVTs. */
function boxOf(words: string, hybrid: boolean): [string, number] {
  const n = Number(/(\d+)(?:-spd|\))/.exec(words)?.[1] ?? 0);
  if (/variable|\(AV/.test(words)) return [hybrid ? 'ecvt' : 'cvt', 0];
  if (/^Manual/.test(words)) return ['manual', n];
  if (/\(AM/.test(words)) return ['dual-clutch', n];
  if (/^Automatic/.test(words) && n > 0) return ['automatic', n];
  throw new Error('Unread gearbox: ' + words);
}
const records = rows.map(r => Object.fromEntries(columns.map((f, i) => [f, r[i]]))).filter(r => Number(r.year) >= 2005);
const out: Record<string, [string, string, number, string]> = {}, years: Record<string, [number, number][]> = {};
const kindOf = (words: string): string => words ? boxOf(words, false)[0] : 'single-speed';
for (const car of CAR_MODELS) {
  const started = new Set((voices as unknown as Record<string, [number, [number, string, number][]]>)[car.id][1].map(e => e[2])); // the records the engine list names: kept as they are
  const mine = records.filter(r => (MAKE_ALIAS[r.make] ?? r.make) === car.make && sameLine(car.id, r) && (matches(car.make, car.model, r.model) || norm(r.baseModel) === norm(car.model)));
  const rank = (r: Record<string, string>): number => norm(r.model) === norm(car.model) ? 0 : norm(r.baseModel) === norm(car.model) ? 1 : 2;
  mine.sort((a, b) => Number(a.year) - Number(b.year) || rank(a) - rank(b) || a.model.length - b.model.length || Number(a.id) - Number(b.id));
  // One trim a year, the engine's own. Where that year's list also has the same car with last year's gearbox and driven wheels,
  // that one: else a car flips between its manual and its automatic by the order of the list.
  const steps = new Map<number, number>(); let last: Record<string, string> | undefined;
  for (const r of mine) if (!steps.has(Number(r.year))) {
    const like = last && mine.find(q => q.year === r.year && ['displ', 'cylinders', 'fuelType1', 'atvType'].every(f => q[f] === r[f]) && rank(q) === rank(r) && q.drive === last!.drive && kindOf(q.trany) === kindOf(last!.trany));
    last = started.has(Number(r.id)) ? r : like ?? r; steps.set(Number(r.year), Number(last.id));
  }
  for (const [year, , id] of (voices as unknown as Record<string, [number, [number, string, number][]]>)[car.id][1]) if (steps.get(year) !== id) throw new Error(`${car.id} ${year}: the engine's record is ${id}, this list's ${steps.get(year)}`);
  years[car.id] = [...steps];
}
for (const id of Object.keys(LISTED)) years[id] = listedYears(id, records).map(e => [e.year, Number(e.record.id)]);
for (const [, id] of Object.values(years).flat()) {
  const r = byId.get(String(id)); if (!r) throw new Error('No EPA record ' + id);
  const kind = r[TYPE], fuel = r[FUEL], drive = DRIVES[r[DRIVE]]; if (!drive) throw new Error('Unread drive: ' + r[DRIVE]);
  const powertrain = fuel === 'Electricity' || fuel === 'Hydrogen' ? 'electric' : kind === 'Hybrid' ? 'hybrid' : kind === 'Plug-in Hybrid' ? 'plug-in-hybrid' : fuel === 'Diesel' ? 'diesel' : 'gasoline';
  const [box, gears] = powertrain === 'electric' ? ['single-speed', 1] as [string, number] : boxOf(r[BOX], powertrain.includes('hybrid'));
  out[id] = [drive, box, gears, powertrain];
}
const file = new URL('../src/world/core/identity.json', import.meta.url);
writeFileSync(file, '{\n' + Object.entries(out).map(([k, v]) => JSON.stringify(k) + ':' + JSON.stringify(v)).join(',\n') + '\n}\n');
writeFileSync(new URL('../src/world/core/catalogYears.json', import.meta.url), '{\n' + Object.entries(years).map(([k, v]) => JSON.stringify(k) + ':' + JSON.stringify(v)).join(',\n') + '\n}\n');
console.log(Object.keys(out).length, 'records');
