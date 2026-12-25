// Smoke test for a paid run when the connection fails: a real page, and a server that this script starts, kills and starts
// again in the same folder (so it needs none running, only the build):
//   pnpm --filter @micar/sim build && pnpm --filter @micar/sim exec tsx e2e/settle.smoke.ts
// A signed-in driver's quarter mile with no server at all: they are told at the start and on the card that it is not paid, and
// it is not; that a new best stays on this device, and it does. Then the server dies in the middle of one: the results card
// says that the result is kept on this device, and Race again rests; once the server is back the same card shows the prize, the
// server's disk has one run, and the device has let go of it. Then a connection that drops, and a server that starts again,
// both back before the line: the race goes on in the same car and is settled once. Last a guest's race that the server forgot in
// between: it is driven to its end, and the card says what became of it; Restart in the middle of one leads to the lobby, not
// into a race that nobody would pay; free practice, which asks nothing of the server, goes on through a restart to its card. And
// an account that is opened on another device: the page that had it says so, and one button brings it back. And one that was
// signed out in another window just as its driver crossed the line here: the page is a guest's, says so where it can be read,
// and has nothing of the driver before left on it; their result is kept for them, and paid when they sign in again.
// PAGE_LANG=es: in Spanish. PORT: default 3390. ONLY=paid,guest,places,hands: some of its four parts (the signed-in driver, the
// guests, the other device, the page that changes hands), which need nothing from each other. Screenshots go to e2e/out/.
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { chromium, type Page } from 'playwright';
import { signMagic } from '../src/world/accounts';
import { ONLINE_STRINGS } from '../src/world/strings/online';
import { DICT } from '../src/i18n';
import { APP, people, startServer, wire, type Server } from '../src/world/serverKit';

const PORT = process.env.PORT || '3390', BASE = `http://127.0.0.1:${PORT}/`, LANG = process.env.PAGE_LANG === 'es' ? 'es' : 'en', SECRET = randomBytes(24).toString('hex');
const OUT = path.join(APP, 'e2e/out/'), part = (name: string) => !process.env.ONLY || process.env.ONLY.split(',').includes(name); mkdirSync(OUT, { recursive: true });
const dir = mkdtempSync(path.join(tmpdir(), 'micar-settle-')), dist = path.join(dir, 'dist'); mkdirSync(path.join(dir, 'data')); symlinkSync(path.join(APP, 'dist'), dist);
const up = () => startServer({ MAGIC_SECRET: SECRET, RESEND_API_KEY: 'none', MAGIC_FROM: 'none', RESEND_API_URL: 'http://127.0.0.1:9/' }, dir);
const ok = (c: unknown, m: string) => { if (!c) throw new Error('ASSERT: ' + m); console.log('ok  ' + m); };
const said = (key: string) => (ONLINE_STRINGS as Record<string, { en: string; es: string }>)[key][LANG];
/** The account of `mail` on the server's disk: its money, its paid runs, and whether it is driving one. */
const disk = (mail = 'settle@example.invalid') => {
  const a = Object.values<any>(JSON.parse(readFileSync(path.join(dir, 'data/gameState.json'), 'utf8')).accounts).find(x => x.identities.some((i: any) => i.email === mail));
  return { id: a.id as string, money: a.player.money as number, runs: (a.runs ?? []).length as number, /** what the last one brought */ cash: (a.runs?.at(-1)?.cash ?? 0) as number, open: !!a.openRun };
};

let server: Server = await up(), code = 0;
const link = await wire(() => Number(new URL(server.url).port), Number(PORT)); // the page's way to the server, whichever is up: it can be cut
const errs: string[] = [];
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  let p!: Page;
  /** a device of its own, with nothing kept on it: a guest called `name` in the lobby. The one before it is put away: nobody plays on two, and each one drawn slows the others. */
  const open = async (name: string) => {
    for (const c of browser.contexts()) await c.close(); const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1 }); p = await ctx.newPage();
    p.setDefaultTimeout(90_000); p.on('pageerror', e => errs.push(e.message));
    await ctx.addInitScript(l => { try { if (l === 'es') localStorage.setItem('cds_lang', 'es'); localStorage.setItem('cds.graphics', 'low'); } catch { /* */ } }, LANG);
    await p.goto(BASE + 'strip', { waitUntil: 'domcontentloaded' });
    await p.fill('input[type=text], input:not([type])', name); await p.locator('form button[type=submit]').first().click();
    await until('window.__micar?.lobby?.()', 120_000);
  };
  const M = <T,>(call: string) => p.evaluate(`window.__micar.${call}`) as Promise<T>;
  const body = () => p.evaluate(() => document.body.textContent ?? '');
  const shows = (t: string, ms = 90_000) => p.waitForFunction(x => document.body.textContent?.includes(x), t, { timeout: ms, polling: 50 });
  const until = (js: string, ms = 90_000) => p.waitForFunction(js, undefined, { timeout: ms, polling: 50 });
  /** what this device keeps to send again */
  const held = () => p.evaluate(() => Object.keys(localStorage).filter(k => /run/i.test(k)).map(k => k + ' ' + localStorage.getItem(k)).join(' '));
  /** whose bests over the quarter mile this device keeps: 'guest', or the account's id */
  const bests = () => p.evaluate(() => Object.keys(localStorage).map(k => /^micar\.best\.v1\.(.+)\.royal_drag$/.exec(k)).filter(m => m && JSON.parse(localStorage.getItem(m[0])!)[0]?.t > 0).map(m => m![1]));
  const again = () => p.getByRole('button', { name: DICT['res.again'][LANG], exact: true });
  /** The card as it stands, nothing scrolled: what it says of the run or the prize, and the way on, are on the screen, its title is not under the MiCar link. */
  const card = async (says: string) => {
    const r = await p.evaluate(t => { // (no function kept in a const here: tsx would wrap it in a helper the page does not have)
      const menu = [...document.querySelectorAll('[data-menu]')].filter(m => m.getClientRects().length).pop()!, /* the one on top */ title = menu.querySelector('.text-market')!.getBoundingClientRect(), chip = [...document.querySelectorAll('a')].find(a => /^mi\s*car$/i.test(a.textContent!.trim()))?.getBoundingClientRect();
      const [says, on] = [[...menu.querySelectorAll('*')].filter(e => e.textContent!.includes(t)).pop(), menu.querySelector('[data-first]')].map(e => { // (the innermost element that says it)
        if (!e) return false; const b = e.getBoundingClientRect(), at = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        return b.height > 0 && b.top >= 0 && b.bottom <= innerHeight + .5 && !!at && (e.contains(at) || at.contains(e));
      });
      return { says, on, clear: !!chip && (title.left >= chip.right || title.top >= chip.bottom) };
    }, says);
    ok(r.says && r.on && r.clear, `all on the screen: what it says, the way on, and the title clear of the MiCar link ${JSON.stringify(r)}`);
  };
  const shot = async (name: string) => { await p.screenshot({ path: `${OUT}settle-${name}-${LANG}.png` }); console.log('shot ' + name); };

  // the quarter mile, in metres
  const track = await (await fetch(BASE + 'strip/tracks/monza.json')).json() as any, line = track.routes.royal_drag.pts as number[][], A = line[0], B = line[line.length - 1];
  const h = Math.atan2(B[0] - A[0], B[1] - A[1]), x0 = A[0] + track.offset[0], z0 = A[1] + track.offset[1], side = [Math.cos(h), -Math.sin(h)];
  const rent = async () => { ok(await M<boolean>('rent("ronin")'), 'rented the coupe'); await until('window.__micar.drive()'); };
  /** Down its own lane in short hops, begun so that the clock shows a time a quick car can do and the run still has a prize. `last`: what happens just before the line; it is then left as it crosses it, before its card. */
  const home = async (last?: () => Promise<void>) => {
    await until("(window.__micar.event()?.time ?? 99) >= 5 || window.__micar.event()?.state !== 'race'", 240_000);
    for (let s = 20; s <= 440; s += 20) {
      if (await p.evaluate("window.__micar.event()?.state !== 'race'")) break;
      if (s === 380) await last?.();
      const q = await M<{ x: number; z: number }>('pose()'), lane = (q.x / 2 - x0) * side[0] + (q.z / 2 - z0) * side[1];
      await M(`place(${(x0 + Math.sin(h) * s + side[0] * lane) * 2}, ${(z0 + Math.cos(h) * s + side[1] * lane) * 2}, ${h + Math.PI})`); await p.waitForTimeout(150);
    }
    await until(last ? "window.__micar.event()?.state === 'done'" : "!window.__micar.event() || window.__micar.event().results", 60_000); // (with its rental gone already, the event is cleared a frame after its results)
  };

  const practise = async () => { ok(await M<boolean>('practice("ronin")'), 'a car to practise in'); await until('window.__micar.drive()'); };
  /** The connection goes in the middle of a race and is back before the line, with somebody else busy on the server all the while. */
  const back = async (name: string, how: string, go: () => Promise<void>, car0 = rent) => {
    await car0(); ok(await M<boolean>('startEvent("royal_drag")'), 'on the line'); await until("window.__micar.event()?.state === 'race'", 240_000); await p.waitForTimeout(700);
    const car = (await M<string[]>('cars()'))[0]; await go();
    const all = people(() => server.url), bo = await all.guest('Bo'); let k = 0; const stir = setInterval(() => { bo.s.emit(k++ % 2 ? 'practice_return' : 'practice_car', { key: 'ronin' }); }, 80);
    await new Promise<void>((yes, no) => { const t = setTimeout(() => no(new Error(name + ' did not come back')), 40_000); bo.s.on('update', (u: any) => { if (Object.values<any>(u.players).some(q => q.name === name)) { clearTimeout(t); yes(); } }); });
    await p.waitForTimeout(400); clearInterval(stir); all.closeAll();
    const e = await M<{ state: string } | null>('event()'); ok(e?.state === 'race' && await M('drive()'), `${how}: the race goes on, in the car`);
    return car;
  };

  if (part('paid')) {
    await open('Settler');
    await M(`linkMagic(${JSON.stringify(signMagic('settle@example.invalid', Date.now(), SECRET))})`);
    for (const end = Date.now() + 20_000; Date.now() < end;) { try { if (disk().money > 0) break; } catch { /* not saved yet */ } await p.waitForTimeout(200); }
    ok(disk().runs === 0, `signed in, with $${disk().money} and no run`);

    // 1. a run started with no server, the circuit being here already (the first on this device: the best it leaves is its own)
    const start = disk(); await rent(); await M('preload("monza")'); await p.waitForTimeout(1000); await server.kill(); await p.waitForTimeout(1500);
    ok(await M<boolean>('startEvent("royal_drag")'), 'a run can be started with no server');
    await shows(said('res.notPaid')); ok(true, `and it says at once: ${said('res.notPaid')}`); await shot('start');
    await until("window.__micar.event()?.state === 'race'", 240_000); await home();
    ok((await body()).includes(said('res.noEntry')), `and on the card: ${said('res.noEntry')}`); await card(said('res.noEntry')); await shot('noentry');
    ok(!/royal_drag/.test(await held()), 'nothing is kept to be sent'); ok(await again().isEnabled(), 'there is nothing to wait for: Race again');
    server = await up(); await p.waitForTimeout(6000);
    const none = disk(); ok(none.runs === 0 && none.money === start.money, `the server is back: no run, and still $${none.money}`);
    ok((await bests()).join() === none.id, "the new best is on this device, the account's"); await p.keyboard.press('Escape'); await until('!window.__micar.event()');

    // 2. the server dies in the middle of the race
    await rent(); ok(await M<boolean>('startEvent("royal_drag")'), 'on the line'); await until("window.__micar.event()?.state === 'race'", 240_000); await p.waitForTimeout(1500);
    const before = disk(); ok(before.open, 'the server knows of the run'); await server.kill();
    await home(); await shows(said('res.held')); ok(true, `the card says: ${said('res.held')}`); await card(said('res.held'));
    ok(/royal_drag/.test(await held()), 'the device keeps the result'); ok(await again().isDisabled(), 'Race again is there, and rests while the result is on its way'); await shot('held');

    // 3. it comes back
    server = await up();
    await p.waitForFunction(t => !document.body.textContent?.includes(t) && /\+\$\d/.test(document.body.textContent ?? ''), said('res.held'), { timeout: 60_000 }); await p.waitForTimeout(1500);
    const paid = disk(); ok(paid.runs === 1 && !paid.open && paid.money > before.money, `the server is back and the run is paid: $${before.money} to $${paid.money}`);
    ok(!/royal_drag/.test(await held()), 'the device has let go of it'); ok(await M<number>('money()') === paid.money, 'the page shows the same money'); await card('+$'); await shot('paid');
    await p.keyboard.press('Escape'); await until('!window.__micar.event()');

    // 4. the connection drops for a moment; 5. the server starts again
    const ways: [number, string, () => Promise<void>][] = [[2, 'a dropped connection', async () => link.cut()], [3, 'a server that started again', async () => { await server.kill(); server = await up(); }]];
    for (const [n, how, go] of ways) {
      const was = disk().money, car = await back('Settler', how, go); ok((await M<string[]>('cars()')).includes(car), 'the rental is still theirs');
      await home(); await until('window.__micar.cars().length === 0', 30_000); await p.waitForTimeout(1200);
      const now = disk(); ok(now.runs === n && !now.open && now.money >= was, `settled once, and the rental went back: ${now.runs} runs, $${was} to $${now.money}`);
      const text = await body(); ok(!['res.held', 'res.late', 'res.noEntry', 'res.notPaid', 'res.notEntered', 'res.guestLost'].some(k => text.includes(said(k))), 'the card has nothing to regret'); ok(await M<number>('money()') === now.money, 'the page shows the same money');
      await shot('back' + n); await p.keyboard.press('Escape'); await until('!window.__micar.event()');
    }
  }
  if (part('guest')) {
    // 6. a guest is on no disk: a server that started again does not know their race. They drive it to its end, and the card says so
    await open('Guest'); await back('Guest', "a guest's server that started again", async () => { await server.kill(); server = await up(); });
    await home(); await shows(said('res.guestLost')); ok(true, `the card says: ${said('res.guestLost')}`); await card(said('res.guestLost')); ok((await bests()).join() === 'guest', "the new best is on this device, a guest's"); await shot('guest');
    await open('Again'); await back('Again', "another guest's server that started again", async () => { await server.kill(); server = await up(); });
    await p.keyboard.press('Escape'); await p.getByRole('button', { name: DICT['pause.restart'][LANG], exact: true }).click(); await until('window.__micar.lobby()', 20_000);
    const text = await body(); ok(!await M('event()') && !await M('drive()') && !text.includes(said('res.noEntry')) && !text.includes(said('res.notPaid')), 'Restart in a car the server no longer has: the lobby, and no race begun');
    await open('Learner'); await back('Learner', 'practice, and a server that started again', async () => { await server.kill(); server = await up(); }, practise);
    await home(); const pays = DICT['practice.pays'][LANG].split('{cash}')[0]; await shows(pays); await until('!window.__micar.drive()', 20_000); await card(pays);
    ok(await p.getByRole('button', { name: DICT['res.again'][LANG], exact: true }).count() === 0, 'practice is driven to its card, which offers no second run in a car that is gone'); await shot('practice');
    await p.keyboard.press('Enter'); await until("window.__micar.lobby() && !document.body.textContent.includes(" + JSON.stringify(pays) + ")", 20_000); ok(true, 'and from there it is the counter again');
  }
  if (part('places')) {
    // 7. the account is opened on another device: said here, and taken back with one key
    await open('Two places'); await M(`linkMagic(${JSON.stringify(signMagic('places@example.invalid', Date.now(), SECRET))})`); await p.waitForFunction(() => !!localStorage.getItem('micar.session'), undefined, { polling: 50 });
    const other = people(() => server.url), there = await other.joinAs({ mode: 'session', session: await p.evaluate(() => localStorage.getItem('micar.session')) });
    await shows(said('strip.else.text')); await card(said('strip.else.title')); await shot('elsewhere'); let let_go = ''; there.s.on('disconnect', why => { let_go = why; });
    await p.keyboard.press('Enter'); await p.waitForFunction(t => !document.body.textContent?.includes(t), said('strip.else.text'), { polling: 50 }); await until('window.__micar.lobby()'); ok(await M<number>('money()') > 0 && !!let_go, 'the account is back on this page, and the other one let go'); other.closeAll();
  }
  if (part('hands')) {
    // 8. signed out in another window while the line is down; the page hears of it between the finish line and the card
    const mail = 'hands@example.invalid', signIn = () => M(`linkMagic(${JSON.stringify(signMagic(mail, Date.now(), SECRET))})`);
    /** The address in the lobby's sign-in form; `typed` goes into it first. */
    const form = async (typed = '') => {
      await p.keyboard.press('Escape'); await p.getByRole('button', { name: DICT['strip.account'][LANG], exact: true }).click(); const box = p.locator('input[type=email]'); if (typed) await box.fill(typed);
      const has = await box.inputValue(); await p.getByRole('button', { name: DICT['strip.close'][LANG], exact: true }).click(); await p.keyboard.press('Escape'); await p.locator('[data-counter]').waitFor(); return has;
    };
    await open('Hands'); ok(await form(mail) === mail, 'their address is typed into the sign-in form'); await signIn(); await until("!!localStorage.getItem('micar.session')"); await p.waitForTimeout(1500);
    await rent(); ok(await M<boolean>('startEvent("royal_drag")'), 'on the line'); await until("window.__micar.event()?.state === 'race'", 240_000); let racing = disk(mail);
    await home(async () => {
      racing = disk(mail); await p.evaluate(() => localStorage.removeItem('micar.session')); const joins = link.hold('["join"'); link.cut();
      await Promise.race([joins, p.waitForTimeout(30_000).then(() => { throw new Error('the page did not join again'); })]);
    });
    const e = await M<{ state: string; results: unknown }>('event()'), line = Date.now(); link.release(); ok(e.state === 'done' && !e.results && racing.open, 'over the line, the card not up yet, and only now the page hears whose it is');
    await until('window.__micar.lobby()', 20_000); await p.setViewportSize({ width: 390, height: 844 }); await shows(said('strip.signedOut'));
    const clear = await p.evaluate(t => { // nine points of the words: whether they are what is seen there, on a phone, where the counter has the width of the page
      const w = [...document.querySelectorAll('div')].filter(d => d.textContent === t).pop()!, r = w.getBoundingClientRect(); w.style.pointerEvents = 'auto'; let n = 0;
      for (const x of [.02, .5, .98]) for (const y of [.1, .5, .9]) if (document.elementFromPoint(r.left + r.width * x, r.top + r.height * y) === w) n++;
      w.style.pointerEvents = ''; return n;
    }, said('strip.signedOut')); await shot('hands'); ok(clear === 9, `it says so, and all of it can be read (${clear} of 9 points): ${said('strip.signedOut')}`); await p.setViewportSize({ width: 844, height: 390 });
    ok(!await M('event()') && !await M('drive()') && await M<number>('money()') === 500 && !await p.evaluate(() => localStorage.getItem('micar.session')), "a guest's page, in the lobby, and the race is gone from it"); ok(await form() === '', 'and so is the address from the sign-in form');
    ok(/royal_drag/.test(await held()), 'the device keeps the result for its driver'); ok((await bests()).join() === racing.id, "and the new best is theirs, not the guest's");
    await p.waitForTimeout(Math.max(0, line + 19_000 - Date.now())); ok(disk(mail).runs === 0, 'the guest was not paid for it, and nor were they'); // (what is kept is tried every 30 s by now: they need not wait for that)
    await signIn(); for (const end = Date.now() + 15_000; Date.now() < end && !disk(mail).runs;) await p.waitForTimeout(200); await p.waitForTimeout(3000);
    const paid = disk(mail); ok(paid.runs === 1 && !paid.open && paid.cash > 0 && paid.money === racing.money + paid.cash, `they sign in again and have it at once, once: $${racing.money} to $${paid.money}`);
    ok(!/royal_drag/.test(await held()), 'the device has let go of it'); ok(await M<number>('money()') === paid.money, 'the page shows the same money');
  }
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  console.log('SETTLE SMOKE PASSED');
} catch (e) {
  console.error(String((e as Error)?.stack ?? e)); if (errs.length) console.error(errs.slice(0, 5).join('\n')); code = 1;
  console.error('the server said: ' + server.log().split('\n').filter(Boolean).slice(-12).join('\n                 '));
  for (const page of browser.contexts().flatMap(c => c.pages())) console.error('the page shows: ' + (await page.evaluate(() => document.body.innerText).catch(() => '')).replace(/\n+/g, ' | ').slice(0, 900));
}
await browser.close(); link.close(); unlinkSync(dist); await server.stop(); process.exit(code);
