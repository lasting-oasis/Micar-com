import { useEffect } from 'react';
import { useGameStore } from '../store';
import { useDriveUi } from './driveUi';
import { useSeen } from './usePage';

/** How long a refusal of `chars` letters stays (ms): on the road a glance, as it lies over the view; in the lobby, where the whole page may change as it comes, until it is found and read. Null: for now;
 *  nothing goes by while the page is hidden (`seen` false), and one that was signed out in another window is told when its driver comes back to it. */
export const noticeMs = (chars: number, lobby: boolean, seen: boolean): number | null => !seen ? null : lobby ? 3200 + 60 * chars : 3200;

const notice = (role: 'alert' | 'status', color: string, txt: string, at?: string) => (
  <div role={role} className={at}>
    <div className={`${color} text-white text-xs font-bold px-4 py-2 rounded-xl shadow-2xl`}>{txt}</div>
  </div>
);

/** What is said over whatever is open, once: what was refused, or lost with the connection (store.ts driveNotice; the account panel has a line of its own for it), and good news. In the lobby it lies over its cards and
 *  the account panel, which open just as it comes: at the foot of a phone, however it is held; left of the counter (340 px, 80 from the right edge) wherever that stands at the side. */
export function Notices() {
  const said = useGameStore(s => s.driveNotice), good = useGameStore(s => s.goodNotice), lobby = useDriveUi(s => s.lobby), panel = useDriveUi(s => s.account), seen = useSeen(), stays = said ? noticeMs(said.length, lobby, seen) : null;
  useEffect(() => { if (stays === null) return; const id = setTimeout(useGameStore.getState().clearDriveNotice, stays); return () => clearTimeout(id); }, [said, stays]);
  useEffect(() => { if (!good || !seen) return; const id = setTimeout(useGameStore.getState().clearGoodNotice, 9000); return () => clearTimeout(id); }, [good, seen]); // it comes while the world is still loading
  const bad = panel ? null : said, red = 'bg-red-600/95', green = 'bg-emerald-600/95';
  if (!lobby) return (
    <>
      {bad && notice('alert', red, bad, 'fixed top-24 left-1/2 -translate-x-1/2 z-[980] pointer-events-none')}
      {good && notice('status', green, good, 'fixed z-[1050] pointer-events-none w-max -translate-x-1/2 left-1/2 top-36 max-w-[calc(100vw-32px)]')}
    </>
  );
  return (bad || good) && (
    <div className="fixed z-[1050] pointer-events-none w-max -translate-x-1/2 flex flex-col items-center gap-2 left-1/2 bottom-4 max-w-[calc(100vw-32px)] md:bottom-auto md:top-36 md:left-[calc(50vw-210px)] md:max-w-[calc(100vw-452px)] [@media(max-height:480px)]:top-auto [@media(max-height:480px)]:bottom-4 [@media(max-height:480px)]:left-[max(88px,calc(50vw-210px))] [@media(max-height:480px)]:max-w-[max(160px,calc(100vw-452px))]">
      {bad && notice('alert', red, bad)}
      {good && notice('status', green, good)}
    </div>
  );
}
