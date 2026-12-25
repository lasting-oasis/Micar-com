// Keys inside a menu. Every card of the driving layer that takes the driver's attention is marked [data-menu]; while one
// shows, the menu keys go to it and not to the game (which took Enter, Space and Tab for itself and left a driver without
// a mouse stuck at the counter): the arrows and Tab move between its buttons, Enter and Space press the one in focus, or
// its main one ([data-first]) when none is, Escape presses its [data-back]. A card without a way back leaves Escape to
// the game, which pauses or goes on. Every other key is the game's as before. A gamepad comes through here too
// (InputMap.pollMenu sends the same keys). The race menu and the Garage have keys of their own ([data-menu="own"]); no
// other card listens for any, and a key the top one takes is nobody else's: one Escape closed two cards.
import { useEffect } from 'react';
import { padValue, readPad } from './bindings';
import { fieldKeeps, menuKeyOf, nextFocus } from './menuNav';

const FOCUS = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]';
const shown = (e: HTMLElement): boolean => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
/** The menu on top: the last one showing. */
export const topMenu = (): HTMLElement | null => { const l = [...document.querySelectorAll<HTMLElement>('[data-menu]')].filter(shown); return l[l.length - 1] ?? null; };

// the keys pressed since this menu came up: one held from before it (the gas at the finish) only repeats, and does nothing
const pressed = new Set<string>(); let at: HTMLElement | null = null;
function onKey(e: KeyboardEvent): void {
  const k = e.ctrlKey || e.metaKey ? null : menuKeyOf(e), root = k && topMenu(); if (!k || !root || root.dataset.menu === 'own') return;
  if (root !== at) { pressed.clear(); at = root; }
  const el = document.activeElement as HTMLElement | null, inside = !!el && root.contains(el), field = !!el && (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) || el.isContentEditable);
  // a field keeps the keys it is written with, on the card or beside it; a pad writes nothing, so its keys (not isTrusted) are the card's wherever the focus was left, and its A in a field sends the field's form
  if (field && e.isTrusted && fieldKeeps(k, el!.tagName, inside)) { if (inside) e.stopImmediatePropagation(); return; }
  const back = k === 'back' ? root.querySelector<HTMLElement>('[data-back]') : null; if (k === 'back' && !back) return;
  e.stopImmediatePropagation(); e.preventDefault();
  if (e.repeat && !pressed.has(e.code)) return; pressed.add(e.code);
  if (back) { if (!e.repeat) back.click(); return; }
  const l = [...root.querySelectorAll<HTMLElement>(FOCUS)].filter(shown); if (!l.length) return;
  root.dataset.keys = ''; // shows which button is in focus from the first key on (index.css)
  const cur = inside ? l.indexOf(el!) : -1, main = l.findIndex(b => b.hasAttribute('data-first'));
  const press = field && inside ? (el as HTMLInputElement).form?.querySelector<HTMLElement>('[type="submit"]:not([disabled])') ?? l[main] : l[cur >= 0 ? cur : main];
  if (k === 'ok' && press) { if (!e.repeat) press.click(); return; }
  const to = cur < 0 && k !== 'prev' ? Math.max(0, main) : nextFocus(l.map(b => { const r = b.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }), cur, k);
  l[to]?.focus(); l[to]?.scrollIntoView?.({ block: 'nearest' });
}
const onKeyUp = (e: KeyboardEvent): void => { pressed.delete(e.code); if (e.key === ' ' && at && at === topMenu() && !/^(INPUT|TEXTAREA)$/.test((e.target as HTMLElement | null)?.tagName ?? '')) e.preventDefault(); }; // Firefox clicks on Space's way up
// A tap counts on the card it began on. A finger that goes down beside a card closes it, and one on the gear button may meet
// the results coming up: the click that follows lands on whatever is there by then, and would rent a car or skip the results.
let downIn: Element | null | undefined;
const cardOf = (e: Event): Element | null => (e.target as Element | null)?.closest?.('[data-menu]') ?? null;
const onDown = (e: Event): void => { downIn = cardOf(e); };
const onClick = (e: MouseEvent): void => { const card = cardOf(e); if (e.detail > 0 && card && downIn !== undefined && card !== downIn) { e.stopPropagation(); e.preventDefault(); } };
const ON = [['keydown', onKey], ['keyup', onKeyUp], ['pointerdown', onDown], ['click', onClick]] as [string, EventListener][];
export const menuKeys = (): (() => void) => { for (const [n, f] of ON) window.addEventListener(n, f, true); return () => { for (const [n, f] of ON) window.removeEventListener(n, f, true); }; };
export function useMenuKeys(): void { useEffect(menuKeys, []); }

/** A pad on a card with no World behind it yet, the door's: nobody else reads the pad there (InputMap.pollMenu), and a driver with nothing
 *  but a pad stood before it. The d-pad and the left stick move, A presses. The keyboard keeps the browser's own ways on a page. */
const PAD_KEYS = [['ArrowUp', ['b12', 'a1-']], ['ArrowDown', ['b13', 'a1+']], ['ArrowLeft', ['b14', 'a0-']], ['ArrowRight', ['b15', 'a0+']], ['Enter', ['b0']]] as const;
export function padKeys(): () => void {
  let raf = 0, held: Set<string> | null = null;
  const look = () => {
    raf = requestAnimationFrame(look); const p = readPad(), now = new Set<string>(PAD_KEYS.filter(([, l]) => p && l.some(c => padValue(p, c) > .5)).map(([key]) => key));
    const was = held ?? now; held = now; // (what was down before the card came up is no press on it)
    for (const key of now) if (!was.has(key)) onKey(new KeyboardEvent('keydown', { key, code: key, cancelable: true }));
  };
  look(); return () => cancelAnimationFrame(raf);
}
export function usePadKeys(): void { useEffect(padKeys, []); }
