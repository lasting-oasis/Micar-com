/* Fits the real cars of carSpecs.ts, and the researched ones of vehicleRecords.ts, to their published figures and keeps the results in
   src/world/vehicles.json, so that no player waits for it.
     pnpm --filter @micar/sim vehicles                     the rows whose figures, chassis or rules have changed
     pnpm --filter @micar/sim vehicles Mustang "BMW M4"    the rows whose name holds one of these
     pnpm --filter @micar/sim vehicles --style truck       a body style's rows
     pnpm --filter @micar/sim vehicles --all               every row (after a change to physics.ts, fit.ts or predict.ts)
     pnpm --filter @micar/sim vehicles --check             writes nothing; exit 1 when a row is out of date
   It prints each row it made: the listing, what the car does on the road, and what it took; for a researched car its own test, driven
   again, with the quarter mile that nothing was fitted to. fit.test.ts fits every row again. */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CAR_CATALOG } from '../src/carCatalog';
import { getCarSpec, modelKey } from '../src/carSpecs';
import { chassisOf, type BodyStyle } from '../src/world/data';
import { FIT_VERSION, fitRecord, madeFrom, recordFrom, rowOf, type RecordRow, type VehicleRow } from '../src/world/fit';
import { RECORDS } from '../src/world/vehicleRecords';

const FILE = fileURLToPath(new URL('../src/world/vehicles.json', import.meta.url)), args = process.argv.slice(2), all = args.includes('--all'), check = args.includes('--check');
const s = args.indexOf('--style'), style = s < 0 ? null : args[s + 1], names = args.filter((a, i) => !a.startsWith('--') && !(s >= 0 && i === s + 1)).map(a => a.toLowerCase());
const had = JSON.parse(readFileSync(FILE, 'utf8')) as { rows: Record<string, VehicleRow>; records?: Record<string, RecordRow> }, old = had.rows, rows: Record<string, VehicleRow> = {}, oldRecords = had.records ?? {}, records: Record<string, RecordRow> = {}, stale: string[] = [], made: string[] = [], t0 = performance.now();
/** Whether to make this one now: all of them, the ones asked for, or the ones out of date. */
const wanted = (name: string, body: string, late: boolean): boolean => !check && (all || (names.length || style ? names.some(n => name.toLowerCase().includes(n)) || style === body : late));
for (const [make, list] of Object.entries(CAR_CATALOG)) for (const { model, style: body } of list) {
  const name = modelKey({ make, model }); if (!name) continue;
  const key = `${name}|${body}`, base = chassisOf(body as BodyStyle), real = getCarSpec({ make, model }), was = old[key], late = was?.from !== madeFrom(base, real);
  if (late) stale.push(key);
  if (!wanted(name, body, late)) { if (was) rows[key] = was; continue; }
  const row = rows[key] = rowOf(base, real), g = row.got; made.push(key);
  const same = late && was && JSON.stringify(was.spec) === JSON.stringify(row.spec) ? '  [its figures changed and the car did not: another figure decides it]' : '';
  console.log(`${name.padEnd(20)} listed ${String(real.hp).padStart(3)} hp  0-60 ${real.zeroToSixty.toFixed(1).padStart(4)} s  ${real.topSpeedMph} mph | road ${String(g.hp).padStart(3)} hp  ${g.t60.toFixed(2).padStart(5)} s  ${g.topMph.toFixed(1).padStart(5)} mph  1/4 mile ${g.quarter.toFixed(2)} s at ${g.trapMph.toFixed(0)} | launch ${row.launch.toFixed(2)} power ${row.power.toFixed(2)}${row.misses.length ? '  misses: ' + row.misses.join(', ') : ''}${same}`);
}
for (const rec of RECORDS) {
  const name = `${rec.make} ${rec.model}`, was = oldRecords[rec.id], late = was?.from !== recordFrom(rec), f = rec.figures; if (late) stale.push(rec.id);
  if (!wanted(name, rec.style, late)) { if (was) records[rec.id] = was; continue; }
  const row = records[rec.id] = fitRecord(rec), t = row.test, of = (was: number | undefined, unit = ''): string => was === undefined ? '' : ` (${was}${unit})`; made.push(rec.id);
  console.log(`${name.padEnd(20)} its test: 0-60 ${t.t60.toFixed(2)} s${of(f.sixty[0])}${f.stop ? `  ${f.stop[0][0]}-0 ${t.stopFt} ft${of(f.stop[0][1])}` : ''}  skidpad ${t.skidpadG.toFixed(2)} g${of(f.skidpadG?.[0])}  not fitted: 1/4 mile ${t.quarter.toFixed(2)} s at ${t.trapMph.toFixed(0)}${of(f.quarter[0])}${of(f.trapMph[0])} | road ${row.got.hp} hp  ${row.got.t60.toFixed(2)} s  ${row.got.topMph.toFixed(1)} mph | grip ${row.fit.gripMul.toFixed(3)} launch ${row.fit.launch.toFixed(3)} stop ${row.fit.stop.toFixed(3)} power ${row.fit.power.toFixed(3)}${row.misses.length ? '  misses: ' + row.misses.join(', ') : ''}`);
}
const gone = [...Object.keys(old).filter(k => !(k in rows)), ...Object.keys(oldRecords).filter(k => !(k in records))].filter(() => !check);
if (check) { console.log(stale.length ? `out of date: ${stale.join(', ')}. Run: pnpm --filter @micar/sim vehicles` : `${Object.keys(old).length} rows and ${Object.keys(oldRecords).length} researched cars, all up to date`); process.exit(stale.length ? 1 : 0); }
const lines = (o: object): string => Object.entries(o).map(([k, r]) => `${JSON.stringify(k)}: ${JSON.stringify(r)}`).join(',\n');
if (made.length || gone.length) writeFileSync(FILE, `{ "fit": ${FIT_VERSION}, "rows": {\n${lines(rows)}\n}, "records": {\n${lines(records)}\n} }\n`);
console.log(`${made.length} of ${Object.keys(rows).length + Object.keys(records).length} rows made in ${((performance.now() - t0) / 1000).toFixed(2)} s${gone.length ? `; dropped ${gone.join(', ')}` : ''}`);
