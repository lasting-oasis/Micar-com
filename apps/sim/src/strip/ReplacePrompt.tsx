import { createPortal } from 'react-dom';
import { useGameStore } from '../store';
import { useLang, t, type Lang } from '../i18n';
import { Card } from '../world/Card';
import { useDriveUi } from '../world/driveUi';
import { called } from './challengeCopy';

/** The warning copy: the money a sign-in would replace, with separators and no decimals. */
export const replaceCopy = (money: number, lang: Lang = 'en'): string =>
  t(lang, 'strip.replace').replace('{money}', '$' + Math.round(money).toLocaleString('en-US'));

/** Whether to ask now. Not over a race: one of people begins by itself, whatever is open, and the driver's keys would answer.
 *  The question waits until that race's card is closed. In a pause it is asked: its menu is where one signs in. */
export const askNow = (u: Pick<ReturnType<typeof useDriveUi.getState>, 'evType' | 'paused' | 'results'>, racing: boolean): boolean => !u.results && (u.paused || !(u.evType || racing));

/** Signing in to an account that already exists replaces this session's run: ask first. Shown once the server asked. */
export function ReplacePrompt() {
  const lang = useLang();
  const prompt = useGameStore(s => s.linkPrompt), racing = useGameStore(s => called(s.race, s.playerId)), now = useDriveUi(s => askNow(s, racing)), ask = !!prompt && now;
  const money = useGameStore(s => (s.playerId ? s.gameState?.players[s.playerId]?.money : null) ?? s.linkPrompt?.money ?? 0); // as it is now: the question may have waited through a race that paid
  const notice = useGameStore(s => s.driveNotice);
  const cancel = () => useGameStore.setState({ linkPrompt: null, pendingLink: null });
  const confirm = () => {
    const { pendingLink, linkAccount } = useGameStore.getState();
    if (pendingLink) linkAccount({ ...pendingLink, confirmReplace: true });
    else cancel();
  };
  if (!ask) return null;
  return createPortal(
    <Card over modal role="alertdialog" name={t(lang, 'strip.replaceTitle')} className="fixed inset-0 z-[1100] grid place-items-center bg-night/70 p-4 font-sans">
      <div className="w-[340px] max-w-full rounded-xl border border-market/40 bg-night p-5 text-white shadow-2xl flex flex-col gap-3">
        <div className="font-cond italic font-black uppercase text-2xl text-market leading-none">{t(lang, 'strip.replaceTitle')}</div>
        <p className="text-[15px] leading-snug text-white/90">{replaceCopy(money, lang)}</p>
        {notice && <p role="alert" className="text-[13px] text-[#ff8a96]">{notice}</p>}
        <button type="button" onClick={confirm} className="min-h-[44px] rounded-lg bg-market py-2 font-cond font-extrabold uppercase italic text-night">{t(lang, 'strip.confirm')}</button>
        <button type="button" autoFocus data-first data-back onClick={cancel} className="min-h-[44px] rounded-lg border border-market/60 py-2 font-cond font-extrabold uppercase italic text-market">{t(lang, 'strip.cancel')}</button>
      </div>
    </Card>, document.body);
}
