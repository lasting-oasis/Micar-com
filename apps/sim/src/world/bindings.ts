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
 *  Backspace is a menu's back and puts the car back in the town. E, R and M are the town's too, whatever is bound (townKey): E
 *  gets out of the car, R parks it, opens a bay and pays for a full tank, M opens the big map. */
const FIXED = /^(Escape|Tab|Backspace|Key[ERM]|Meta(Left|Right)|OS(Left|Right)|ContextMenu|PrintScreen|F\d{1,2})$/;
/** What says which key or button it is: a key may report no code. A wheel has 25 buttons and a box of switches more, so any number will do. */
const CODE = /^(?!Unidentified$)[A-Z][A-Za-z0-9]{0,23}$/, TOKEN = /^(b(\d|[1-9]\d{1,2})|[af](\d|[1-9]\d)[+-])$/;
const known = (dev: Device, code: string): boolean => (dev === 'keys' ? CODE : TOKEN).test(code);
export const bindable = (dev: Device, code: string): boolean => known(dev, code) && (dev === 'keys' ? !FIXED.test(code) : code !== 'b9' && code !== 'b16');
/** Whether an action may have a code: any that is not fixed, and the ones it comes with (R, M and the pad's Menu are kept for theirs). */
const mayHave = (dev: Device, act: Act, code: string): boolean => bindable(dev, code) || DEFAULTS[dev][act].includes(code);

/** Whatever was stored, as overrides that can be used: unknown actions and bad codes go, at most two codes each. */
export function parseOverrides(dev: Device, v: unknown): Overrides {
  const out: Overrides = {}; if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const a of ACTS) {
    const l = (v as Record<string, unknown>)[a]; if (!Array.isArray(l)) continue;
    out[a] = [...new Set(l.filter((c): c is string => typeof c === 'string' && mayHave(dev, a, c)))].slice(0, SLOTS);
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

export type BindResult = { binds: Binds; /** the action the code was taken from, and what it has now */ from?: { act: Act; now: readonly string[] }; refused?: 'fixed' | 'last' | 'unknown' };
/** Put `code` in an action's slot. A code another action holds is swapped: that action gets the code this slot had (or
 *  one fewer, when the slot was empty or that code is kept for this action). Refused, changing nothing: a fixed key, one that
 *  does not say which it is, and a swap that would leave a required action with nothing. */
export function bind(dev: Device, b: Binds, act: Act, slot: number, code: string): BindResult {
  if (!mayHave(dev, act, code)) return { binds: b, refused: known(dev, code) ? 'fixed' : 'unknown' };
  const mine = [...b[act]], old = mine[slot], at = mine.indexOf(code);
  if (at >= 0) { // already this action's: the two slots change places
    if (at !== slot && old !== undefined) { mine[at] = old; mine[slot] = code; }
    return { binds: { ...b, [act]: mine } };
  }
  const from = ACTS.find(a => a !== act && b[a].includes(code)); mine[Math.min(slot, mine.length)] = code;
  const next: Record<Act, readonly string[]> = { ...b, [act]: mine }; if (!from) return { binds: next };
  const theirs = b[from].flatMap(c => c === code ? (old !== undefined && mayHave(dev, from, old) ? [old] : []) : [c]);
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

/** The town's own three keys. In the car (`b`: what is bound there) they go by their place, as the driving keys do, so the keys
 *  that cannot be bound are the ones with a use there; on foot by their letter, as walking does. A key with nothing else to do
 *  counts the other way too: a browser may not say what the keyboard prints, and a Russian one has no E. */
export function townKey(e: { code: string; key: string }, b?: Binds): 'e' | 'r' | 'm' | null {
  const at = /^Key([ERM])$/.exec(e.code)?.[1].toLowerCase(), says = /^[ermwasd]$/i.test(e.key) ? e.key.toLowerCase() : undefined;
  const k = b ? at ?? (ACTS.some(a => b[a].includes(e.code)) ? undefined : says) : says ?? at;
  return k === 'e' || k === 'r' || k === 'm' ? k : null;
}

export type PadState = { axes: readonly number[]; buttons: readonly { pressed: boolean; value: number }[]; /** the browser knows this pad: its axes are its sticks, no pedal among them */ std?: boolean };
/** The pad in the driver's hands, as the browser has it now: none until a button of it was pressed on this page. */
export const readPad = (): PadState | null => { try { for (const p of navigator.getGamepads()) if (p?.connected) return { axes: [...p.axes], buttons: p.buttons.map(b => ({ pressed: b.pressed, value: b.value })), std: p.mapping === 'standard' }; } catch { /* none */ } return null; };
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
  for (let i = 0; i < p.axes.length; i++) { const r = rest.axes[i] || 0, d = p.axes[i] - r; if (!p.std && Math.abs(r) > .9 && Math.abs(d) > 1) return 'f' + i + (d > 0 ? '+' : '-'); if (Math.abs(r) <= .5 && Math.abs(d) > .6) return 'a' + i + (d > 0 ? '+' : '-'); }
  return null;
}

/** What the Options card hears in a key press while it waits: the code to bind ('Unidentified' for a key that reports none), 'cancel' or nothing. The keyboard's card also gives
 *  up on the Escape that a pad's B and Menu send (InputMap.pollMenu; not `isTrusted`): with only a pad there is no other way out.
 *  On the pad's card that one says nothing, as B can be bound there: PadEar hears the pad itself. */
export const keyHeard = (dev: Device, e: { code: string; isTrusted: boolean; repeat: boolean }): string | null =>
  e.code === 'Escape' && (e.isTrusted || dev === 'keys') ? 'cancel' : dev === 'keys' && e.isTrusted && !e.repeat ? e.code || 'Unidentified' : null;
/** Whether Menu ends the waiting on the pad's card: it can go on no action but pause, which comes with it and can have it back. */
export const menuCancels = (act: Act): boolean => !mayHave('pad', act, 'b9');
/** The pad's side of it, fed a look a frame from the state the waiting began in. What was down then (A, which opened the slot; a
 *  stick) counts once it was let go, and a press is heard once. Menu gives up, unless `act` can have it (menuCancels). */
export class PadEar {
  constructor(private readonly act: Act, private rest: PadState | null) {}
  hear(p: PadState): string | null {
    const r = this.rest ?? { axes: p.axes, buttons: [] }, up = { pressed: false, value: 0 }; // a pad that shows up only now: the press that woke it counts, where its pedals rest does not
    const rest = { axes: p.axes.map((v, i) => { const a = r.axes[i] ?? v; return p.std && Math.abs(v) <= .5 && Math.abs(a) > .5 ? 0 : a; }), buttons: p.buttons.map((b, i) => padValue(p, 'b' + i) > .5 ? r.buttons[i] ?? up : b) };
    const c = padPressed(p, rest); this.rest = c ? p : rest; return c === 'b9' && menuCancels(this.act) ? 'cancel' : c;
  }
}

/* ---- what they are called ---- */
export type Lang = 'en' | 'es';
const NAMED: Record<string, [en: string, es: string]> = {
  Space: ['Space', 'Espacio'], Enter: ['Enter', 'Intro'], NumpadEnter: ['Num Enter', 'Intro num.'], Backspace: ['Backspace', 'Retroceso'], Escape: ['Esc', 'Esc'], CapsLock: ['Caps Lock', 'Bloq Mayús'], Delete: ['Delete', 'Supr'], Insert: ['Insert', 'Insert'],
  Home: ['Home', 'Inicio'], End: ['End', 'Fin'], PageUp: ['Page Up', 'Re Pág'], PageDown: ['Page Down', 'Av Pág'], ArrowUp: ['↑', '↑'], ArrowDown: ['↓', '↓'], ArrowLeft: ['←', '←'], ArrowRight: ['→', '→'],
  NumLock: ['Num Lock', 'Bloq Num'], ScrollLock: ['Scroll Lock', 'Bloq Despl'], Pause: ['Pause', 'Pausa'], ContextMenu: ['Menu key', 'Tecla Menú'], PrintScreen: ['Print Screen', 'Impr Pant'],
};
/** what an American keyboard prints on the keys that are no letter or digit (a Mac has ⌘ for Windows: input.ts askLayout), and what the number pad does on its own */
const SIGNS: Record<string, string> = { Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', IntlBackslash: '<', Semicolon: ';', Quote: "'", Backquote: '`', Comma: ',', Period: '.', Slash: '/', MetaLeft: 'Windows', MetaRight: 'Windows', OSLeft: 'Windows', OSRight: 'Windows' };
const NUM_SIGNS: Record<string, string> = { Add: '+', Subtract: '-', Multiply: '*', Divide: '/', Decimal: '.', Comma: ',', Equal: '=' };
const SIDED: Record<string, [en: string, es: string]> = { Shift: ['Shift', 'Mayús'], Control: ['Ctrl', 'Ctrl'], Alt: ['Alt', 'Alt'] };
/** What the driver's own keyboard prints on its keys (code -> letter or sign), so a French keyboard's KeyW reads Z: the browser's
 *  list where it has one (input.ts askLayout), else each key as it is pressed. A key not in it has its American name. */
export const printed = new Map<string, string>();
/** A key was pressed: what it prints, when it says so plainly (nothing held with it). The browser's own word stands. */
export function seeKey(e: { code: string; key: string; shiftKey?: boolean; altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; getModifierState?(k: string): boolean }): void {
  if (e.key?.length === 1 && e.key !== ' ' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && !e.getModifierState?.('AltGraph') && !printed.has(e.code)) printed.set(e.code, e.key);
}
/** A key's name, on the driver's own keyboard as far as that is known. */
export function keyLabel(code: string, lang: Lang, layout: { get(code: string): string | undefined } = printed): string {
  const e = lang === 'es' ? 1 : 0, n = NAMED[code]; if (n) return n[e];
  const side = /^(Shift|Control|Alt)(Left|Right)$/.exec(code);
  if (side) return side[2] === 'Left' ? SIDED[side[1]][e] + (e ? ' izq.' : ' left') : SIDED[side[1]][e] + (e ? ' der.' : ' right');
  if (code.startsWith('Numpad')) return 'Num ' + (NUM_SIGNS[code.slice(6)] ?? code.slice(6));
  if (code.startsWith('Digit')) return code.slice(5); // every keyboard has the digit on it, a French one over the sign it types
  const own = layout.get(code), big = own?.toUpperCase(); if (own) return big!.length === own.length ? big! : own; // (ß has no capital of its own)
  return SIGNS[code] ?? code.replace(/^Key/, '').replace(/([a-z])([A-Z])/g, '$1 $2'); // (a key of its own kind: Media Play Pause)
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
/** A menu's two keys, to choose and to go back, on what the driver last used: always Enter and Esc, or a pad's A and B. */
export const menuNames = (dev: Device | 'touch', pad: 'xbox' | 'ps', lang: Lang): { ok: string; back: string } =>
  dev === 'pad' ? { ok: padLabel('b0', pad, lang), back: padLabel('b1', pad, lang) } : { ok: keyLabel('Enter', lang), back: keyLabel('Escape', lang) };
/** An action's keys in a line of text: "W/↑", "Shift" for both of them, '' when nothing is bound. */
export function actLabel(b: Binds, act: Act, name: (code: string) => string, lang: Lang): string {
  const l = b[act], pair = l.length === 2 && /^(Shift|Control|Alt)Left$/.exec(l[0]); if (pair && l[1] === pair[1] + 'Right') return SIDED[pair[1]][lang === 'es' ? 1 : 0];
  return l.map(name).join('/');
}
