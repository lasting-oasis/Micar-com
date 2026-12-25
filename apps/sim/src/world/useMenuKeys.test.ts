import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { menuKeys, padKeys } from './useMenuKeys';

type El = { tagName: string; click?(): void; [k: string]: unknown };
/** a page: its cards (each with its buttons by name from the top down, `<` before the one that goes back, `!` before the main one, `>` before one beside the last), the last on top, and a field beside them
 *  (the chat). A key goes to the window's listeners; what a card left alone reaches the game. */
function page(cards: Record<string, string[]>) {
  const on: ((e: unknown) => void)[] = [], log: string[] = [], box = { x: 0, y: 0, width: 80, height: 44 }, chat: El = { tagName: 'INPUT' };
  const doc = { activeElement: { tagName: 'BODY' } as El, querySelectorAll: () => up };
  let up = Object.entries(cards).map(([card, l]) => {
    let row = -1;
    const all = l.map((name): El => { const at = name[0] === '>' ? { ...box, x: 100, y: row * 50 } : { ...box, y: ++row * 50 }, b: El = { tagName: name === 'mail' ? 'INPUT' : 'BUTTON', back: name[0] === '<', click: () => { log.push(name.replace(/^[!>]/, '')); if (b.back) up = up.filter(c => c.card !== card); }, focus: () => { doc.activeElement = b; }, hasAttribute: () => name[0] === '!', getClientRects: () => [box], getBoundingClientRect: () => at }; return b; });
    return { card, all, dataset: { menu: '' } as Record<string, string>, getClientRects: () => [box], contains: (e: El) => all.includes(e), querySelector: () => all.find(b => b.back) ?? null, querySelectorAll: () => all };
  });
  vi.stubGlobal('document', doc); vi.stubGlobal('getComputedStyle', () => ({ visibility: 'visible' }));
  vi.stubGlobal('window', { addEventListener: (n: string, f: (e: unknown) => void) => { if (n === 'keydown') on.push(f); }, removeEventListener() {} });
  menuKeys();
  on.push(() => { log.push('menu'); }); // the race menu and the Garage listen on the window themselves
  const press = (key: string, isTrusted = true) => {
    let stop = 0; const e = { key, code: key === ' ' ? 'Space' : key, isTrusted, repeat: false, stopPropagation() { stop ||= 1; }, stopImmediatePropagation() { stop = 2; }, preventDefault() {} };
    for (const f of on) if (stop < 2) f(e); if (!stop) log.push('game'); return log.splice(0).join();
  };
  return { doc, chat, press, said: () => log.splice(0).join(), focus: (e: El) => { doc.activeElement = e; }, field: () => up[0].all.find(b => b.tagName === 'INPUT')! };
}

describe('the keys while a card is up', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it('are the top one\'s alone: Escape, or the one a pad\'s B sends, takes that one away and leaves what is under it, another card or the race menu', () => {
    for (const real of [true, false]) { const { press } = page({ account: ['google', '<close'], replace: ['confirm', '<cancel'] }); expect([press('Escape', real), press('Escape', real), press('Escape', real)]).toEqual(['<cancel', '<close', 'menu,game']); }
  });
  it('and no card has a key of its own beside them: the Account card had one for Escape, and went away with the question over it', () => {
    const src = (f: string) => readFileSync(fileURLToPath(new URL(f, import.meta.url)), 'utf8');
    for (const f of ['../strip/AccountPanel.tsx', '../strip/ReplacePrompt.tsx', '../strip/QuickRace.tsx', '../strip/Challenge.tsx', './DriveLayer.tsx']) expect(src(f), f).not.toMatch(/addEventListener\('key/);
  });
  it('what is typed in the chat as the results come up goes on into the message, the pad\'s A goes to the card, and Tab leads there', () => {
    const { chat, doc, focus, press } = page({ results: ['continue'] }); focus(chat);
    expect([press(' '), press('Enter'), press('ArrowLeft')]).toEqual(['menu,game', 'menu,game', 'menu,game']); expect(doc.activeElement).toBe(chat);
    press('Tab'); expect(doc.activeElement).not.toBe(chat); expect(press('Enter')).toBe('continue');
    focus(chat); press('ArrowDown', false); expect(press('Enter', false)).toBe('continue');
  });
  it('a field on the card keeps the caret\'s keys and Enter, and Escape still closes the card', () => {
    const { field, focus, press } = page({ account: ['mail', '<close'] }); focus(field()); expect([press('ArrowLeft'), press('Enter'), press('Escape')]).toEqual(['', '', '<close']);
  });
  it('a pad writes nothing: its A in a field on the card sends that field\'s form, or presses the card\'s main button', () => {
    const { field, focus, press } = page({ door: ['mail', '!race', 'google'] }), mail = field(); focus(mail); expect(press('Enter', false)).toBe('race'); expect(press('Enter')).toBe('');
    let sent = 0; mail.form = { querySelector: (q: string) => (q.startsWith('[type="submit"]') ? { click: () => { sent++; } } : null) }; expect(press('Enter', false)).toBe(''); expect(sent).toBe(1);
  });
});

describe('a pad at the door, where there is no World yet to read it', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  /** the door's card, and a pad (null: none yet); `step`: a frame with these tokens down, which says what they pressed */
  const door = (first: string[] | null) => {
    const P = page({ door: ['en', '>es', 'mail', '!race', 'google'] }); let pad: string[] | null = first, frame: (() => void) | null = null, stopped = 0;
    vi.stubGlobal('navigator', { getGamepads: () => [null, pad && { connected: true, mapping: 'standard', axes: [0, pad.includes('stick') ? 1 : 0], buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: pad!.includes('b' + i), value: pad!.includes('b' + i) ? 1 : 0 })) }] });
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => { frame = f; return 7; }); vi.stubGlobal('cancelAnimationFrame', (n: number) => { stopped = n; });
    vi.stubGlobal('KeyboardEvent', class { isTrusted = false; repeat = false; stopImmediatePropagation() {} preventDefault() {} constructor(_n: string, o: object) { Object.assign(this, o); } });
    const off = padKeys(); return { ...P, off, stopped: () => stopped, step: (...down: string[]) => { pad = down; frame!(); return P.said(); } };
  };
  it('A joins, once a press, and the first press of all, which is what lets the page see the pad, counts', () => {
    const D = door(null); D.focus(D.field()); expect([D.step('b0'), D.step('b0'), D.step(), D.step('b0')]).toEqual(['race', '', '', 'race']);
  });
  it('a button held since before the card came up is no press on it', () => { const D = door(['b0']); expect([D.step('b0'), D.step(), D.step('b0')]).toEqual(['', '', 'race']); });
  it('the d-pad and the stick move on the card, across it too (the languages are side by side), and A presses what they are on', () => {
    const D = door([]), go = (...l: string[]) => l.map(b => D.step(b) + D.step()).join(); D.focus(D.field());
    expect(go('b13', 'stick', 'b0')).toBe(',,google'); expect(go('b12', 'b12', 'b12', 'b15', 'b0', 'b14', 'b0')).toBe(',,,,es,,en'); expect(go('stick', 'b0'), 'in the field A joins').toBe(',race'); expect(D.doc.activeElement).toBe(D.field());
  });
  it('and it is left alone once the card is gone', () => { const D = door([]); D.off(); expect(D.stopped()).toBe(7); });
});
