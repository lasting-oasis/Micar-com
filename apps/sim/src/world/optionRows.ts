// The rows of every Options screen: the card in the pause menu and the lobby (OptionsPanel.tsx) and the Garage's list
// (garage.ts). Pure. A row is an option field, the values it steps through and its words (i18n keys, opt.*). A field has a
// row only once it does something: the change that makes it work adds it here.
import { HOLDS, type DriveOptions, type TouchHold } from './options';
import { ACTS, type Act } from './bindings';

export type Row = { id: string; group: 'drive' | 'controls' | 'comfort' | 'sound' | 'picture'; k: keyof DriveOptions; vals: readonly unknown[]; /** i18n keys of the values */ lab: readonly string[]; note?: boolean; /** touch: only where there is a touch screen */ touch?: boolean;
  /** which part of the field (the two hold buttons) */ part?: 0 | 1 };
const hold = (part: 0 | 1): Row => ({ id: 'hold' + (part + 1), group: 'controls', k: 'holds', vals: HOLDS, lab: HOLDS.map(h => 'hold.' + h), touch: true, part });
export const ROWS: readonly Row[] = [
  { id: 'manual', group: 'drive', k: 'manual', vals: [false, true], lab: ['opt.manual.0', 'opt.manual.1'], note: true },
  { id: 'falseStart', group: 'drive', k: 'falseStart', vals: [false, true], lab: ['opt.no', 'opt.yes'], note: true },
  { id: 'closeRacing', group: 'drive', k: 'closeRacing', vals: [true, false], lab: ['opt.yes', 'opt.no'], note: true },
  { id: 'ghost', group: 'drive', k: 'ghost', vals: [true, false], lab: ['opt.yes', 'opt.no'], note: true },
  { id: 'units', group: 'drive', k: 'units', vals: ['kmh', 'mph'], lab: ['opt.units.0', 'opt.units.1'] },
  { id: 'cam', group: 'drive', k: 'cam', vals: [0, 1, 2], lab: ['opt.cam.0', 'opt.cam.1', 'opt.cam.2'] },
  { id: 'steer', group: 'controls', k: 'steer', vals: ['soft', 'normal', 'quick'], lab: ['opt.steer.0', 'opt.steer.1', 'opt.steer.2'], note: true },
  { id: 'controls', group: 'controls', k: 'controls', vals: ['sticks', 'buttons'], lab: ['opt.controls.0', 'opt.controls.1'], note: true, touch: true },
  { id: 'leftHanded', group: 'controls', k: 'leftHanded', vals: [false, true], lab: ['opt.no', 'opt.yes'], note: true, touch: true },
  hold(0), hold(1),
  { id: 'motion', group: 'comfort', k: 'motion', vals: ['auto', 'low', 'full'], lab: ['opt.motion.0', 'opt.motion.1', 'opt.motion.2'], note: true },
  { id: 'captions', group: 'comfort', k: 'captions', vals: ['auto', 'on', 'off'], lab: ['opt.captions.0', 'opt.yes', 'opt.no'], note: true },
  { id: 'mute', group: 'sound', k: 'mute', vals: [false, true], lab: ['opt.mute.0', 'opt.mute.1'] },
  { id: 'models', group: 'picture', k: 'models', vals: [true, false], lab: ['opt.models.0', 'opt.models.1'], note: true },
];
export const GROUPS = ['drive', 'controls', 'comfort', 'sound', 'picture'] as const;
export const rowsFor = (touch: boolean): readonly Row[] => ROWS.filter(r => touch || !r.touch);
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
/** The actions the binding cards list: what no car has today is left out (hydraulics and its hop need the kit). */
export const bindActs = (kit: boolean): readonly Act[] => ACTS.filter(a => kit || (a !== 'hydraulics' && a !== 'hop'));

/** Which of the two hold buttons show, and what each does: no nitrous button without a bottle, no drift or hand brake in a
 *  drag (the start line holds the car straight). */
export const shownHolds = (h: readonly [TouchHold, TouchHold], hasNos: boolean, drag: boolean): [TouchHold | null, TouchHold | null] => h.map(x => (x === 'nos' && !hasNos) || (drag && (x === 'drift' || x === 'handbrake')) ? null : x) as [TouchHold | null, TouchHold | null];
