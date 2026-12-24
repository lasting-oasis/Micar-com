// The options the Options screens set (the Garage's list, and the pause menu's and the lobby's Options card): one
// localStorage key; every read and write is in a try/catch, so a blocked or missing storage leaves the defaults (and the
// choices for this page only). The 3D view reads getOptions() each frame; React reads useOptions(). One line in SPEC is
// an option: its default, and which stored values are allowed. A field that is missing or bad is its default, so options
// saved before a field existed keep working and nothing needs a version.
import { parseOverrides, type Overrides } from './bindings';

export type CamMode = 0 | 1 | 2;
/** touch controls on a phone: the steering and gas sticks, or the old buttons */
export type TouchControls = 'sticks' | 'buttons';
/** what the phone's two hold buttons over the gas stick can do */
export const HOLDS = ['nos', 'drift', 'handbrake', 'lookBack'] as const;
export type TouchHold = (typeof HOLDS)[number];

type Field<T> = { def: T; ok: (v: unknown) => T | undefined };
const one = <const T>(def: T, ...rest: T[]): Field<T> => ({ def, ok: v => (v === def || rest.includes(v as T) ? v as T : undefined) });
const flag = (def: boolean): Field<boolean> => ({ def, ok: v => (typeof v === 'boolean' ? v : undefined) });
/** a slider: 0 to 1 in steps of a tenth */
const level = (def: number): Field<number> => ({ def, ok: v => (typeof v === 'number' && v >= 0 && v <= 1 ? Math.round(v * 10) / 10 : undefined) });

const SPEC = {
  manual: flag(false), units: one<'mph' | 'kmh'>('mph', 'kmh'), cam: one<CamMode>(0, 1, 2), mute: flag(false), controls: one<TouchControls>('sticks', 'buttons'), models: flag(true),
  // comfort and controls (MW-24). motion auto: low when the system asks for reduced motion
  motion: one<'auto' | 'low' | 'full'>('auto', 'low', 'full'), leftHanded: flag(false), steer: one<'soft' | 'normal' | 'quick'>('normal', 'soft', 'quick'),
  keys: { def: {}, ok: v => parseOverrides('keys', v) } as Field<Overrides>, pad: { def: {}, ok: v => parseOverrides('pad', v) } as Field<Overrides>,
  holds: { def: ['nos', 'drift'], ok: v => (Array.isArray(v) && v.length === 2 && v[0] !== v[1] && v.every(h => HOLDS.includes(h)) ? [v[0], v[1]] : undefined) } as Field<readonly [TouchHold, TouchHold]>,
  // captions auto: on while the sound is off
  captions: one<'auto' | 'on' | 'off'>('auto', 'on', 'off'),
  // the mix (MW-18, MW-21): on top of the built-in levels, 1 is today's
  volMaster: level(1), volEngine: level(1), volWorld: level(1), volFx: level(1), volUi: level(1), night: flag(false), mono: flag(false),
  // drag races: a throttle already down at the green ends the run (MW-02)
  falseStart: flag(false),
  // rivals ease off when far ahead of you and push when far behind (MW-17)
  closeRacing: flag(true),
  // the driving model (core/switch.ts) and, on the new one, how much the car helps
  physics: one<'classic' | 'core'>('classic', 'core'), assists: one<'casual' | 'standard' | 'pure'>('standard', 'casual', 'pure'),
  // the best run's ghost in a race on your own (MW-27)
  ghost: flag(true),
};
type Specs = typeof SPEC;
export type DriveOptions = { [K in keyof Specs]: Specs[K]['def'] };

export const OPTIONS_KEY = 'micar.driveOptions';
const KEYS = Object.keys(SPEC) as (keyof DriveOptions)[];
export const OPTION_DEFAULTS: Readonly<DriveOptions> = Object.freeze(Object.fromEntries(KEYS.map(k => [k, SPEC[k].def]))) as DriveOptions;

const storage = (): Storage | null => {
  try { return (globalThis as { localStorage?: Storage }).localStorage ?? null; } catch { return null; }
};

/** True once for each `key` on this device; never where nothing can be kept (so nothing is offered again and again there). */
export function firstTime(key: string): boolean {
  const s = storage(); if (!s) return false; try { if (s.getItem(key)) return false; s.setItem(key, '1'); return s.getItem(key) === '1'; } catch { return false; }
}

/** Parse a stored value: anything missing or of the wrong kind is the default. */
export function parseOptions(raw: string | null | undefined): DriveOptions {
  const o = { ...OPTION_DEFAULTS } as Record<string, unknown>; let v: unknown;
  try { v = raw ? JSON.parse(raw) : null; } catch { v = null; }
  if (v && typeof v === 'object') for (const k of KEYS) { const x = (v as Record<string, unknown>)[k], y = x === undefined ? undefined : SPEC[k].ok(x); if (y !== undefined) o[k] = y; }
  return o as DriveOptions;
}

let cur: DriveOptions | null = null;
const subs = new Set<() => void>();
/** Called after every change (React's useOptions, the scene's volumes). Returns the way out. */
export function onOptions(f: () => void): () => void { subs.add(f); return () => { subs.delete(f); }; }

export function getOptions(): Readonly<DriveOptions> {
  if (!cur) { let raw: string | null = null; try { raw = storage()?.getItem(OPTIONS_KEY) ?? null; } catch { /* blocked */ } cur = parseOptions(raw); }
  return cur;
}

/** How the driver wants a race run, wherever it is started: from the menu, at its ring, again or anew. */
export const raceOptions = (o: Readonly<DriveOptions> = getOptions()): { falseStart: boolean; close: boolean } => ({ falseStart: o.falseStart, close: o.closeRacing });

export function getOption(k: string): unknown { return (getOptions() as Record<string, unknown>)[k]; }

const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);
/** Set one option (ignored when the key or value is not one of the options) and save them all. */
export function setOption(k: string, v: unknown): void {
  const next = parseOptions(JSON.stringify({ ...getOptions(), [k]: v }));
  if (!(k in next) || !same((next as Record<string, unknown>)[k], v)) return;
  save(next);
}
function save(next: DriveOptions): void {
  cur = next;
  try { storage()?.setItem(OPTIONS_KEY, JSON.stringify(next)); } catch { /* storage blocked: kept for this page */ }
  subs.forEach(f => f());
}
/** Put the named options (all of them without any) back to their defaults. */
export function resetOptions(ks: readonly (keyof DriveOptions)[] = KEYS): void { save({ ...getOptions(), ...Object.fromEntries(ks.map(k => [k, OPTION_DEFAULTS[k]])) }); }

/** Tests: forget the cached copy so the next read goes to storage. */
export function resetOptionsCache(): void { cur = null; }

/** Whether to hold the picture still (no shake, kick, swing or flyover). `reduced`: the system asks for less motion. */
export const lowMotion = (o: Pick<DriveOptions, 'motion'>, reduced: boolean): boolean => o.motion === 'low' || (o.motion === 'auto' && reduced);
let mq: MediaQueryList | null | undefined;
/** The system's reduced-motion setting, live. */
export const reducedMotion = (): boolean => { if (mq === undefined) { try { mq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null; } catch { mq = null; } } return !!mq?.matches; };
export const captionsOn = (o: Pick<DriveOptions, 'captions' | 'mute' | 'volMaster'>): boolean => o.captions === 'on' || (o.captions === 'auto' && (o.mute || o.volMaster === 0));
/** The exponent on a stick's travel: under 1 turns in sooner, over 1 later. It never changes full lock. */
export const STEER_CURVE: Readonly<Record<DriveOptions['steer'], number>> = { soft: 1.4, normal: 1, quick: .75 };
