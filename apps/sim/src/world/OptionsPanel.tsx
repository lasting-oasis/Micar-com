// The driver's options, for everyone who drives: opened from the pause card and the lobby (the Garage lists the same rows,
// but a guest has no Garage). One card, three faces: the options, the keyboard's keys, a gamepad's buttons. Every part is
// a button, so touch, arrow keys and a pad all work it (useMenuKeys.ts).
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { setLang, t, useLang } from '../i18n';
import { useGameStore } from '../store';
import { useDriveUi } from './driveUi';
import { PadEar, SLOTS, bind, keyHeard, keyLabel, menuNames, overridesOf, padLabel, padValue, readPad, resolve, seeKey, type Act, type BindResult, type Device } from './bindings';
import { GROUPS, askFor, at, bindActs, fillIn, groupFields, rowsFor, stepped } from './optionRows';
import { getOptions, onOptions, resetOptions, setOption } from './options';

export const useOptions = () => useSyncExternalStore(onOptions, getOptions, getOptions);
const btn = 'min-h-[44px] rounded-lg border border-market/60 px-3 py-1.5 font-cond font-extrabold uppercase italic text-market hover:bg-market hover:text-night';
const row = 'flex min-h-[44px] items-center gap-3 rounded-lg border border-market/30 px-3 py-1.5 text-left hover:border-market', worth = 'flex-none font-cond font-extrabold uppercase italic text-lg text-market';
const head = 'font-cond font-semibold uppercase tracking-[0.14em] text-xs text-haze';
const close = () => useDriveUi.setState({ options: false });

export function OptionsPanel() {
  const open = useDriveUi(s => s.options); return open ? <Card /> : null;
}
function Card() {
  const lang = useLang(), o = useOptions(), pad = useDriveUi(s => s.pad), used = useDriveUi(s => s.device), [face, setFace] = useState<'main' | Device>('main'), [note, setNote] = useState('');
  /** the slot that waits for its key or button; `up`: a pad's was heard, and is still down */
  const [ask, setAsk] = useState<{ act: Act; slot: number; up?: string } | null>(null), wait = ask && !ask.up ? ask : null;
  // hydraulics and the hop have rows for a driver with a car that has the kit, whichever car is driven now
  const kit = useGameStore(s => !!(s.playerId && s.gameState?.players[s.playerId]?.inventory.some(c => s.strip?.cars[c.id]?.cfg.hydraulics)));
  const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0, dev: Device = face === 'pad' ? 'pad' : 'keys', binds = resolve(dev, o[dev]), name = (c: string) => dev === 'pad' ? padLabel(c, pad, lang) : keyLabel(c, lang);
  const menu = padLabel('b9', pad, lang), act = (a: Act) => t(lang, 'act.' + a), fill = (k: string, m: Record<string, string>) => fillIn(t(lang, k), m);
  const root = useRef<HTMLDivElement>(null), before = useRef(document.activeElement as HTMLElement | null);
  useEffect(() => { root.current?.focus({ preventScroll: true }); const b = before.current; return () => { if (b?.isConnected && b !== document.body) b.focus({ preventScroll: true }); }; }, []);
  const took = (code: string, r: BindResult) => {
    if (r.refused) { setNote(fill('opt.' + r.refused, { key: name(code), act: act(ask!.act) })); return; }
    setOption(dev, overridesOf(dev, r.binds)); setNote(r.from ? fill(r.from.now.length ? 'opt.swap' : 'opt.swapNone', { key: name(code), act: act(r.from.act), now: r.from.now.map(name).join(', ') }) : '');
  };
  // waiting for the key or the button: the card takes every key itself meanwhile (data-menu="own"), and a pad's button until it is
  // up again (a moment at most, a wheel's gate stays down): pollMenu may see the press a frame after this, and A would open the slot anew
  useEffect(() => {
    if (!ask) return; let raf = 0, looks = 0; const ear = new PadEar(ask.act, readPad());
    const heard = (code: string, up?: string) => { if (code !== 'cancel') took(code, bind(dev, binds, ask.act, ask.slot, code)); setAsk(up ? { ...ask, up } : null); };
    const kd = (e: KeyboardEvent) => { e.preventDefault(); e.stopImmediatePropagation(); const code = ask.up ? null : keyHeard(dev, e); if (code) { seeKey(e); heard(code); } };
    const look = () => {
      raf = requestAnimationFrame(look); const p = readPad(); if (ask.up) { if (!p || padValue(p, ask.up) <= .5 || ++looks > 20) setAsk(null); return; }
      const code = p && ear.hear(p); if (code) heard(code, code === 'cancel' ? 'b9' : code);
    };
    window.addEventListener('keydown', kd, true); if (dev === 'pad') raf = requestAnimationFrame(look);
    return () => { window.removeEventListener('keydown', kd, true); cancelAnimationFrame(raf); };
  }, [ask]);
  return createPortal(
    /* (on a page the card fills, it starts under the MiCar link, which lies over everything) */
    <div className="fixed inset-0 z-[1050] grid place-items-center bg-night/70 p-3 [@media(max-width:724px)]:pt-[60px] font-sans" onPointerDown={e => { if (e.target === e.currentTarget) close(); }}>
      <div ref={root} tabIndex={-1} data-menu={ask ? 'own' : ''} role="dialog" aria-modal="true" aria-label={t(lang, face === 'main' ? 'opt.title' : 'opt.' + face)} className={`w-[min(560px,100%)] max-h-full ${face === 'main' ? 'scroll-pt-[76px]' : 'scroll-pt-[120px]'} overflow-y-auto overscroll-contain rounded-xl border border-market/40 bg-night p-4 text-white shadow-2xl outline-none`}>
        <div className="sticky -top-4 z-10 -mx-4 -mt-4 mb-2 bg-night px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex-1 font-cond italic font-black uppercase text-3xl leading-none text-market">{t(lang, face === 'main' ? 'opt.title' : 'opt.' + face)}</div>
            <button type="button" data-back onClick={() => { if (face === 'main') close(); else { setFace('main'); setAsk(null); setNote(''); } }} className={btn}>{t(lang, face === 'main' ? 'opt.done' : 'opt.back')}</button>
          </div>
          {/* what is asked for, and what a change did, stay in sight at every row (room for two lines, so the rows do not jump) */}
          {face !== 'main' && <p role="status" className="mt-2 min-h-[36px] text-[13px] leading-[18px] text-haze">{wait ? fill(askFor(dev, wait.act), { act: act(wait.act), esc: menuNames(used, pad, lang).back, menu }) : note || fill('opt.' + dev + '.d', { menu })}</p>}
        </div>
        {/* the language first, its name in both: whoever is looking for it cannot read the rest */}
        {face === 'main' && <button type="button" data-opt="lang" onClick={() => setLang(lang === 'es' ? 'en' : 'es')} className={`${row} mb-4 w-full`}><span className="min-w-0 flex-1 font-semibold text-[15px]">{t(lang, 'opt.lang')}</span><span className={worth}>{t(lang, 'opt.lang.now')}</span></button>}
        {face === 'main' ? GROUPS.map(g => {
          const rows = rowsFor(touch, o).filter(r => r.group === g); if (!rows.length) return null;
          return (
            <section key={g} className="mb-4">
              <div className="mb-1.5 flex items-end justify-between"><h3 className={head}>{t(lang, 'opt.g.' + g)}</h3></div>
              <div className="flex flex-col gap-1.5">
                {rows.map(r => (
                  <button key={r.id} type="button" data-opt={r.id} onClick={() => setOption(r.k, stepped(r, o))} className={row}>
                    <span className="min-w-0 flex-1"><span className="block font-semibold text-[15px]">{t(lang, 'opt.' + r.id)}</span>{r.note && <span className="block text-[12px] leading-snug text-haze">{t(lang, 'opt.' + r.id + '.d')}</span>}</span>
                    <span className={worth}>{t(lang, r.lab[at(r, o)])}</span>
                  </button>
                ))}
                {g === 'controls' && <div className="flex gap-2"><button type="button" onClick={() => setFace('keys')} className={`${btn} flex-1`}>{t(lang, 'opt.keys')}</button><button type="button" onClick={() => setFace('pad')} className={`${btn} flex-1`}>{t(lang, 'opt.pad')}</button></div>}
                <button type="button" onClick={() => resetOptions(groupFields(g))} className="self-end min-h-[44px] px-2 text-[13px] text-haze underline underline-offset-2 hover:text-market">{t(lang, 'opt.defaults')}</button>
              </div>
            </section>
          );
        }) : (
          <>
            <ul className="flex flex-col gap-1.5">
              {bindActs(kit).map(a => (
                <li key={a} className="flex items-center gap-2 text-[15px]">
                  <span className="min-w-0 flex-1 first-letter:uppercase">{act(a)}</span>
                  {Array.from({ length: SLOTS }, (_, i) => { const c = binds[a][i], on = wait?.act === a && wait.slot === i; return <button key={i} type="button" data-bind={a + i} aria-label={`${act(a)}: ${c ? name(c) : t(lang, 'opt.none')}`} onClick={() => { setNote(''); setAsk({ act: a, slot: i }); }} className={`${btn} w-[108px] truncate normal-case ${on ? 'bg-market !text-night' : ''}`}>{on ? '…' : c ? name(c) : '+'}</button>; })}
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => { resetOptions([dev]); setAsk(null); setNote(''); }} className={`${btn} mt-3 w-full`}>{t(lang, 'opt.defaults')}</button>
          </>
        )}
      </div>
    </div>, document.body);
}
