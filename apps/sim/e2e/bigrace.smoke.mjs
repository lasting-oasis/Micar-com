// Smoke test for a challenge of sixteen, against a running server whose ceiling is sixteen: one page, and fifteen racers
// who are only sockets.
//   RACE_ROOM_MAX=16 PORT=3123 ... (as for strip.smoke.mjs)
//   BASE=http://localhost:3123/ VIEW=desktop|phone|portrait pnpm --filter @micar/sim exec node e2e/bigrace.smoke.mjs
// The page's guest makes a challenge at the counter, picks a grid of sixteen (it opens on four, and a drag has four lanes
// whatever was picked) and starts it once the fifteen are in. On the grid: fifteen other cars, inside a phone's budget (100
// draw calls, 500,000 triangles). At the green they drive past the page, their names over them; then one racer goes quiet
// (see-through, then gone, then back) and one leaves. The page takes the route in short hops (software GL is far too slow to
// drive it); its results card lists all sixteen, the guest's $500 is untouched and the lent car is gone.
// VIEW=portrait is a small phone upright, in Spanish: both cards are read on it, and it stops once the field has gone by.
//   EVERY=1: only the budget, with sixteen on the grid of each of the ten circuits (ONLY=id,id: of these). A room is made at its
//     host's stage, so the scripted host joins as a tester: TESTER_KEY, the same for the server and for this
//   FOUR=1: against a server without RACE_ROOM_MAX: no grid to pick, a room of four, and the waiting room of always
// Screenshots are written to e2e/out/. Exits 1 on any failed assertion or page error.
import { chromium } from 'playwright';
import { io } from 'socket.io-client';
import { mkdirSync } from 'node:fs';

const BASE = (process.env.BASE || 'http://localhost:3123/').replace(/\/?$/, '/'), VIEW = process.env.VIEW || 'desktop', FOUR = process.env.FOUR === '1', EVERY = process.env.EVERY === '1', ES = VIEW === 'portrait', N = FOUR ? 4 : 16;
const OUT = new URL('./out/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const W = 2 /* render units per metre */, SEND = 66 /* ms between a racer's poses */, MAX_CALLS = 100, MAX_TRIANGLES = 500000, DRIFT = 'harbour_drift';
const TRACK = { harbour_gp: 'monaco', ardennes_gp: 'spa', mountain_gp: 'bathurst', lonestar_gp: 'cota', figure8_gp: 'suzuka', royal_gp: 'monza', lagoons_gp: 'interlagos', airfield_gp: 'silverstone', eifel_gp: 'nurburgring', drylagoon_x: 'laguna', [DRIFT]: 'monaco' };
const errs = [];
const fail = (m) => { throw new Error(m); };
const ok = (c, m) => { if (!c) fail('ASSERT: ' + m); console.log('ok  ' + m); };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const views = { desktop: { viewport: { width: 1280, height: 720 } }, phone: { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true }, portrait: { viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true } };

/** An event's route in metres, as the game builds it (the track file's points plus the track's offset); `at(s, side)`: `side` m to the right of it. */
async function routeOf(id) {
  const track = await (await fetch(`${BASE}strip/tracks/${TRACK[id]}.json`)).json(), R = track.routes[id], off = track.offset, pts = R.pts.map(([x, z]) => [x + off[0], z + off[1]]); if (R.loop) pts.push(pts[0]);
  const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const len = cum[cum.length - 1];
  return { len, at(s, side = 0) { // an open road goes straight on past both its ends: the grid stands behind its start
    if (R.loop) s = ((s % len) + len) % len; let i = 1; while (i < cum.length - 1 && cum[i] < s) i++;
    const a = pts[i - 1], b = pts[i], d = Math.max(1e-6, cum[i] - cum[i - 1]), k = (s - cum[i - 1]) / d, tx = (b[0] - a[0]) / d, tz = (b[1] - a[1]) / d;
    return { x: a[0] + (b[0] - a[0]) * k - tz * side, z: a[1] + (b[1] - a[1]) * k + tx * side, h: Math.atan2(tx, tz) };
  } };
}

/** The racers who are only sockets: they join, say at once that the race is loaded, and tell the room where they are. */
class Crowd {
  constructor(route) { this.route = route; this.all = []; this.timer = null; /** how far one has driven, metres, `t` seconds past the green */ this.drive = () => 0; }
  once(sock, event, pred = () => true, ms = 60000) { return new Promise((res, rej) => { const t = setTimeout(() => { sock.off(event, on); rej(new Error('no ' + event)); }, ms), on = d => { if (!pred(d)) return; clearTimeout(t); sock.off(event, on); res(d); }; sock.on(event, on); }); }
  async add(i) {
    const sock = io(BASE, { transports: ['websocket'], forceNew: true, reconnection: false }), r = { i, sock, slot: 0, room: null, s: 0, quiet: false, left: false }; this.all.push(r);
    const init = this.once(sock, 'init'); sock.emit('join', { mode: 'guest', name: 'Racer ' + i, ...(EVERY && i === 1 ? { testerKey: process.env.TESTER_KEY } : {}) }); await init;
    sock.on('race_room', v => { const me = v.members.find(m => m.id === sock.id); r.room = v; if (me) r.slot = me.slot; if (v.phase === 'loading' && me?.state === 'loading') sock.emit('race_ready', { batch: true }); });
    return r;
  }
  async host(eventId) { const r = await this.add(1), made = this.once(r.sock, 'race_room'); r.sock.emit('race_create', { eventId, car: 'ronin', size: N }); return (await made).code; }
  async join(i, code) { const r = await this.add(i), joined = this.once(r.sock, 'race_room'); r.sock.emit('race_join', { code }); await joined; }
  start() { this.timer = setInterval(() => { for (const r of this.all) this.pose(r); }, SEND); }
  pose(r) {
    const goAt = r.room?.goAt; if (goAt == null || r.left || r.quiet) return;
    const now = Date.now(), t = Math.max(0, (now - goAt) / 1000), was = r.s; r.s = this.drive(r, t) - 8 * (r.slot >> 1);
    const q = this.route.at(r.s, r.slot % 2 ? 3 : -3); r.sock.volatile.emit('race_pose', [now, q.x, q.z, q.h, Math.max(0, r.s - was) / SEND * 1000, Math.max(0, r.s), 100 * r.i]);
  }
  stop() { if (this.timer) clearInterval(this.timer); for (const r of this.all) r.sock.close(); this.all = []; }
}

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let code = 0, crowd = null;
try {
  const ctx = await browser.newContext({ deviceScaleFactor: 1, ...views[VIEW] }), g = await ctx.newPage(); g.setDefaultTimeout(90000);
  await g.addInitScript((es) => { try { localStorage.clear(); localStorage.setItem('cds.graphics', 'low'); if (es) localStorage.setItem('cds_lang', 'es'); } catch {} }, ES);
  g.on('console', m => { if (m.type() === 'error' && !/ERR_TUNNEL_CONNECTION_FAILED|ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED/.test(m.text())) errs.push('console.error: ' + m.text()); });
  g.on('pageerror', e => errs.push('pageerror: ' + e.message));
  const G = (fn, arg) => g.evaluate(fn, arg), ev = () => G(() => window.__micar.event()), field = () => G(() => window.__micar.field());
  const until = (fn, arg, timeout = 90000) => g.waitForFunction(fn, arg, { timeout, polling: 50 });
  const shot = async (name) => { await g.screenshot({ path: `${OUT}bigrace-${name}-${VIEW}.png`, timeout: 120000 }); console.log('shot ' + name); };
  /** all of it on the screen as it stands, nothing scrolled */
  const inView = (loc) => loc.evaluate(e => { const b = e.getBoundingClientRect(); return b.height > 0 && b.top >= 0 && b.bottom <= innerHeight + .5; });
  const budget = async (what) => { const d = await G(() => window.__micar.drawn()); ok(d.calls <= MAX_CALLS && d.triangles <= MAX_TRIANGLES, `${what}: ${d.calls} draw calls, ${d.triangles} triangles`); };
  /** the others all standing (or driving) there, drawn whole or as their far shape */
  const drawnAll = (n) => until(k => window.__micar.field().looks.filter(l => l === 'near' || l === 'far').length === k, n, 120000);
  const enter = async (url, name) => { await g.goto(url, { waitUntil: 'domcontentloaded' }); await g.fill('input[type=text], input:not([type])', name); await g.locator('form button[type=submit]').first().click(); };

  if (EVERY) {
    if (!process.env.TESTER_KEY) throw new Error('EVERY=1 needs TESTER_KEY, the same for the server and for this');
    for (const id of (process.env.ONLY ? process.env.ONLY.split(',') : Object.keys(TRACK).filter(k => k !== DRIFT))) {
      crowd = new Crowd(await routeOf(id)); const room = await crowd.host(id); // a racer hosts, so that no stage is asked of the page
      await enter(`${BASE}strip?race=${room}`, 'Guest'); await until(() => window.__micar?.race()?.phase === 'open', undefined, 120000);
      for (let i = 2; i < N; i++) await crowd.join(i, room);
      crowd.start(); crowd.all[0].sock.emit('race_start');
      await until(k => window.__micar.event()?.id === k, id, 240000); await drawnAll(N - 1); await g.waitForTimeout(500); await budget(`${id}, sixteen on the grid`);
      crowd.stop();
    }
  } else {
    // 1. the card: how many race
    await enter(BASE + 'strip', 'Host');
    await g.waitForSelector('[data-way="online"]', { timeout: 120000 }); await g.click('[data-way="online"]');
    await g.getByRole('button', { name: ES ? /amigo/i : 'Challenge a friend' }).click();
    const card = g.getByRole('dialog').last(), pick = (name) => card.getByRole('button', { name }).click(), go = card.getByRole('button', { name: ES ? /enlace/i : 'Get the link' });
    await go.waitFor();
    if (FOUR) ok(await g.locator('[data-grid]').count() === 0, 'with no ceiling set there is no grid to pick');
    else {
      const sizes = async () => (await g.locator('[data-grid] button').evaluateAll(all => all.map(b => b.textContent + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')))).join(' ');
      await pick(/Harbour GP/); ok(await sizes() === '4* 8 12 16', `the grid opens on four (${await sizes()})`);
      await g.locator('[data-grid] button').last().click(); await pick(/Royal Park Quarter/);
      ok(await sizes() === '' && /four lanes|cuatro carriles/.test(await g.locator('[data-grid]').textContent()), 'a drag has four lanes, whatever was picked');
      await pick(/Harbour Drift/); ok(await sizes() === '4 8 12 16*', 'and the pick is still sixteen for the next race');
    }
    if (FOUR) await pick(/Harbour Drift/);
    ok(await inView(go), 'the way on is in view under the lists'); await shot('setup'); await go.click();
    // 2. the waiting room fills
    await until(() => window.__micar.race()?.phase === 'open'); const room = await G(() => window.__micar.race().code);
    const route = await routeOf(DRIFT); crowd = new Crowd(route); for (let i = 2; i <= N; i++) await crowd.join(i, room);
    await until(n => window.__micar.race()?.members === n, N);
    const waiting = g.getByRole('dialog').last(), start = waiting.getByRole('button', { name: ES ? /^(Empezar|Iniciar|Comenzar)/ : /^Start/ });
    ok(await waiting.locator('ul li').count() === N, `all ${N} are on the list`);
    if (FOUR) ok(await g.locator('[data-racers]').count() === 0, 'a room of four is the waiting room of always');
    else { const n = await g.locator('[data-racers]').textContent(); ok(/16 \/ 16$/.test(n), n); ok(await inView(start), 'Start is in view under the sixteen names'); }
    await shot('room');
    // 3. the grid
    crowd.start(); await start.click(); await until(k => window.__micar.event()?.id === k, DRIFT, 240000); await drawnAll(N - 1); await g.waitForTimeout(500);
    ok(true, `${N - 1} other cars on the grid`); await budget('on the grid'); await shot('grid');
    // 4. the green: the page stands, the others drive by and wait on the road ahead, their rows 8 m apart, until their names were read; then on to half way
    crowd.drive = (r, t) => Math.min(72, t * (8 + r.i * .5)); await until(() => window.__micar.event()?.state === 'race', undefined, 120000);
    let labels = []; const saw = [], enough = Math.min(3, N - 2); // (a car straight behind another has no name of its own: they never stand on one another)
    for (const end = Date.now() + 40000; Date.now() < end && labels.length < Math.max(enough, N / 2);) { const now = (await field()).labels; saw.push(now.length); if (now.length > labels.length) { labels = now; await shot('race'); } await sleep(200); }
    const nums = labels.map(l => l.split(' ')[0]);
    ok(labels.length >= enough && nums.every(n => /^\d+$/.test(n)) && new Set(nums).size === nums.length && labels.some(l => / Racer \d/.test(l)), `names over the cars: ${labels.join(', ')} (the most of ${saw.length} looks)`);
    await budget('in the race'); const on = Date.now(); crowd.drive = (r) => Math.min(route.len * .5, 72 + (Date.now() - on) / 1000 * (8 + r.i * .5));
    if (VIEW !== 'portrait') {
      // 5. one goes quiet, one leaves
      const seen = async () => { const { looks } = await field(); return looks.filter(l => l === 'near' || l === 'far').length; };
      if (!FOUR) {
        const quiet = crowd.all[4], gone = crowd.all[9]; quiet.quiet = true; gone.left = true; gone.sock.close();
        await until(() => window.__micar.field().looks.includes('ghost'), undefined, 30000); ok(true, 'a car whose driver has gone quiet is see-through');
        await until(() => window.__micar.field().looks.filter(l => l === 'none').length >= 2, undefined, 30000); ok(await seen() === N - 3, `then gone, like the car of the one who left; the other ${N - 3} are there`);
        quiet.quiet = false; await drawnAll(N - 2); ok(true, 'heard again, it is back');
      }
      // 6. the page along the drift, then the others home behind it
      for (let s = (await ev()).pS; s < route.len + 25; s += 15) {
        const p = route.at(s + 15); await G(([x, z, h]) => window.__micar.place(x, z, h), [p.x * W, p.z * W, p.h + Math.PI]);
        await until(t => (window.__micar.event()?.pS ?? 1e9) >= t || window.__micar.event()?.state !== 'race', s + 5, 15000).catch(() => {});
        if ((await ev())?.state !== 'race') break;
      }
      await until(() => window.__micar.event()?.state === 'done'); ok(true, 'the page is home');
      const from = Date.now(), had = new Map(crowd.all.map(r => [r, r.s + 8 * (r.slot >> 1)])); crowd.drive = (r) => Math.min(route.len + 60, had.get(r) + (Date.now() - from) / 1000 * (40 + r.i));
      await Promise.all(crowd.all.filter(r => !r.left).map(async r => { while (r.s < route.len) await sleep(50); r.sock.emit('race_finish', { raceNo: r.room.raceNo, time: (Date.now() - r.room.goAt) / 1000, score: 100 * r.i, failed: false }); }));
      const rows = g.locator('[data-menu] tbody tr, [data-menu] ol li');
      await until(() => window.__micar.race()?.phase === 'open', undefined, 120000); await g.locator('[data-menu] button[data-first]').waitFor(); ok(await rows.count() === N, `the results list all ${N} (${await rows.count()} rows)`);
      ok(await inView(g.locator('[data-menu] button[data-first]')), 'Continue is in view under them'); await shot('results');
      const after = await G(() => ({ money: window.__micar.money(), cars: window.__micar.cars().length })); ok(after.money === 500 && after.cars === 0, `nothing won and nothing lost ($${after.money}), and the lent car is gone`);
    }
  }
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  console.log('BIG RACE SMOKE PASSED');
} catch (e) {
  console.error(String(e && e.stack || e)); if (errs.length) console.error(errs.slice(0, 5).join('\n')); code = 1;
} finally { crowd?.stop(); await browser.close(); process.exit(code); }
