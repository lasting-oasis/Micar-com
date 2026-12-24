import { useEffect, useRef, type ReactNode } from 'react';

/** Whether a card that comes up takes the focus from where it is: not from a message being typed, nor from a card over it (one
 *  that is opened `over` another card does), and not when a button of its own has it already. */
export const takesFocus = (at: Element | null, root: Element, over: boolean): boolean => !root.contains(at) && (over || !at?.closest('input, textarea, [data-menu]'));

/** A card of the driving layer: the menu keys go to it ([data-menu], useMenuKeys.ts), and a screen reader is told of it. It
 *  is a dialog with a name, which takes the focus as it comes up. `modal`: it lies over everything, so nothing behind it can
 *  be used. `over`: it is opened over another card, whose focus it takes, and gives back as it goes. A card over a modal one
 *  has to be both: a Mac's screen reader is told of nothing outside the modal card that has the focus. */
export function Card({ name, modal, over = false, role = 'dialog', className, children, ...rest }: { name: string; modal?: boolean; over?: boolean; role?: 'dialog' | 'alertdialog'; className: string; children: ReactNode; 'data-counter'?: string }) {
  const root = useRef<HTMLDivElement>(null), before = useRef(typeof document === 'undefined' ? null : document.activeElement as HTMLElement | null);
  useEffect(() => {
    const el = root.current!, b = before.current; if (takesFocus(document.activeElement, el, over)) el.focus({ preventScroll: true });
    return () => { if (over && b?.isConnected && b !== document.body) b.focus({ preventScroll: true }); };
  }, []);
  return <div ref={root} tabIndex={-1} data-menu role={role} aria-modal={modal} aria-label={name} className={`outline-none ${className}`} {...rest}>{children}</div>;
}
