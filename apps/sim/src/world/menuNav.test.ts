import { describe, expect, it } from 'vitest';
import { fieldKeeps, menuKeyOf, nextFocus, repeats, type MenuKey, type Rect } from './menuNav';

const col = (n: number, x = 0, w = 200): Rect[] => Array.from({ length: n }, (_, i) => ({ x, y: i * 50, w, h: 40 }));
const go = (b: Rect[], from: number, ...ks: MenuKey[]) => ks.reduce((c, k) => nextFocus(b, c, k), from);
/** every button can be reached from every other with the arrows alone */
const allReached = (b: Rect[]) => b.every((_, a) => { const seen = new Set([a]), q = [a]; while (q.length) { const c = q.pop()!; for (const k of ['up', 'down', 'left', 'right'] as const) { const n = nextFocus(b, c, k); if (!seen.has(n)) { seen.add(n); q.push(n); } } } return seen.size === b.length; });

describe('moving through a menu', () => {
  it('starts at the first button, goes down a column and round at its end', () => { const b = col(4); expect(nextFocus(b, -1, 'down')).toBe(0); expect(go(b, 0, 'down', 'down')).toBe(2); expect(go(b, 3, 'down')).toBe(0); expect(go(b, 0, 'up')).toBe(3); expect(nextFocus([], -1, 'down')).toBe(-1); });
  it('a row under a wide button: down enters it, left and right move along it and stop at its ends', () => {
    const b: Rect[] = [{ x: 0, y: 0, w: 300, h: 40 }, { x: 0, y: 50, w: 90, h: 40 }, { x: 100, y: 50, w: 90, h: 40 }, { x: 200, y: 50, w: 100, h: 40 }];
    expect(go(b, 0, 'down')).toBe(2); expect(go(b, 2, 'right')).toBe(3); expect(go(b, 3, 'right')).toBe(3); expect(go(b, 2, 'left', 'left')).toBe(1); expect(go(b, 1, 'up')).toBe(0); expect(go(b, 0, 'left')).toBe(0);
  });
  it('Tab goes in page order, round and round, and back with Shift', () => { const b = col(3); expect(go(b, 0, 'next', 'next', 'next')).toBe(0); expect(go(b, 0, 'prev')).toBe(2); expect(nextFocus(b, -1, 'prev')).toBe(2); });
  it('leaves no button out: a column, a grid, two columns of different heights, and 300 random menus', () => {
    expect(allReached(col(9))).toBe(true); expect(allReached([...col(5, 0, 80), ...col(3, 120, 200)])).toBe(true); expect(allReached([0, 1, 2].flatMap(r => [0, 1, 2, 3].map(c => ({ x: c * 60, y: r * 60, w: 48, h: 48 }))))).toBe(true);
    let s = 3; const rnd = (n: number) => (s = (s * 1103515245 + 12345) % 2147483648) % n;
    for (let i = 0; i < 300; i++) { const rows = 1 + rnd(6), b: Rect[] = []; for (let r = 0; r < rows; r++) { const c = 1 + rnd(4), w = 320 / c; for (let k = 0; k < c; k++) b.push({ x: k * w, y: r * 52, w: w - 8, h: 44 }); } if (!allReached(b)) throw new Error(JSON.stringify(b)); }
  });
  it('knows the keys', () => { expect(['ArrowUp', 'Enter', ' ', 'Escape', 'w'].map(key => menuKeyOf({ key }))).toEqual(['up', 'ok', 'ok', 'back', null]); expect(menuKeyOf({ key: 'Tab', shiftKey: true })).toBe('prev'); });
  it('a text field keeps the keys it is written with: on the card the caret\'s and Enter, beside it (the chat) all but Tab and Escape', () => {
    const all: MenuKey[] = ['up', 'down', 'left', 'right', 'next', 'prev', 'ok', 'back'], keeps = (tag: string, inside: boolean) => all.filter(k => fieldKeeps(k, tag, inside));
    expect(keeps('INPUT', true)).toEqual(['left', 'right', 'ok']); expect(keeps('TEXTAREA', true)).toEqual(['up', 'down', 'left', 'right', 'ok']); expect(keeps('SELECT', true)).toEqual(['up', 'down', 'left', 'right', 'ok']);
    for (const tag of ['INPUT', 'TEXTAREA', 'DIV']) expect(keeps(tag, false)).toEqual(['up', 'down', 'left', 'right', 'ok']);
  });
  it('a held direction fires at once, waits .4 s, then goes on every .13 s at any frame rate', () => { for (const fps of [30, 60, 120]) { let was = -1, n = 0; for (let i = 0; i <= fps; i++) { const t = i / fps; if (repeats(t, was)) n++; was = t; } expect(n, fps + ' fps').toBe(6); } });
});
