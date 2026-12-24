// Smoke test for loading (MW-25), against a running server started as for strip.smoke.mjs. A new guest goes through all ten
// circuits three times, by their portals, and back to the hub each time: ten the first time, then twenty more. It prints how
// long each took cold and warm (world/loadMarks.ts), and holds that the way in stays light, that a circuit asks for its two
// files once in a visit, that no shader is built after the first circuit, and that what the graphics card, the audio and the
// heap hold does not grow with the twenty. Then it takes files away: a circuit without its model is raced on the
// plain road, one without its data leaves the driver where they are and comes when they try again.
//   BASE=http://localhost:3123/ [SLOW=1] pnpm --filter @micar/sim exec node e2e/load.smoke.mjs
// SLOW=1: the circuits over a slow phone line (1.6 Mbit/s, 150 ms). Exits 1 on any failed assertion or page error.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';

const BASE = (process.env.BASE || 'http://localhost:3123/').replace(/\/?$/, '/'), SLOW = process.env.SLOW === '1', W = 2;
const src = (f) => JSON.parse(readFileSync(new URL('../' + f, import.meta.url))), HUB = src('src/world/strip/hub.json'), IDS = src('src/world/strip/tracks.json').tracks.map(t => t.id);
const errs = [], ok = (c, m) => { if (!c) throw new Error('ASSERT: ' + m); console.log('ok  ' + m); };
const at = (a, p) => { const s = [...a].sort((x, y) => x - y); return Math.round(s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)]); };
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

async function visitor(name) {
  const ctx = await browser.newContext({ viewport: { width: 480, height: 270 } }), p = await ctx.newPage(), cdp = await ctx.newCDPSession(p), asked = []; p.setDefaultTimeout(180000);
  p.on('pageerror', e => errs.push(name + ': ' + e.message));
  p.on('response', async r => { const u = new URL(r.url()); if (u.origin !== new URL(BASE).origin || u.pathname.startsWith('/socket.io')) return; const f = { path: u.pathname, bytes: 0 }; asked.push(f); f.bytes = (await r.request().sizes().catch(() => null))?.responseBodySize ?? 0; });
  await p.addInitScript(() => {
    try { localStorage.clear(); localStorage.setItem('cds.graphics', 'low'); } catch {}
    window.__nodes = 0; const A = BaseAudioContext.prototype; for (const k of Object.getOwnPropertyNames(A)) if (/^create/.test(k) && !/Buffer$|Wave$/.test(k)) { const o = A[k]; A[k] = function (...a) { window.__nodes++; return o.apply(this, a); }; }
  });
  await p.goto(BASE + 'strip', { waitUntil: 'domcontentloaded' }); await p.fill('input[type=text], input:not([type])', name); await p.getByRole('button', { name: /Race as guest/i }).click();
  await p.waitForFunction(() => window.__micar?.money() === 500, null, { polling: 100 }); await p.waitForSelector('[aria-label="Rental counter"]'); const entry = asked.map(f => ({ ...f }));
  await p.evaluate(() => window.__micar.rent('ronin')); await p.waitForFunction(() => window.__micar.drive(), null, { polling: 500 }); await p.waitForTimeout(3000);
  const E = (f, a) => p.evaluate(f, a), go = async (x, z) => { await E(([x, z]) => window.__micar.place(x, z), [x * W, z * W]); await p.waitForTimeout(500); await p.keyboard.press('Enter'); };
  return { p, ctx, asked, entry, E, go,
    enter: id => go(...HUB.portals[id]),
    back: async id => { const t = await (await fetch(BASE + 'strip/tracks/' + id + '.json')).json(); await go(t.return[0] + t.offset[0], t.return[1] + t.offset[1]); await p.waitForFunction(() => !window.__micar.circuit(), null, { polling: 100 }); },
    line: () => cdp.send('Network.enable').then(() => cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 2e5, uploadThroughput: 1e5 })),
    held: async () => { await cdp.send('HeapProfiler.collectGarbage'); const h = await cdp.send('Runtime.getHeapUsage'); return { ...await E(() => ({ ...window.__micar.held(), audio: window.__nodes })), heapMB: +((h.usedSize + (h.backingStorageSize ?? 0)) / 1e6).toFixed(1) }; } };
}

try {
  const v = await visitor('LoadBot'), sent = v.entry.reduce((a, f) => a + f.bytes, 0) / 1e6;
  console.log(`the way in: ${v.entry.length} files, ${sent.toFixed(2)} MB`); ok(sent < 3, 'the way to the counter is under 3 MB');
  if (SLOW) await v.line();
  const held = [];
  for (const tour of [1, 2, 3]) {
    for (const [i, id] of IDS.entries()) {
      const n = v.asked.length; await v.enter(id); await v.p.waitForFunction(id => { const l = window.__micar.loads().at(-1); return l?.what === id && l.at.dressed !== undefined; }, id, { polling: 100 });
      const l = await v.E(() => window.__micar.loads().at(-1)), files = v.asked.slice(n), c = await v.E(() => window.__micar.circuit());
      if (l.failed.length || c?.id !== id || !c.asphaltMap || l.warm !== (tour > 1)) ok(false, `${id} up with its pictures, tour ${tour} (${JSON.stringify(l)})`);
      if (tour > 1 ? files.length : i && files.length !== 2) ok(false, `${id} asks for ${tour > 1 ? 'nothing' : 'its two files'}, tour ${tour} (${files.map(f => f.path)})`);
      console.log(`${tour} ${id.padEnd(12)} road ${Math.round(l.at.drivable)} ms, model ${Math.round(l.at.model)}, dressed ${Math.round(l.at.dressed)}, longest frame ${Math.round(l.longest)}; ${files.length} files`);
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
  await v.ctx.close();

  // both files are away from the start: a car that comes near the gate asks for the two together, and a model that has come once is kept
  const u = await visitor('LostBot'), id = 'monza', data = '**/strip/tracks/' + id + '.json*'; let tries = 0; await u.p.route('**/strip/tracks/' + id + '.glb*', r => r.abort()); await u.p.route(data, r => { tries++; return r.abort(); }); await u.enter(id);
  await u.p.waitForFunction(() => window.__micar.loads().at(-1)?.failed.includes('data')); ok(!(await u.E(() => window.__micar.circuit())), 'without its data a circuit is not entered');
  await u.p.waitForTimeout(5000); ok(tries <= 2, `a car that stands at its gate does not go on asking (${tries} requests: coming there, and Enter)`);
  await u.p.unroute(data); await u.enter(id); await u.p.waitForFunction(() => window.__micar.loads().at(-1)?.failed.includes('model')); ok(true, 'tried again, it is; and its model may be missing');
  await u.E(() => window.__micar.startEvent('royal_gp')); await u.p.waitForFunction(() => ['count', 'race'].includes(window.__micar.event()?.state), null, { polling: 100 }); ok(true, 'the race starts on the plain road');
  await u.ctx.close(); ok(!errs.length, 'no page errors ' + errs.slice(0, 3).join(' | '));
} catch (e) { console.error(String(e?.message ?? e), errs.slice(0, 5)); process.exitCode = 1; } finally { await browser.close(); }
