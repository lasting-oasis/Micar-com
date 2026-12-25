// What a car touches, in the page itself: a guest's coupe is put on the road of a circuit, on a kerb, on grass, in gravel and against the wall,
// and driven off from rest; the sound beds, the tyre marks and the speed must be those of what is there, and with all that on it a frame in the
// shape of a phone's must stay inside its budget. The lab must find the same ground and the same wall when it drives the recording of it, and R
// puts the car back on the road. Against a running server started as for strip.smoke.mjs. The places are read from the circuit's own file.
//   BASE=http://localhost:3123/ pnpm --filter @micar/sim exec node e2e/ground.smoke.mjs
// Exits 1 on any failed assertion or page error.
import { chromium } from 'playwright';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const BASE = (process.env.BASE || 'http://localhost:3123/').replace(/\/?$/, '/'), EVENT = 'ardennes_gp', TRACK = 'spa';
const OUT = fileURLToPath(new URL('./out/', import.meta.url)); mkdirSync(OUT, { recursive: true });
const W = 2; // render units per metre (world/units.ts WORLD_PER_M)
const errs = [];
const ok = (c, m) => { if (!c) throw new Error('ASSERT: ' + m); console.log('ok  ' + m); };

// the circuit's centreline, and the longest stretch on the right of it of a kerb, of gravel and of neither (grass)
const T = await (await fetch(`${BASE}strip/tracks/${TRACK}.json`)).json(), half = T.centre.width / 2, line = [...T.centre.pts, T.centre.pts[0]], cum = [0];
for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
const LAP = cum[cum.length - 1], long = ([a, b]) => (b - a + LAP) % LAP, longest = rs => rs.reduce((x, r) => (long(r) > long(x) ? r : x));
/** a place beside the line at `s`, `d` metres to the right of it, as __micar.place takes it */
const at = (s, d) => { let i = 1; while (cum[i] < s) i++; const [ax, az] = line[i - 1], [bx, bz] = line[i], L = cum[i] - cum[i - 1], tx = (bx - ax) / L, tz = (bz - az) / L, k = s - cum[i - 1]; return [(ax + tx * k - tz * d + T.offset[0]) * W, (az + tz * k + tx * d + T.offset[1]) * W, Math.atan2(tx, tz) + Math.PI]; };
const [, kerbs] = T.ground.kerb, [, gravel] = T.ground.gravel, taken = [...kerbs, ...gravel].sort((a, b) => a[0] - b[0]);
const free = longest(taken.map((r, i) => [r[1], taken[(i + 1) % taken.length][0]]).filter(([a, b]) => a < b)), K = longest(kerbs), V = longest(gravel), TYRES = .84;
const places = { road: at(free[0] + 5, 0), grass: at(free[0] + 5, half + 2.2), kerb: at(K[0] + 1, half + .4 - TYRES), gravel: at(V[0] + 1, half + 2.2), wall: at(free[0] + 5, half + 2.95) };

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let code = 0;
try {
  const g = await (await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1 })).newPage(); g.setDefaultTimeout(60000);
  await g.addInitScript(() => { try { localStorage.clear(); localStorage.setItem('cds.graphics', 'low'); } catch {} });
  g.on('console', m => { if (m.type() === 'error' && !/ERR_TUNNEL_CONNECTION_FAILED|ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED/.test(m.text())) errs.push('console.error: ' + m.text()); });
  g.on('pageerror', e => errs.push('pageerror: ' + e.message));
  const G = (fn, arg) => g.evaluate(fn, arg), until = (fn, timeout = 120000, polling = 250) => g.waitForFunction(fn, null, { timeout, polling }).then(() => true, () => false);

  await g.goto(BASE + 'strip', { waitUntil: 'domcontentloaded' });
  await g.fill('input[type=text], input:not([type])', 'GroundBot');
  await g.getByRole('button', { name: /Race as guest/i }).click();
  await g.waitForFunction(() => !!window.__micar, null, { timeout: 120000 });
  await g.waitForFunction(() => window.__micar.money() === 500, null, { timeout: 30000 });
  await g.waitForSelector('[aria-label="Rental counter"]', { timeout: 90000 });
  ok(await G(() => window.__micar.rent('ronin')), 'rented the coupe');
  ok(await until(() => window.__micar.drive(), 90000, 1000), 'in the rental');
  ok(await G(id => window.__micar.startEvent(id), EVENT), `started ${EVENT}`);
  ok(await until(() => window.__micar.event()?.state === 'race', 180000), 'the race is on');
  await G(() => window.__micar.record());

  const down = new Set(), hold = async (...keys) => { for (const k of down) if (!keys.includes(k)) { await g.keyboard.up(k); down.delete(k); } for (const k of keys) if (!down.has(k)) { await g.keyboard.down(k); down.add(k); } };
  /** So many seconds of driving with these keys down (they stay down): the loudest the ground and the scrape were, the marks laid and the speed at the end. */
  const roll = async (name, seconds, ...keys) => {
    const before = await G(() => window.__micar.skidCount()), end = (await G(() => window.__micar.time().ticks)) + seconds * 120; await hold(...keys);
    const r = await G(async end => { const r = { ground: 0, scrape: 0 }; while (window.__micar.time().ticks < end) { const l = window.__micar.audioLevels(); r.ground = Math.max(r.ground, l[5] ?? 0); r.scrape = Math.max(r.scrape, l[6] ?? 0); await new Promise(f => setTimeout(f, 40)); } return { ...r, marks: window.__micar.skidCount(), ...window.__micar.drawn(), speed: window.__micar.pose().speed }; }, end);
    await g.screenshot({ path: `${OUT}ground-${name}.png`, timeout: 120000 }); r.marks -= before; console.log(`    ${name}: ${JSON.stringify(r)}`); return r;
  };
  const off = async (name, seconds) => { await hold(); await G(p => window.__micar.place(...p), places[name]); await g.waitForTimeout(1200); return roll(name, seconds, 'ArrowUp'); };
  const road = await off('road', 3), grass = await off('grass', 3), kerb = await off('kerb', 1.5), gravel = await off('gravel', 3), beside = await off('wall', 4), lean = await roll('lean', 1.5, 'ArrowUp', 'ArrowRight'); await hold();
  ok(road.ground < .002 && road.speed > 10, 'on the road the ground makes no sound');
  ok(grass.ground > .02 && grass.marks > 8 && grass.speed < road.speed, 'grass hisses, takes tracks and holds the car back');
  ok(kerb.ground > .04, 'a kerb rumbles');
  ok(gravel.ground > .02 && gravel.marks > 8 && gravel.speed < grass.speed, 'gravel is heard, takes tracks and holds it back more');
  ok(Math.max(road.scrape, grass.scrape, kerb.scrape, gravel.scrape) < .002 && lean.scrape > .004 * lean.speed && lean.speed > beside.speed / 2, 'steering into the wall is a scrape, louder the faster it goes, and the car drives on along it');
  const most = k => Math.max(...[road, grass, kerb, gravel, beside, lean].map(r => r[k]));
  ok(most('calls') <= 100 && most('triangles') <= 500000, `with the tracks and the dust on it a frame stays inside a phone's budget (${most('calls')} draw calls, ${most('triangles')} triangles)`);
  const file = OUT + 'ground.json'; writeFileSync(file, await G(() => window.__micar.recording())); await G(() => window.__micar.record(false));
  const again = spawnSync('npx', ['tsx', 'src/world/lab/cli.ts', 'replay', file], { cwd: fileURLToPath(new URL('../', import.meta.url)), encoding: 'utf8', timeout: 120000 }); console.log((again.stdout + again.stderr).trim().split('\n').map(l => '    ' + l).join('\n'));
  ok(again.status === 0, 'the lab finds the same ground and the same wall under the same controls, step for step');
  await g.keyboard.press('r'); await g.waitForTimeout(1500);
  const back = await G(() => window.__micar.pose()), near = Math.min(...line.map(([x, z]) => Math.hypot((x + T.offset[0]) * W - back.x, (z + T.offset[1]) * W - back.z))) / W;
  ok(near < half && Math.abs(back.speed) < 1, `R puts it back on the road, stopped (${near.toFixed(1)} m from the middle)`);
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 5).join(' | ') : ''));
  console.log('PASS');
} catch (e) { console.error(String(e?.stack || e)); if (errs.length) console.error(errs.slice(0, 8).join('\n')); code = 1; } finally { await browser.close(); }
process.exit(code);
