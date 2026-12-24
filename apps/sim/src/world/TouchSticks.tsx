// The phone's stick controls (docs/superpowers/plans/2026-11-11-mobile-sticks.md): a steering stick whose knob is a
// wheel, an up-and-down gas stick, hold buttons for Drift and NOS, and the gear buttons when gears are shown. Each
// stick or button follows one finger from the moment it lands until it lifts or the browser takes it back, and writes
// into `touchSticks`, which InputMap reads. Moves change the DOM directly: no React render per touch.
import { useEffect, useRef } from 'react';
import { useLang, t } from '../i18n';
import { TC } from './hudLayout';
import type { TouchHold } from './options';
import { FingerSlot, onSticksReleased, releaseSticks, setSteerStick, touchSticks } from './sticks';

/** degrees the drawn wheel turns at full lock */
const WHEEL_MAX = 180;
const stickBox = 'relative w-[140px] h-[140px] rounded-full border border-white/15 bg-night/40 touch-none select-none pointer-events-auto';

function useStick(onMove: (x: number, y: number) => void) {
  const pad = useRef<HTMLDivElement>(null), knob = useRef<HTMLDivElement>(null);
  const cb = useRef(onMove); cb.current = onMove; // a new render never re-wires the stick (that would drop a thumb)
  useEffect(() => {
    const el = pad.current!, k = knob.current!;
    const f = new FingerSlot(); let cx = 0, cy = 0;
    const put = (x: number, y: number) => {
      const r = el.offsetWidth / 2 - 10;
      k.style.transform = `translate(${x * r}px, ${-y * r}px)`;
      cb.current(x, y);
    };
    const move = (e: PointerEvent) => {
      if (!f.owns(e.pointerId)) return;
      const r = el.offsetWidth / 2 - 10;
      let x = (e.clientX - cx) / r, y = -(e.clientY - cy) / r;
      const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; }
      put(x, y);
    };
    const down = (e: PointerEvent) => {
      e.preventDefault();
      f.down(e.pointerId); // a new thumb always takes the stick, even if the last lift was never reported
      try { el.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
      const b = el.getBoundingClientRect(); cx = b.left + b.width / 2; cy = b.top + b.height / 2;
      el.dataset.on = '1'; move(e);
    };
    const centre = () => { delete el.dataset.on; put(0, 0); };
    // the thumb lifted, the browser took it back, or the stick lost hold of it: back to the middle
    const up = (e: PointerEvent) => { if (f.up(e.pointerId)) centre(); };
    const drop = () => { if (f.clear()) centre(); };
    const hidden = () => { if (document.visibilityState === 'hidden') drop(); };
    const menu = (e: Event) => e.preventDefault();
    const ups = ['pointerup', 'pointercancel', 'lostpointercapture'] as const;
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('contextmenu', menu);
    for (const n of ups) el.addEventListener(n, up);
    // a lift that lands somewhere else still counts; so do switching apps and a paused game
    window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    window.addEventListener('blur', drop); document.addEventListener('visibilitychange', hidden);
    const off = onSticksReleased(drop);
    return () => {
      el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('contextmenu', menu);
      for (const n of ups) el.removeEventListener(n, up);
      window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      window.removeEventListener('blur', drop); document.removeEventListener('visibilitychange', hidden);
      off(); f.clear(); put(0, 0);
    };
  }, []);
  return { pad, knob };
}

/** a button that is on while a finger is on it */
function Hold({ label, aria, set, className }: { label: string; aria: string; set: (on: boolean) => void; className: string }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = ref.current!;
    const f = new FingerSlot();
    const down = (e: PointerEvent) => { e.preventDefault(); f.down(e.pointerId); try { el.setPointerCapture(e.pointerId); } catch { /* not capturable */ } el.dataset.on = '1'; set(true); };
    const off = () => { delete el.dataset.on; set(false); };
    const up = (e: PointerEvent) => { if (f.up(e.pointerId)) off(); };
    const drop = () => { if (f.clear()) off(); };
    const hidden = () => { if (document.visibilityState === 'hidden') drop(); };
    const menu = (e: Event) => e.preventDefault();
    const ups = ['pointerup', 'pointercancel', 'lostpointercapture'] as const;
    el.addEventListener('pointerdown', down); el.addEventListener('contextmenu', menu);
    for (const n of ups) el.addEventListener(n, up);
    window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    window.addEventListener('blur', drop); document.addEventListener('visibilitychange', hidden);
    const unlisten = onSticksReleased(drop);
    return () => {
      el.removeEventListener('pointerdown', down); el.removeEventListener('contextmenu', menu);
      for (const n of ups) el.removeEventListener(n, up);
      window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      window.removeEventListener('blur', drop); document.removeEventListener('visibilitychange', hidden);
      unlisten(); f.clear(); set(false);
    };
  }, [set]);
  return <button ref={ref} type="button" aria-label={aria} className={`h-14 rounded-2xl border-2 border-market/60 bg-night/70 text-market font-cond font-extrabold italic text-lg uppercase select-none touch-none pointer-events-auto data-[on]:bg-market data-[on]:text-night ${className}`}>{label}</button>;
}

/** a one-shot tap (a gear) */
const Tap = ({ label, aria, onTap }: { label: string; aria: string; onTap: () => void }) => (
  <button type="button" aria-label={aria} onPointerDown={e => { e.preventDefault(); onTap(); }} onContextMenu={e => e.preventDefault()}
    className="w-14 h-12 rounded-xl border-2 border-market/60 bg-night/70 text-market font-cond font-extrabold italic text-sm uppercase select-none touch-none pointer-events-auto active:bg-market active:text-night">{label}</button>
);

const steerMove = (x: number) => { setSteerStick(x); };
const gasMove = (_x: number, y: number) => { touchSticks.gasY = y; };
const SET: Readonly<Record<TouchHold, (on: boolean) => void>> = { nos: on => { touchSticks.nos = on; }, drift: on => { touchSticks.drift = on; }, handbrake: on => { touchSticks.hb = on; }, lookBack: on => { touchSticks.look = on; } };

export function TouchSticks({ gears, holds: [a, b], left = false }: { gears: boolean; holds: readonly [TouchHold | null, TouchHold | null]; left?: boolean }) {
  const lang = useLang();
  const wheel = useRef<HTMLDivElement>(null);
  const steer = useStick((x) => { steerMove(x); if (wheel.current) wheel.current.style.transform = `rotate(${x * WHEEL_MAX}deg)`; });
  // the gas stick moves only up and down: its knob stays on the line, its sideways travel is never read
  const gas = useStick((_x, y) => { gasMove(0, y); if (gas.knob.current) gas.knob.current.style.transform = `translate(0px, ${-y * ((gas.pad.current?.offsetWidth ?? 140) / 2 - 10)}px)`; });
  useEffect(() => () => releaseSticks(), []);
  const bottom = { bottom: `calc(${TC.bottom}px + env(safe-area-inset-bottom, 0px))` };
  // the wheel's side and the pedals' side: swapped, and each row turned round, for a left-handed driver
  const at = (side: 'left' | 'right') => ({ ...bottom, [side]: `max(${TC.side}px, calc(env(safe-area-inset-${side}, 0px) + 12px))` });
  const wheelSide = left ? 'right' : 'left', pedalSide = left ? 'left' : 'right';
  return (
    <>
      <div className={`fixed flex flex-col gap-3 ${left ? 'items-end' : 'items-start'}`} style={at(wheelSide)}>
        {gears && (
          <div className={`flex gap-2.5 ${left ? 'flex-row-reverse' : ''}`}>
            <Tap label={t(lang, 'ctl.gearDn')} aria={t(lang, 'ctl.gearDn.aria')} onTap={() => { touchSticks.shiftDn++; }} />
            <Tap label={t(lang, 'ctl.gearUp')} aria={t(lang, 'ctl.gearUp.aria')} onTap={() => { touchSticks.shiftUp++; }} />
          </div>
        )}
        <div ref={steer.pad} className={stickBox} role="slider" aria-label={t(lang, 'ctl.steer')}>
          <div ref={steer.knob} className="absolute left-1/2 top-1/2 -ml-[30px] -mt-[30px] w-[60px] h-[60px] rounded-full bg-night border-2 border-white/80 shadow-lg will-change-transform">
            <div ref={wheel} className="absolute inset-1">
              <svg viewBox="0 0 64 64" aria-hidden="true" className="w-full h-full block">
                <circle cx="32" cy="32" r="27" fill="none" stroke="currentColor" strokeWidth="5" className="text-white/90" />
                <path d="M8 34 Q32 26 56 34" fill="none" stroke="currentColor" strokeWidth="5" className="text-white/90" />
                <path d="M32 31 L32 58" stroke="currentColor" strokeWidth="5" className="text-white/90" />
                <circle cx="32" cy="32" r="6" fill="currentColor" className="text-night" stroke="white" strokeWidth="3" />
                <rect x="29.5" y="4" width="5" height="7" rx="1.5" fill="currentColor" className="text-market" />
              </svg>
            </div>
          </div>
        </div>
      </div>
      <div className="fixed flex flex-col items-end gap-3" style={at(pedalSide)}>
        {(a || b) && (
          <div className={`flex gap-2.5 w-[140px] ${left ? 'flex-row-reverse' : ''}`}>
            {a && <Hold key={a} label={t(lang, 'ctl.' + a)} aria={t(lang, 'ctl.' + a + '.aria')} set={SET[a]} className="flex-1 min-w-0" />}
            {b && <Hold key={b} label={t(lang, 'ctl.' + b)} aria={t(lang, 'ctl.' + b + '.aria')} set={SET[b]} className="flex-[1.35] min-w-0" />}
          </div>
        )}
        <div ref={gas.pad} className={stickBox} role="slider" aria-label={t(lang, 'ctl.pedals')}>
          <div className="absolute left-1/2 top-3 bottom-3 -ml-[11px] w-[22px] rounded-full bg-white/10" />
          <span className="absolute top-2 inset-x-0 text-center text-[11px] font-semibold text-white/50">{t(lang, 'ctl.gas')}</span>
          <span className="absolute bottom-2 inset-x-0 text-center text-[11px] font-semibold text-white/50">{t(lang, 'ctl.brakeR')}</span>
          <div ref={gas.knob} className="absolute left-1/2 top-1/2 -ml-[30px] -mt-[30px] w-[60px] h-[60px] rounded-full bg-night border-2 border-white/80 shadow-lg will-change-transform" />
        </div>
      </div>
    </>
  );
}
