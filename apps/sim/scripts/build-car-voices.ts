// Run in apps/sim: node --import tsx scripts/build-car-voices.ts /path/to/vehicles.csv
// Use the full fueleconomy.gov download (https://www.fueleconomy.gov/feg/download.shtml):
// its tCharger/sCharger columns are omitted from the smaller valuation snapshot.
import { readFileSync, writeFileSync } from 'node:fs';
import { CAR_MODELS } from '../src/carModels';
import { MAKE_ALIAS, matches, norm, parseCsv } from '../../value/scripts/epa-shared';

const [columns, ...rows] = parseCsv(readFileSync(process.argv[2], 'utf8'));
const fields = ['year', 'id', 'make', 'model', 'baseModel', 'displ', 'cylinders', 'tCharger', 'sCharger', 'fuelType1', 'VClass', 'eng_dscr'];
for (const f of fields) if (!columns.includes(f)) throw new Error('Missing EPA column ' + f);
const records = rows.map(r => Object.fromEntries(fields.map(f => [f, r[columns.indexOf(f)]])))
    .filter(r => Number(r.year) >= 2005);
const output: string[] = [];
for (const car of CAR_MODELS) {
    const byMake = records.filter(r => (MAKE_ALIAS[r.make] ?? r.make) === car.make);
    // Two catalog labels name whole performance ranges. Follow one body of the appropriate shape
    // across years. The AMG GT model here is the sports car, rather than its four-door relative.
    const sameLine = (r: typeof byMake[number]) => {
        if (car.id === 'audi-rs') return /^RS ?7\b/i.test(r.model);
        if (car.id === 'bmw-m') return /^M3\b/i.test(r.model);
        if (car.id === 'mercedes-benz-amg-gt') return /two seater/i.test(r.VClass);
        if (car.id === 'toyota-gr86') return Number(r.year) >= 2022;
        return true;
    };
    const candidates = byMake.filter(sameLine).filter(r => matches(car.make, car.model, r.model) || norm(r.baseModel) === norm(car.model));
    if (!candidates.length) { console.error('No EPA match:', car.make, car.model); continue; }
    const rank = (r: typeof candidates[number]) => norm(r.model) === norm(car.model) ? 0 : norm(r.baseModel) === norm(car.model) ? 1 : 2;
    candidates.sort((a, b) => Number(a.year) - Number(b.year) || rank(a) - rank(b) || a.model.length - b.model.length || Number(a.id) - Number(b.id));
    const years = new Map<string, typeof candidates[number]>();
    for (const r of candidates) if (!years.has(r.year)) years.set(r.year, r);
    // One representative trim per year. Consecutive years with the same audible engine share a record.
    const changes: (string | number)[][] = [];
    let last = '';
    for (const r of years.values()) {
        const n = Number(r.cylinders);
        let voice: string;
        if (r.fuelType1 === 'Electricity' || r.fuelType1 === 'Hydrogen') voice = 'electric';
        else if (car.id === 'mazda-rx-8') voice = '1.3L rotary';
        else {
            if (!n || !Number(r.displ)) throw new Error('Missing engine on EPA record ' + r.id);
            // EPA supplies cylinder count, displacement and forced induction. Layout is a synthesis
            // assumption except for the named engine families below. W engines use two acoustic banks.
            let layout = n <= 5 ? 'I' : 'V';
            if (car.make === 'Subaru' || car.id === 'toyota-gr86' || car.id === 'porsche-911') layout = 'Flat-';
            if (n === 6 && (car.make === 'BMW' || car.make === 'Volvo')) layout = 'I';
            const charger = (r.tCharger === 'T' || /turbo/i.test(r.eng_dscr)) ? ' Turbo' : (r.sCharger === 'S' || /supercharg/i.test(r.eng_dscr)) ? ' Supercharged' : '';
            const crank = n === 8 && ['Ferrari', 'McLaren'].includes(car.make) ? ' flat-plane' : '';
            voice = r.displ + 'L' + charger + ' ' + layout + n + crank;
        }
        if (voice !== last) changes.push([Number(r.year), voice, Number(r.id)]);
        last = voice;
    }
    const b = readFileSync(new URL('../public/cars/' + car.id + '.glb', import.meta.url));
    const gltf = JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12)));
    const body = gltf.nodes.find((n: { name: string }) => n.name === 'body');
    const { wheels } = JSON.parse(body.extras.micar);
    const wheelbaseM = Number((wheels.rear.z - wheels.front.z).toFixed(3));
    output.push('  ' + JSON.stringify(car.id) + ': ' + JSON.stringify([wheelbaseM, changes]));
}
if (output.length !== CAR_MODELS.length) throw new Error('Incomplete model coverage');
writeFileSync(new URL('../src/sound/catalogVoices.json', import.meta.url), '{\n' + output.join(',\n') + '\n}\n');
