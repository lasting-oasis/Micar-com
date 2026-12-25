// Smoke test for loading (MW-25), against a running server started as for strip.smoke.mjs. A new guest goes through all ten
// circuits three times, by their portals, and back to the hub each time: ten the first time, then twenty more. It prints how
// long each took cold and warm (world/loadMarks.ts), and holds that the way in stays light, that a circuit asks for its two
// files once in a visit, that no shader is built after the first circuit, and that what the graphics card, the audio and the
// heap hold does not grow with the twenty, nor the time a frame takes. Then it takes files away: a circuit without its model is raced on the
// plain road, one without its data leaves the driver where they are and comes when they try again. And it keeps files back,
// on a phone held sideways: what the driver is told meanwhile, in a ring and in the warm-up too, the ways out, a pause, and
// what is given up when. On a desktop, a circuit that is there already is entered without a word.
//   BASE=http://localhost:3123/ [SLOW=1] pnpm --filter @micar/sim exec node e2e/load.smoke.mjs
// SLOW=1: the circuits over a slow phone line (1.6 Mbit/s, 150 ms). Exits 1 on any failed assertion or page error.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';

const BASE = (process.env.BASE || 'http://localhost:3123/').replace(/\/?$/, '/'), SLOW = process.env.SLOW === '1', W = 2, WARM = [-95, 12]; // (the warm-up's ring: world/strip/warmup.ts)
const src = (f) => JSON.parse(readFileSync(new URL('../' + f, import.meta.url))), HUB = src('src/world/strip/hub.json'), IDS = src('src/world/strip/tracks.json').tracks.map(t => t.id);
const errs = [], ok = (c, m) => { if (!c) throw new Error('ASSERT: ' + m); console.log('ok  ' + m); };
const at = (a, p) => { const s = [...a].sort((x, y) => x - y); return Math.round(s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)]); };
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

async function visitor(name, view = { viewport: { width: 480, height: 270 } }) {
  const ctx = await browser.newContext(view), p = await ctx.newPage(), cdp = await ctx.newCDPSession(p), asked = []; p.setDefaultTimeout(180000);
  p.on('pageerror', e => errs.push(name + ': ' + e.message));
  p.on('response', async r => { const u = new URL(r.url()); if (u.origin !== new URL(BASE).origin || u.pathname.startsWith('/socket.io')) return; const f = { path: u.pathname, bytes: 0 }; asked.push(f); f.bytes = (await r.request().sizes().catch(() => null))?.responseBodySize ?? 0; });
  await p.addInitScript(() => {
    try { localStorage.clear(); localStorage.setItem('cds.graphics', 'low'); } catch {}
    window.__nodes = 0; const A = BaseAudioContext.prototype; for (const k of Object.getOwnPropertyNames(A)) if (/^create/.test(k) && !/Buffer$|Wave$/.test(k)) { const o = A[k]; A[k] = function (...a) { window.__nodes++; return o.apply(this, a); }; }
  });
  await p.goto(BASE + 'strip', { waitUntil: 'domcontentloaded' }); await p.fill('input[type=text], input:not([type])', name); await p.getByRole('button', { name: /Race as guest/i }).click();
  await p.waitForFunction(() => window.__micar?.money() === 500, null, { polling: 100 }); await p.waitForSelector('[aria-label="Rental counter"]'); const entry = asked.map(f => ({ ...f }));
  await p.evaluate(() => window.__micar.rent('ronin')); await p.waitForFunction(() => window.__micar.drive(), null, { polling: 500 }); await p.waitForTimeout(3000);
  const E = (f, a) => p.evaluate(f, a), stand = async (x, z) => { await E(([x, z]) => window.__micar.place(x, z), [x * W, z * W]); await p.waitForTimeout(500); }, go = async (x, z) => { await stand(x, z); await p.keyboard.press('Enter'); };
  const home = async id => { const t = await (await fetch(BASE + 'strip/tracks/' + id + '.json')).json(); return [t.return[0] + t.offset[0], t.return[1] + t.offset[1]]; };
  return { p, ctx, asked, entry, E, go, stand, home,
    enter: id => go(...HUB.portals[id]),
    back: async id => { await go(...await home(id)); await p.waitForFunction(() => !window.__micar.circuit(), null, { polling: 100 }); },
    /** where the car is: the circuits lie 8 km apart, the hub round 0, 0 */
    on: () => E(W => { const q = window.__micar.pose(); return Math.hypot(q.x, q.z) > 3000 * W ? 'circuit' : 'hub'; }, W),
    /** waits for the message to be `txt` ('' none) */
    says: (txt, ms = 15000) => p.waitForFunction(t => (document.querySelector('[data-banner]')?.textContent ?? '') === t, txt, { timeout: ms, polling: 50 }).catch(async () => { throw new Error(`ASSERT: the page says '${txt}' (it says '${await E(() => document.querySelector('[data-banner]')?.textContent ?? '')}')`); }),
    /** from now on, every message that was up, also one that was there for a single frame */
    watch: () => E(() => { const seen = window.__lines = [], see = () => { for (const e of document.querySelectorAll('[data-banner], [data-wait]')) if (e.textContent !== seen.at(-1)) seen.push(e.textContent); }; new MutationObserver(see).observe(document.body, { subtree: true, childList: true, characterData: true }); see(); }),
    /** keeps a circuit's file back until it is let go; `n`: how often it was asked for */
    hold: async file => { let go; const held = new Promise(r => { go = r; }), url = '**/strip/tracks/' + file + '*', h = { n: 0, free: () => { go(); return p.unroute(url); } }; await p.route(url, async r => { h.n++; await held; await r.continue().catch(() => {}); }); return h; },
    line: () => cdp.send('Network.enable').then(() => cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 2e5, uploadThroughput: 1e5 })),
    /** how long a frame takes here (ms), as the quickest quarter of forty has it: what else the machine is busy with makes frames longer, never shorter */
    beat: () => E(() => new Promise(r => { const t = []; let was = 0; const see = now => { if (was) t.push(now - was); was = now; if (t.length < 40) requestAnimationFrame(see); else r(t.sort((a, b) => a - b)[9]); }; requestAnimationFrame(see); })),
    held: async () => { await cdp.send('HeapProfiler.collectGarbage'); const h = await cdp.send('Runtime.getHeapUsage'); return { ...await E(() => ({ ...window.__micar.held(), audio: window.__nodes })), heapMB: +((h.usedSize + (h.backingStorageSize ?? 0)) / 1e6).toFixed(1) }; } };
}

try {
  const v = await visitor('LoadBot'), sent = v.entry.reduce((a, f) => a + f.bytes, 0) / 1e6;
  console.log(`the way in: ${v.entry.length} files, ${sent.toFixed(2)} MB`); ok(sent < 3, 'the way to the counter is under 3 MB');
  if (SLOW) await v.line();
  const held = [], beats = Object.fromEntries(IDS.map(id => [id, []]));
  for (const tour of [1, 2, 3]) {
    for (const [i, id] of IDS.entries()) {
      const n = v.asked.length; await v.enter(id); await v.p.waitForFunction(id => { const l = window.__micar.loads().at(-1); return l?.what === id && l.at.dressed !== undefined; }, id, { polling: 100 });
      const l = await v.E(() => window.__micar.loads().at(-1)), files = v.asked.slice(n), c = await v.E(() => window.__micar.circuit());
      if (l.failed.length || c?.id !== id || !c.asphaltMap || l.warm !== (tour > 1)) ok(false, `${id} up with its pictures, tour ${tour} (${JSON.stringify(l)})`);
      if (tour > 1 ? files.length : i && files.length !== 2) ok(false, `${id} asks for ${tour > 1 ? 'nothing' : 'its two files'}, tour ${tour} (${files.map(f => f.path)})`);
      beats[id].push(await v.beat()); console.log(`${tour} ${id.padEnd(12)} road ${Math.round(l.at.drivable)} ms, model ${Math.round(l.at.model)}, dressed ${Math.round(l.at.dressed)}, longest frame ${Math.round(l.longest)}, then ${beats[id].at(-1).toFixed(1)}; ${files.length} files`);
      await v.back(id); if (tour === 1 && i === 0) held.push(await v.held());
    }
    held.push(await v.held());
  }
  const [one, first, , last] = held, more = k => last[k] - first[k], all = await v.E(() => window.__micar.loads()); console.log('after one circuit, one tour, two, three:', JSON.stringify(held));
  for (const warm of [false, true]) { const g = all.filter(l => l.warm === warm); console.log(`${warm ? 'warm' : 'cold'} (${g.length}): dressed p50 ${at(g.map(l => l.at.dressed), .5)} ms, p95 ${at(g.map(l => l.at.dressed), .95)} ms; longest frame p50 ${at(g.map(l => l.longest), .5)}, p95 ${at(g.map(l => l.longest), .95)}`); }
  ok(all.length === 30, 'thirty circuits came, each with its pictures; after the first time without asking for a file');
  ok(last.programs === one.programs, `no shader is built after the first circuit (${one.programs}, then ${last.programs})`);
  // a body style first seen in the hub's traffic is kept, and names over cars come and go: a few either way. One thing left behind at each change would be twenty
  ok(more('audio') === 0 && ['geometries', 'textures'].every(k => more(k) < 2 * IDS.length), `twenty more changes leave nothing behind each time (geometries ${more('geometries')} more, textures ${more('textures')}, audio nodes ${more('audio')})`);
  ok(more('heapMB') < 3, `nor memory (${first.heapMB} MB, then ${last.heapMB})`);
  const slower = Object.values(beats).map(b => b[2] / Math.min(b[0], b[1])).sort((a, b) => a - b), mid = (slower[4] + slower[5]) / 2; ok(mid < 1.3, `and a frame takes no longer than on the visits before (${mid.toFixed(2)} times as long in the middle of the ten, ${slower[0].toFixed(2)} to ${slower[9].toFixed(2)})`);
  // as wide as a desktop, which has room for the waiting line and the Enter prompt at once (and low: there are no more pixels to draw than need be)
  await v.p.setViewportSize({ width: 1100, height: 260 }); await v.p.waitForTimeout(500); await v.watch(); await v.enter(IDS[0]); await v.p.waitForFunction(id => window.__micar.circuit()?.id === id, IDS[0], { polling: 50 }); await v.p.waitForTimeout(500);
  const lines = await v.E(() => window.__lines); ok(!lines.length, `a circuit that is there already is entered without a word, not even for one frame (${lines.join(' | ') || 'nothing was said'})`);
  await v.ctx.close();

  // both files are away from the start: a car that comes near the gate asks for the two together, and a model that has come once is kept
  const u = await visitor('LostBot'), id = 'monza', data = '**/strip/tracks/' + id + '.json*'; let tries = 0; await u.p.route('**/strip/tracks/' + id + '.glb*', r => r.abort()); await u.p.route(data, r => { tries++; return r.abort(); }); await u.enter(id);
  await u.p.waitForFunction(() => window.__micar.loads().at(-1)?.failed.includes('data')); ok(!(await u.E(() => window.__micar.circuit())), 'without its data a circuit is not entered');
  await u.p.waitForTimeout(5000); ok(tries <= 2, `a car that stands at its gate does not go on asking (${tries} requests: coming there, and Enter)`);
  await u.p.unroute(data); await u.enter(id); await u.p.waitForFunction(() => window.__micar.loads().at(-1)?.failed.includes('model')); ok(true, 'tried again, it is; and its model may be missing');
  // (a drag has no start lights: its count goes where the messages do. One race a visitor: another begun in the middle of it would send the guest's rental back)
  await u.go(...await u.home(id)); await u.p.waitForTimeout(500); ok(await u.on() === 'hub', 'and is left again');
  await u.E(() => { window.__said = []; const see = () => { const t = document.querySelector('[data-banner]')?.textContent ?? ''; if (t !== window.__said.at(-1)?.t) window.__said.push({ t, at: performance.now() }); requestAnimationFrame(see); }; see(); window.__micar.startEvent('royal_drag'); });
  await u.p.waitForFunction(() => window.__said.some(s => s.t === '3'), null, { polling: 100 }); const words = await u.E(() => window.__said), gone = words.findIndex(s => s.t === 'The scenery did not load. You can race without it.'), read = gone < 0 ? 0 : words[gone + 1].at - words[gone].at;
  ok(read > 2000, `a drag there says that the scenery is missing long enough to be read, before it counts (${Math.round(read)} ms; ${words.map(s => s.t).join(' | ')})`);
  await u.p.waitForFunction(() => window.__micar.event()?.state === 'race', null, { polling: 100 }); ok(!(await u.E(() => window.__micar.circuit())), 'the race starts on the plain road');
  await u.ctx.close();

  // files that are kept back: the driver is told, may change their mind, and a pause made meanwhile holds
  const w = await visitor('WaitBot', { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true }), LINE = 'Loading the circuit…', LATE = 'The scenery is still on its way. You can race without it.', button = w.p.locator('[data-prompt]'), event = () => w.E(() => window.__micar.event());
  const road = await w.hold('spa.json'); await w.enter('spa'); await w.says(LINE); ok(await button.count() === 0, 'a circuit on its way is said at its gate, which does not offer it again');
  await w.says('Could not load the circuit', 25000); ok(await w.on() === 'hub' && road.n === 1, `a road that is never answered is given up (asked for ${road.n} time)`);
  await road.free(); await w.enter('spa'); await w.p.waitForFunction(() => window.__micar.circuit()?.id === 'spa', null, { polling: 100 }); ok(true, 'and asked for anew by the next Enter'); await w.back('spa');
  const model = await w.hold('monaco.glb'); await w.E(() => window.__micar.startEvent('harbour_gp')); await w.says(LINE); await w.p.waitForFunction(W => window.__micar.pose().x > 3000 * W, W, { polling: 50 }); await w.stand(...await w.home('monaco'));
  await button.waitFor({ timeout: 5000 }); ok(/paddock/i.test(await button.textContent()), 'on a phone the ring back to the paddock has its button while a race waits for its scenery');
  const row = w.p.locator('[data-wait]'); await row.waitFor({ timeout: 2000 }); const [pill, line, tap] = await Promise.all(['[data-car-panel]', '[data-wait]', '[data-prompt]'].map(q => w.p.locator(q).boundingBox()));
  ok(await row.textContent() === LINE && line.y >= pill.y + pill.height && line.y + line.height <= tap.y, `and over it, clear of it and of the fuel gauge, it says what is loading (${Math.round(line.y)} to ${Math.round(line.y + line.height)} px down)`); await button.tap(); await w.says('');
  ok(await w.on() === 'hub' && await row.count() === 0 && await w.p.getByRole('button', { name: 'Races', exact: true }).isVisible(), 'and takes the driver out of it: nothing is loading any more, and the race menu is there');
  await model.free(); await w.p.waitForTimeout(1500); ok(!await event() && await w.on() === 'hub', 'what comes after that begins no race');
  const far = await w.hold('interlagos.json'); await w.stand(...WARM); await button.tap(); await w.says('Full throttle to the white line'); await w.E(() => window.__micar.startEvent('lagoons_sprint')); await row.waitFor({ timeout: 3000 }); await button.waitFor({ timeout: 5000 }); ok(await row.textContent() === LINE && /warm-up/i.test(await button.textContent()), 'a race picked in the warm-up ends it and is said to be loading, over the button of the ring the car still stands in');
  const slow = await w.hold('suzuka.json'); await w.enter('suzuka'); await w.says(LINE); await w.enter('spa'); await w.p.waitForFunction(() => window.__micar.circuit()?.id === 'spa', null, { polling: 100 });
  await slow.free(); await w.p.waitForTimeout(1500); ok(await w.E(() => window.__micar.circuit()?.id) === 'spa', 'a road that comes after the driver has gone through another gate moves nobody'); await w.back('spa'); await far.free();
  const late = await w.hold('cota.glb'); await w.E(() => window.__micar.startEvent('lonestar_gp')); await w.says(LINE); await w.p.keyboard.press('Escape'); const card = w.p.locator('[aria-label="Paused"]'); await card.waitFor();
  // (a guest's rental goes back with "Leave race": it must not come up where another button was a moment ago)
  const offers = () => card.getByRole('button').evaluateAll(all => all.map(b => b.textContent + ' ' + Math.round(b.getBoundingClientRect().y)).join(' | ')), had = await offers(); await w.says(LATE, 20000); await w.p.waitForTimeout(3000); const has = await offers();
  ok(!await event() && has === had, `scenery is waited for only so long; and a race whose driver paused meanwhile waits for them: their card has the buttons it had, where it had them (${had}; then ${has})`);
  await card.getByRole('button', { name: 'Resume' }).tap(); await card.waitFor({ state: 'detached' }); await w.p.waitForFunction(() => window.__micar.event()?.state === 'count', null, { timeout: 3000, polling: 50 }); await w.says(LATE, 1000); ok(true, 'back at the wheel they are on the grid, and are told that the scenery is late'); await w.p.waitForFunction(() => window.__micar.event()?.state === 'race', null, { polling: 100 }); ok(true, 'and it counts'); await late.free();
  await w.ctx.close(); ok(!errs.length, 'no page errors ' + errs.slice(0, 3).join(' | '));
} catch (e) { console.error(String(e?.message ?? e), errs.slice(0, 5)); process.exitCode = 1; } finally { await browser.close(); }
