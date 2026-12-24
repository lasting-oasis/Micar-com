/* Measures every car body the game can draw and keeps the sizes in src/world/hulls.json, for what a car touches: walls, other cars, and the ground under each wheel (hull.ts).
     pnpm --filter @micar/sim hulls            writes the file
     pnpm --filter @micar/sim hulls --check    writes nothing; exit 1 when it is out of date
   A row is [length, half width, front axle, rear axle] in centimetres, the axles from the middle of the car: of each model in public/cars by its id (the figures its
   file carries; the width is to the outside of the tyres, as the mirrors are above what a car hits), then of the seven bodies built in code by their style. */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BODY_SPECS } from '../src/scene/car/carStyles';
import { parseMicar } from '../src/scene/car/carMeshes';
import { WORLD_PER_M } from '../src/world/units';

const CARS = fileURLToPath(new URL('../public/cars/', import.meta.url)), FILE = fileURLToPath(new URL('../src/world/hulls.json', import.meta.url)), cm = (m: number): number => Math.round(m * 100), rows: [string, number[]][] = [];
for (const file of readdirSync(CARS).filter(f => f.endsWith('.glb')).sort()) {
  const b = readFileSync(CARS + file), body = (JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12))) as { nodes: { name: string; extras?: { micar: string } }[] }).nodes.find(n => n.name === 'body'), m = parseMicar(body?.extras?.micar), { front, rear } = m.wheels;
  rows.push([file.slice(0, -4), [cm(m.length), cm(Math.max(front.x_out, rear.x_out)), cm(-front.z), cm(rear.z)]]);
}
for (const [style, s] of Object.entries(BODY_SPECS)) rows.push([style, [cm((s.tailZ - s.noseZ) / WORLD_PER_M), cm(s.hw / WORLD_PER_M), cm(-s.axles[0] / WORLD_PER_M), cm(s.axles[1] / WORLD_PER_M)]]);
const text = `{\n${rows.map(([id, r]) => `${JSON.stringify(id)}: ${JSON.stringify(r)}`).join(',\n')}\n}\n`;
if (process.argv.includes('--check')) { const same = readFileSync(FILE, 'utf8') === text; console.log(same ? `${rows.length} sizes, all up to date` : 'out of date. Run: pnpm --filter @micar/sim hulls'); process.exit(same ? 0 : 1); }
writeFileSync(FILE, text); console.log(`${rows.length} sizes, ${text.length} bytes`);
