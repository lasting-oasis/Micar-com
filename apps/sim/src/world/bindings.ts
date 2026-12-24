// Which key, gamepad button or stick does what while driving, and what each is called in a prompt. Pure: no DOM, no
// gamepad. InputMap (input.ts) reads the resolved bindings, the Options screen changes them with bind / reset, and every
// line that names a key (the Enter prompt, the help line, the race menu's button) takes its words from here, so the words
// always match what is bound. Options keep only what differs from the defaults (DriveOptions.keys / .pad), so a default
// changed later reaches everyone who never touched it.

/** held while driving / fired once per press */
export const HELD = ['gas', 'brake', 'left', 'right', 'handbrake', 'nos', 'lookBack', 'lights', 'hydraulics'] as const;
export const TAPS = ['shiftUp', 'shiftDn', 'enter', 'reset', 'camera', 'map', 'races', 'pause', 'drift', 'horn', 'hop'] as const;
export type Act = (typeof HELD)[number] | (typeof TAPS)[number];
export const ACTS: readonly Act[] = [...HELD, ...TAPS];
/** An action that must always have something bound to it: without it a race cannot be driven, started or left. */
export const REQUIRED: readonly Act[] = ['gas', 'brake', 'left', 'right', 'enter'];
export const SLOTS = 2;
export type Device = 'keys' | 'pad';
/** each action's codes, at most two: KeyboardEvent.code, or a pad token (see padValue) */
export type Binds = Record<Act, readonly string[]>;
export type Overrides = Partial<Record<Act, readonly string[]>>;

export const DEFAULTS: Readonly<Record<Device, Readonly<Binds>>> = {
  keys: {
    gas: ['KeyW', 'ArrowUp'], brake: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'], handbrake: ['Space'], nos: ['AltLeft', 'AltRight'],
    lookBack: ['KeyB'], lights: ['KeyG'], hydraulics: ['KeyH'], shiftUp: ['ShiftLeft', 'ShiftRight'], shiftDn: ['ControlLeft', 'ControlRight'], enter: ['Enter'], reset: ['KeyR'],
    camera: ['KeyC'], map: ['KeyM'], races: ['KeyT'], pause: ['KeyP'], drift: ['KeyX'], horn: ['KeyN'], hop: ['KeyJ'],
  },
  // A starts and confirms only (it was nitrous too, so holding it over the line pressed Continue); nitrous is B
  pad: {
    gas: ['b7'], brake: ['b6'], left: ['a0-', 'b14'], right: ['a0+', 'b15'], handbrake: ['b2'], nos: ['b1'], lookBack: ['b11'], lights: [], hydraulics: [],
    shiftUp: ['b5'], shiftDn: ['b4'], enter: ['b0'], reset: ['b13'], camera: ['b3'], map: ['b8'], races: ['b12'], pause: ['b9'], drift: [], horn: ['b10'], hop: [],
  },
};

/** Keys that stay the browser's or the menus': Escape always pauses and goes back, Tab always moves through a menu,
 *  Backspace is a menu's back and puts the car back in the town, and E gets out of the car there. */
const FIXED = /^(Escape|Tab|Backspace|KeyE|Meta(Left|Right)|OS(Left|Right)|ContextMenu|PrintScreen|F\d{1,2}|Unidentified|)$/;
const CODE = /^[A-Z][A-Za-z0-9]{0,23}$/, TOKEN = /^(b([0-9]|1[0-6])|[af][0-9][+-])$/;
export const bindable = (dev: Device, code: string): boolean => dev === 'keys' ? CODE.test(code) && !FIXED.test(code) : TOKEN.test(code) && code !== 'b9' && code !== 'b16';

/** Whatever was stored, as overrides that can be used: unknown actions and bad codes go, at most two codes each. */
export function parseOverrides(dev: Device, v: unknown): Overrides {
  const out: Overrides = {}; if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const a of ACTS) {
    const l = (v as Record<string, unknown>)[a]; if (!Array.isArray(l)) continue;
    out[a] = [...new Set(l.filter((c): c is string => typeof c === 'string' && (bindable(dev, c) || DEFAULTS[dev][a].includes(c))))].slice(0, SLOTS);
  }
  return out;
}

/** The defaults with the overrides over them. A code does one thing: an override takes it from any default, and of two
 *  overrides the first action in ACTS keeps it. A required action left with nothing gets the whole device's defaults
 *  back (only damaged storage does that: bind() refuses to make such a map). */
export function resolve(dev: Device, over: Overrides): Binds {
  const used = new Set<string>(), out = {} as Record<Act, string[]>;
  for (const a of ACTS) if (over[a]) { out[a] = over[a]!.filter(c => !used.has(c)); out[a].forEach(c => used.add(c)); }
  for (const a of ACTS) if (!over[a]) out[a] = DEFAULTS[dev][a].filter(c => !used.has(c));
  return REQUIRED.some(a => !out[a].length) ? DEFAULTS[dev] : out;
}

/** Only what differs from the defaults, for storage. */
export function overridesOf(dev: Device, b: Binds): Overrides {
  const out: Overrides = {};
  for (const a of ACTS) if (b[a].join() !== DEFAULTS[dev][a].join()) out[a] = [...b[a]];
  return out;
}

export type BindResult = { binds: Binds; /** the action the code was taken from, and what it has now */ from?: { act: Act; now: readonly string[] }; refused?: 'fixed' | 'last' };
/** Put `code` in an action's slot. A code another action holds is swapped: that action gets the code this slot had (or
 *  one fewer, when the slot was empty). Refused, changing nothing: a fixed key, and a swap that would leave a required
 *  action with nothing. */
export function bind(dev: Device, b: Binds, act: Act, slot: number, code: string): BindResult {
  if (!bindable(dev, code)) return { binds: b, refused: 'fixed' };
  const mine = [...b[act]], old = mine[slot], at = mine.indexOf(code);
  if (at >= 0) { // already this action's: the two slots change places
    if (at !== slot && old !== undefined) { mine[at] = old; mine[slot] = code; }
    return { binds: { ...b, [act]: mine } };
  }
  const from = ACTS.find(a => a !== act && b[a].includes(code)); mine[Math.min(slot, mine.length)] = code;
  const next: Record<Act, readonly string[]> = { ...b, [act]: mine }; if (!from) return { binds: next };
  const theirs = b[from].flatMap(c => c === code ? (old !== undefined ? [old] : []) : [c]);
  if (!theirs.length && REQUIRED.includes(from)) return { binds: b, refused: 'last' };
  next[from] = theirs; return { binds: next, from: { act: from, now: theirs } };
}
/** Empty a slot (refused for the last one of a required action). */
export function unbind(b: Binds, act: Act, slot: number): BindResult {
  const mine = b[act].filter((_c, i) => i !== slot);
  return !mine.length && REQUIRED.includes(act) ? { binds: b, refused: 'last' } : { binds: { ...b, [act]: mine } };
}

/** code -> action, for a key event */
export function byCode(b: Binds): ReadonlyMap<string, Act> { const m = new Map<string, Act>(); for (const a of ACTS) for (const c of b[a]) m.set(c, a); return m; }

export type PadState = { axes: readonly number[]; buttons: readonly { pressed: boolean; value: number }[] };
/** How far one token is pressed, 0 to 1. b7: a button; a0-: an axis pushed that way from its middle; f2-: an axis that
 *  travels all the way from the other end (a wheel's pedal), 0 at its rest. A pedal's axis reads exactly 0 until it is
 *  first touched, which would be half throttle: that counts as released. */
export function padValue(p: PadState, token: string): number {
  const i = Number(token.slice(1).replace(/[+-]$/, '')), up = token.endsWith('+');
  if (token[0] === 'b') { const q = p.buttons[i]; return q ? Math.max(q.pressed ? 1 : 0, q.value || 0) && Math.max(0, Math.min(1, q.value || 1)) : 0; }
  const v = p.axes[i] || 0; if (token[0] === 'a') return Math.max(0, Math.min(1, up ? v : -v));
  return v === 0 ? 0 : Math.max(0, Math.min(1, (1 + (up ? v : -v)) / 2));
}
export const padAct = (p: PadState, l: readonly string[]): number => { let m = 0; for (const c of l) m = Math.max(m, padValue(p, c)); return m; };
/** The token being pressed, for the Options screen's "press a button": `rest` is the pad as it was when it started
 *  listening. An axis that rested at an end is a pedal (f), one that rested in the middle a stick (a). */
export function padPressed(p: PadState, rest: PadState): string | null {
  for (let i = 0; i < p.buttons.length; i++) if (padValue(p, 'b' + i) > .5 && padValue(rest, 'b' + i) <= .5) return 'b' + i;
  for (let i = 0; i < p.axes.length; i++) { const r = rest.axes[i] || 0, d = p.axes[i] - r; if (Math.abs(r) > .9 && Math.abs(d) > 1) return 'f' + i + (d > 0 ? '+' : '-'); if (Math.abs(r) <= .5 && Math.abs(d) > .6) return 'a' + i + (d > 0 ? '+' : '-'); }
  return null;
}

/* ---- what they are called ---- */
export type Lang = 'en' | 'es';
const NAMED: Record<string, [en: string, es: string]> = {
  Space: ['Space', 'Espacio'], Enter: ['Enter', 'Intro'], NumpadEnter: ['Num Enter', 'Intro num.'], Backspace: ['Backspace', 'Retroceso'], Escape: ['Esc', 'Esc'], CapsLock: ['Caps Lock', 'Bloq Mayús'], Delete: ['Delete', 'Supr'], Insert: ['Insert', 'Insert'],
  Home: ['Home', 'Inicio'], End: ['End', 'Fin'], PageUp: ['Page Up', 'Re Pág'], PageDown: ['Page Down', 'Av Pág'], ArrowUp: ['↑', '↑'], ArrowDown: ['↓', '↓'], ArrowLeft: ['←', '←'], ArrowRight: ['→', '→'],
};
const SIDED: Record<string, [en: string, es: string]> = { Shift: ['Shift', 'Mayús'], Control: ['Ctrl', 'Ctrl'], Alt: ['Alt', 'Alt'] };
/** A key's name. `layout`: navigator.keyboard's layout map where the browser has one, so a French keyboard's KeyW reads Z. */
export function keyLabel(code: string, lang: Lang, layout?: { get(code: string): string | undefined }): string {
  const e = lang === 'es' ? 1 : 0, n = NAMED[code]; if (n) return n[e];
  const side = /^(Shift|Control|Alt)(Left|Right)$/.exec(code);
  if (side) return side[2] === 'Left' ? SIDED[side[1]][e] + (e ? ' izq.' : ' left') : SIDED[side[1]][e] + (e ? ' der.' : ' right');
  const own = layout?.get(code); if (own) return own.toUpperCase();
  return code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num ');
}
const PADS: Record<'xbox' | 'ps', readonly string[]> = {
  xbox: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'L3', 'R3', '✚↑', '✚↓', '✚←', '✚→', 'Home'],
  ps: ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3', '✚↑', '✚↓', '✚←', '✚→', 'PS'],
};
export const padKind = (id: string): 'xbox' | 'ps' => /054c|playstation|dualshock|dualsense|wireless controller/i.test(id) && !/xbox/i.test(id) ? 'ps' : 'xbox';
export function padLabel(token: string, kind: 'xbox' | 'ps', lang: Lang): string {
  const i = Number(token.slice(1).replace(/[+-]$/, '')); if (token[0] === 'b') return PADS[kind][i] ?? '#' + i;
  if (token[0] === 'a' && i < 4) return (i < 2 ? 'L' : 'R') + (i % 2 ? (token.endsWith('+') ? '↓' : '↑') : token.endsWith('+') ? '→' : '←');
  return (lang === 'es' ? 'Eje ' : 'Axis ') + i + token.slice(-1);
}
/** An action's keys in a line of text: "W/↑", "Shift" for both of them, '' when nothing is bound. */
export function actLabel(b: Binds, act: Act, name: (code: string) => string, lang: Lang): string {
  const l = b[act], pair = l.length === 2 && /^(Shift|Control|Alt)Left$/.exec(l[0]); if (pair && l[1] === pair[1] + 'Right') return SIDED[pair[1]][lang === 'es' ? 1 : 0];
  return l.map(name).join('/');
}
