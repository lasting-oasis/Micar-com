// The driving lab, end to end: a race recorded in the browser is the same race when the lab runs it again without one (world/lab), against a
// running server started as for strip.smoke.mjs. A guest rents the coupe, records a drag race driven with the keys, and `lab replay` must
// agree on every step and on the finish. The game is ~3 fps on software GL, which is part of the test: the steps do not depend on the screen.
//   BASE=http://localhost:3123/ [EVENT=royal_drag] pnpm --filter @micar/sim exec node e2e/lab.smoke.mjs
// Exits 1 on any failed assertion or page error.
import { chromium } from 'playwright';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const BASE = (process.env.BASE || 'http://localhost:3123/').replace(/\/?$/, '/'), EVENT = process.env.EVENT || 'royal_drag';
const OUT = fileURLToPath(new URL('./out/', import.meta.url)); mkdirSync(OUT, { recursive: true });
const errs = [];
const ok = (c, m) => { if (!c) throw new Error('ASSERT: ' + m); console.log('ok  ' + m); };

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let code = 0;
try {
  const g = await (await browser.newContext({ viewport: { width: 640, height: 400 }, deviceScaleFactor: 1 })).newPage(); g.setDefaultTimeout(60000);
  await g.addInitScript(() => { try { localStorage.clear(); localStorage.setItem('cds.graphics', 'low'); } catch {} });
  g.on('console', m => { if (m.type() === 'error' && !/ERR_TUNNEL_CONNECTION_FAILED|ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED/.test(m.text())) errs.push('console.error: ' + m.text()); });
  g.on('pageerror', e => errs.push('pageerror: ' + e.message));
  const G = (fn, arg) => g.evaluate(fn, arg), until = (fn, timeout = 120000, polling = 250) => g.waitForFunction(fn, null, { timeout, polling }).then(() => true, () => false);

  await g.goto(BASE + 'strip', { waitUntil: 'domcontentloaded' });
  await g.fill('input[type=text], input:not([type])', 'LabBot');
  await g.getByRole('button', { name: /Race as guest/i }).click();
  await g.waitForFunction(() => !!window.__micar, null, { timeout: 120000 });
  await g.waitForFunction(() => window.__micar.money() === 500, null, { timeout: 30000 });
  await g.waitForSelector('[aria-label="Rental counter"]', { timeout: 90000 });
  ok(await G(() => window.__micar.rent('ronin')), 'rented the coupe');
  ok(await until(() => window.__micar.drive(), 90000, 1000), 'in the rental');
  ok(await G(() => window.__micar.recording()) === null, 'nothing is recorded until asked for');
  await G(() => window.__micar.record());
  ok(await G(id => window.__micar.startEvent(id), EVENT), `started ${EVENT}, recording`);
  ok(await until(() => !!window.__micar.event(), 120000, 100), 'on the grid');
  await g.keyboard.down('ArrowUp');
  ok(await until(() => window.__micar.event()?.state === 'race', 120000), 'the lights went out');
  // the gears by hand, whenever the needle is up: each press lands in whatever frame it lands in
  let shifts = 0; const t0 = Date.now();
  for (;;) {
    const s = await G(() => ({ done: !window.__micar.event() || !!window.__micar.event().results, ...window.__micar.pose() })); // (once the server has the finish the rental goes back, and the race with it)
    if (s.done) break; if (Date.now() - t0 > 300000) throw new Error('ASSERT: the race never ended');
    if (s.rpm > s.redline * .86 && s.gear < 5) { await g.keyboard.press('Shift'); shifts++; }
    await g.waitForTimeout(60);
  }
  ok(shifts >= 2, `over the line, and the results are in (${shifts} gear changes by hand)`);
  await g.keyboard.up('ArrowUp');
  const time = await G(() => window.__micar.time?.()), file = OUT + `lab-${EVENT}.json`, text = await G(() => window.__micar.recording());
  ok(!!text, 'there is a recording'); writeFileSync(file, text);
  const t = JSON.parse(text), steps = t.blocks.reduce((n, b) => n + b.n, 0), frames = t.blocks.reduce((n, b) => n + b.frames.length, 0);
  console.log(`    ${steps} steps in ${frames} pictures, ${(text.length / 1024).toFixed(0)} KB, ${JSON.stringify(time)}`);
  ok(t.header.event === EVENT && steps > 1000 && !/LabBot/.test(text), 'the recording is of this race, and has no name of the player in it');
  const r = spawnSync('npx', ['tsx', 'src/world/lab/cli.ts', 'replay', file], { cwd: fileURLToPath(new URL('../', import.meta.url)), encoding: 'utf8', timeout: 120000 });
  console.log((r.stdout + r.stderr).trim().split('\n').map(l => '    ' + l).join('\n'));
  ok(r.status === 0, 'the lab drives the same race from the recording, step for step');
  await G(() => window.__micar.record(false));
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 5).join(' | ') : ''));
  console.log('PASS');
} catch (e) { console.error(String(e?.stack || e)); if (errs.length) console.error(errs.slice(0, 8).join('\n')); code = 1; } finally { await browser.close(); }
process.exit(code);
