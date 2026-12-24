// The counter's Quick race (Part 2): the ten circuits, each with its one quick event and how many are in its quick room
// now; a tap goes into that room, which the server finds or opens (world/race.ts quickEventOf, findQuick). Every circuit
// is open to every stage (the owner's call). The waiting room (Challenge.tsx) takes over once in.
import { useEffect, useState } from 'react';
import { apiBase, useGameStore } from '../store';
import { t, useLang } from '../i18n';
import { useDriveUi } from '../world/driveUi';
import { TRACK_NAMES } from '../world/data';
import { ALERT, CARD_FRAME, GHOST, PICK, TITLE, useAsked } from './Challenge';
import { say } from '../world/words';
import { Card } from '../world/Card';
import { askLine, quickRows, raceLabel, waitingText } from './challengeCopy';

/** How often the counts are asked for while the card is open. */
const POLL_MS = 5000;
/** The ten circuits, in the Races menu's order. */
const ROWS = quickRows();

export function QuickRace() {
  const lang = useLang();
  const room = useGameStore(s => s.race);
  const denied = useGameStore(s => s.raceDenied);
  const [waiting, setWaiting] = useState<Record<string, number>>({});
  const [asked, ask, silent] = useAsked<string>(), line = askLine(denied, silent); // the circuit tapped: wait for the room, or for a refusal
  const close = () => useDriveUi.setState({ quickRace: false });
  // in a room now (the server found or opened it): the waiting room takes over
  useEffect(() => { if (room) close(); }, [room]);
  // who is waiting where, while the card is open (GET /api/race/quick); offline, the counts stay as they were
  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const r = await fetch(`${apiBase()}/api/race/quick`, { cache: 'no-store' });
        const body = await r.json() as { ok?: boolean; waiting?: unknown };
        if (live && body?.ok && body.waiting && typeof body.waiting === 'object') setWaiting(body.waiting as Record<string, number>);
      } catch { /* no answer: try again on the next round */ }
    };
    void load();
    const id = setInterval(load, POLL_MS);
    return () => { live = false; clearInterval(id); };
  }, []);

  const pick = (track: string) => { if (asked) return; ask(track); useGameStore.getState().quickRace(track); };

  return (
    <Card name={t(lang, 'strip.ch.quickTitle')} className={`${CARD_FRAME} flex flex-col`}>
      <div className={`${TITLE} mb-3 flex-none`}>{t(lang, 'strip.ch.quickTitle')}</div>
      {/* the list scrolls, not the card, so Back stays in view below it with no sticky footer (headless screenshots
          drew the sticky one as a dark box above the card) */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain space-y-1.5">
        {ROWS.map(r => {
          const n = Number(waiting[r.track]) || 0;
          return (
            <button key={r.track} type="button" data-track={r.track} disabled={!!asked} aria-pressed={asked === r.track} onClick={() => pick(r.track)}
              className={`${PICK} flex items-center gap-3 disabled:cursor-not-allowed`}>
              <span className="flex-1 min-w-0">
                <span className="block font-extrabold text-lg leading-tight truncate">{TRACK_NAMES[r.track as keyof typeof TRACK_NAMES]?.[lang] ?? r.track}</span>
                <span className="block not-italic normal-case font-sans text-[13px] opacity-80 truncate">{say(lang, raceLabel(r.eventId))}</span>
              </span>
              <span className="flex-none not-italic normal-case font-sans text-[13px] tabular-nums">{waitingText(lang, n)}</span>
            </button>
          );
        })}
      </div>
      <div className="flex-none -mx-5 px-5 mt-3 pt-3 border-t border-market/20">
        {line && <p role="alert" className={`${ALERT} mb-2`}>{t(lang, line)}</p>}
        <button type="button" data-back onClick={close} className={GHOST}>{t(lang, 'strip.ch.back')}</button>
      </div>
    </Card>
  );
}
