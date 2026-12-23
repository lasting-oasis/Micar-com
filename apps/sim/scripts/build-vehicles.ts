/* Fits the real cars of carSpecs.ts to their published figures and keeps the results in src/world/vehicles.json, so that no player waits for it.
     pnpm --filter @micar/sim vehicles                     the rows whose figures, chassis or rules have changed
     pnpm --filter @micar/sim vehicles Mustang "BMW M4"    the rows whose name holds one of these
     pnpm --filter @micar/sim vehicles --style truck       a body style's rows
     pnpm --filter @micar/sim vehicles --all               every row (after a change to physics.ts, fit.ts or predict.ts)
     pnpm --filter @micar/sim vehicles --check             writes nothing; exit 1 when a row is out of date
   It prints each row it made: the listing, what the car does on the road, and what it took. fit.test.ts fits every row again. */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CAR_CATALOG } from '../src/carCatalog';
import { getCarSpec, modelKey } from '../src/carSpecs';
import { chassisOf, type BodyStyle } from '../src/world/data';
import { FIT_VERSION, madeFrom, rowOf, type VehicleRow } from '../src/world/fit';

const FILE = fileURLToPath(new URL('../src/world/vehicles.json', import.meta.url)), args = process.argv.slice(2), all = args.includes('--all'), check = args.includes('--check');
const s = args.indexOf('--style'), style = s < 0 ? null : args[s + 1], names = args.filter((a, i) => !a.startsWith('--') && !(s >= 0 && i === s + 1)).map(a => a.toLowerCase());
const old = (JSON.parse(readFileSync(FILE, 'utf8')) as { rows: Record<string, VehicleRow> }).rows, rows: Record<string, VehicleRow> = {}, stale: string[] = [], made: string[] = [], t0 = performance.now();
for (const [make, list] of Object.entries(CAR_CATALOG)) for (const { model, style: body } of list) {
  const name = modelKey({ make, model }); if (!name) continue;
  const key = `${name}|${body}`, base = chassisOf(body as BodyStyle), real = getCarSpec({ make, model }), had = old[key], from = madeFrom(base, real), late = had?.from !== from;
  if (late) stale.push(key);
  if (check || !(all || (names.length || style ? names.some(n => name.toLowerCase().includes(n)) || style === body : late))) { if (had) rows[key] = had; continue; }
  const row = rows[key] = rowOf(base, real), g = row.got; made.push(key);
  const same = late && had && JSON.stringify(had.spec) === JSON.stringify(row.spec) ? '  [its figures changed and the car did not: another figure decides it]' : '';
  console.log(`${name.padEnd(20)} listed ${String(real.hp).padStart(3)} hp  0-60 ${real.zeroToSixty.toFixed(1).padStart(4)} s  ${real.topSpeedMph} mph | road ${String(g.hp).padStart(3)} hp  ${g.t60.toFixed(2).padStart(5)} s  ${g.topMph.toFixed(1).padStart(5)} mph  1/4 mile ${g.quarter.toFixed(2)} s at ${g.trapMph.toFixed(0)} | launch ${row.launch.toFixed(2)} power ${row.power.toFixed(2)}${row.misses.length ? '  misses: ' + row.misses.join(', ') : ''}${same}`);
}
const gone = Object.keys(old).filter(k => !(k in rows) && !check);
if (check) { console.log(stale.length ? `out of date: ${stale.join(', ')}. Run: pnpm --filter @micar/sim vehicles` : `${Object.keys(old).length} rows, all up to date`); process.exit(stale.length ? 1 : 0); }
if (made.length || gone.length) writeFileSync(FILE, `{ "fit": ${FIT_VERSION}, "rows": {\n${Object.entries(rows).map(([k, r]) => `${JSON.stringify(k)}: ${JSON.stringify(r)}`).join(',\n')}\n} }\n`);
console.log(`${made.length} of ${Object.keys(rows).length} rows made in ${((performance.now() - t0) / 1000).toFixed(2)} s${gone.length ? `; dropped ${gone.join(', ')}` : ''}`);
