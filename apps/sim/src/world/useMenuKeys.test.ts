import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { menuKeys } from './useMenuKeys';

type El = { tagName: string; click?(): void; [k: string]: unknown };
/** a page: its cards (each with its buttons by name, `<` before the one that goes back), the last on top, and a field beside them
 *  (the chat). A key goes to the window's listeners; what a card left alone reaches the game. */
function page(cards: Record<string, string[]>) {
  const on: ((e: unknown) => void)[] = [], log: string[] = [], box = { x: 0, y: 0, width: 80, height: 44 }, chat: El = { tagName: 'INPUT' };
  const doc = { activeElement: { tagName: 'BODY' } as El, querySelectorAll: () => up };
  let up = Object.entries(cards).map(([card, l]) => {
    const all = l.map((name): El => { const b: El = { tagName: name === 'mail' ? 'INPUT' : 'BUTTON', back: name[0] === '<', click: () => { log.push(name); if (b.back) up = up.filter(c => c.card !== card); }, focus: () => { doc.activeElement = b; }, hasAttribute: () => false, getClientRects: () => [box], getBoundingClientRect: () => box }; return b; });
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
  return { doc, chat, press, focus: (e: El) => { doc.activeElement = e; }, field: () => up[0].all[0] };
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
});
