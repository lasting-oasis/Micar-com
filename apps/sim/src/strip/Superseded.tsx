import { createPortal } from 'react-dom';
import { useGameStore } from '../store';
import { useDriveUi } from '../world/driveUi';
import { useLang, t } from '../i18n';

/** The account was opened in another tab or on another device, and the server let this page go: said between races (one that is on is driven to its end), with the way back. */
export function Superseded() {
  const lang = useLang(), on = useGameStore(s => s.superseded), busy = useDriveUi(s => s.eventLive || !!s.results);
  if (!on || busy) return null;
  return createPortal(
    <div className="fixed inset-0 z-[1100] grid place-items-center bg-night/70 p-4 font-sans" data-menu role="alertdialog" aria-modal="true" aria-label={t(lang, 'strip.else.title')}>
      <div className="w-[340px] max-w-full rounded-xl border border-market/40 bg-night p-5 text-white shadow-2xl flex flex-col gap-3">
        <div className="font-cond italic font-black uppercase text-2xl text-market leading-none">{t(lang, 'strip.else.title')}</div>
        <p className="text-[15px] leading-snug text-white/90">{t(lang, 'strip.else.text')}</p>
        <button type="button" autoFocus data-first onClick={() => useGameStore.getState().playHere()} className="min-h-[44px] rounded-lg bg-market py-2 font-cond font-extrabold uppercase italic text-night">{t(lang, 'strip.else.here')}</button>
      </div>
    </div>, document.body);
}
