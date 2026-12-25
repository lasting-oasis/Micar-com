// A whole visit by one way of driving and nothing else: the keyboard, a gamepad or a touch screen, in English and in Spanish, with the sound
// off and the picture calm. From the door to a car to practise in, its first yards, the race menu, a drag shifted by hand, its result, the pause
// and the car handed back. No step is taken for the driver: the page's hooks are only read. On the way every line the page shows is looked up:
// none may be one of the game's own in the other language.
//   BASE=http://localhost:3123/ [ONLY=keys-en,pad-es] pnpm --filter @micar/sim exec tsx e2e/session.smoke.ts
// against a running server started as for strip.smoke.mjs. Exits 1 on any failed step or page error. Pictures go to e2e/out/.
import { mkdirSync } from 'node:fs';
import { chromium, type Browser, type CDPSession, type Page } from 'playwright';
import { DICT, t as word, type Lang } from '../src/i18n';

type Micar = { pose(): { speed: number; gear: number; rpm: number; redline: number; rotY: number; driving: boolean }; event(): { id: string; state: string; results: boolean } | null; lobby(): boolean; cars(): string[]; audioLevels(): Record<string, number> };
declare global { interface Window { __micar: Micar; __pad: { on: boolean; axes: number[]; down: Record<number, number> }; __said: string[] } }
type Way = 'keys' | 'pad' | 'touch';
/** what a driver's hands can do in a menu and on the road */
type Hands = {
  /** go to the button (a selector, and its words where it has no mark of its own) and press it */ press(css: string, text?: string): Promise<void>;
  /** the same at the door, which is a page like any other: there the keyboard has the browser's own ways */ door(css: string): Promise<void>;
  /** in the race menu, whose arrows are its own: the card chosen, then taken */ card(css: string): Promise<void>;
  gas(on: boolean): Promise<void>; left(on: boolean): Promise<void>; shift(): Promise<void>; races(): Promise<void>; pause(): Promise<void>;
};
const BASE = (process.env.BASE || 'http://localhost:3123/').replace(/\/?$/, '/'), OUT = new URL('./out/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
/** Spanish comes about in each of the ways it can: chosen at the door, or the browser's own. */
const VISITS: { id: string; way: Way; lang: Lang; locale: string }[] = [
  { id: 'keys-en', way: 'keys', lang: 'en', locale: 'en-US' }, { id: 'pad-es', way: 'pad', lang: 'es', locale: 'en-US' }, { id: 'touch-es', way: 'touch', lang: 'es', locale: 'es-MX' },
  { id: 'keys-es', way: 'keys', lang: 'es', locale: 'en-US' }, { id: 'pad-en', way: 'pad', lang: 'en', locale: 'en-US' }, { id: 'touch-en', way: 'touch', lang: 'en', locale: 'es-MX' },
];
const CAR = 'Ronin GT', only = process.env.ONLY?.split(',');
const fail = (m: string): never => { throw new Error('ASSERT: ' + m); };
let who = ''; const ok = (c: unknown, m: string) => { if (!c) fail(m); console.log(`ok  ${who}: ${m}`); };

/** every sentence of the game that is only one language's: its words as shown (capitals or not), and the key they are under (the language's own row says its name in both) */
const only1 = (l: Lang): Map<string, string> => { const other = l === 'en' ? 'es' : 'en', theirs = new Set(Object.values(DICT).map(e => e[other].toUpperCase())); return new Map(Object.entries(DICT).filter(([k, e]) => !k.startsWith('opt.lang') && !theirs.has(e[l].toUpperCase()) && /\p{L}{2}/u.test(e[l])).map(([k, e]) => [e[l].toUpperCase(), k])); };
const FOREIGN: Record<Lang, Map<string, string>> = { en: only1('es'), es: only1('en') };

async function hands(way: Way, p: Page): Promise<Hands> {
  const frames = (n: number) => p.evaluate(k => new Promise<void>(r => { const f = () => { if (k-- <= 0) r(); else requestAnimationFrame(f); }; f(); }), n);
  /** where the button is from the one in focus */
  const way2 = (css: string, text?: string) => p.evaluate(([c, x]) => {
    const l = [...document.querySelectorAll<HTMLElement>(c!)].filter(e => e.getClientRects().length && (!x || (e.textContent ?? '').toUpperCase().includes(x.toUpperCase()))), a = document.activeElement as HTMLElement | null;
    if (!l.length) return 'none'; if (a && l.includes(a)) return 'there'; if (!a || a === document.body || !a.matches('button, input, a')) return 'down';
    const r = a.getBoundingClientRect(), q = l[0].getBoundingClientRect(); return q.top >= r.bottom - 4 ? 'down' : q.bottom <= r.top + 4 ? 'up' : q.left > r.left ? 'right' : 'left';
  }, [css, text] as const);
  const chosen = (css: string) => p.evaluate(c => { const e = document.querySelector(c), on = document.querySelector('[aria-pressed="true"][data-circuit], [aria-pressed="true"][data-event]'); if (!e || !on) return 'none'; const l = [...e.parentElement!.children]; return e === on ? 'there' : l.indexOf(on) < l.indexOf(e) ? 'right' : 'left'; }, css);
  const walk = async (look: () => Promise<string>, go: (to: string) => Promise<void>, what: string) => {
    const until = Date.now() + 90000; let last = '';
    while (Date.now() < until) { last = await look(); if (last === 'there') { await go('ok'); return; } if (last === 'none') await p.waitForTimeout(250); else await go(last); }
    fail(`no way to ${what} by ${way} (last: ${last}, on: ${await p.evaluate(() => (document.activeElement as HTMLElement | null)?.outerHTML.slice(0, 160))})`);
  };
  if (way === 'touch') {
    const cdp: CDPSession = await p.context().newCDPSession(p), at = new Map<number, { x: number; y: number }>();
    /** one finger lands, moves or lifts (null); the others stay where they are */
    const touch = async (id: number, to: { x: number; y: number } | null) => { const was = at.get(id); if (to) at.set(id, to); else at.delete(id); await cdp.send('Input.dispatchTouchEvent', { type: !to ? 'touchEnd' : was ? 'touchMove' : 'touchStart', touchPoints: [{ ...(to ?? was!), id }] }); };
    const mid = async (css: string) => { const b = (await p.locator(css).first().boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2, r: b.width / 2 }; };
    const stick = async (id: number, name: string, dx: number, dy: number, on: boolean) => { if (!on) return touch(id, null); const c = await mid(`[role="slider"][aria-label="${name}"]`); await touch(id, { x: c.x, y: c.y }); await touch(id, { x: c.x + dx * (c.r - 12), y: c.y + dy * (c.r - 12) }); };
    const lang = async () => await p.evaluate(() => document.documentElement.lang) as Lang, tap = async (css: string, text?: string) => { await p.locator(css, text ? { hasText: new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') } : undefined).filter({ visible: true }).first().tap(); };
    return {
      press: tap, door: tap, card: async css => { await p.waitForSelector(css); if (await chosen(css) !== 'there') await tap(css); await tap('[data-races-go]'); },
      gas: async on => stick(1, word(await lang(), 'ctl.pedals'), 0, -1, on), left: async on => stick(2, word(await lang(), 'ctl.steer'), -1, 0, on),
      shift: async () => { const c = await mid(`[aria-label="${word(await lang(), 'ctl.gearUp.aria')}"]`); await touch(3, c); await p.waitForTimeout(60); await touch(3, null); },
      races: async () => tap(`[aria-label="${word(await lang(), 'races.title')}"]`), pause: async () => tap(`[aria-label="${word(await lang(), 'act.pause')}"]`),
    };
  }
  if (way === 'keys') {
    const K: Record<string, string> = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', ok: 'Enter' }, go = async (to: string) => { await p.keyboard.press(K[to]); await frames(1); };
    const hold = (key: string) => async (on: boolean) => { await (on ? p.keyboard.down(key) : p.keyboard.up(key)); }, press = async (key: string) => { await p.keyboard.down(key); await frames(2); await p.keyboard.up(key); };
    return {
      press: (css, text) => walk(() => way2(css, text), go, text ?? css), card: css => walk(() => chosen(css), go, css),
      door: css => walk(() => way2(css), async to => { await p.keyboard.press(to === 'ok' ? 'Enter' : to === 'up' || to === 'left' ? 'Shift+Tab' : 'Tab'); }, css),
      gas: hold('KeyW'), left: hold('KeyA'), shift: () => press('ShiftLeft'), races: () => press('KeyT'), pause: () => press('Escape'),
    };
  }
  const set = (i: number, v: number) => p.evaluate(([b, x]) => { window.__pad.on = true; window.__pad.down[b] = x; }, [i, v] as const);
  /** a tap, however slow the frames are: the page looks at the pad once a frame and sees it down in one of them (held longer than .4 s a direction repeats, and with two slow frames that was two rows at a time: past the one wanted, and back past it) */
  const press = (i: number) => p.evaluate(b => new Promise<void>(r => { const P = window.__pad, next = requestAnimationFrame; P.on = true; P.down[b] = 1; next(() => { P.down[b] = 0; next(() => next(() => r())); }); }), i);
  const P: Record<string, number> = { up: 12, down: 13, left: 14, right: 15, ok: 0 }, go = (to: string) => press(P[to]);
  return {
    press: (css, text) => walk(() => way2(css, text), go, text ?? css), door: css => walk(() => way2(css), go, css), card: css => walk(() => chosen(css), go, css),
    gas: on => set(7, on ? 1 : 0), left: on => p.evaluate(x => { window.__pad.axes[0] = x; }, on ? -1 : 0), shift: () => press(5), races: () => press(12), pause: () => press(9),
  };
}

async function visit(browser: Browser, v: (typeof VISITS)[number]): Promise<void> {
  who = v.id; const t0 = Date.now(), w = (k: string) => word(v.lang, k), phone = v.way === 'touch', errs: string[] = [];
  const ctx = await browser.newContext({ viewport: phone ? { width: 740, height: 360 } : { width: 800, height: 500 }, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone, locale: v.locale, reducedMotion: 'reduce' }), p = await ctx.newPage(); p.setDefaultTimeout(90000);
  p.on('console', m => { if (m.type() === 'error' && !/ERR_TUNNEL_CONNECTION_FAILED|ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED/.test(m.text())) errs.push('console.error: ' + m.text()); }); p.on('pageerror', e => errs.push('pageerror: ' + e.message));
  await p.addInitScript('globalThis.__name = f => f'); // tsx names the functions kept in a const, in what is sent to the page too
  await p.addInitScript(pad => {
    try { localStorage.setItem('cds.graphics', 'low'); } catch { /* */ }
    window.__pad = { on: false, axes: [0, 0, 0, 0], down: {} }; window.__said = [];
    // a pad is not there for a page until one of its buttons was pressed on it
    if (pad) navigator.getGamepads = () => { const P = window.__pad, press = (i: number) => ({ pressed: (P.down[i] ?? 0) > .5, touched: false, value: P.down[i] ?? 0 }); return (P.on ? [{ id: 'Xbox 360 Controller (STANDARD GAMEPAD Vendor: 045e Product: 028e)', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [...P.axes], buttons: Array.from({ length: 17 }, (_, i) => press(i)) }] : [null]) as unknown as Gamepad[]; };
    new MutationObserver(() => { const s = document.querySelector('[data-caption]')?.textContent; if (s && window.__said[window.__said.length - 1] !== s) window.__said.push(s); }).observe(document, { subtree: true, childList: true, characterData: true });
  }, v.way === 'pad');
  const H = await hands(v.way, p), pose = () => p.evaluate(() => window.__micar.pose()), event = () => p.evaluate(() => window.__micar.event());
  const till = async (what: string, f: () => unknown, ms = 90000) => ok(await p.waitForFunction(f, null, { timeout: ms, polling: 100 }).then(() => true, () => false), what);
  /** every line on the page is in the visitor's language: none is one of the game's sentences in the other */
  const read = async (where: string) => {
    const l = await p.evaluate(() => [...new Set([document.body.innerText, ...[...document.querySelectorAll('[aria-label]')].filter(e => e.getClientRects().length).map(e => e.getAttribute('aria-label') ?? '')].join('\n').replace(/^mi\s*\ncar$/gim, 'MiCar').split('\n').map(s => s.trim()).filter(Boolean))]);
    const wrong = l.filter(s => FOREIGN[v.lang].has(s.toUpperCase())); ok(!wrong.length, `${where}: ${l.length} lines, all in ${v.lang === 'es' ? 'Spanish' : 'English'}${wrong.length ? ' but ' + JSON.stringify(wrong.map(s => [s, FOREIGN[v.lang].get(s.toUpperCase())])) : ''}`);
  };
  const shot = (name: string) => p.screenshot({ path: `${OUT}session-${v.id}-${name}.png`, timeout: 120000 }).catch(() => undefined);
  try {
    await p.goto(BASE + 'strip', { waitUntil: 'domcontentloaded' }); await p.waitForSelector('[data-menu] input[type=text]');
    const from = await p.evaluate(() => document.documentElement.lang); ok(from === (v.locale.startsWith('es') ? 'es' : 'en'), `the door is in the browser's language (${v.locale})`);
    if (from !== v.lang) { await H.door(`[data-menu] button[lang="${v.lang}"]`); await p.waitForFunction(l => document.documentElement.lang === l, v.lang, { timeout: 20000 }).catch(() => fail('the language chosen at the door is not the page\'s')); }
    await read('the door'); await shot('door'); await H.door('[data-menu] button[type=submit]');
    await p.waitForSelector('[data-way="practice"]', { timeout: 120000 }); await till('at the counter', () => window.__micar?.lobby()); await read('the counter');
    // the sound off, the picture calm: in the Options, which open from here
    await H.press('[data-menu] button', w('opt.title')); await p.waitForSelector('[data-opt="mute"]'); await read('the options'); await shot('options');
    for (const o of ['mute', 'motion']) await H.press(`[data-opt="${o}"]`);
    const kept = await p.evaluate(() => JSON.parse(localStorage.getItem('micar.driveOptions') ?? '{}')); ok(kept.mute === true && kept.motion === 'low', 'the sound is off and the picture calm, by the driver\'s own hand'); await H.press('[data-back]');
    await H.press('[data-menu] button', CAR); await till('in the car', () => window.__micar.pose().driving);
    if (phone) ok(await p.locator('[role="slider"]').filter({ visible: true }).count() === 2, 'the sticks are up');
    else { const help = await p.locator('[data-help]').innerText(); ok(v.way === 'pad' ? /\bRT\b/.test(help) && !/\bShift\b|Mayús/.test(help) : /\bW\b/.test(help) && !/\bRT\b/.test(help), `the line of help names the ${v.way === 'pad' ? 'pad\'s buttons' : 'keyboard\'s keys'}: ${help.slice(0, 60)}`); }
    await read('in the car'); const p0 = await pose(); await H.gas(true); await till('the gas moves the car', () => window.__micar.pose().speed > 5); await H.left(true); await p.waitForTimeout(2500); await H.left(false); await H.gas(false);
    ok(Math.abs(Math.sin(((await pose()).rotY - p0.rotY) / 2)) > .05, 'and the wheel turns it'); await shot('road');
    // a drag, out of the race menu
    await H.races(); await p.waitForSelector('[data-races="circuit"]'); await p.waitForSelector('[data-circuit="monza"] svg'); await read('the race menu'); await H.card('[data-circuit="monza"]'); await p.waitForSelector('[data-event="royal_drag"]'); await read('its events'); await shot('events'); await H.card('[data-event="royal_drag"]');
    await till('on the start line', () => window.__micar.event()?.id === 'royal_drag', 120000); await H.gas(true); const t1 = Date.now(); let shifts = 0;
    while (Date.now() - t1 < 180000 && !(await event())?.results) { const q = await pose(); if ((await event())?.state === 'race' && q.gear >= 1 && q.rpm > q.redline * .88) { await H.shift(); shifts++; } await p.waitForTimeout(80); }
    await H.gas(false); ok((await event())?.results && shifts > 1, `the drag was driven to its end (${shifts} shifts by hand, ${Math.round((Date.now() - t1) / 1000)} s of this machine's time)`);
    await p.waitForSelector('[data-first]'); await read('the result'); await shot('result');
    const under = await p.evaluate(() => { const foot = document.querySelector('[data-first]')!.closest('.sticky')!, top = foot.getBoundingClientRect().top; return [...foot.parentElement!.querySelectorAll('table, dl, p')].filter(e => !foot.contains(e) && e.getBoundingClientRect().bottom > top + 1).map(e => (e as HTMLElement).innerText.replace(/\s+/g, ' ').slice(0, 60)); });
    ok(!under.length, `the whole result stands over its buttons, without a scroll${under.length ? ': not ' + under.join(' | ') : ''}`);
    await H.press('[data-first]'); await till('back on the road', () => !window.__micar.event() && window.__micar.pose().driving);
    // a pause, and the car goes back
    await H.pause(); await p.waitForSelector('[data-first]'); await read('the pause'); await shot('pause'); await H.press('[data-menu] button', w('practice.counter')); await till('the car is handed back', () => window.__micar.lobby() && !window.__micar.cars().length); await p.waitForSelector('[data-way="practice"]');
    const said = await p.evaluate(() => window.__said), T = Object.entries(DICT).filter(([k]) => k.startsWith('msg.')).map(([, e]) => `(${e[v.lang]})`); ok(said.every(s => T.includes(s)), `what the sounds said was written instead, in the driver's language: ${JSON.stringify(said)}`);
    ok(await p.evaluate(() => Object.keys(localStorage).length > 0) && !errs.length, `no page errors${errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''} (${Math.round((Date.now() - t0) / 1000)} s)`);
  } catch (e) { await shot('failed'); if (errs.length) console.error(errs.slice(0, 5).join('\n')); throw e; } finally { await ctx.close(); }
}

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); let code = 0;
for (const v of VISITS.filter(x => !only || only.includes(x.id))) try { await visit(browser, v); } catch (e) { console.error(`${v.id}: ${String((e as Error)?.stack ?? e).slice(0, 900)}`); code = 1; }
await browser.close(); console.log(code ? 'SESSION SMOKE FAILED' : 'SESSION SMOKE PASSED'); process.exit(code);
