// The engines of the thirteen listed cars alone (listed-cars.ts), into src/sound/catalogVoices.json: it needs only the valuation
// snapshot of the register, where build-car-voices.ts needs the whole download. Run in apps/sim: pnpm exec tsx scripts/build-listed-voices.ts
import { readFileSync } from 'node:fs';
import voices from '../src/sound/catalogVoices.json';
import { parseCsv } from '../../value/scripts/epa-shared';
import { LISTED, listedVoice, writeVoices } from './listed-cars';

const [columns, ...rows] = parseCsv(readFileSync(new URL('../../value/data/epa/vehicles.csv', import.meta.url), 'utf8'));
const records = rows.map(r => Object.fromEntries(columns.map((f, i) => [f, r[i]])));
writeVoices({ ...voices, ...Object.fromEntries(Object.keys(LISTED).map(id => [id, listedVoice(id, records)])) });
