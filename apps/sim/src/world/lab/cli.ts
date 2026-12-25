/* The driving lab from the command line (from apps/sim, or with pnpm --filter @micar/sim lab):

     lab [suite …] [--full] [--out DIR]     run the suites (all of them; short, or --full) and write their numbers down
     lab replay FILE                        put a recording through this build: the same controls, and the same race from its seed
     lab sound FILE OUT.wav [ENGINE] [BODY] a recorded drive as the engine sounds in it, to listen to
     lab csv FILE OUT.csv                   a recording as a table

   A recording is what `__micar.record()` … `__micar.recording()` gives in the browser. Exit 1 when a check fails or a replay differs. Reads and
   writes files on this machine only. */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { soundFactsFor } from '../../sound/carSound';
import { EVENTS } from '../data';
import { corePhysics } from '../core/switch';
import { PHYSICS } from '../rules';
import { TRACKS, routeFor } from '../strip/district';
import { readTrackSync, setTrackDir } from '../strip/districtNode';
import { routeVersion } from '../strip/routes';
import { replayed, soundOf, type Difference } from './replay';
import { toCsv, type Suite } from './suite';
import { csv, readTrace } from './trace';

const here = path.dirname(fileURLToPath(import.meta.url)), args = process.argv.slice(2);
setTrackDir(path.resolve(here, '../../../public/strip/tracks')); for (const t of TRACKS) readTrackSync(t.id);
const flag = (name: string): string | undefined => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const sw = (name: string): boolean => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
const build = (): string => { try { const git = (...a: string[]) => execFileSync('git', a, { cwd: here, encoding: 'utf8' }).trim(); return git('rev-parse', '--short', 'HEAD') + (git('status', '--porcelain') ? ' with changes' : ''); } catch { return 'unknown'; } };

async function suites(names: string[], full: boolean, out: string): Promise<number> {
  const all = readdirSync(path.join(here, 'suites')).filter(f => f.endsWith('.ts')).map(f => f.slice(0, -3)).sort(), run = names.length ? names : all;
  for (const n of run) if (!all.includes(n)) { console.error(`no suite '${n}'; there are: ${all.join(', ')}`); return 2; }
  mkdirSync(out, { recursive: true });
  const head = { build: build(), physics: PHYSICS, node: process.version, full, at: new Date().toISOString(), routes: Object.fromEntries(EVENTS.map(e => [e.id, routeVersion(routeFor(e.id))])) };
  const md = [`# Driving lab`, '', `Build ${head.build}, physics ${head.physics}, node ${head.node}, ${full ? 'full' : 'short'} form, ${head.at}.`, '']; const sums: unknown[] = []; let failed = 0;
  for (const n of run) {
    const { suite } = await import(pathOf(n)) as { suite: Suite }, t0 = performance.now(), r = suite.run(full), s = (performance.now() - t0) / 1000;
    writeFileSync(path.join(out, n + '.csv'), toCsv(r.rows)); const bad = r.checks.filter(c => !c.ok); failed += bad.length; sums.push({ suite: n, about: suite.about, seconds: +s.toFixed(1), rows: r.rows.length, checks: r.checks });
    console.log(`${bad.length ? 'FAIL' : ' ok '} ${n.padEnd(12)} ${suite.about} (${r.rows.length} rows, ${s.toFixed(1)} s)`); for (const c of r.checks) console.log(`       ${c.ok ? '  ' : 'X '}${c.name}: ${c.got} (wanted ${c.want})`);
    md.push(`## ${n}`, '', suite.about, '', '| Check | Got | Wanted | |', '| --- | --- | --- | --- |', ...r.checks.map(c => `| ${c.name} | ${c.got} | ${c.want} | ${c.ok ? 'yes' : '**no**'} |`), '');
  }
  writeFileSync(path.join(out, 'summary.json'), JSON.stringify({ ...head, suites: sums }, null, 2) + '\n'); writeFileSync(path.join(out, 'summary.md'), md.join('\n'));
  console.log(`\n${failed ? failed + ' checks failed' : 'every check passed'}; numbers in ${out}`); return failed ? 1 : 0;
}
const pathOf = (n: string): string => './suites/' + n + '.ts';

function replay(file: string): number {
  const t = readTrace(readFileSync(file, 'utf8')), h = t.header, steps = t.blocks.reduce((a, b) => a + b.n, 0);
  const here = h.core ? corePhysics(h.aids ?? 'standard') : PHYSICS;
  console.log(`${h.test}: ${h.car.name}, ${h.event ?? 'free driving'}, ${(steps / h.hz).toFixed(1)} s, build ${h.build || 'unknown'}, physics ${h.physics}${h.physics === here ? '' : ` (this build: ${here})`}`);
  if (h.event) { const now = routeVersion(routeFor(h.event)); if (h.route && h.route !== now) console.log(`  its route was ${h.route}; here it is ${now}`); }
  const say = (what: string, d: Difference) => { console.log(d.first ? `  ${what}: differs from step ${d.first.tick} (${d.first.what} was ${d.first.was}, is ${d.first.now}); at most ${d.gap.toFixed(2)} m apart (step ${d.gapAt}), ${d.speed.toFixed(2)} m/s, ${d.turn.toFixed(3)} rad` : `  ${what}: the same on all ${d.steps} steps${d.exact ? '' : ', but for rounding (it was recorded in another JavaScript engine)'}`); };
  const { controls, race, why, same } = replayed(t);
  if (controls) say('the same controls' + (race && controls.first ? ', the other cars left out' : ''), controls);
  if (!race) console.log(`  not run again as a race: ${why}`); else { say('the same race', race.difference); for (const x of race.world.results) console.log(`  result here: place ${x.pos}, ${x.failed ?? (x.time == null ? `score ${x.score}` : x.time.toFixed(3) + ' s')}`); }
  return same ? 0 : 1;
}
function wav(L: Float32Array, R: Float32Array, rate: number): Buffer {
  const n = L.length, b = Buffer.alloc(44 + n * 4); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 4, 40);
  const s = (v: number) => Math.round(Math.max(-1, Math.min(1, v)) * 32767); for (let i = 0; i < n; i++) { b.writeInt16LE(s(L[i]), 44 + i * 4); b.writeInt16LE(s(R[i]), 46 + i * 4); } return b;
}

const [cmd, file, to, engine, body] = args;
if (cmd === 'replay' && file) process.exitCode = replay(file);
else if (cmd === 'csv' && file && to) writeFileSync(to, csv(readTrace(readFileSync(file, 'utf8'))));
else if (cmd === 'sound' && file && to) {
  const t = readTrace(readFileSync(file, 'utf8')), facts = soundFactsFor({ engine: engine ?? '2.0L I4', bodyStyle: body ?? 'sedan', redline: t.header.car.redline }); if (!facts) throw new Error('no engine sound for ' + engine);
  const [L, R] = soundOf(t, facts); writeFileSync(to, wav(L, R, 48000)); console.log(`${to}: ${(L.length / 48000).toFixed(1)} s`);
} else { const out = path.resolve(flag('--out') ?? 'lab-out'), full = sw('--full'); process.exitCode = await suites(args, full, out); }
