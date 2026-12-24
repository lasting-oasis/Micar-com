import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../i18n';
import { useGameStore } from '../store';
import { AccountPanel } from '../strip/AccountPanel';
import { useDriveUi } from './driveUi';
import { Notices, noticeMs } from './Notices';

vi.mock('react-dom', async real => ({ ...await real<typeof import('react-dom')>(), createPortal: (x: unknown) => x })); // (a server render has no portals)
const earlier = 'Google sign-in did not load.'; // what the account panel had to say of a way in that failed
vi.mock('../strip/useSignIn', () => ({ useGoogleSignIn: () => ({ note: earlier }), useEmailLink: () => ({ email: '', note: '' }) }));

// The notices, or the panel, as the page draws them with `ui` and `game` in the stores (a server render reads a store's first state).
const stores = [useDriveUi.getInitialState(), useGameStore.getInitialState()] as const, clean = stores.map(s => ({ ...s }));
const drawn = (ui: object, game: object, what: () => unknown = Notices): string => { Object.assign(stores[0], clean[0], ui); Object.assign(stores[1], clean[1], game); vi.stubGlobal('document', { hidden: false, body: {} }); return renderToStaticMarkup(createElement(what as () => null)); };
afterEach(() => { stores.forEach((s, i) => Object.assign(s, clean[i])); vi.unstubAllGlobals(); });
const src = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8'), out = t('en', 'strip.signedOut'), paid = 'Your last race is saved: +$900.';
/** each notice that is drawn: its role, its words, and the classes of the box that gives it its place */
const all = (html: string) => { const box = /^<div class="([^"]*)"><div role/.exec(html)?.[1]; return [...html.matchAll(/<div(?: role="(\w+)")?(?: class="([^"]*)")?><div class="[^"]*bg-(red|emerald)-600[^"]*">([^<]*)</g)].map(m => ({ role: m[1], at: box ?? m[2] ?? '', color: m[3], txt: m[4] })); };

describe('what is said over whatever is open', () => {
  it('lies over the lobby\'s cards, a refusal as well as good news: at the foot of a phone, left of the counter elsewhere, and one over the other when both are there', () => {
    const one = all(drawn({ lobby: true }, { driveNotice: out })); expect(one).toHaveLength(1); expect(one[0]).toMatchObject({ role: 'alert', color: 'red', txt: out });
    const cards = Math.max(...[...src('./DriveLayer.tsx').matchAll(/z-\[(\d+)\]/g)].map(m => +m[1])), z = (at: string) => +(/ z-\[(\d+)\]/.exec(at)?.[1] ?? 0); expect(cards).toBeGreaterThan(900); expect(z(one[0].at)).toBeGreaterThan(cards);
    expect(one[0].at).toMatch(/ bottom-4 /); expect(one[0].at).toContain('md:left-[calc(50vw-210px)] md:max-w-[calc(100vw-452px)]');
    const both = all(drawn({ lobby: true }, { driveNotice: out, goodNotice: paid })); expect(both.map(n => [n.role, n.txt])).toEqual([['alert', out], ['status', paid]]); expect(both[0].at).toBe(both[1].at); expect(both[0].at).toMatch(/flex-col/);
  });
  it('is said once with the account panel open, which has a line of its own for it, whatever that said before; good news is not in there', () => {
    const now = [{ lobby: true, account: true }, { driveNotice: out, goodNotice: paid }] as const, panel = drawn(...now, AccountPanel);
    expect(all(drawn(...now)).map(n => n.txt)).toEqual([paid]); expect(panel).toMatch(new RegExp(`role="alert"[^>]*>${out}<`)); expect(panel).not.toContain(paid);
    expect(drawn({ lobby: true, account: true }, {}, AccountPanel)).toMatch(new RegExp(`role="alert"[^>]*>${earlier}<`)); // (once it has been read)
  });
  it('keeps its place on the road', () => {
    const [bad, good] = all(drawn({ driving: true }, { driveNotice: out, goodNotice: paid })); expect(bad.at).toMatch(/top-24 .*z-\[980\]/); expect(good.at).toMatch(/top-36/);
  });
  it('stays for as long as it takes to be found and read, and nothing of that goes by while the page is hidden', () => {
    for (const key of ['strip.signedOut', 'res.guestLost', 'res.late']) for (const l of ['en', 'es'] as const) expect(noticeMs(t(l, key).length, true, true), key + l).toBeGreaterThan(2000 + 60 * t(l, key).length);
    expect(noticeMs(20, true, true)).toBeLessThan(6000); expect(noticeMs(60, false, true)).toBe(3200); // (on the road it covers the view)
    for (const lobby of [true, false]) expect(noticeMs(60, lobby, false)).toBeNull();
  });
  it('a race that was saved late is good news', () => { const s = src('../VanillaThreeScene.tsx'); expect(s).toMatch(/say = \(s: string, good = false\) => useGameStore\.setState\(good \? \{ goodNotice: s \} : \{ driveNotice: s \}\)/); expect(s).toMatch(/'res\.savedLate'\)[^\n]*, true\);/); });
  it('is drawn by the page, in town as on The Strip', () => { const a = src('../App.tsx'), i = a.indexOf('const RacingHud = '); expect(a.slice(i, a.indexOf('\n};', i))).toContain('<Notices />'); });
});
