import type { Settling } from './outbox';
import type { PauseCard } from './results';
import type { EventType } from './data';
import { t, type Lang } from '../i18n';
import { FUEL_LOW, FUEL_OUT } from './hudLayout';

// The driving HUD's DOM state (banners, the Enter prompt, results, the Strip's pause menu, the
// nitrous vignette), kept apart from the game store: the 3D view writes it only when something
// changes, and the React layer (DriveLayer.tsx) reads it. No three.js here, so App can import it.
import { create } from 'zustand';
import type { CounterMode } from './counter';

export type District = 'town' | 'strip';
/** lap races add `gap` (to the winner), `best` (lap), `fastest` (the race's fastest lap) and the car's paint `color` */
export type ResultRow = { name: string; me: boolean; txt: string; gap?: string; best?: string; fastest?: boolean; color?: string; /** a computer car still out when the player finished: its time is a guess (never saved) */ est?: boolean; /** no result, so no place to number */ out?: boolean; /** this mode's own columns (`cols`) */ cells?: string[] };
/** `pending`: a challenge race the others are still driving: the rows fill in, and Continue waits for the race to close */
/** `pays`: what the race pays by the prize rule (prizes.ts), said until the server's own word on it (`reward`) arrives; `practice`: it was driven in a practice car: nothing is paid or recorded, and `pays` is what a win in a paid race pays; `split`: the run against the driver's best;
 *  `cols`: the mode's own columns before the time (a drag: reaction, elapsed); `stats`: its own readouts under the table; `note`: what the asterisk means */
export type ShownResults = { title: string; sub: string; pos: number; failed: string | null; rows: ResultRow[]; pending?: boolean; pays?: number; practice?: boolean; split?: SplitCard; cols?: string[]; stats?: { label: string; value: string }[]; note?: string };
/** The run against the driver's best under the same rules: a row a sector (`diff`, `good` null without a best to compare with), the whole run, what it says in a sentence, and the best of earlier rules when there is one. */
export type SplitCard = { head: string; rows: SplitRow[]; total: SplitRow; word: string; earlier: string | null };
export type SplitRow = { name: string; now: string; best: string | null; diff: string | null; good: boolean | null };
export type EventReward = { cash: number; octane: number; rep: number; stamps: string[] };
/** the Strip's stamps (payout.ts awards them), by name, for the results card */
const STAMPS: Readonly<Record<string, string>> = { 'strip:first-win': 'stamp.first', 'strip:drag': 'stamp.drag', 'strip:drift': 'stamp.drift', 'strip:outrun': 'stamp.outrun' };
export const stampName = (id: string, lang: Lang = 'en'): string => STAMPS[id] ? t(lang, STAMPS[id]) : id.replace(/^strip:/, '').replace(/-/g, ' ');
/** what a tap on the layer asks the 3D view to do */
export type DriveTap = 'enter' | 'continue' | 'again' | 'resume' | 'town' | 'restart' | 'quit' | 'pause' | 'reset' | 'map' | 'signout' | 'garage' | 'swapcar' | 'races' | 'counter' | 'mapUp' | 'mapDown';

type DriveUi = {
  district: District;
  driving: boolean;
  /** the Enter prompt ('' when none) */
  prompt: string;
  banner: { txt: string; bad: boolean; hold: boolean; id: number } | null;
  /** a circuit is on its way and the driver waits for it (StripScene.loading): said for as long as it is so, under any banner */
  loading: boolean;
  /** the warm-up is on: what it holds on the screen stays until the scene says the next thing */
  warmup: boolean;
  /** what a sound just said, in words, for a driver without it (an i18n key; MW-18's sound events name theirs) */
  caption: { key: string; id: number } | null;
  results: ShownResults | null;
  /** the pause screen's session card during a lap race (set when the race pauses) */
  session: PauseCard | null;
  reward: EventReward | null;
  /** the run the results card is of (its key), and what is still to be said of it (outbox.ts) */
  resultKey: string | null;
  settling: Settling;
  paused: boolean;
  /** an event is live (not finished): the pause menu offers Restart and Quit */
  eventLive: boolean;
  /** on the grid, the count running: the event's type, whose goal the layer names (races.goal.*) */
  goal: EventType | null;
  /** the gear buttons show: manual transmission, or a drag */
  gears: boolean;
  /** the car has a nitrous bottle: its button and gauge show */
  hasNos: boolean;
  /** the live event's type (null: none), for the controls that make no sense in it (no Drift button in a drag) */
  evType: EventType | null;
  /** the Strip's full-screen map is open (the phone's buttons change), and there is something to choose on it (not on a circuit) */
  mapOpen: boolean; mapList: boolean;
  /** px from the top the HUD's arrow clears: the bottom of App's car panel (DriveLayer measures it) */
  topInset: number;
  /** the car panel's left and right edges (page px), 0 when not measured */
  topPanelL: number;
  topPanelR: number;
  /** bumped on getting into a car: the help line shows for a few seconds */
  help: number;
  /** what the driver last used, and its name for the button that starts what is ahead ('' on touch) */
  device: 'keys' | 'pad' | 'touch';
  enterKey: string;
  pad: 'xbox' | 'ps';
  nos: boolean;
  /** a tap on the layer, taken by the 3D view on its next frame */
  tap: DriveTap | null;
  /** a quick race asked for from the Garage, taken by the 3D view on its next frame */
  quick: string | null;
  /** a circuit chosen in the race menu, fetched by the 3D view while the driver picks the event */
  ahead: string | null;
  /** the car the Garage was left on (Drive, a quick race): the 3D view drives it, swapping cars if it is not the one driven */
  driveCar: string | null;
  /** the Strip's rental lobby: no car, the camera on the bay (a guest's "on foot") */
  lobby: boolean;
  /** the rental counter menu is open (in the lobby) */
  counter: boolean;
  /** what the counter last showed this session (counter.ts), null until a tab is picked */
  counterMode: CounterMode | null;
  /** the car being driven is a practice car: nothing is paid or recorded */
  practice: boolean;
  /** the Account panel is asked for (Task 5 draws it) */
  account: boolean;
  /** the Options card is open (world/OptionsPanel.tsx) */
  options: boolean;
  /** a rental went back: the money on hand then (null: none went back) */
  returned: number | null;
  /** the challenge card is open in the lobby: making a room, or (in one) the host changing its race */
  challenge: boolean;
  /** the Quick race card is open in the lobby (strip/QuickRace.tsx): the circuits, and who is waiting on each */
  quickRace: boolean;
  /** the live event is a challenge race (the other cars are people): no restart */
  netRace: boolean;
  /** on the grid of a challenge, the count not begun: the others are still loading, or the green light is seconds off */
  staging: boolean;
  /** the race menu is open (RaceMenuScreen.tsx): the car holds still and the game's keys wait */
  racesOpen: boolean;
  /** the race menu cannot open now (racesAllowed, kept by the frame loop): its tap button hides */
  racesBlocked: boolean;
  /** the event last raced (the race menu opens on its circuit) */
  lastEvent: string | null;
  set(p: Partial<Omit<DriveUi, 'set'>>): void;
};

export const useDriveUi = create<DriveUi>(set => ({
  district: 'town', driving: false, session: null, prompt: '', banner: null, loading: false, warmup: false, caption: null, results: null, reward: null, resultKey: null, settling: null, paused: false, eventLive: false, goal: null, gears: false, hasNos: false, evType: null, mapOpen: false, mapList: false, topInset: 0, topPanelL: 0, topPanelR: 0, help: 0, device: 'keys', enterKey: 'Enter', pad: 'xbox', nos: false, tap: null, quick: null, ahead: null, driveCar: null, lobby: false, counter: false, counterMode: null, practice: false, account: false, options: false, returned: null, challenge: false, quickRace: false, netRace: false, staging: false, racesOpen: false, racesBlocked: false, lastEvent: null,
  set: p => set(p),
}));

/** What getting into a car takes off the screen: the counter, every card and whatever was said before it. A race of people
 *  starts by itself, so any of them may be open, and one left over the race takes its keys from the car. */
export const INTO_THE_CAR = { lobby: false, counter: false, paused: false, results: null, returned: null, options: false, account: false, banner: null } as const;
/** And what a race of people that begins takes off again: its circuit may have loaded for a while with the driver already in the car, who paused and opened a card. (One that the driver chose waits until they are back.) */
export const INTO_THE_RACE = { options: false, account: false } as const;
/** A card lies over the pause menu (or the counter): the pause key does not end the pause under it. */
export const cardOver = (u: Pick<DriveUi, 'options' | 'account'>): boolean => u.options || u.account;
/** How long a banner of `chars` letters stays (ms): a glance at a short one, and as long as a sentence takes to read; null: until whoever said it takes it down. One that holds does so for as long as its race
 *  or the warm-up is on (`live`); once none is, nobody is left to do it (out of a race of people for being away too long), so it is read and goes.
 *  Nothing goes by while the page is hidden or the pause card lies over it (`seen` false): what was said meanwhile is there for the driver coming back. */
export const bannerMs = (b: { hold: boolean }, live: boolean, seen: boolean, chars = 0): number | null => !seen ? null : b.hold ? live ? null : 6000 : Math.min(6000, Math.max(1600, 60 * chars));
/** Its time is over, and the store has none again: the scene asks it what is on the screen (captionFree). One said since stays. */
export const bannerOver = (id: number): void => useDriveUi.setState(u => (u.banner?.id === id ? { banner: null } : u));
/** On a phone the Enter button has the messages' place, and what is waited for goes to the arrow's row meanwhile (hudLayout.ts, waitBox): the layer puts it there, and the HUD draws no arrow. */
export const waitAbove = (u: Pick<DriveUi, 'loading' | 'prompt'>): boolean => u.loading && !!u.prompt;
/** On a phone the arrow's row, under App's fuel gauge, has other words in it: what is waited for, or that the tank is empty, with the button for a delivery. (A desktop has room for the arrow below them.) */
export const rowTaken = (u: Pick<DriveUi, 'loading' | 'prompt'>, phone: boolean, fuel: number): boolean => phone && (waitAbove(u) || fuel <= FUEL_OUT);
/** With a low tank App says under the gauge where to go: in the town, which has a gas station. On The Strip that row is the arrow's. */
export const stationTip = (fuel: number, town: boolean): boolean => town && fuel <= FUEL_LOW && fuel > FUEL_OUT;
/** The place of a caption is free: DriveLayer hides one under anything else that is said or asked, and what was not seen is not told again. */
export const captionFree = (u: Pick<DriveUi, 'caption' | 'banner' | 'prompt' | 'loading' | 'goal' | 'results'>): boolean => !u.caption && !u.banner?.txt && !u.prompt && !u.loading && !u.goal && !u.results;
