// A challenge race's screens in the Strip's lobby: the counter's button, the card that makes a room (a race, a car, a
// link), and the waiting room. They read the store's room (store.ts keeps it as the server last sent it) and send what
// the player asks; the rules are the server's (world/race.ts). The words are in i18n.tsx (challengeCopy.ts lists them).
import { useEffect, useMemo, useRef, useState } from 'react';
import { useGameStore } from '../store';
import { useLang, t } from '../i18n';
import { useDriveUi } from '../world/driveUi';
import { EVENTS, TRACK_NAMES, stageOf } from '../world/data';
import { RENTAL_FLEET } from '../world/rental';
import { RACE_MAX, RACE_MIN } from '../world/race';
import { serverNow } from '../world/raceNet';
import { say } from '../world/words';
import { Card } from '../world/Card';
import { askLine, carLabel, denyKey, placeText, raceLabel, rowsOf, shareUrl, sizeToAsk, sizesFor, startsInSeconds, unanswered, type Asked } from './challengeCopy';

// the rental counter's card and rows (DriveLayer.tsx), so the lobby's three cards sit in the same place on any screen;
// on a phone these are tall, so they stop short of the right edge, where the lobby's pause button sits
/** A card's frame. CARD scrolls as a whole; a card with a foot (below, and the Quick race card) only its list. */
export const CARD_FRAME = 'pointer-events-auto absolute left-4 right-16 bottom-6 md:left-auto md:right-20 md:bottom-auto md:top-24 md:w-[340px] max-h-[calc(100dvh-6rem)] rounded-xl border border-market/40 bg-night/95 p-5 text-white shadow-2xl';
export const CARD = `${CARD_FRAME} overflow-y-auto overscroll-contain`;
export const ROW = 'w-full min-h-[44px] rounded-lg px-4 py-2 font-cond uppercase italic';
export const TITLE = 'font-cond italic font-black uppercase text-2xl md:text-3xl leading-none text-market';
export const LABEL = 'font-cond font-semibold uppercase tracking-[0.14em] text-xs text-haze';
export const SOLID = `${ROW} bg-market text-night font-extrabold text-center disabled:opacity-45 disabled:cursor-not-allowed`;
export const GHOST = `${ROW} border border-market/60 text-market font-extrabold text-center enabled:hover:bg-market enabled:hover:text-night disabled:opacity-45 disabled:cursor-not-allowed`;
export const PICK = `${ROW} text-left border border-market/60 aria-pressed:bg-market aria-pressed:text-night hover:border-market`;
export const ALERT = 'font-sans text-[13px] text-[#ff8a96]';
/** A card with a foot: what goes on from it, in reach however long the lists above it are. The foot is under the LIST, not
 *  over it, so the row the keys are on is never behind it; and LIST scrolls until there is room under that row too, which
 *  leaves the next one, past a heading, nearer than the foot's buttons (the arrows go to the nearest: menuNav.ts). */
const FOOTED = `${CARD_FRAME} flex flex-col`, LIST = 'min-h-0 flex-1 overflow-y-auto overscroll-contain scroll-pb-14 -mx-5 -mt-5 px-5 pt-5', FOOT = 'flex-none -mx-5 px-5 pt-3 border-t border-market/20';
/** a line with a name in it: the name goes in as it is (a name may hold a "$", which replace() would read as a pattern) */
const fill = (text: string, hole: string, value: string) => text.replace(hole, () => value);

/** What was asked of the server and has no answer yet (null: nothing), so that it is asked once. A refusal opens it again;
 *  and no answer at all (the connection was remade between): a new connection does at once, and time does after ASK_MS.
 *  `silent`: the last request ended so, which the card says (askLine). */
const ASK_MS = 10_000;
export function useAsked<T>(): [asked: T | null, ask: (what: T) => void, silent: boolean] {
  const [q, setQ] = useState<Asked<T>>({ asked: null, silent: false }), denied = useGameStore(s => s.raceDenied), player = useGameStore(s => s.playerId);
  useEffect(() => { if (denied) setQ({ asked: null, silent: false }); }, [denied]);
  useEffect(() => { setQ(unanswered); }, [player]);
  useEffect(() => { if (q.asked === null) return; const id = setTimeout(() => setQ(unanswered), ASK_MS); return () => clearTimeout(id); }, [q.asked]);
  return [q.asked, what => setQ({ asked: what, silent: false }), q.silent];
}

/** The counter's ways into a race of people: a challenge (a room and its link) and a quick race (a room filling on a
 *  circuit); under them, what the server last said about one (a link to a room that is gone or full). */
export function ChallengeButton() {
  const lang = useLang();
  const denied = useGameStore(s => s.raceDenied);
  return (
    <>
      <button type="button" className={`${SOLID} text-lg`} onClick={() => { useGameStore.setState({ raceDenied: null }); useDriveUi.setState({ challenge: true }); }}>
        {t(lang, 'strip.ch.button')}
      </button>
      <button type="button" className={`${GHOST} text-lg`} onClick={() => { useGameStore.setState({ raceDenied: null }); useDriveUi.setState({ quickRace: true }); }}>
        {t(lang, 'strip.ch.quick')}
      </button>
      {denied && <p role="alert" className={ALERT}>{t(lang, denyKey(denied))}</p>}
    </>
  );
}

/** Pick the race and the car. With no room this makes one (Get the link); in a room it is the host changing what is raced next. */
export function ChallengeSetup() {
  const lang = useLang();
  const rep = useGameStore(s => s.strip?.rep ?? 0);
  const room = useGameStore(s => s.race);
  const denied = useGameStore(s => s.raceDenied);
  const editing = useRef(!!useGameStore.getState().race).current;
  const races = useMemo(() => { const stage = stageOf(rep); return EVENTS.filter(e => e.stage <= stage); }, [rep]);
  const [eventId, setEventId] = useState(room?.eventId ?? races[0]?.id ?? '');
  const [car, setCar] = useState<string>(room?.car ?? 'ronin');
  const raceMax = useGameStore(s => s.caps.raceMax), inRoom = room?.members.length ?? 0;
  const [picked, setPicked] = useState(room?.max ?? RACE_MAX); // the grid starts on four, whatever the ceiling is
  const drag = EVENTS.find(e => e.id === eventId)?.type === 'drag', sizes = sizesFor(raceMax, drag), size = sizeToAsk(picked, raceMax, drag, inRoom);
  const [asked, ask, silent] = useAsked<true>(), line = askLine(denied, silent); // Get the link was pressed: wait for the room, or for a refusal
  const close = () => useDriveUi.setState({ challenge: false });
  // the room arrived (made), or went away (while its host was changing the race): this card is done
  useEffect(() => { if (editing ? !room : !!room) close(); }, [editing, room]);

  const submit = () => {
    const st = useGameStore.getState();
    if (editing) { st.setRace(eventId, car, size); close(); return; } // a refusal, if any, shows in the waiting room
    if (asked) return;
    ask(true);
    st.createRace(eventId, car, size);
  };

  return (
    <Card name={t(lang, 'strip.ch.title')} className={FOOTED}>
      <div className={LIST}>
      <div className={`${TITLE} mb-3`}>{t(lang, 'strip.ch.title')}</div>
      <div className={`${LABEL} mb-1.5`}>{t(lang, 'strip.ch.pickRace')}</div>
      <div className="flex flex-col gap-1.5 mb-3">
        {races.map(e => (
          <button key={e.id} type="button" aria-pressed={eventId === e.id} onClick={() => setEventId(e.id)} className={PICK}>
            <span className="block font-extrabold text-lg leading-tight">{say(lang, raceLabel(e.id))}</span>
            <span className="block not-italic normal-case font-sans text-[13px] opacity-80">{TRACK_NAMES[e.track]?.[lang] ?? ''}</span>
          </button>
        ))}
      </div>
      <div className={`${LABEL} mb-1.5`}>{t(lang, 'strip.ch.pickCar')}</div>
      <div className="flex flex-col gap-1.5 mb-3">
        {RENTAL_FLEET.map(f => (
          <button key={f.key} type="button" aria-pressed={car === f.key} onClick={() => setCar(f.key)} className={PICK}>
            <span className="block font-extrabold text-lg leading-tight">{f.make} {f.model}</span>
            <span className="block not-italic normal-case font-sans text-[13px] opacity-80">{t(lang, f.blurb)}</span>
          </button>
        ))}
      </div>
      {(sizes.length > 0 || (drag && raceMax > RACE_MAX)) && (
        <div className="mb-3" data-grid>
          <div className={`${LABEL} mb-1.5`}>{t(lang, 'strip.ch.grid')}</div>
          {drag ? <p className="font-sans text-[13px] text-white/80">{t(lang, 'strip.ch.dragFour')}</p> : (
            <div className="grid grid-cols-4 gap-1.5">
              {sizes.map(n => { const words = fill(t(lang, 'strip.ch.gridCars'), '{n}', String(n)); return (
                <button key={n} type="button" aria-pressed={size === n} aria-label={words} title={words} disabled={n < inRoom} onClick={() => setPicked(n)}
                  className={`${PICK} !px-0 text-center font-extrabold text-xl leading-tight disabled:opacity-45 disabled:cursor-not-allowed`}>{n}</button>
              ); })}
            </div>
          )}
        </div>
      )}
      </div>
      <div className={FOOT}>
        {line && <p role="alert" className={`${ALERT} mb-2`}>{t(lang, line)}</p>}
        <div className="flex gap-2">
          <button type="button" data-back onClick={close} className={GHOST}>{t(lang, 'strip.ch.back')}</button>
          <button type="button" onClick={submit} disabled={!eventId || (!!asked && !editing)} className={SOLID}>{t(lang, editing ? 'strip.ch.save' : 'strip.ch.getLink')}</button>
        </div>
      </div>
    </Card>
  );
}

/** A quick room's countdown to its next race, on the server's clock, drawn again a few times a second: in the waiting
 *  room, and on the results card after a race, so nobody is put on the next grid without warning. Nothing when the room
 *  is not counting. */
export function QuickCountdown({ className = '' }: { className?: string }) {
  const lang = useLang();
  const room = useGameStore(s => s.race);
  const counting = !!room?.quick && room.phase === 'open' && room.startsAt !== null;
  const [, setTick] = useState(0);
  useEffect(() => { if (!counting) return; const id = setInterval(() => setTick(n => n + 1), 250); return () => clearInterval(id); }, [counting]);
  if (!counting) return null;
  return <p role="timer" className={`font-cond italic font-extrabold uppercase text-2xl text-market ${className}`}>{fill(t(lang, 'strip.ch.startsIn'), '{s}', String(startsInSeconds(room!.startsAt!, serverNow())))}</p>;
}

/** The room: its race and car, the link to send, who is here, and (for the host) the start. */
export function WaitingRoom() {
  const lang = useLang();
  const room = useGameStore(s => s.race);
  const me = useGameStore(s => s.playerId) ?? '';
  const denied = useGameStore(s => s.raceDenied);
  const note = useGameStore(s => s.raceNote);
  // the circuit they will race on is fetched while they wait (the scene takes `ahead`): the start waits for the slowest page
  const track = EVENTS.find(e => e.id === room?.eventId)?.track;
  useEffect(() => { if (track) useDriveUi.setState({ ahead: track }); }, [track]);
  const [copied, setCopied] = useState(false);
  useEffect(() => { if (!copied) return; const id = setTimeout(() => setCopied(false), 2000); return () => clearTimeout(id); }, [copied]);
  // a quick room's wait after a race or a call-off ends at restUntil: drawn again then, so its first member has Start
  // back while a later wait still counts down (a newcomer began it while the room was down to one)
  const [, redraw] = useState(0);
  const restUntil = room?.quick ? room.restUntil : null;
  useEffect(() => {
    if (restUntil == null) return;
    const ms = restUntil - serverNow();
    if (ms <= 0) return;
    const id = setTimeout(() => redraw(n => n + 1), ms + 50);
    return () => clearTimeout(id);
  }, [restUntil]);
  if (!room) return null;

  const big = room.max > RACE_MAX; // more than four: the list says how many are in, and what goes on from here stays at the card's foot
  const url = shareUrl(window.location.origin, room.code);
  const host = room.members.find(m => m.id === room.hostId), iHost = room.hostId === me;
  // the wait after a quick room's race or call-off holds: no Start until it ends, when the room starts by itself (the owner's call)
  const resting = !!room.quick && room.restUntil != null && serverNow() < room.restUntil;
  const racers = room.members.filter(m => m.state !== 'waiting');
  const drift = EVENTS.find(e => e.id === room.eventId)?.type === 'drift';
  const words = { dnf: t(lang, 'strip.ch.dnf'), racing: t(lang, 'strip.ch.racing') };
  const copy = async () => { try { await navigator.clipboard.writeText(url); setCopied(true); } catch { /* blocked here: the field below can still be copied by hand */ } };
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const share = async () => {
    try { await navigator.share({ title: 'MiCar', text: fill(t(lang, 'strip.ch.shareText'), '{race}', say(lang, raceLabel(room.eventId))), url }); }
    catch (e) { if ((e as { name?: string } | null)?.name !== 'AbortError') void copy(); } // closing the share sheet is not a failure
  };
  /** what stands beside a member's name while a race is on: a tick once on the grid, then the time, or that they are out */
  const beside = (id: string): string => {
    const m = racers.find(r => r.id === id);
    if (!m || room.phase === 'open') return '';
    if (room.phase === 'loading') return m.state === 'ready' ? '✓' : '…';
    return rowsOf([m], me, drift, words)[0].txt;
  };

  const change = room.phase === 'open' && iHost && !resting && !room.quick && <button type="button" onClick={() => { useGameStore.setState({ raceDenied: null }); useDriveUi.setState({ challenge: true }); }} className={GHOST}>{t(lang, 'strip.ch.change')}</button>;
  /** the countdown, what is going on, and the host's buttons */
  const news = (
    <div className="flex flex-col gap-2" aria-live="polite">
      <QuickCountdown />
      {room.phase === 'loading' && <p className="font-cond text-lg text-white/90">{fill(fill(t(lang, 'strip.ch.loading'), '{n}', String(racers.filter(m => m.state !== 'loading').length)), '{of}', String(racers.length))}</p>}
      {room.phase === 'racing' && <p className="font-cond text-lg text-white/90">{t(lang, 'strip.ch.inProgress')}</p>}
      {note === 'missed' && <p role="status" className={ALERT}>{t(lang, 'strip.ch.missed')}</p>}
      {room.note === 'called-off' && room.phase === 'open' && <p role="status" className={ALERT}>{t(lang, room.quick ? 'strip.ch.calledOffQuick' : 'strip.ch.calledOff')}</p>}
      {denied && <p role="alert" className={ALERT}>{t(lang, denyKey(denied))}</p>}
      {room.phase === 'open' && iHost && !resting && (
        <>
          <button type="button" disabled={room.members.length < RACE_MIN} onClick={() => useGameStore.getState().startRace()} className={`${SOLID} text-lg`}>{t(lang, 'strip.ch.start')}</button>
          {room.members.length < RACE_MIN && <p className="font-sans text-[13px] text-haze">{t(lang, 'strip.ch.needTwo')}</p>}
          {!big && change}
        </>
      )}
      {room.phase === 'open' && !iHost && !room.quick && <p className="font-cond text-lg text-white/90">{fill(t(lang, 'strip.ch.waitingHost'), '{host}', host?.name ?? '')}</p>}
    </div>
  );
  const leave = <button type="button" onClick={() => useGameStore.getState().leaveRace()} className={GHOST}>{t(lang, 'strip.ch.leave')}</button>;

  return (
    <Card name={t(lang, 'strip.ch.room')} className={big ? FOOTED : CARD}>
      {/* (there its list is hardly higher than a button: all of it for the one the keys are on) */}
      <div className={big ? `${LIST} [@media(max-height:480px)]:scroll-pb-0` : undefined}>
      <div className={`${TITLE} mb-2`}>{t(lang, 'strip.ch.room')}</div>
      <p className="font-cond font-extrabold italic uppercase text-xl leading-tight">{say(lang, raceLabel(room.eventId))}</p>
      <p className="font-sans text-[13px] text-white/80 mb-3">{carLabel(room.car)}</p>
      {room.quick && <p className="font-sans text-[13px] text-haze -mt-2 mb-3">{t(lang, 'strip.ch.quickNote')}</p>}

      <label className="block mb-3">
        <span className={`${LABEL} block mb-1.5`}>{t(lang, 'strip.ch.link')}</span>
        <input type="text" readOnly value={url} aria-label={t(lang, 'strip.ch.link')} onFocus={e => e.currentTarget.select()}
          className="w-full min-h-[44px] bg-[#0a0d12] border border-[#3a4458] rounded-lg px-3 py-2 font-sans text-[13px] text-ink focus:outline-none focus:border-market" />
        <span className="mt-2 flex gap-2">
          {canShare && <button type="button" onClick={share} className={SOLID}>{t(lang, 'strip.ch.share')}</button>}
          <button type="button" onClick={copy} className={canShare ? GHOST : SOLID}>{t(lang, copied ? 'strip.ch.copied' : 'strip.ch.copy')}</button>
        </span>
      </label>

      {big && <div className={`${LABEL} mb-1.5`} data-racers>{fill(fill(t(lang, 'strip.ch.racers'), '{n}', String(room.members.length)), '{max}', String(room.max))}</div>}
      <ul className={`flex flex-col mb-3 ${big ? 'gap-0.5' : 'gap-1'}`}>
        {room.members.map(m => (
          <li key={m.id} className={`flex items-baseline justify-between gap-3 font-cond text-lg ${m.id === me ? 'text-market font-extrabold' : 'text-white/90'}`}>
            <span className="min-w-0 truncate">
              {room.phase !== 'open' && m.state !== 'waiting' && <span className="inline-block w-7 tabular-nums text-haze">{m.slot + 1}</span>}{/* their place on the grid, the number over their car */}
              {m.name}
              {m.id === room.hostId && <span className="ml-2 text-xs uppercase tracking-widest text-haze">{t(lang, 'strip.ch.host')}</span>}
              {m.id === me && <span className="ml-2 text-xs uppercase tracking-widest text-haze">{t(lang, 'strip.ch.you')}</span>}
            </span>
            <span className="tabular-nums flex-none">{beside(m.id)}</span>
          </li>
        ))}
      </ul>

      {!big && news}
      {room.last && room.phase === 'open' && (
        <div className={big ? 'mb-3' : 'mt-3'}>
          <div className={`${LABEL} mb-1`}>{t(lang, 'strip.ch.last')} · {say(lang, raceLabel(room.last.eventId))}</div>
          <ol className="space-y-0.5">
            {rowsOf(room.last.rows, me, EVENTS.find(e => e.id === room.last!.eventId)?.type === 'drift', words).map((r, i) => (
              <li key={i} className={`flex justify-between gap-3 font-cond text-base ${r.me ? 'text-market font-extrabold' : 'text-white/80'}`}><span className="min-w-0 truncate">{placeText(r, i)} {r.name}</span><span className="tabular-nums flex-none">{r.txt}</span></li>
            ))}
          </ol>
        </div>
      )}
      </div>

      {/* (a phone on its side has little height: there the foot's last two share a row, and leave the names more of it) */}
      {big ? <div className={`${FOOT} flex flex-col gap-2`}>{news}<div className="flex flex-col gap-2 [@media(max-height:480px)]:flex-row">{change}{leave}</div></div> : <div className="mt-3">{leave}</div>}
    </Card>
  );
}

/** On the grid before the count: how many are ready, then "Get ready" once the green light is named; '' outside it. */
export function useStaging(): string {
  const lang = useLang();
  const staging = useDriveUi(s => s.staging);
  const room = useGameStore(s => s.race);
  if (!staging || !room) return '';
  const racers = room.members.filter(m => m.state === 'loading' || m.state === 'ready' || m.state === 'racing');
  return room.phase === 'loading'
    ? fill(fill(t(lang, 'strip.ch.loading'), '{n}', String(racers.filter(m => m.state !== 'loading').length)), '{of}', String(racers.length))
    : t(lang, 'strip.ch.getReady');
}
/** It over the grid, on a desktop: a phone has the start lights, the tower and the map there, so it goes with the messages (DriveLayer). */
export function StagingLine() {
  const text = useStaging();
  if (!text) return null;
  return (
    <div className="absolute left-1/2 top-[28%] -translate-x-1/2 -translate-y-1/2 w-[min(92vw,720px)] text-center">
      <div role="status" className="font-cond italic font-black uppercase tracking-wide text-2xl md:text-4xl text-market drop-shadow-[0_2px_12px_rgba(0,0,0,.8)]">{text}</div>
    </div>
  );
}
