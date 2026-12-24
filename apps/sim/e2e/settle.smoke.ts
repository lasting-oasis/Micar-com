// Smoke test for a paid run when the connection fails: a real page, and a server that this script starts, kills and starts
// again in the same folder (so it needs none running, only the build):
//   pnpm --filter @micar/sim build && pnpm --filter @micar/sim exec tsx e2e/settle.smoke.ts
// A signed-in driver's quarter mile: the server dies in the middle of it. The results card says that the result is kept on
// this device; once the server is back the same card shows the prize, the server's disk has one run, and the device has let go
// of it. Then a run started with no server at all: the driver is told at the start and on the card that it is not paid or
// saved, and it is not. PAGE_LANG=es: in Spanish. PORT: default 3390. Screenshots go to e2e/out/.
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { chromium } from 'playwright';
import { signMagic } from '../src/world/accounts';
import { ONLINE_STRINGS } from '../src/world/strings/online';
import { APP, startServer, type Server } from '../src/world/serverKit';

const PORT = process.env.PORT || '3390', BASE = `http://127.0.0.1:${PORT}/`, LANG = process.env.PAGE_LANG === 'es' ? 'es' : 'en', SECRET = randomBytes(24).toString('hex');
const OUT = path.join(APP, 'e2e/out/'); mkdirSync(OUT, { recursive: true });
const dir = mkdtempSync(path.join(tmpdir(), 'micar-settle-')), dist = path.join(dir, 'dist'); mkdirSync(path.join(dir, 'data')); symlinkSync(path.join(APP, 'dist'), dist);
const up = () => startServer({ PORT, MAGIC_SECRET: SECRET, RESEND_API_KEY: 'none', MAGIC_FROM: 'none', RESEND_API_URL: 'http://127.0.0.1:9/' }, dir);
const ok = (c: unknown, m: string) => { if (!c) throw new Error('ASSERT: ' + m); console.log('ok  ' + m); };
const said = (key: string) => (ONLINE_STRINGS as Record<string, { en: string; es: string }>)[key][LANG];
/** The one account on the server's disk: its money, its paid runs, and whether it is driving one. */
const disk = () => {
  const a = Object.values(JSON.parse(readFileSync(path.join(dir, 'data/gameState.json'), 'utf8')).accounts)[0] as any;
  return { money: a.player.money as number, runs: (a.runs ?? []).length as number, open: !!a.openRun };
};

let server: Server = await up(), code = 0;
const errs: string[] = [];
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1 }), p = await ctx.newPage();
  p.setDefaultTimeout(90_000); p.on('pageerror', e => errs.push(e.message));
  await ctx.addInitScript(l => { try { if (l === 'es') localStorage.setItem('cds_lang', 'es'); localStorage.setItem('cds.graphics', 'low'); } catch { /* */ } }, LANG);
  const M = <T,>(call: string) => p.evaluate(`window.__micar.${call}`) as Promise<T>;
  const body = () => p.evaluate(() => document.body.textContent ?? '');
  const shows = (t: string, ms = 90_000) => p.waitForFunction(x => document.body.textContent?.includes(x), t, { timeout: ms, polling: 50 });
  const until = (js: string, ms = 90_000) => p.waitForFunction(js, undefined, { timeout: ms, polling: 50 });
  /** what this device keeps to send again */
  const held = () => p.evaluate(() => Object.keys(localStorage).filter(k => /run/i.test(k)).map(k => k + ' ' + localStorage.getItem(k)).join(' '));
  /** The card as it stands, nothing scrolled: what it says of the run or the prize, and the way on, are on the screen, its title is not under the MiCar link. */
  const card = async (says: string) => {
    const r = await p.evaluate(t => { // (no function kept in a const here: tsx would wrap it in a helper the page does not have)
      const menu = document.querySelector('[data-menu]')!, title = menu.querySelector('.text-market')!.getBoundingClientRect(), chip = [...document.querySelectorAll('a')].find(a => /^mi\s*car$/i.test(a.textContent!.trim()))?.getBoundingClientRect();
      const [says, on] = [[...menu.querySelectorAll('[role=status], .text-market')].find(e => e.textContent!.includes(t)), menu.querySelector('[data-first]')].map(e => {
        if (!e) return false; const b = e.getBoundingClientRect(), at = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        return b.height > 0 && b.top >= 0 && b.bottom <= innerHeight + .5 && !!at && (e.contains(at) || at.contains(e));
      });
      return { says, on, clear: !!chip && (title.left >= chip.right || title.top >= chip.bottom) };
    }, says);
    ok(r.says && r.on && r.clear, `all on the screen: what it says, the way on, and the title clear of the MiCar link ${JSON.stringify(r)}`);
  };
  const shot = async (name: string) => { await p.screenshot({ path: `${OUT}settle-${name}-${LANG}.png` }); console.log('shot ' + name); };

  await p.goto(BASE + 'strip', { waitUntil: 'domcontentloaded' });
  await p.fill('input[type=text], input:not([type])', 'Settler'); await p.locator('form button[type=submit]').first().click();
  await until('window.__micar?.lobby?.()', 120_000);
  await M(`linkMagic(${JSON.stringify(signMagic('settle@example.invalid', Date.now(), SECRET))})`);
  for (const end = Date.now() + 20_000; Date.now() < end;) { try { if (disk().money > 0) break; } catch { /* not saved yet */ } await p.waitForTimeout(200); }
  ok(disk().runs === 0, `signed in, with $${disk().money} and no run`);

  // the quarter mile, in metres
  const track = await (await fetch(BASE + 'strip/tracks/monza.json')).json() as any, line = track.routes.royal_drag.pts as number[][], A = line[0], B = line[line.length - 1];
  const h = Math.atan2(B[0] - A[0], B[1] - A[1]), x0 = A[0] + track.offset[0], z0 = A[1] + track.offset[1], side = [Math.cos(h), -Math.sin(h)];
  const rent = async () => { ok(await M<boolean>('rent("ronin")'), 'rented the coupe'); await until('window.__micar.drive()'); };
  /** Down its own lane in short hops, begun so that the clock shows a time a quick car can do and the run still has a prize. */
  const home = async () => {
    await until("(window.__micar.event()?.time ?? 99) >= 5 || window.__micar.event()?.state !== 'race'", 240_000);
    for (let s = 20; s <= 440; s += 20) {
      if (await p.evaluate("window.__micar.event()?.state !== 'race'")) break;
      const q = await M<{ x: number; z: number }>('pose()'), lane = (q.x / 2 - x0) * side[0] + (q.z / 2 - z0) * side[1];
      await M(`place(${(x0 + Math.sin(h) * s + side[0] * lane) * 2}, ${(z0 + Math.cos(h) * s + side[1] * lane) * 2}, ${h + Math.PI})`); await p.waitForTimeout(150);
    }
    await until('!!window.__micar.event()?.results', 60_000);
  };

  // 1. the server dies in the middle of the race
  await rent(); ok(await M<boolean>('startEvent("royal_drag")'), 'on the line'); await until("window.__micar.event()?.state === 'race'", 240_000); await p.waitForTimeout(1500);
  const before = disk(); ok(before.open, 'the server knows of the run'); await server.kill();
  await home(); await shows(said('res.held')); ok(true, `the card says: ${said('res.held')}`); await card(said('res.held'));
  ok(/royal_drag/.test(await held()), 'the device keeps the result'); await shot('held');

  // 2. it comes back
  server = await up();
  await p.waitForFunction(t => !document.body.textContent?.includes(t) && /\+\$\d/.test(document.body.textContent ?? ''), said('res.held'), { timeout: 60_000 }); await p.waitForTimeout(1500);
  const paid = disk(); ok(paid.runs === 1 && !paid.open && paid.money > before.money, `the server is back and the run is paid: $${before.money} to $${paid.money}`);
  ok(!/royal_drag/.test(await held()), 'the device has let go of it'); ok(await M<number>('money()') === paid.money, 'the page shows the same money'); await card('+$'); await shot('paid');
  await p.keyboard.press('Escape'); await until('!window.__micar.event()');

  // 3. a run started with no server
  await rent(); await p.waitForTimeout(1000); await server.kill(); await p.waitForTimeout(1500);
  ok(await M<boolean>('startEvent("royal_drag")'), 'a run can be started with no server');
  await shows(said('res.noEntry')); ok(true, `and it says at once: ${said('res.noEntry')}`); await shot('start');
  await until("window.__micar.event()?.state === 'race'", 240_000); await home();
  ok((await body()).includes(said('res.noEntry')), 'and again on the card'); await card(said('res.noEntry')); await shot('noentry');
  ok(!/royal_drag/.test(await held()), 'nothing is kept to be sent');
  server = await up(); await p.waitForTimeout(6000);
  const last = disk(); ok(last.runs === 1 && last.money === paid.money, `the server is back: still one run and $${last.money}`);
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  console.log('SETTLE SMOKE PASSED');
} catch (e) {
  console.error(String((e as Error)?.stack ?? e)); if (errs.length) console.error(errs.slice(0, 5).join('\n')); code = 1;
  for (const page of browser.contexts().flatMap(c => c.pages())) console.error('the page shows: ' + (await page.evaluate(() => document.body.innerText).catch(() => '')).replace(/\n+/g, ' | ').slice(0, 900));
}
await browser.close(); unlinkSync(dist); await server.stop(); process.exit(code);
