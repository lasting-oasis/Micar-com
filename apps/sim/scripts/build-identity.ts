// What drives each catalogue car, by the fueleconomy.gov record its engine already names (src/sound/catalogVoices.json):
// its drive, gearbox, gears and fuel. Run in apps/sim: pnpm exec tsx scripts/build-identity.ts
import { readFileSync, writeFileSync } from 'node:fs';
import voices from '../src/sound/catalogVoices.json';
import { parseCsv } from '../../value/scripts/epa-shared';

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
const out: Record<string, [string, string, number, string]> = {};
for (const [, engines] of Object.values(voices as unknown as Record<string, [number, [number, string, number][]]>)) for (const [, , id] of engines) {
  const r = byId.get(String(id)); if (!r) throw new Error('No EPA record ' + id);
  const kind = r[TYPE], fuel = r[FUEL], drive = DRIVES[r[DRIVE]]; if (!drive) throw new Error('Unread drive: ' + r[DRIVE]);
  const powertrain = fuel === 'Electricity' || fuel === 'Hydrogen' ? 'electric' : kind === 'Hybrid' ? 'hybrid' : kind === 'Plug-in Hybrid' ? 'plug-in-hybrid' : fuel === 'Diesel' ? 'diesel' : 'gasoline';
  const [box, gears] = powertrain === 'electric' ? ['single-speed', 1] as [string, number] : boxOf(r[BOX], powertrain.includes('hybrid'));
  out[id] = [drive, box, gears, powertrain];
}
const file = new URL('../src/world/core/identity.json', import.meta.url);
writeFileSync(file, '{\n' + Object.entries(out).map(([k, v]) => JSON.stringify(k) + ':' + JSON.stringify(v)).join(',\n') + '\n}\n');
console.log(Object.keys(out).length, 'records');
