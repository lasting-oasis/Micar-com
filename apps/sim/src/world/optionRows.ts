// The rows of every Options screen: the card in the pause menu and the lobby (OptionsPanel.tsx) and the Garage's list
// (garage.ts). Pure (what is asked without the options is told by the ones in force). A row is an option field, the values
// it steps through and its words (i18n keys, opt.*). A field has a row only once it does something: the change that makes
// it work adds it here.
import { HOLDS, getOptions, type DriveOptions, type TouchHold } from './options';
import { ACTS, actLabel, keyLabel, menuCancels, padLabel, resolve, type Act, type Device } from './bindings';
import { useDriveUi } from './driveUi';
import { getLang, t, type Lang } from '../i18n';

export type Row = { id: string; group: 'drive' | 'controls' | 'comfort' | 'sound' | 'picture'; k: keyof DriveOptions; vals: readonly unknown[]; /** i18n keys of the values */ lab: readonly string[]; note?: boolean; /** touch: only where there is a touch screen */ touch?: boolean;
  /** which part of the field (the two hold buttons) */ part?: 0 | 1 };
const hold = (part: 0 | 1): Row => ({ id: 'hold' + (part + 1), group: 'controls', k: 'holds', vals: HOLDS, lab: HOLDS.map(h => 'hold.' + h), touch: true, part });
/** A press turns it down a step; after off it is all the way up again. */
const volume = (k: 'volMaster' | 'volEngine' | 'volWorld' | 'volFx' | 'volUi'): Row => ({ id: k, group: 'sound', k, vals: [1, .8, .6, .4, .2, 0], lab: [100, 80, 60, 40, 20, 0].map(p => 'opt.vol.' + p) });
export const ROWS: readonly Row[] = [
  { id: 'manual', group: 'drive', k: 'manual', vals: [false, true], lab: ['opt.manual.0', 'opt.manual.1'], note: true },
  { id: 'falseStart', group: 'drive', k: 'falseStart', vals: [false, true], lab: ['opt.no', 'opt.yes'], note: true },
  { id: 'closeRacing', group: 'drive', k: 'closeRacing', vals: [true, false], lab: ['opt.yes', 'opt.no'], note: true },
  { id: 'ghost', group: 'drive', k: 'ghost', vals: [true, false], lab: ['opt.yes', 'opt.no'], note: true },
  { id: 'physics', group: 'drive', k: 'physics', vals: ['classic', 'core'], lab: ['opt.physics.0', 'opt.physics.1'], note: true },
  { id: 'assists', group: 'drive', k: 'assists', vals: ['casual', 'standard', 'pure'], lab: ['opt.assists.0', 'opt.assists.1', 'opt.assists.2'], note: true },
  { id: 'units', group: 'drive', k: 'units', vals: ['kmh', 'mph'], lab: ['opt.units.0', 'opt.units.1'] },
  { id: 'cam', group: 'drive', k: 'cam', vals: [0, 1, 2], lab: ['opt.cam.0', 'opt.cam.1', 'opt.cam.2'] },
  { id: 'steer', group: 'controls', k: 'steer', vals: ['soft', 'normal', 'quick'], lab: ['opt.steer.0', 'opt.steer.1', 'opt.steer.2'], note: true },
  { id: 'controls', group: 'controls', k: 'controls', vals: ['sticks', 'buttons'], lab: ['opt.controls.0', 'opt.controls.1'], note: true, touch: true },
  { id: 'leftHanded', group: 'controls', k: 'leftHanded', vals: [false, true], lab: ['opt.no', 'opt.yes'], note: true, touch: true },
  hold(0), hold(1),
  { id: 'motion', group: 'comfort', k: 'motion', vals: ['auto', 'low', 'full'], lab: ['opt.motion.0', 'opt.motion.1', 'opt.motion.2'], note: true },
  { id: 'captions', group: 'comfort', k: 'captions', vals: ['auto', 'on', 'off'], lab: ['opt.captions.0', 'opt.yes', 'opt.no'], note: true },
  { id: 'mute', group: 'sound', k: 'mute', vals: [false, true], lab: ['opt.mute.0', 'opt.mute.1'] },
  volume('volMaster'), volume('volEngine'), volume('volWorld'), volume('volFx'), volume('volUi'),
  { id: 'night', group: 'sound', k: 'night', vals: [false, true], lab: ['opt.no', 'opt.yes'], note: true },
  { id: 'mono', group: 'sound', k: 'mono', vals: [false, true], lab: ['opt.no', 'opt.yes'], note: true },
  { id: 'models', group: 'picture', k: 'models', vals: [true, false], lab: ['opt.models.0', 'opt.models.1'], note: true },
];
export const GROUPS = ['drive', 'controls', 'comfort', 'sound', 'picture'] as const;
/** The rows that do something here: the touch ones where there is a touch screen, and what the two hold buttons do while the
 *  sticks show (beside the old buttons they are always nitrous and hand brake). */
export const rowsFor = (touch: boolean, o: Readonly<Pick<DriveOptions, 'controls'>> = getOptions()): readonly Row[] => ROWS.filter(r => (touch || !r.touch) && (r.part === undefined || o.controls === 'sticks'));
export const valueOf = (r: Row, o: Readonly<DriveOptions>): unknown => r.part === undefined ? o[r.k] : (o[r.k] as readonly unknown[])[r.part];
/** Which of the row's values is set (the first one when it is none of them). */
export const at = (r: Row, o: Readonly<DriveOptions>): number => Math.max(0, r.vals.indexOf(valueOf(r, o)));
/** The value the row's field takes after a press: the next one, round to the first. Of the two hold buttons, taking what
 *  the other one does gives the other this one's. */
export function stepped(r: Row, o: Readonly<DriveOptions>): unknown {
  const v = r.vals[(at(r, o) + 1) % r.vals.length]; if (r.part === undefined) return v;
  const l = [...o.holds] as [TouchHold, TouchHold], other = (1 - r.part) as 0 | 1; if (l[other] === v) l[other] = l[r.part]; l[r.part] = v as TouchHold; return l;
}
/** The options a group's Defaults button puts back (Defaults in the keyboard's or the pad's card puts back that one). */
export const groupFields = (g: Row['group']): (keyof DriveOptions)[] => [...new Set(ROWS.filter(r => r.group === g).map(r => r.k))];
/** The actions the binding cards list. Hydraulics and the hop are for a driver who has a car with the kit. */
export const bindActs = (kit: boolean): readonly Act[] => ACTS.filter(a => kit || (a !== 'hydraulics' && a !== 'hop'));
/** What a card asks for while a slot waits. */
export const askFor = (dev: Device, act: Act): string => dev === 'keys' ? 'opt.pressKey' : menuCancels(act) ? 'opt.pressPad' : 'opt.pressMenu';
/** A line with its names put in: a name that is short for something ("Alt izq.") has the full stop that ends the line. */
export const fillIn = (line: string, m: Readonly<Record<string, string>>): string => line.replace(/\{(\w+)\}/g, (_, n: string) => m[n] ?? '').replace(/(\p{L}\.)\.$/u, '$1');
type Hands = { device: Device | 'touch'; pad: 'xbox' | 'ps' };
/** What an action is on now: the keyboard's keys, or the pad's buttons when that was used last. */
function onNow(lang: Lang, o: Readonly<Pick<DriveOptions, Device>>, { device, pad }: Hands) {
  const dev = device === 'pad' ? 'pad' : 'keys', b = resolve(dev, o[dev]); return { dev, b, on: (a: Act) => actLabel(b, a, c => dev === 'pad' ? padLabel(c, pad, lang) : keyLabel(c, lang), lang) };
}
/** What fires the nitrous bottle, for the Garage's line about it: '' when nothing does. */
export function bottleLine(lang: Lang = getLang(), o: Readonly<Pick<DriveOptions, Device>> = getOptions(), hands: Hands = useDriveUi.getState()): string {
  const key = onNow(lang, o, hands).on('nos'); return hands.device === 'touch' ? t(lang, 'kit.bottleTouch') : key && fillIn(t(lang, 'kit.bottle'), { key });
}
/** What the hydraulic kit does (the Garage sells it by this line), by the keys it is on now. What is on none is chosen on the cards
 *  of The Strip's Options, by a driver who has the kit: the Garage's own Options have no such card. */
export function kitLine(lang: Lang = getLang(), o: Readonly<Pick<DriveOptions, Device>> = getOptions(), hands: Hands = useDriveUi.getState()): string {
  if (hands.device === 'touch') return t(lang, 'kit.touch');
  const { dev, b, on } = onNow(lang, o, hands);
  const line = (k: string, m: Record<string, string>) => fillIn(t(lang, k), m), unset = (['hydraulics', 'hop'] as const).filter(a => !b[a].length).map(a => t(lang, 'act.' + a)).join(', ');
  return [on('hydraulics') && line('kit.lift', { key: on('hydraulics') }), on('hop') && line('kit.hop', { key: on('hop') }), unset && line('kit.unset', { options: t(lang, 'opt.title'), card: t(lang, 'opt.' + dev), act: unset })].filter(Boolean).join(' ');
}

/** Which of the two hold buttons show, and what each does: no nitrous button without a bottle, no drift or hand brake in a
 *  drag (the start line holds the car straight). */
export const shownHolds = (h: readonly [TouchHold, TouchHold], hasNos: boolean, drag: boolean): [TouchHold | null, TouchHold | null] => h.map(x => (x === 'nos' && !hasNos) || (drag && (x === 'drift' || x === 'handbrake')) ? null : x) as [TouchHold | null, TouchHold | null];
