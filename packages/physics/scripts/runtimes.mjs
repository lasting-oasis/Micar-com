// The design's stage 0 gate: the same state hash in every runtime the engine runs in. Bundles src/golden.ts, runs the
// golden drive on each proof car in Node and in each browser named, and compares every hash with the one pinned there.
//   node packages/physics/scripts/runtimes.mjs                          Node, Chromium, Firefox and WebKit
//   node packages/physics/scripts/runtimes.mjs chromium                 Node and the browsers named
// It also times a step in the bundle (Node) against the plan's 20 microseconds.
// A browser that cannot be started is a failure, never a skip. Playwright is the sim's own copy: nothing is added here.
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const playwright = createRequire(join(root, '../../apps/sim/package.json'))('playwright');
const names = process.argv.length > 2 ? process.argv.slice(2) : ['chromium', 'firefox', 'webkit'];

const out = await build({
  root, logLevel: 'error', configFile: false,
  build: { write: false, minify: false, lib: { entry: join(root, 'src/golden.ts'), formats: ['iife'], name: 'Golden', fileName: 'golden' } },
});
const code = (Array.isArray(out) ? out[0] : out).output[0].code;
// The cost of a step in the bundled code, as an app ships it (a test runner adds its own cost to every import): the
// fastest of ten golden runs on each car, over the run's steps.
const BUDGET = 20;
const cost = `${code}\n;Golden.PROOF_CARS.map((n) => { let us = Infinity; for (let i = 0; i < 10; i++) { const t = performance.now(); Golden.goldenRun(n); us = Math.min(us, (performance.now() - t) * 1000 / Golden.GOLDEN_STEPS); } return [n, us]; });`;
const run = `${code}\n;Golden.PROOF_CARS.map((n) => [n, Golden.goldenRun(n), Golden.GOLDEN[n]]);`;

let bad = 0;
const report = (runtime, rows) => {
  const wrong = rows.filter(([, got, pinned]) => got !== pinned);
  if (rows.length === 0 || wrong.length > 0) bad++;
  console.log(`${rows.length > 0 && wrong.length === 0 ? 'same ' : 'DIFFERS'} ${runtime}: ${rows.map(([n, got]) => `${n} ${got}`).join(', ')}`);
};
const timed = (runtime, rows) => {
  const over = rows.some(([, us]) => !(us <= BUDGET));
  if (over) bad++;
  console.log(`${over ? 'TOO SLOW' : 'step '} ${runtime}: ${rows.map(([n, us]) => `${n} ${us.toFixed(1)}`).join(', ')} us (budget ${BUDGET})`);
};
report(`node ${process.version}`, (0, eval)(run));
timed('node', (0, eval)(cost));
for (const name of names) {
  try {
    const browser = await playwright[name].launch();
    try { report(`${name} ${browser.version()}`, await (await browser.newPage()).evaluate(run)); } finally { await browser.close(); }
  } catch (e) { bad++; console.log(`FAILED ${name}: ${String(e).split('\n')[0]}`); }
}
process.exit(bad > 0 ? 1 : 0);
