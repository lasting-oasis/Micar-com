// Sound smoke test, in a real browser. Run after `vite build`, against a server of dist/ (BASE, default http://localhost:4173/).
//  1. the built AudioWorklet module loads and the engine model makes sound: an OfflineAudioContext renders one second of it, so no
//     speakers or gesture are needed;
//  2. the whole mix (world/audio.ts) rendered the same way: a rival is louder on its side, off its throttle too, the front tyres sound
//     unlike the rear, one speaker and the quiet room do what they say, and all of it together stays inside its number of nodes. Then a
//     whole drive of a lent car (CAR=tsubasa: another one), with uneven frames: neither the engine nor a rival falls out, and none is cut off with a click.
//     e2e/out/drive-<car>.wav is that drive, for ears;
//  3. one race of a guest's: its rivals are heard, two at most, on the side they are; a pause is silent within half a second; ten
//     restarts leave nothing behind. PART=mix or PART=race runs that one alone.
// Nobody listens here: levels, sides and frequencies stand in for ears.
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const BASE = (process.env.BASE || 'http://localhost:4173/').replace(/\/?$/, '/'), PART = process.env.PART || 'all', CAR = process.env.CAR || 'ronin';
/** nodes with everything on: two rivals, one speaker, the quiet room */ const MOST_NODES = 52;
const ok = (c, m) => { if (!c) throw new Error('ASSERT: ' + m); console.log('ok  ' + m); };
const candidates = readdirSync(new URL('../dist/assets/', import.meta.url)).filter(f => /^engine\.worklet-.*\.js$/.test(f));
if (!candidates.length) { console.error('no engine.worklet chunk in dist/assets: build first'); process.exit(1); }

const facts = {
  engine: { cylinders: 8, layout: 'v', crank: 'cross', displacementL: 5, induction: 'na' },
  exhaust: { layout: 'dual', crossover: 0.25, runnerM: [0.4, 0.4], branchM: [0.7, 0.8], pipeM: 3, pipeDiaMm: 70, muffler: 'chambered', overrunPops: false },
  redline: 7000, basis: { engine: 'derived', exhaust: 'class' },
};
// The same V8 with a turbo, told a boost below zero: once the whistle's phase turned NaN and every sound on the page with it.
const cases = [
  { name: 'V8', facts, params: { rpm: 3000, throttle: 1, load: 1 } },
  { name: 'turbo V8 told boost -0.5', facts: { ...facts, engine: { ...facts.engine, induction: 'turbo' } }, params: { rpm: 3000, throttle: 1, load: 1, boost: -0.5 } },
];
const model = async (browser) => {
  const page = await browser.newPage();
  await page.goto(BASE);
  for (const c of cases) {
    const result = await page.evaluate(async ({ urls, facts, params }) => {
      let lastError = 'no candidate';
      for (const url of urls) {
        try {
          const ctx = new OfflineAudioContext(2, 48000, 48000);
          await ctx.audioWorklet.addModule(url);
          const node = new AudioWorkletNode(ctx, 'micar-engine', { numberOfInputs: 0, outputChannelCount: [2], processorOptions: { facts } });
          for (const [k, v] of Object.entries(params)) node.parameters.get(k).value = v;
          node.connect(ctx.destination);
          const t0 = performance.now();
          const buf = await ctx.startRendering();
          const ms = performance.now() - t0;
          const d = buf.getChannelData(0); let peak = 0, bad = 0;
          for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (!(v <= 1)) bad++; if (v > peak) peak = v; }
          return { url, peak, bad, ms };
        } catch (e) { lastError = String(e); }
      }
      return { error: lastError };
    }, { urls: candidates.map(f => new URL('assets/' + f, BASE).href), facts: c.facts, params: c.params });
    console.log(c.name, JSON.stringify(result));
    if (result.error || !(result.peak > 0.01) || result.bad) { console.error(`engine sound smoke FAILED: ${c.name}`); process.exitCode = 1; continue; }
    console.log(`ok  one second of ${c.name} rendered in ${result.ms.toFixed(0)} ms in Chromium`);
  }
  await page.close();
};

/** The mix, rendered from the sources with the built worklet. */
const mix = async (browser) => {
  const { build } = await import('vite'), entry = new URL('./soundBench.ts', import.meta.url).pathname;
  const out = await build({ configFile: false, root: new URL('..', import.meta.url).pathname, logLevel: 'error', build: { write: false, target: 'es2022', rollupOptions: { input: entry, output: { inlineDynamicImports: true } } } });
  const code = out.output.find(f => f.type === 'chunk' && f.isEntry).code, worklet = candidates.map(f => new URL('assets/' + f, BASE).href);
  const page = await browser.newPage(); page.on('pageerror', e => { throw e; }); await page.goto(worklet[0]); // a page with nothing on it, from the same place
  // of the two built files one is the worklet and one only names it: the bench's own copy of the name is not on this server
  await page.evaluate(urls => { const add = AudioWorklet.prototype.addModule; AudioWorklet.prototype.addModule = async function () { for (const u of urls) { await add.call(this, u); } }; }, worklet);
  await page.addScriptTag({ content: code, type: 'module' }); await page.waitForFunction(() => window.BENCH);
  const r = await page.evaluate(async (facts) => {
    const { play, car } = window.BENCH, SR = 48000, from = 1.5 * SR, pw = (d, a = from) => { let s = 0; for (let i = a; i < d.length; i++) s += d[i] * d[i]; return s / (d.length - a); }, dB = x => 10 * Math.log10(x + 1e-24), all = r => pw(r.L) + pw(r.R);
    /** where the middle of a noise's energy lies (Hz), 20 to 6000: from every line of its spectrum, as a few of them say something else each time */
    const centre = d => {
      const n = 65536, re = Float64Array.from(d.subarray(from, from + n)), im = new Float64Array(n); let num = 0, den = 0;
      for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) [re[i], re[j]] = [re[j], re[i]]; }
      for (let len = 2; len <= n; len *= 2) for (let h = len / 2, k = 0; k < h; k++) { const a = -2 * Math.PI * k / len, c = Math.cos(a), s = Math.sin(a); for (let i = k; i < n; i += len) { const j = i + h, x = re[j] * c - im[j] * s, y = re[j] * s + im[j] * c; re[j] = re[i] - x; im[j] = im[i] - y; re[i] += x; im[i] += y; } }
      for (let i = Math.ceil(20 * n / SR); i < 6000 * n / SR; i++) { const e = re[i] ** 2 + im[i] ** 2; num += e * i * SR / n; den += e; } return num / den;
    };
    const out = { bad: 0, nodes: 0 }, go = async o => { const r = await play({ facts, V: car(), ...o }); out.bad += r.bad; out.nodes = Math.max(out.nodes, r.nodes); return r; }, quiet = { volEngine: 0 };
    const rival = (pan, more) => ({ id: 1, x: -10 * pan / .85, z: Math.sqrt(100 - (10 * pan / .85) ** 2), vx: 0, vz: 0, engine: null, rpm: 5200, load: 1, ...more }), one = c => ({ vols: quiet, cars: [c], secs: 2.5 });
    const sides = async pan => { const r = await go(one(rival(pan))); return dB(pw(r.R)) - dB(pw(r.L)); }; out.far = await sides(.85); out.near = await sides(.4); out.left = await sides(-.4);
    // two cars side by side on their brakes, 2.5 m apart at 30 m/s (and this V8 is the quietest of thirty engines): what the right ear has of the rival, what of the wind, and what the two ears of it all
    const side = [{ id: 1, x: -2.5, z: 0, vx: 0, vz: 0, engine: null, rpm: 5500, load: 0 }], braking = { u: 30, rpm: 5500 }; out.coasting = dB(pw((await go({ vols: quiet, cars: side })).R)); out.wind = dB(pw((await go({ vols: quiet, V: car(braking) })).R)); const pass = await go({ V: car(braking), cars: side }); out.pass = dB(pw(pass.R)) - dB(pw(pass.L));
    const wide = await go(one(rival(.85))), mono = await go({ ...one(rival(.85)), vols: { ...quiet, mono: true } }); out.mono = dB(all(mono)) - dB(all(wide)); out.same = mono.L.every((v, i) => v === mono.R[i]);
    const hum = await go(one(rival(0, { engine: 'electric' }))); out.hum = dB(all(hum)) - dB(all(await go(one(rival(0)))));
    const tyre = async (only, V) => centre((await go({ vols: quiet, only, secs: 3, V: car(V) })).L); out.scrub = await tyre('ftg', { u: 25, delta: .35 }); out.slide = await tyre('rtg', { u: 20, hand: true }); out.lock = await tyre('ftg', { u: 25, brk: 1, spinF: 1 });
    for (const [k, night] of [['day', false], ['night', true]]) { const l = []; for (const V of [{ rpm: 2500, thr: 0 }, { rpm: 6500, thr: 1, Fdrive: 1e5 }]) l.push(dB(all(await go({ vols: { night }, V: car({ ...V, redline: 7000 }) })))); out[k] = l; }
    await go({ vols: { night: true, mono: true }, V: car({ u: 25, delta: .35, rpm: 5000, thr: 1 }), cars: [rival(.85), rival(-.4, { id: 2 }), rival(0, { id: 3, z: 40 })] });
    return out;
  }, facts);
  console.log('mix', JSON.stringify(r, (_, v) => typeof v === 'number' ? Math.round(v * 10) / 10 : v));
  ok(r.far >= 15 && r.near >= 5.5 && r.left <= -5.5, `a rival is heard on its side: ${r.far.toFixed(1)} dB between the ears far to the right, ${r.near.toFixed(1)} a little to it, ${r.left.toFixed(1)} a little to the left`);
  ok(r.coasting >= r.wind + 1.5 && r.pass >= 1.8, `off its throttle a rival beside one at 30 m/s is ${(r.coasting - r.wind).toFixed(1)} dB over the wind, and on its side: with one's own car coasting as well ${r.pass.toFixed(1)} dB between the ears`);
  ok(r.mono >= -3 && r.same, `one speaker plays both sides and loses ${(-r.mono).toFixed(1)} dB of it at most`);
  ok(Math.abs(r.hum) <= 12, `an electric rival hums, ${r.hum.toFixed(1)} dB against one with an engine`);
  ok(r.slide >= 1.6 * r.scrub && r.lock >= 1.6 * r.scrub, `tyres: the front running wide around ${r.scrub.toFixed(0)} Hz, the rear stepping out around ${r.slide.toFixed(0)}, locked around ${r.lock.toFixed(0)}`);
  ok(Math.abs(r.night[1] - r.day[1]) <= 1.5 && r.day[1] - r.day[0] - (r.night[1] - r.night[0]) >= 5, `the quiet room: flat out ${(r.night[1] - r.day[1]).toFixed(1)} dB, and ${(r.day[1] - r.day[0]).toFixed(1)} dB between coasting and flat out made ${(r.night[1] - r.night[0]).toFixed(1)}`);
  ok(r.nodes <= MOST_NODES, `everything on takes ${r.nodes} nodes (at most ${MOST_NODES})`);
  ok(r.bad === 0, 'no sample is out of range or not a number');
  const d = await page.evaluate(async key => {
    const SR = 48000, { lap } = window.BENCH, dB = x => 10 * Math.log10(x + 1e-24);
    /** How much quieter the quietest 5 ms are than the loudest of the 60 before them and of the 60 after (dB), and the sharpest corner of the wave against those of the 5 ms on either side of it: from `from` (s) on. */
    const flaws = ({ L, R }, from) => {
      const P = SR / 200, lev = []; for (let a = 0; a + P <= L.length; a += P) { let s = 0; for (const d of [L, R]) for (let i = a; i < a + P; i++) s += d[i] * d[i]; lev.push(dB(s / P / 2)); }
      let hole = 0, click = 0; for (let k = Math.ceil(from * 200); k < lev.length - 13; k++) hole = Math.max(hole, Math.min(Math.max(...lev.slice(k - 12, k)), Math.max(...lev.slice(k + 1, k + 13))) - lev[k]);
      for (const d of [L, R]) { const at = i => d[i] - 2 * d[i - 1] + d[i - 2], H = P; let s = 0; for (let i = 2; i < 2 * H + 2; i++) s += at(i) ** 2; for (let i = H + 2; i < d.length - H; i++) { if (i > from * SR) click = Math.max(click, Math.abs(at(i)) / Math.sqrt((s - at(i) ** 2) / (2 * H) + 1e-14)); s += at(i + H) ** 2 - at(i - H) ** 2; } }
      return { hole, click };
    };
    const all = await lap(key), own = await lap(key, { volWorld: 0, volFx: 0 }, 'none'), others = await lap(key, { volEngine: 0, volFx: 0 }, 'none'); let top = 0; for (const c of [all.L, all.R]) for (const v of c) top = Math.max(top, Math.abs(v));
    const pcm = new Int16Array(all.L.length * 2); for (let i = 0; i < all.L.length; i++) { pcm[2 * i] = all.L[i] / top * 29000; pcm[2 * i + 1] = all.R[i] / top * 29000; } let text = ''; const b = new Uint8Array(pcm.buffer); for (let i = 0; i < b.length; i += 32768) text += String.fromCharCode(...b.subarray(i, i + 32768));
    return { own: flaws(own, .3), others: flaws(others, 2.2), bad: all.bad + own.bad + others.bad, shifts: all.shifts.length, secs: all.L.length / SR, wav: btoa(text) };
  }, CAR);
  const pcm = Buffer.from(d.wav, 'base64'), head = Buffer.alloc(44), dir = new URL('./out/', import.meta.url); head.write('RIFF'); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVEfmt ', 8); [[16, 16], [24, 48000], [28, 192000], [40, pcm.length]].forEach(([at, v]) => head.writeUInt32LE(v, at)); [[20, 1], [22, 2], [32, 4], [34, 16]].forEach(([at, v]) => head.writeUInt16LE(v, at)); head.write('data', 36);
  mkdirSync(dir, { recursive: true }); writeFileSync(new URL(`drive-${CAR}.wav`, dir), Buffer.concat([head, pcm]));
  ok(d.own.hole < 20 && d.others.hole < 20 && d.bad === 0, `${d.secs} seconds at the wheel of the ${CAR} with uneven frames and ${d.shifts} gear changes: the engine never falls out (at its quietest 5 ms are ${d.own.hole.toFixed(1)} dB under what is round them, under 20 allowed), nor do the rivals (${d.others.hole.toFixed(1)})`);
  ok(d.others.click < 7, `and no rival is cut off with a click: the sharpest corner of the wave is ${d.others.click.toFixed(1)} times those round it (under 7 allowed)`); await page.close();
};

/** In the page, before any of its own code: what feeds which node, which sources play, and what reaches the speakers. */
const spy = () => {
  const B = BaseAudioContext.prototype, N = AudioNode.prototype, { createChannelSplitter, createAnalyser, createDelay } = B, { connect, disconnect } = N, fed = new Map(), playing = new Set(), lasting = new Set(), /** each rival's place between the ears, and what is heard of what goes in there */ each = new Map();
  /** `hushed`: when the page last called off what a sound was still to do (to end it now, or to go on after a pause); `loudAt`: when anything louder than -80 dB last came out (s, the output's clock); `gap`: the longest time nobody looked */
  const S = window.__sound = { made: 0, hushed: 0, loudAt: 0, last: null, gap: 0, most: { nodes: 0, voices: 0, bad: 0, looks: 0 } }; let ctx, ears = null, setup = false, looked = Infinity;
  for (const k of Object.getOwnPropertyNames(B)) if (/^create/.test(k)) { const f = B[k]; B[k] = function (...a) { const n = f.apply(this, a); if (n instanceof AudioNode) { S.made++; if (setup) lasting.add(n); } return n; }; }
  window.AudioContext = class extends AudioContext { constructor(...a) { super(...a); ctx = this; setup = true; setTimeout(() => { setup = false; }, 0); } }; // what is made together with it stays
  window.AudioWorkletNode = class extends AudioWorkletNode { constructor(...a) { super(...a); S.made++; lasting.add(this); } };
  const listen = () => { const split = createChannelSplitter.call(ctx, 2); ears = { split, sides: [0, 1].map(i => [0, 1, 2, 3].map(k => { const w = createDelay.call(ctx, 2), a = createAnalyser.call(ctx); a.fftSize = 32768; w.delayTime.value = k * .65; connect.call(split, w, i); connect.call(w, a); return a; })) }; };
  N.connect = function (to, ...r) { if (to instanceof StereoPannerNode) { const e = createAnalyser.call(ctx); e.fftSize = 32768; connect.call(this, e); each.set(to, e); } if (to === ctx?.destination) { if (!ears) listen(); connect.call(this, ears.split); } if (to instanceof AudioNode) fed.set(to, (fed.get(to) ?? new Set()).add(this)); return connect.call(this, to, ...r); };
  N.disconnect = function (...to) { for (const [n, from] of fed) if (!to.length || to[0] === n) from.delete(this); if (to[0] === ctx?.destination) disconnect.call(this, ears.split); return disconnect.apply(this, to); };
  for (const C of [AudioScheduledSourceNode, AudioBufferSourceNode]) { const start = C.prototype.start; C.prototype.start = function (...a) { playing.add(this); this.addEventListener('ended', () => playing.delete(this)); return start.apply(this, a); }; }
  const cancel = AudioParam.prototype.cancelScheduledValues; AudioParam.prototype.cancelScheduledValues = function (...a) { S.hushed = ctx.currentTime; return cancel.apply(this, a); }; // the first thing a hush does (audio.ts silence), and coming back from one
  // ten looks a second, as many as the page's frames leave room for. A node counts while something that plays feeds it; each look sees the last .68 s of what came out, and after a slow frame as far back as the look before it: up to 2.6 s
  setInterval(() => {
    if (!ears || !window.__micar) return; const now = ctx.currentTime, d = new Float32Array(32768), here = new Set(), lives = n => lasting.has(n) || playing.has(n) || [...fed.get(n) ?? []].some(lives), walk = n => { for (const f of fed.get(n) ?? []) if (!here.has(f) && lives(f)) { here.add(f); walk(f); } }; walk(ctx.destination);
    let bad = 0; const side = ears.sides.map(late => { let s = 0; for (const [k, a] of late.entries()) if (!k || now - looked > .6 * k) { a.getFloatTimeDomainData(d); d.forEach((v, i) => { if (!(Math.abs(v) <= 1)) bad++; else { if (!k) s += v * v; if (Math.abs(v) > 1e-4) S.loudAt = Math.max(S.loudAt, now - k * .65 - (d.length - i) / ctx.sampleRate); } }); } return 10 * Math.log10(s / d.length + 1e-24); });
    const next = n => { for (const [to, from] of fed) if (from.has(n)) return to; }, rivals = []; for (const [n, e] of each) if (!here.has(n)) each.delete(n); else { let s = 0, g = 1; e.getFloatTimeDomainData(d); for (const v of d) s += v * v; for (let q = next(n); q && q !== ctx.destination; q = next(q)) g *= q.gain?.value ?? 1; rivals.push(10 * Math.log10(g * g * s / d.length + 1e-24)); }
    const l = { t: now, nodes: here.size, playing: playing.size, made: S.made, side, rivals, hushed: S.hushed, loudAt: S.loudAt, voices: window.__micar.audioVoices?.() ?? [], levels: window.__micar.audioLevels() }, m = S.most;
    S.gap = Math.max(S.gap, now - looked); looked = now; l.gap = S.gap; S.last = l; m.nodes = Math.max(m.nodes, l.nodes); m.voices = Math.max(m.voices, l.voices.length); m.bad += bad; m.looks++;
  }, 100);
};
/** A guest's race, on the real page. */
const race = async (browser) => {
  const ctx = await browser.newContext({ viewport: { width: 640, height: 360 } }), g = await ctx.newPage(), errs = []; g.setDefaultTimeout(60000);
  await g.addInitScript(() => { try { localStorage.clear(); localStorage.setItem('cds.graphics', 'low'); } catch { /* blocked */ } }); await g.addInitScript(spy);
  g.on('console', m => { if (m.type() === 'error' && !/ERR_TUNNEL_CONNECTION_FAILED|ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED/.test(m.text())) errs.push('console.error: ' + m.text()); }); g.on('pageerror', e => errs.push('pageerror: ' + e.message));
  const G = (f, a) => g.evaluate(f, a), till = (f, ms = 60000) => g.waitForFunction(f, null, { timeout: ms, polling: 50 }).then(() => true, () => false);
  /** the first look at the sound of which `f` holds; null: none in `ms` */
  const heard = async (f, ms = 60000) => { for (const end = Date.now() + ms; Date.now() < end; await g.waitForTimeout(100)) { const l = await G(() => window.__sound.last); if (l && f(l)) return l; } return null; };
  const two = l => l.voices.length === 2, paused = async () => { await G(() => { Object.assign(window.__sound, { last: null, gap: 0, hushed: 0 }); }); await g.keyboard.press('Escape'); await g.waitForSelector('text=Paused', { timeout: 30000 }); return heard(l => l.hushed > 0 && l.t > l.hushed + 1.2, 20000); };
  await g.goto(BASE + 'strip', { waitUntil: 'domcontentloaded' }); await g.fill('input[type=text], input:not([type])', 'SoundBot'); await g.getByRole('button', { name: /Race as guest/i }).click();
  await till(() => !!window.__micar && window.__micar.money() === 500, 120000); await g.waitForSelector('[aria-label="Rental counter"]', { timeout: 90000 }); ok(await G(() => window.__micar.rent('ronin')) && await till(() => window.__micar.drive(), 90000), 'a guest in the rented coupe');
  await g.keyboard.press('ArrowUp'); const alone = await heard(l => l.levels.length && l.side[0] > -80); ok(alone && !alone.voices.length, 'a key starts the sound: the car is heard, and nobody else with no race on');
  await G(() => new Promise(done => { let n = 0; const f = () => { if (++n < 60) requestAnimationFrame(f); else done(); }; f(); })); // a moment in the city, in which the page makes the loops of the engine a race's rivals drive (it does so by the frame, and here they are few a second)
  ok(await G(() => window.__micar.startEvent('harbour_gp')) && await till(() => window.__micar.event()?.state === 'count', 120000), 'Harbour GP, on the grid'); const grid = await heard(l => two(l) && l.rivals.length === 2 && l.rivals.every(x => x > Math.max(...l.side) - 8), 90000); ok(grid && await G(() => window.__micar.event()?.state === 'count'), `the two nearest rivals are heard before the green light, idling: ${grid?.rivals.map(x => x.toFixed(1)).join(' and ')} dB, all of it together ${grid && Math.max(...grid.side).toFixed(1)}`); ok(await till(() => window.__micar.event()?.state === 'race', 90000), 'the race is on');
  // turned round on the spot, what was on the left is on the right
  const aside = l => l.voices.find(v => Math.abs(v.pan) > .15 && v.gain > .1), before = await heard(aside), one = before && aside(before); ok(one, 'one is to a side'); await G(() => { const p = window.__micar.pose(); window.__micar.place(p.x, p.z, p.rotY + Math.PI); });
  const it = l => l.voices.find(v => v.id === one.id), after = await heard(l => it(l) && it(l).pan * one.pan < 0, 20000); ok(after, `turned round, it is on the other side: ${one.pan.toFixed(2)}, then ${after ? it(after).pan.toFixed(2) : '?'} (-1 left, 1 right)`);
  const still = await paused(); ok(still && still.gap < 2.6 && still.loudAt > still.hushed && still.loudAt - still.hushed <= .5 && !still.voices.length && still.levels.every(v => v === 0), `a pause: silent ${still ? ((still.loudAt - still.hushed) * 1000).toFixed(0) : '?'} ms after it begins (a look every ${still ? (still.gap * 1000).toFixed(0) : '?'} ms at least)`);
  // the options are heard at once, in the pause menu
  await g.getByRole('button', { name: 'Options' }).click(); for (const id of ['mono', 'night']) await g.locator(`[data-opt=${id}]`).click(); const both = await heard(l => l.nodes === still.nodes + 3, 10000); ok(both, `one speaker and the quiet room are put in as they are chosen: ${still.nodes} nodes, then ${both?.nodes}`); await g.keyboard.press('Escape'); await g.waitForTimeout(300); await g.keyboard.press('Escape');
  let l = await heard(two); ok(l, 'after the pause the rivals are back');
  let runs = 0; for (; runs < 10 && l; runs++) { const old = l.voices.map(v => v.id); await g.keyboard.press('Escape'); await g.getByRole('button', { name: 'Restart' }).click(); l = await heard(l => two(l) && l.voices.every(v => !old.includes(v.id)), 30000); } ok(l, `${runs} restarts, and each time its own two rivals`);
  const end = await paused(); ok(end && end.nodes === both.nodes && end.playing === still.playing, `they leave nothing behind: ${both.nodes} nodes and ${still.playing} sources before, ${end?.nodes} and ${end?.playing} after, ${end?.made - both.made} nodes made on the way`);
  await g.locator('text=Leave race').click(); ok(await till(() => !window.__micar.event(), 30000) && await heard(l => !l.voices.length && l.levels.every(v => v === 0) && l.t > l.loudAt + 1), 'the race left and the rental with it: silence');
  const m = await G(() => window.__sound.most); ok(m.voices === 2, 'never more than two rivals at once'); ok(m.nodes <= MOST_NODES, `at most ${m.nodes} nodes at any moment (${MOST_NODES} allowed), the signals' own with them`); ok(m.bad === 0, `no sample out of range or not a number in ${m.looks} looks`);
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : '')); await ctx.close();
};

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  if (PART === 'all') await model(browser);
  if (PART !== 'race') await mix(browser); // (and the drive)
  if (PART !== 'mix') await race(browser);
  if (!process.exitCode) console.log('SOUND SMOKE PASSED');
} catch (e) { console.error(String(e && e.stack || e)); process.exitCode = 1; } finally { await browser.close(); }
