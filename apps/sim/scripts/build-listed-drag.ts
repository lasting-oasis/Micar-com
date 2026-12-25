// The EPA's coast-down of each of the 36 listed cars for the physics core: of the tested cars like it (src/world/lab/coastDowns.tsv) the middle one
// at 70 mph, the lower of the two where they are even. The old physics has the same middle as one number, heldAt70 of src/carSpecs.ts.
// Run in apps/sim: pnpm exec tsx scripts/build-listed-drag.ts. Writes src/world/core/listedDrag.json: car -> [A lbf, B lbf/mph, C lbf/mph2].
import { writeFileSync } from 'node:fs';
import { middleCoastDown } from '../src/world/lab/coastDowns';
writeFileSync(new URL('../src/world/core/listedDrag.json', import.meta.url), '{\n' + Object.entries(middleCoastDown()).map(([k, v]) => JSON.stringify(k) + ':' + JSON.stringify(v)).join(',\n') + '\n}\n');
