// Moving through a menu with the arrow keys or a gamepad: which button is next. Pure, so it is tested without a page;
// useMenuKeys.ts reads the boxes off the page and moves the focus.
export type Rect = { x: number; y: number; w: number; h: number };
export type MenuKey = 'up' | 'down' | 'left' | 'right' | 'next' | 'prev' | 'ok' | 'back';

/** What a key means in a menu (null: nothing). Tab goes to the next one, with Shift to the one before. */
export function menuKeyOf(e: { key: string; shiftKey?: boolean }): MenuKey | null {
  switch (e.key) { case 'ArrowUp': return 'up'; case 'ArrowDown': return 'down'; case 'ArrowLeft': return 'left'; case 'ArrowRight': return 'right'; case 'Tab': return e.shiftKey ? 'prev' : 'next'; case 'Enter': case ' ': return 'ok'; case 'Escape': return 'back'; default: return null; }
}

/** Whether a key pressed in a text field stays the field's. One on the card keeps the caret's keys and Enter (a list and a text of
 *  many lines keep up and down too); one beside it, the chat say, all but Tab and Escape: a space typed as the results come up
 *  belongs in the message, and must not press their button. */
export const fieldKeeps = (k: MenuKey, tag: string, inside: boolean): boolean => inside && tag === 'INPUT' ? /^(left|right|ok)$/.test(k) : !/^(next|prev|back)$/.test(k);

/** The button to go to from button `cur` (-1: none yet, which goes to the first). An arrow takes the nearest one that
 *  way, minding sideways distance three times as much, so a column stays a column; up and down wrap round at the ends,
 *  left and right stay where they are. next / prev go in page order, round and round. */
export function nextFocus(b: readonly Rect[], cur: number, k: MenuKey): number {
  const n = b.length; if (!n) return -1; if (cur < 0 || cur >= n) return k === 'prev' ? n - 1 : 0;
  if (k === 'next') return (cur + 1) % n; if (k === 'prev') return (cur - 1 + n) % n; if (k === 'ok' || k === 'back') return cur;
  const vert = k === 'up' || k === 'down', s = k === 'down' || k === 'right' ? 1 : -1, c = b[cur];
  // the gap between two spans on an axis (0 where they overlap), so a wide button is not far from a narrow one under it
  const off = (o: Rect) => vert ? Math.max(0, o.x - (c.x + c.w), c.x - (o.x + o.w)) : Math.max(0, o.y - (c.y + c.h), c.y - (o.y + o.h));
  const along = (o: Rect) => s * (vert ? o.y + o.h / 2 - (c.y + c.h / 2) : o.x + o.w / 2 - (c.x + c.w / 2)), side = (o: Rect) => Math.abs(vert ? o.x + o.w / 2 - (c.x + c.w / 2) : o.y + o.h / 2 - (c.y + c.h / 2));
  let best = -1, cost = Infinity;
  for (let i = 0; i < n; i++) { if (i === cur) continue; const a = along(b[i]); if (a <= 1) continue; if (!vert && off(b[i]) > 0) continue; const v = a + 3 * off(b[i]) + .01 * side(b[i]); if (v < cost) { cost = v; best = i; } }
  if (best >= 0 || !vert) return best >= 0 ? best : cur;
  for (let i = 0; i < n; i++) { const v = along(b[i]) + 3 * off(b[i]) + .01 * side(b[i]); if (v < cost) { cost = v; best = i; } } // round to the far end
  return best;
}

/** A held direction repeats: at once, after .4 s, then every .13 s. Returns whether it fires now. `t`: seconds held, `was`: at the last look. */
export const repeats = (t: number, was: number): boolean => was < 0 || (t >= .4 && Math.floor((t - .4) / .13) > Math.floor((Math.max(was, .27) - .4) / .13));
