// The driving HUD's DOM layers, over the 3D view: the HUD canvas (world/hud.ts draws into it), the
// nitrous vignette and banners under App's panels; the Enter prompt (tappable; on a phone with what is
// waited for over it), the event results, the Strip's pause menu, the lobby's banners and the touch buttons InputMap wires by their data-k
// (nitrous, handbrake; the D-pad drives) above App's controls. Both are portals on <body>: the 3D
// view's own box is a stacking context under App's UI, which would take their taps.
import { forwardRef, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { bannerMs, bannerOver, captionFree, stampName, useDriveUi, waitAbove, type DriveTap } from './driveUi';
import { goalLine, helpLine, promptLine, say } from './words';
import { keyLabel, padLabel, resolve } from './bindings';
import { useMenuKeys } from './useMenuKeys';
import { Card } from './Card';
import { usePage, useSeen } from './usePage';
import { useKit } from './useKit';
import { useGameStore } from '../store';
import { AccountPanel } from '../strip/AccountPanel';
import { ReplacePrompt } from '../strip/ReplacePrompt';
import { Superseded } from '../strip/Superseded';
import { RENTAL_FLEET, canRent, isVisitor } from './rental';
import { CHEAPEST, counterModes, openingMode, rentRows, type CounterMode } from './counter';
import { winRange } from './prizes';
import { stageOf } from './data';
import { TEST_CARS } from './tester';
import { useLang, t } from '../i18n';
import { TouchSticks } from './TouchSticks';
import { HELP, MESSAGE_H, WIDE, goalFoot, helpBox, messageBox, messageFoot, messageType, mirror, oldSize, waitBox } from './hudLayout';
import { shownHolds } from './optionRows';
import { awaiting, stillOwed } from './outbox';
import { OptionsPanel, useOptions } from './OptionsPanel';
import { ChallengeButton, ChallengeSetup, QuickCountdown, StagingLine, WaitingRoom, useStaging } from '../strip/Challenge';
import { QuickRace } from '../strip/QuickRace';
import { placeText } from '../strip/challengeCopy';
import { RaceMenu } from './RaceMenuScreen';

const tap = (t: DriveTap) => useDriveUi.setState({ tap: t });
// App's phone layout (its isMobile): the D-pad drives (its ◀ ▶ taps change a drag's lane), these add
// nitrous, the hand brake, the gears (manual or a drag), and in the Strip pause, reset and the map
const phoneLayout = () => typeof window !== 'undefined' && (window.innerWidth <= 1024 || /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) || 'ontouchstart' in window || navigator.maxTouchPoints > 0);

/** an old round button, held; `size`: oldSize (68 px, fewer on a low page) */
const Btn = ({ k, label, size, hidden, className = '' }: { k: string; label: string; size: number; hidden?: boolean; className?: string }) => (
  <button data-k={k} aria-label={label} className={className + ' rounded-full border-2 border-market/60 bg-night/70 text-market font-cond font-extrabold italic text-xs uppercase select-none touch-none [&.on]:bg-market [&.on]:text-night pointer-events-auto'} style={{ width: size, height: size, display: hidden ? 'none' : undefined }}>{label}</button>
);
/** a small square tap button (48 px): pause, reset, map, races, set GPS */
const TapBtn = ({ t, label, aria, hidden }: { t: DriveTap; label: React.ReactNode; aria: string; hidden?: boolean }) => (
  <button type="button" aria-label={aria} onPointerDown={e => { e.preventDefault(); tap(t); }} className="w-12 h-12 rounded-lg border-2 border-market/60 bg-night/70 text-market font-cond font-extrabold italic text-sm uppercase select-none touch-none active:bg-market active:text-night pointer-events-auto" style={{ display: hidden ? 'none' : undefined }}>{label}</button>
);

/** the race menu's button: a chequered flag (no word to translate on a 48 px button) */
const Flag = () => (
  <svg viewBox="0 0 20 20" className="w-6 h-6 mx-auto" aria-hidden>
    <path d="M4 2.5v15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    <path d="M5 3.5h12v8H5z" fill="currentColor" opacity=".3" />
    <path d="M5 3.5h3v2.67H5zM11 3.5h3v2.67h-3zM8 6.17h3v2.66H8zM14 6.17h3v2.66h-3zM5 8.83h3v2.67H5zM11 8.83h3v2.67h-3z" fill="currentColor" />
  </svg>
);

const money = (n: number) => '$' + Math.round(n).toLocaleString('en-US');
const rowBtn = 'w-full min-h-[44px] rounded-lg px-4 py-2 text-left font-cond uppercase italic';

/** The Strip's rental counter (the lobby): free practice, a rental for one paid event, races against people; the
 *  allowance and the way to an account. */
function Counter() {
  const lang = useLang();
  const me = useGameStore(s => (s.playerId ? s.gameState?.players[s.playerId] : undefined));
  const account = useGameStore(s => s.account);
  const notice = useGameStore(s => s.driveNotice);
  // a rent in flight: the buttons stay disabled until the server answers (the next update, or a refusal)
  const [pending, setPending] = useState(false);
  useEffect(() => { setPending(false); }, [me, notice]);
  const rep = useGameStore(s => s.strip?.rep ?? 0), lends = useGameStore(s => s.caps.practice);
  const [picked, setMode] = useState<CounterMode>(() => me ? openingMode(useDriveUi.getState().counterMode, rep, me.money, counterModes(me, lends)) : 'practice');
  const pickMode = (m: CounterMode) => { setMode(m); useDriveUi.setState({ counterMode: m }); };
  if (!me) return null;
  const ok = canRent(me);
  const broke = !account && !ok.ok && ok.reason === 'Not enough money';
  // Tester mode (the server's tester key): every car on the list, kept until it is swapped
  if (me.tester) {
    const makes = [...new Set(TEST_CARS.map(c => (c.fleet ? '' : c.make)))];
    return (
      // a long list: on a phone it stops short of the right edge, where the lobby's pause button sits
      <Card name={t(lang, 'strip.counter')} className="pointer-events-auto absolute left-4 right-16 bottom-6 md:left-auto md:right-20 md:bottom-auto md:top-24 md:w-[340px] max-h-[calc(100dvh-6rem)] overflow-y-auto overscroll-contain rounded-xl border border-market/40 bg-night/95 p-5 text-white shadow-2xl">
        <div className="flex items-baseline justify-between gap-4 mb-2">
          <div className="font-cond italic font-black uppercase text-2xl md:text-3xl leading-none text-market">{t(lang, 'strip.counter')}</div>
          <div className="font-cond font-bold text-lg tabular-nums">{money(me.money)}</div>
        </div>
        <p className="font-sans text-[13px] text-white/80 mb-3">{t(lang, 'strip.testerLine')}</p>
        <div className="flex flex-col gap-2 mb-3"><ChallengeButton /></div>
        {makes.map(make => (
          <div key={make || 'fleet'} className="mb-3">
            <div className="font-cond font-semibold uppercase tracking-[0.14em] text-xs text-haze mb-1.5">{make || t(lang, 'strip.fleet')}</div>
            <div className="flex flex-col gap-1.5">
              {TEST_CARS.filter(c => (c.fleet ? '' : c.make) === make).map(c => (
                <button key={`${c.make} ${c.model}`} type="button" disabled={pending} onClick={() => { setPending(true); useGameStore.getState().takeTestCar(c.make, c.model); }}
                  className={`${rowBtn} flex items-center gap-3 border border-market/60 enabled:hover:bg-market enabled:hover:text-night disabled:opacity-45 disabled:cursor-not-allowed`}>
                  <span className="w-4 h-4 rounded-full border border-white/30 flex-none" style={{ background: c.color }} aria-hidden="true" />
                  <span className="flex-1 min-w-0 font-extrabold text-lg leading-tight truncate">{c.make} {c.model}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </Card>
    );
  }
  // the fleet, free to practise in or rented for one paid event; or a race against people
  const modes = counterModes(me, lends), mode = modes.includes(picked) ? picked : 'prize', prize = mode === 'prize', win = winRange(stageOf(rep)), rows = rentRows(me.money);
  return (
    <Card name={t(lang, 'strip.counter')} className="pointer-events-auto absolute inset-x-4 top-[76px] md:inset-x-auto md:left-auto md:right-20 md:top-24 md:w-[340px] max-h-[calc(100dvh-6rem)] md:max-h-[calc(100dvh-7rem)] [@media(max-height:480px)]:inset-x-auto [@media(max-height:480px)]:right-20 [@media(max-height:480px)]:top-3 [@media(max-height:480px)]:w-[340px] [@media(max-height:480px)]:max-h-[calc(100dvh-1.5rem)] [@media(max-height:480px)]:p-4 overflow-y-auto overscroll-contain rounded-xl border border-market/40 bg-night/95 p-5 text-white shadow-2xl" data-counter={mode}>
      <div className="flex items-baseline justify-between gap-4 mb-3">
        <div className="font-cond italic font-black uppercase text-2xl md:text-3xl [@media(max-height:480px)]:text-2xl leading-none text-market">{t(lang, 'strip.counter')}</div>
        <div className="font-cond font-bold text-lg tabular-nums">{money(me.money)}</div>
      </div>
      <div role="group" aria-label={t(lang, 'strip.ways')} className="flex gap-1.5 mb-2.5">
        {modes.map(m => (
          <button key={m} type="button" data-way={m} aria-pressed={mode === m} onClick={() => pickMode(m)}
            className="flex-1 min-w-0 min-h-[48px] rounded-lg border border-market/60 px-1 py-1 text-center hover:border-market aria-pressed:bg-market aria-pressed:text-night">
            <span className="block font-cond font-extrabold uppercase italic text-[15px] leading-tight truncate">{t(lang, 'strip.way.' + m)}</span>
            <span className="block font-sans text-[11px] leading-tight opacity-80 truncate">{m === 'prize' ? t(lang, 'strip.from').replace('{price}', money(CHEAPEST)) : t(lang, 'strip.free')}</span>
          </button>
        ))}
      </div>
      <p className="font-sans text-[13px] leading-snug text-white/80 mb-2.5">{t(lang, `strip.${mode}Line`).replace('{n}', String(stageOf(rep))).replace('{low}', money(win.low)).replace('{high}', money(win.high))}</p>
      <div className="flex flex-col gap-2">
        {mode === 'online' ? <ChallengeButton /> : RENTAL_FLEET.map((f, i) => (
          <button key={f.key} type="button" disabled={pending || (prize && !canRent(me, f.key).ok)} onClick={() => { setPending(true); const s = useGameStore.getState(); if (prize) s.rentCar(f.key); else s.practiceCar(f.key); }}
            className={`${rowBtn} group flex items-center gap-3 border border-market/60 enabled:hover:bg-market enabled:hover:text-night disabled:opacity-45 disabled:cursor-not-allowed`}>
            <span className="w-4 h-4 rounded-full border border-white/30 flex-none" style={{ background: f.color }} aria-hidden="true" />
            <span className="flex-1 min-w-0">
              <span className="block font-extrabold text-lg leading-tight truncate">{f.make} {f.model}</span>
              {/* on a phone on its side there is room for the name and one thing more, so that more than one car shows: what it is like, or for a race what it costs */}
              <span className={`block not-italic normal-case font-sans text-[13px] text-white/80 group-[:enabled:hover]:text-night/80 [@media(max-height:480px)]:text-xs ${prize ? '[@media(max-height:480px)]:hidden' : ''}`}>{t(lang, f.blurb)}</span>
              {prize && <span className="block not-italic normal-case font-sans text-[13px] text-haze group-[:enabled:hover]:text-night/80">{t(lang, rows[i].short ? 'strip.rentShort' : 'strip.rentLeft').replace('{price}', money(rows[i].price)).replace('{left}', money(rows[i].left)).replace('{short}', money(rows[i].short))}</span>}
            </span>
          </button>
        ))}
        {prize && !ok.ok && <p className="font-sans text-[13px] text-[#ff8a96]">{t(lang, ok.reason === 'Not enough money' ? 'strip.noMoney' : 'strip.hasRental')}</p>}
        {account && (account.allowanceToday
          ? <div className={`${rowBtn} border border-white/15 text-white/50 font-bold`}>{t(lang, 'strip.collected')}</div>
          : <button type="button" onClick={() => useGameStore.getState().claimAllowance()} className={`${rowBtn} bg-market text-night font-extrabold`}>{t(lang, 'strip.collect')}</button>)}
        <button type="button" onClick={() => useDriveUi.setState({ options: true })} className={`${rowBtn} border border-white/15 text-white/80 font-bold`}>{t(lang, 'opt.title')}</button>
        {broke && <button type="button" onClick={() => useDriveUi.setState({ account: true })} className={`${rowBtn} bg-market text-night font-extrabold normal-case not-italic font-sans text-[15px]`}>{t(lang, 'strip.counterNudge')}</button>}
      </div>
    </Card>
  );
}

export const DriveLayer = forwardRef<HTMLDivElement, { canvasRef: React.RefObject<HTMLCanvasElement> }>(({ canvasRef }, rootRef) => {
  const driving = useDriveUi(s => s.driving);
  const district = useDriveUi(s => s.district);
  const prompt = useDriveUi(s => s.prompt);
  const banner = useDriveUi(s => s.banner);
  const results = useDriveUi(s => s.results);
  const reward = useDriveUi(s => s.reward);
  const settling = useDriveUi(s => s.settling), resultKey = useDriveUi(s => s.resultKey), settles = useGameStore(s => s.caps.runs);
  const paused = useDriveUi(s => s.paused);
  const session = useDriveUi(s => s.session);
  const eventLive = useDriveUi(s => s.eventLive), loading = useDriveUi(s => s.loading), warmup = useDriveUi(s => s.warmup);
  const help = useDriveUi(s => s.help);
  const racesOpen = useDriveUi(s => s.racesOpen);
  const racesBlocked = useDriveUi(s => s.racesBlocked);
  // Night Tuner's #help: the controls line for 8 s on getting in (and in the pause menu)
  const [helpOn, setHelpOn] = useState(false);
  useEffect(() => { if (!help) return; setHelpOn(true); const t = setTimeout(() => setHelpOn(false), 8000); return () => clearTimeout(t); }, [help]);
  const nos = useDriveUi(s => s.nos);
  const goal = useDriveUi(s => s.goal);
  const gears = useDriveUi(s => s.gears);
  const hasNos = useDriveUi(s => s.hasNos);
  const drag = useDriveUi(s => s.evType === 'drag');
  const mapOpen = useDriveUi(s => s.mapOpen), choose = useDriveUi(s => s.mapOpen && s.mapList), panelEnd = useDriveUi(s => s.topInset); // 8 px over the panel's lower edge (measure)
  const lobby = useDriveUi(s => s.lobby);
  const counter = useDriveUi(s => s.counter);
  const returned = useDriveUi(s => s.returned), onHand = useGameStore(s => s.gameState?.players[s.playerId ?? '']?.money); // (live: the prize may come after the rental went back)
  const practice = useDriveUi(s => s.practice);
  // a challenge race: its card in the lobby (making a room, or the host changing the race), the room, no restart
  const challenge = useDriveUi(s => s.challenge);
  const quickRace = useDriveUi(s => s.quickRace);
  const netRace = useDriveUi(s => s.netRace);
  const inRoom = useGameStore(s => !!s.race);
  const lang = useLang();
  // a Strip visitor (a guest or an account holder) has no town to go back to; an account holder can sign out
  const visitor = useGameStore(s => isVisitor(s.playerId ? s.gameState?.players[s.playerId] : undefined));
  const signedIn = useGameStore(s => !!s.account);
  const tester = useGameStore(s => !!(s.playerId && s.gameState?.players[s.playerId]?.tester));
  // App's car panel sits at the top centre: the HUD's arrow, and the line that takes its row, drop below its bottom edge (topInset)
  const topInset = useDriveUi(s => s.topInset);
  useEffect(() => {
    if (!driving) { if (useDriveUi.getState().topInset) useDriveUi.setState({ topInset: 0 }); return; }
    let el: Element | null = null, ro: ResizeObserver | null = null;
    const measure = () => {
      const e = document.querySelector('[data-car-box]'); // with what stands under it: an empty tank and its delivery
      if (e !== el) { ro?.disconnect(); el = e; if (e && typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(measure); ro.observe(e); } }
      const b = e?.getBoundingClientRect(), v = b ? Math.max(0, Math.round(b.bottom - 8)) : 0, l = b ? Math.round(b.left) : 0, r = b ? Math.round(b.right) : 0;
      const u = useDriveUi.getState();
      if (v !== u.topInset || l !== u.topPanelL || r !== u.topPanelR) useDriveUi.setState({ topInset: v, topPanelL: l, topPanelR: r });
    };
    measure();
    const iv = setInterval(measure, 500);
    return () => { clearInterval(iv); ro?.disconnect(); };
  }, [driving]);
  useMenuKeys();
  const device = useDriveUi(s => s.device), enterKey = useDriveUi(s => s.enterKey), pad = useDriveUi(s => s.pad), opt = useOptions(), kit = useKit();
  const helpOf = (brief: boolean) => device === 'pad' ? helpLine('pad', resolve('pad', opt.pad), c => padLabel(c, pad, lang), lang, district, brief, kit) : helpLine('keys', resolve('keys', opt.keys), c => keyLabel(c, lang), lang, district, brief, kit), helpTxt = helpOf(false), topTxt = helpOf(district === 'strip').replace(/ · /g, '\u00a0· '); // (no row of it begins with a dot)
  /** in a menu the key is always Enter, and a pad's A */
  const okKey = device === 'touch' ? '' : ` [${device === 'pad' ? padLabel('b0', pad, lang) : keyLabel('Enter', lang)}]`;
  const [touch, setTouch] = useState(phoneLayout);
  // which hold buttons show (what each does is the driver's), and which hand is on the wheel
  const sticks = opt.controls === 'sticks', left = opt.leftHanded, holds = sticks ? shownHolds(opt.holds, hasNos, drag) : shownHolds(['nos', 'handbrake'], hasNos, drag);
  const page = usePage();
  // on a phone the messages (the Enter prompt, or a banner in its place) sit over the dash and the thumbs' controls, off the road ahead
  const held = { sticks, gears, nos: !!holds[0], drift: !!holds[1], left }, box = touch && driving ? messageBox(page, held, !drag) : undefined, foot = box && { top: 'auto', bottom: messageFoot(page, held, !drag), maxWidth: box.w }, low = !!box && box.h < MESSAGE_H, old = oldSize(page);
  useEffect(() => { const f = () => setTouch(phoneLayout()); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);
  // a banner fades by itself, one that holds only once its race or the warm-up is over (bannerMs). What the warm-up holds is not said while the driver waits for a race chosen since: that they wait is
  const said = banner?.txt && !(banner.hold && warmup && loading) ? say(lang, banner.txt, opt.units) : '', seen = useSeen() && !paused, stays = banner ? bannerMs(banner, eventLive || warmup, seen, said.length) : null;
  useEffect(() => { if (!banner || stays === null) return; const t = setTimeout(() => bannerOver(banner.id), stays); return () => clearTimeout(t); }, [banner, stays]);
  useEffect(() => { if (!reward || results) return; const t = setTimeout(() => useDriveUi.setState({ reward: null }), 4500); return () => clearTimeout(t); }, [reward, results]);

  // a caption: what a sound said, for 1.2 s, where the messages are, under any banner, prompt or goal (captionFree)
  const caption = useDriveUi(s => s.caption);
  useEffect(() => { if (!caption) return; const id = setTimeout(() => useDriveUi.setState({ caption: null }), 1200); return () => clearTimeout(id); }, [caption]);
  // what is being waited for is said under any banner: the circuit, and on a phone, where the messages go, who is ready on a grid of people. There the Enter button has the same place, for what the
  // driver can do now (go back, take another race): then the circuit's line is up in the arrow's row, whatever is said. The goal's line of a lap race waits for all of them
  const waiting = useStaging(), wait = loading ? t(lang, 'msg.loading') : foot ? waiting : '', words = said || (foot && prompt ? '' : wait), up = foot && waitAbove({ loading, prompt }) ? waitBox(page, topInset + 8) : null;
  const rule = goal === 'drag' || goal === 'drift' ? goal : 'lap', goalAt = foot && goal ? (words && rule === 'lap' ? null : goalFoot(page, held, rule)) : undefined; // null: no room for it
  // the controls line: on a phone's screen, held by whoever plays with a pad or keys there, in a place of its own (helpBox), and in an event none of it
  const helpAt = foot && district === 'strip' ? helpBox(page, held, topInset + 8) : null, beside = helpAt && page.W < WIDE ? left ? mirror(helpAt, page.W) : helpAt : null;
  const helps = helpOn && device !== 'touch' && driving && !paused && !results && !mapOpen && !(helpAt && (eventLive || page.W >= WIDE && !!(words || prompt || goal || caption)));
  const helpStyle = beside ? { left: beside.x, top: beside.y, maxWidth: beside.w } : helpAt ? { bottom: page.H - helpAt.y - helpAt.h, maxWidth: helpAt.w } : { top: district === 'strip' && panelEnd ? panelEnd + 16 : undefined }, helpType = helpAt ? { fontSize: HELP.size, lineHeight: HELP.row + 'px' } : {};
  const show = driving || !!results || lobby;
  /** What is said. In the lobby (why a driver is out of a race, what is left after a rental) the cards would hide it: there it goes over them, in
   *  the row they leave free at the top of the page, between the MiCar link and a phone's pause button. */
  const plate = 'max-w-full rounded-lg border border-line border-l-4 font-cond italic font-black uppercase tracking-wide drop-shadow-[0_2px_12px_rgba(0,0,0,.8)]', usual = 'border-l-market text-market';
  const type = box ? messageType(page, held, words.length) : !lobby ? undefined : touch ? { size: 14, row: 18 } : { size: 24, row: 32 }, message = words && (
    <div className={`absolute text-center ${lobby ? 'left-[84px] right-[68px] top-0 h-[72px] grid place-items-center' : `left-1/2 -translate-x-1/2 ${foot ? 'w-full' : 'top-[28%] -translate-y-1/2 w-[min(92vw,720px)]'}`}`} style={foot}>
      <div data-banner role={said && !lobby ? undefined : 'status'} className={`inline-block bg-night/80 ${plate} ${type ? 'px-4 py-0.5' : `px-6 py-1.5 ${words.length < 4 ? 'text-8xl' : words.length > 22 ? 'text-2xl md:text-4xl' : 'text-4xl md:text-5xl'}`} ${said && banner!.bad ? 'border-l-[#ff5a6a] text-[#ff5a6a]' : usual}`} style={type && { fontSize: type.size, lineHeight: type.row + 'px' }}>{words}</div>
    </div>
  );
  /** a race's card is a table: the gaps, or a drag's reaction and elapsed times */
  const table = !!results?.rows.some(r => r.best !== undefined || r.gap !== undefined || r.cells), laps = !!results?.rows.some(r => r.best !== undefined);
  return (
    <>
      {createPortal(
        <div data-drive-layer className="fixed inset-0 z-[920] pointer-events-none overflow-hidden font-sans" style={{ display: show ? undefined : 'none' }}>
          {/* starts under the top bar (the MiCar link, the menu buttons) */}
          <canvas ref={canvasRef} className="absolute left-0 right-0 bottom-0 top-16 w-full h-[calc(100%-4rem)]" />
          <div className="absolute inset-0 transition-opacity duration-300" style={{ opacity: nos ? .9 : 0, background: 'radial-gradient(ellipse at center, transparent 55%, rgba(121,166,255,.35) 100%)' }} />
          {/* the controls: all of them in the town, which has nothing else that tells them, between the lot's gate code (App) and as much on the right; over The Strip under App's car panel, and not over its map */}
          <div data-help className={`absolute ${beside ? 'px-3 py-1' : helpAt ? 'left-1/2 -translate-x-1/2 w-max text-center text-balance px-3 py-1' : `left-1/2 top-[76px] -translate-x-1/2 ${district === 'town' ? 'w-max max-w-[calc(100vw-32px)] lg:max-w-[calc(100vw-368px)] text-center text-balance' : 'max-w-[calc(100vw-32px)] truncate whitespace-nowrap'} px-4 py-2`} bg-night/75 border border-market/30 font-sans font-semibold text-[13px] text-haze transition-opacity duration-700`} style={{ ...helpStyle, ...helpType, opacity: helps ? 1 : 0 }}>{topTxt}</div>
          {!foot && !words && <StagingLine />}
          {caption && captionFree({ caption: null, banner, prompt, loading, goal, results }) && <div role="status" data-caption className="absolute left-1/2 -translate-x-1/2 bottom-44 md:bottom-36 rounded bg-night/80 px-3 py-1 font-sans font-semibold text-sm text-white/90" style={foot}>({t(lang, caption.key)})</div>}
          {!lobby && message}
        </div>, document.body)}
      {createPortal(
        <div data-drive-layer ref={rootRef} className="fixed inset-0 z-[995] pointer-events-none overflow-hidden font-sans" style={{ display: show ? undefined : 'none' }}>
          {prompt && !results && !(foot && words) && (
            <button data-prompt style={foot} onClick={() => tap('enter')} className={`pointer-events-auto absolute left-1/2 -translate-x-1/2 bottom-44 md:bottom-36 max-w-[calc(100vw-24px)] truncate px-5 ${low ? 'py-0.5' : foot ? 'py-1.5' : 'py-2'} rounded-lg bg-night/85 border border-market/60 text-market font-cond font-extrabold italic uppercase tracking-wider text-lg shadow-lg`}>
              {enterKey && <kbd className="mr-2 rounded border border-market/60 px-1.5 not-italic font-sans text-sm">{enterKey}</kbd>}{promptLine(lang, prompt)}
            </button>
          )}
          {/* (solid: on a low tank App says so in that row, under its gauge) */}
          {up && <div className="absolute left-1/2 -translate-x-1/2 w-full flex justify-center" style={{ top: up.y, maxWidth: up.w }}><div data-wait role="status" className={`bg-night ${plate} ${usual} px-4 py-0.5 truncate`} style={{ fontSize: 16, lineHeight: '20px' }}>{wait}</div></div>}

          {/* on the grid: what this kind of race asks for, where the Enter prompt goes (there is none during an event); on a phone clear of the road and the dash, or not at all */}
          {goal && !prompt && !results && !paused && goalAt !== null && (
            <div role="status" data-goal className={`absolute left-1/2 -translate-x-1/2 bottom-44 md:bottom-36 w-max rounded-lg bg-night/85 border border-line font-cond font-bold text-white text-center ${goalAt ? 'h-8 px-3 truncate leading-[30px] text-[15px]' : 'max-w-[calc(100vw-32px)] px-4 py-1.5 text-base md:text-lg'}`} style={goalAt ? { bottom: goalAt, maxWidth: box!.w } : undefined}>{goalLine(lang, goal, kit.gears)}</div>
          )}

          {reward && !results && !lobby && (
            <div className="absolute left-1/2 -translate-x-1/2 top-24 px-5 py-2 rounded-lg bg-night/90 border border-line border-l-4 border-l-market text-white font-cond font-bold text-lg">
              {reward.cash > 0 ? <span className="text-market">+${reward.cash.toLocaleString('en-US')}</span> : t(lang, 'res.noPrize')}
              {reward.octane > 0 && <span className="ml-3 text-[#79a6ff]">+{reward.octane} Octane</span>}
              {reward.rep > 0 && <span className="ml-3 text-white/70">+{reward.rep} REP</span>}
            </div>
          )}

          {results && (
            /* clear of the MiCar link, which lies over everything in its corner: right of it on a phone on its side, under it on one upright */
            <Card modal name={[results.title, results.sub].filter(Boolean).join(', ')} className="pointer-events-auto absolute inset-0 grid place-items-center bg-night/60 p-4 [@media(max-height:480px)]:pl-[88px] [@media(max-width:480px)]:pt-[62px]">
              <div className={`${results.split || results.stats ? 'w-[min(520px,100%)] [@media(max-height:480px)]:w-[min(820px,100%)]' : table ? 'w-[min(520px,100%)]' : 'w-[320px] max-w-full [@media(max-height:480px)]:w-[min(520px,100%)]'} max-h-[calc(100dvh-32px)] [@media(max-width:480px)]:max-h-[calc(100dvh-78px)] overflow-y-auto rounded-xl border border-line bg-night/95 p-5 tight:p-4 flat:py-3 text-white shadow-2xl`}>
                <div className="h-1 w-14 bg-market mb-3 tight:hidden" />
                {/* on a phone on its side the run against the best goes beside the classification, from the card's top on, and the race's own figures
                    under the two (beside it, where there is no best), so that it all stands over the buttons */}
                <div className={results.split || results.stats ? 'flat:grid grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] gap-x-6 items-start' : ''}>
                <div className={`tight:flex flex-wrap items-baseline gap-x-3 ${results.split ? '' : 'flat:col-span-2'}`}>
                  <div className="font-cond italic font-black uppercase text-3xl tight:text-2xl text-market">{results.title}</div>
                  <div className="text-xs text-haze mb-3 tight:mb-1 flat:mb-0 uppercase tracking-widest flat:tracking-normal">{results.sub}</div>
                </div>
                {results.split && <p className="mb-2 text-sm flat:mb-0.5 flat:self-end flat:text-xs text-white/90" data-split-word>{results.split.word}</p>}
                <div className="flat:col-start-1 flat:row-start-2">
                {table ? (
                  /* a race: the classification, gaps to the winner, and best laps (the race's fastest in purple) or the mode's own columns */
                  <table className="w-full mb-3 tight:mb-2 flat:mb-1 font-cond text-base tight:leading-5 tight:[&_td]:py-0.5 tabular-nums border-collapse">
                    <thead><tr className="font-sans text-[11px] tight:leading-tight flat:align-bottom flat:tracking-wider uppercase tracking-widest text-haze"><th className="text-left font-semibold w-7 pb-1">#</th><th className="text-left font-semibold pb-1">{t(lang, 'res.driver')}</th>{results.cols?.map(c => <th key={c} className="text-right font-semibold pb-1">{c}</th>)}<th className={`text-right font-semibold pb-1 ${laps ? '' : 'pr-1'}`}>{t(lang, 'res.time')}</th>{laps && <th className="text-right font-semibold pb-1">{t(lang, 'res.best')}</th>}</tr></thead>
                    <tbody>
                      {results.rows.map((r, i) => (
                        <tr key={i} className={r.me ? 'bg-market text-night font-extrabold' : `${r.est ? 'text-white/50' : 'text-white/85'} border-t border-line`}>
                          <td className="pl-1 py-1">{placeText(r, i, '')}</td>
                          <td className="py-1"><span className="inline-block w-1 h-4 mr-2 align-[-2px]" style={{ background: r.me ? '#0e1217' : r.color ?? '#9aa3ad' }} />{r.name}</td>
                          {r.cells?.map((c, k) => <td key={k} className="text-right py-1">{c}</td>)}
                          <td className={`text-right py-1 ${laps ? '' : 'pr-1'}`}>{i === 0 || !r.gap ? r.txt : r.gap + (r.txt.endsWith('*') ? '*' : '')}</td>
                          {laps && <td className={`text-right pr-1 py-1 ${r.fastest && !r.me ? 'text-[#b25cff]' : ''}`}>{r.fastest ? '★ ' : ''}{r.best}</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <ol className="space-y-1 mb-3">
                    {results.rows.map((r, i) => (
                      <li key={i} className={`flex justify-between font-cond text-lg ${r.me ? 'text-market font-extrabold' : 'text-white/80'}`}><span>{placeText(r, i)} {r.name}</span><span className="tabular-nums">{r.txt}</span></li>
                    ))}
                  </ol>
                )}
                {results.note && <p className="text-[12px] leading-tight text-haze mb-3 tight:mb-2 flat:mb-1">{results.note}</p>}
                </div>
                {results.stats && (
                  /* the mode's own readouts: a drag's slip, a sprint's splits, a Street X's clean exits */
                  <dl className={`flex flex-wrap gap-x-6 gap-y-2 tight:gap-y-0 mb-3 tight:mb-2 flat:mb-1 ${results.split ? 'flat:col-span-2 flat:row-start-3' : 'flat:block flat:col-start-2 flat:row-start-2 flat:divide-y divide-line'}`}>
                    {results.stats.map(s => <div key={s.label} className={`tight:flex items-baseline gap-2 ${results.split ? '' : 'flat:justify-between flat:py-0.5'}`}><dt className="text-[11px] uppercase tracking-widest text-haze">{s.label}</dt><dd className="font-cond font-extrabold italic text-xl tight:text-base leading-tight tight:leading-5 tabular-nums">{s.value}</dd></div>)}
                  </dl>
                )}
                {results.split && (
                  /* the run against the driver's best under the same rules, sector by sector */
                  <div className="mb-3 tight:mb-2 flat:mb-1 border-t border-line pt-2 flat:border-0 flat:pt-0 flat:col-start-2 flat:row-start-2" data-split>
                    <table className="w-full font-cond text-base tight:leading-5 tabular-nums border-collapse">
                      <thead><tr className="align-bottom font-sans text-[11px] leading-tight uppercase tracking-wider flat:tracking-normal text-haze [&>*+*]:pl-2.5 flat:[&>*+*]:pl-1.5"><th className="text-left font-semibold pb-1"><span className="flat:sr-only">{results.split.head}</span></th><th className="text-right font-semibold pb-1">{t(lang, 'split.now')}</th><th className="text-right font-semibold pb-1">{t(lang, 'split.best')}</th><th className="text-right font-semibold pb-1">{t(lang, 'split.diff')}</th></tr></thead>
                      <tbody>
                        {[...results.split.rows, results.split.total].map((r, i) => (
                          <tr key={i} className={`border-t border-line [&>td]:py-0.5 [&>*+*]:pl-2.5 flat:[&>*+*]:pl-1.5 ${i === 3 ? 'font-extrabold' : ''}`}>
                            <td className="whitespace-nowrap">{r.name}</td><td className="text-right">{r.now}</td><td className="text-right text-white/60">{r.best ?? '—'}</td>
                            <td className={`text-right ${r.good === null ? 'text-white/60' : r.good ? 'text-[#8cff5a]' : 'text-[#ff4d5e]'}`}>{r.diff ?? '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {results.split.earlier && <p className="mt-1 text-xs leading-tight text-haze">{results.split.earlier}</p>}
                  </div>
                )}
                </div>
                {/* the prize, what is happening with the run, and what goes on from it stay at the card's foot, however long the card;
                    on a phone on its side the prize and the buttons share one row, where they fit */}
                <div className={`sticky -bottom-5 -mx-5 -mb-5 px-5 pb-5 pt-2 tight:-bottom-4 tight:-mx-4 tight:-mb-4 tight:px-4 tight:pb-4 flat:-bottom-3 flat:-mb-3 flat:pb-3 flat:pt-1 bg-night flat:flex flex-wrap items-center gap-x-6 gap-y-1.5 ${results.rows.length > 8 ? 'border-t border-line' : ''}`}>
                <div className={`tight:flex flex-wrap items-baseline gap-x-6 empty:hidden ${results.practice ? '' : 'flat:flex-1 flat:min-w-[240px]'}`}>
                {reward && (
                  <div className="font-cond text-lg mb-3 tight:mb-2 tight:text-base tight:leading-5 flat:mb-0">
                    {reward.cash > 0 ? <span className="text-market font-extrabold">+${reward.cash.toLocaleString('en-US')}</span> : <span className="text-white/50">{t(lang, 'res.noPrize')}</span>}
                    {reward.octane > 0 && <span className="ml-3 text-[#79a6ff]">+{reward.octane} Octane</span>}
                    {reward.stamps.length > 0 && <span className="ml-3 text-white/70">{t(lang, reward.stamps.length > 1 ? 'res.stamps' : 'res.stamp')}: {reward.stamps.map(id => stampName(id, lang)).join(', ')}</span>}
                  </div>
                )}
                {results.practice
                  ? <div className="font-sans text-[13px] leading-snug mb-3 tight:mb-2 flat:mb-0 text-white/80">{t(lang, 'practice.pays').replace('{cash}', money(results.pays ?? 0))}</div>
                  : !reward && stillOwed(settling) && !!results.pays && <div className="font-cond text-lg mb-3 tight:mb-2 tight:text-base tight:leading-5 flat:mb-0 text-white/60">{t(lang, 'res.checking').replace('{cash}', money(results.pays))}</div>}
                {returned !== null && <div className="font-cond text-lg mb-3 tight:mb-2 tight:text-base tight:leading-5 flat:mb-0 text-white/80">{t(lang, 'res.returned').replace('{money}', money(onHand ?? returned))}</div>}
                </div>
                {settling && <div role="status" className="order-first basis-full text-sm leading-snug mb-2.5 text-haze">{t(lang, `res.${settling}`)}</div>}
                <QuickCountdown className="order-first basis-full mb-3" />{/* only in a quick room counting down: the card is that room's race (no solo event while in a room) */}
                {results.pending
                  ? <div role="status" className="w-full min-h-[44px] rounded-lg border border-market/40 py-2 text-center font-cond font-extrabold uppercase italic text-market">{t(lang, 'strip.ch.waitOthers')}</div>
                  : <div className={`flex flex-wrap gap-2 flex-1 ${results.practice ? 'flat:min-w-[400px]' : 'flat:min-w-[256px]'}`}>
                      {/* not in a room: the room races again by itself, and Race again would do nothing there. It rests in its place until the run is answered, so that nothing moves under a finger */}
                      {district === 'strip' && driving && !netRace && !inRoom && returned === null && <button disabled={awaiting({ resultKey, reward, settling }, settles)} onClick={() => tap('again')} className="flex-1 min-w-[124px] min-h-[44px] rounded-lg border border-market/60 py-2 font-cond font-extrabold uppercase italic text-market disabled:opacity-45 disabled:cursor-not-allowed">{t(lang, 'res.again')}</button>}
                      <button data-first onClick={() => tap('continue')} className="flex-1 min-w-[124px] min-h-[44px] rounded-lg bg-market py-2 font-cond font-extrabold uppercase italic text-night">{t(lang, 'res.continue')}{okKey}</button>
                      {results.practice && practice && <button onClick={() => tap('counter')} className="flex-1 min-w-[124px] min-h-[44px] rounded-lg border border-market/60 px-2 py-2 font-cond font-extrabold uppercase italic text-market">{t(lang, 'practice.counter')}</button>}
                    </div>}
                </div>
              </div>
            </Card>
          )}

          {paused && district === 'strip' && !results && (
            <Card modal name={t(lang, 'pause.title')} className="pointer-events-auto absolute inset-0 grid place-items-center overflow-y-auto bg-night/60 p-4 [@media(max-width:480px)]:pt-[62px] backdrop-blur-[3px]">
              <div className="flex flex-col sm:flex-row items-stretch gap-3 max-w-[calc(100vw-32px)]">
              <div className="w-[300px] max-w-full rounded-xl border border-line bg-night/95 p-5 flex flex-col gap-2">
                <div className="h-1 w-14 bg-market" />
                <div className="font-cond italic font-black uppercase text-3xl text-market mb-1">{t(lang, 'pause.title')}</div>
                {practice && <p className="font-sans text-[13px] text-white/80">{t(lang, 'practice.tag')}</p>}
                <button data-first onClick={() => tap('resume')} className="min-h-[44px] rounded-lg bg-market py-2 font-cond font-extrabold uppercase italic text-night">{t(lang, 'pause.resume')}</button>
                {eventLive && !netRace && <button onClick={() => tap('restart')} className="min-h-[44px] rounded-lg border border-market/60 py-2 font-cond font-extrabold uppercase italic text-market">{t(lang, 'pause.restart')}</button>}
                {eventLive && <button onClick={() => tap('quit')} className="min-h-[44px] rounded-lg border border-market/60 py-2 font-cond font-extrabold uppercase italic text-market">{t(lang, 'pause.quit')}</button>}
                {practice && <button onClick={() => tap('counter')} className="min-h-[44px] rounded-lg border border-market/60 py-2 font-cond font-extrabold uppercase italic text-market">{t(lang, 'practice.counter')}</button>}
                <button onClick={() => useDriveUi.setState({ options: true })} className="min-h-[44px] rounded-lg border border-market/60 py-2 font-cond font-extrabold uppercase italic text-market">{t(lang, 'opt.title')}</button>
                {tester && !lobby && !eventLive && <button onClick={() => tap('garage')} className="min-h-[44px] rounded-lg border border-market/60 py-2 font-cond font-extrabold uppercase italic text-market">{t(lang, 'msg.garage')}</button>}
                {tester && !lobby && !eventLive && <button onClick={() => tap('swapcar')} className="min-h-[44px] rounded-lg border border-market/60 py-2 font-cond font-extrabold uppercase italic text-market">{t(lang, 'pause.swap')}</button>}
                {!visitor && <button onClick={() => tap('town')} className="min-h-[44px] rounded-lg border border-market/60 py-2 font-cond font-extrabold uppercase italic text-market">{t(lang, 'msg.town')}</button>}
                {visitor && <button onClick={() => useDriveUi.setState({ account: true })} className="min-h-[44px] rounded-lg border border-market/60 py-2 font-cond font-extrabold uppercase italic text-market">{t(lang, 'strip.account')}</button>}
                {visitor && lobby && signedIn && <button onClick={() => tap('signout')} className="min-h-[44px] rounded-lg border border-market/60 py-2 font-cond font-extrabold uppercase italic text-market">{t(lang, 'strip.signOut')}</button>}
                {!lobby && device !== 'touch' && <p className="mt-2 text-[12px] leading-snug text-haze">{helpTxt}</p>}
              </div>
              {session && eventLive && (
                /* the race so far: lap, position, last and best laps, the car */
                <div className="w-[300px] sm:w-[240px] max-w-full rounded-xl border border-line bg-night/95 p-5">
                  <div className="text-[11px] uppercase tracking-widest text-haze mb-3">{session.event}</div>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 font-cond text-lg tabular-nums">
                    {([['pause.lap', session.lap], ['pause.pos', session.pos], ['pause.last', session.last], ['pause.best', session.best], ['pause.car', session.car]] as const).map(([k, v]) => (
                      <div key={k} className="contents"><dt className="font-sans text-[11px] uppercase tracking-widest text-haze self-center">{t(lang, k)}</dt><dd className={`text-right font-extrabold italic ${k === 'pause.best' ? 'text-[#79a6ff]' : 'text-white'} truncate`}>{v}</dd></div>
                    ))}
                  </dl>
                </div>
              )}
              </div>
            </Card>
          )}

          {lobby && counter && !results && !paused && (challenge ? <ChallengeSetup /> : quickRace ? <QuickRace /> : inRoom ? <WaitingRoom /> : <Counter />)}
          {/* the lobby's pause button (Esc on a keyboard) */}
          <div className="absolute right-3 top-3" style={{ display: touch && lobby && !results && !paused ? undefined : 'none' }}>
            <TapBtn t="pause" label="II" aria={t(lang, 'act.pause')} />
          </div>
          {lobby && message}

          {/* always mounted (InputMap wires the [data-k] buttons once, on getting in): shown and hidden by style */}
          {/* the stick layout (the default) or the old buttons, chosen in the Garage's options */}
          {touch && driving && !results && !paused && !mapOpen && sticks && <TouchSticks gears={gears} holds={holds} left={left} />}
          <div className={`fixed ${left ? 'right-4' : 'left-4'} bottom-6 flex gap-2.5 touch-none select-none`} style={{ display: touch && driving && !results && !paused && !mapOpen && !sticks ? 'flex' : 'none', paddingBottom: 'env(safe-area-inset-bottom)' }}>
            <Btn k="left" label="◀" size={old} />
            <Btn k="right" label="▶" size={old} />
          </div>
          <div className={`fixed ${left ? 'left-4' : 'right-4'} bottom-6 grid grid-cols-2 gap-2.5 touch-none select-none`} dir={left ? 'rtl' : 'ltr'} style={{ display: touch && driving && !results && !paused && !mapOpen && !sticks ? 'grid' : 'none', paddingBottom: 'env(safe-area-inset-bottom)' }}>
            <Btn k="dn" size={old} label={t(lang, 'ctl.gearDn')} hidden={!gears} />
            <Btn k="up" size={old} label={t(lang, 'ctl.gearUp')} hidden={!gears} />
            <Btn k="nos" size={old} label={t(lang, 'ctl.nos')} hidden={!holds[0]} />
            <Btn k="hb" size={old} label={t(lang, 'ctl.handbrake')} hidden={!holds[1]} className="col-start-2" />
            <Btn k="brk" size={old} label={t(lang, 'ctl.brake')} />
            <Btn k="thr" size={old} label={t(lang, 'ctl.gas')} />
          </div>
          {/* pause, reset, map and races in a row across the top right, clear of the thumbs (hidden under the race menu) */}
          <div className="fixed flex flex-row gap-3" style={{ top: 'calc(16px + env(safe-area-inset-top, 0px))', right: 'max(16px, calc(env(safe-area-inset-right, 0px) + 8px))', display: touch && driving && !results && !paused && !racesOpen ? undefined : 'none' }}>
            <TapBtn t="pause" label="II" aria={t(lang, 'act.pause')} hidden={district !== 'strip' || mapOpen} />
            <TapBtn t="reset" label="R" aria={t(lang, district === 'town' ? 'town.reset' : 'act.reset')} hidden={mapOpen} />
            <TapBtn t="map" label={t(lang, 'act.map')} aria={t(lang, 'act.map')} hidden={district !== 'strip' || (eventLive && !mapOpen)} />
            <TapBtn t="races" label={<Flag />} aria={t(lang, 'races.title')} hidden={racesBlocked || mapOpen} />
            <TapBtn t="mapUp" label="▲" aria={t(lang, 'act.prev')} hidden={!choose} />
            <TapBtn t="mapDown" label="▼" aria={t(lang, 'act.next')} hidden={!choose} />
            <TapBtn t="enter" label="GPS" aria={t(lang, 'act.gps')} hidden={!choose} />
          </div>
        </div>, document.body)}
      <OptionsPanel />
      <AccountPanel />
      <ReplacePrompt />
      <Superseded />
      <RaceMenu />
    </>
  );
});
DriveLayer.displayName = 'DriveLayer';
