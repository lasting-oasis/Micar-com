import { afterEach, describe, expect, it } from 'vitest';
import { ACTS, DEFAULTS, PadEar, REQUIRED, actLabel, bind, bindable, byCode, keyHeard, keyLabel, menuNames, overridesOf, padKind, padLabel, padPressed, padValue, parseOverrides, printed, resolve, seeKey, townKey, unbind, type Act, type Binds, type Device } from './bindings';

/** the game's keys before they could be changed (input.ts KM, 6e09395) */
const KM: Record<string, string> = {
  ArrowUp: 'fwd', KeyW: 'fwd', ArrowDown: 'back', KeyS: 'back', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  AltLeft: 'nos', AltRight: 'nos', Space: 'hb', KeyH: 'hyd', KeyB: 'look', ShiftLeft: 'shiftK', ShiftRight: 'shiftK', ControlLeft: 'ctrlK', ControlRight: 'ctrlK', KeyG: 'lights',
};

const DEV: Device[] = ['keys', 'pad'];
const codes = (b: Binds) => ACTS.flatMap(a => b[a]);
const once = (b: Binds) => { const c = codes(b); return new Set(c).size === c.length; };
/** numbers under n, by mulberry32, which stays in 32 bits: every action, slot and key turns up (the one here before lost its low bits, and 3,985 of its 4,000 changes emptied a slot) */
const random = (seed: number) => (n: number): number => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n; };
/** the keys of a keyboard with a number pad (those no action can have too), and what a pad or a wheel has */
const BOARD = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(c => 'Key' + c).concat([...'0123456789'].flatMap(c => ['Digit' + c, 'Numpad' + c]), ['Escape', 'Tab', 'CapsLock', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight', 'OSLeft', 'OSRight', 'ContextMenu', 'PrintScreen', 'Space', 'Enter', 'Backspace', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Insert', 'Delete', 'Home', 'End', 'PageUp', 'PageDown', 'NumLock', 'ScrollLock', 'Pause', 'F5', 'F12', 'IntlRo', 'MediaPlayPause', 'AudioVolumeUp', 'BrowserBack', 'NumpadAdd', 'NumpadSubtract', 'NumpadMultiply', 'NumpadDivide', 'NumpadDecimal', 'NumpadEnter',
  'Minus', 'Equal', 'BracketLeft', 'BracketRight', 'Backslash', 'IntlBackslash', 'Semicolon', 'Quote', 'Backquote', 'Comma', 'Period', 'Slash']);
const BUTTONS = [...Array.from({ length: 25 }, (_, i) => 'b' + i), 'a0-', 'a0+', 'a1-', 'a1+', 'a2-', 'a2+', 'a3-', 'a3+', 'f2-', 'f5+', 'f10-'];
const P = (b: Record<number, number> = {}, a: number[] = [0, 0, 0, 0]) => ({ axes: a, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: (b[i] ?? 0) > .5, value: b[i] ?? 0 })) });

describe('the default bindings', () => {
  it('every code does one thing, and every required action has one', () => { for (const d of DEV) { expect(once(DEFAULTS[d])).toBe(true); for (const a of REQUIRED) expect(DEFAULTS[d][a].length).toBeGreaterThan(0); } });
  it('hold every key the game had, on the action it had', () => {
    const was: Record<string, Act> = { fwd: 'gas', back: 'brake', left: 'left', right: 'right', nos: 'nos', hb: 'handbrake', hyd: 'hydraulics', look: 'lookBack', shiftK: 'shiftUp', ctrlK: 'shiftDn', lights: 'lights' }, m = byCode(DEFAULTS.keys);
    for (const [code, k] of Object.entries(KM)) expect(m.get(code), code).toBe(was[k]);
    for (const [code, a] of Object.entries({ KeyC: 'camera', KeyR: 'reset', KeyJ: 'hop', KeyN: 'horn', KeyX: 'drift', Enter: 'enter', KeyM: 'map', KeyP: 'pause', KeyT: 'races' })) expect(m.get(code), code).toBe(a);
  });
  it('on a pad, starting and confirming is never also nitrous', () => { expect(DEFAULTS.pad.enter.some(c => DEFAULTS.pad.nos.includes(c))).toBe(false); });
});

describe('binding', () => {
  it('a free key goes in the slot, the other slot stays', () => { const r = bind('keys', DEFAULTS.keys, 'gas', 0, 'KeyQ'); expect(r.binds.gas).toEqual(['KeyQ', 'ArrowUp']); expect(r.from).toBeUndefined(); expect(r.refused).toBeUndefined(); });
  it('a taken key is swapped: the other action gets this slot\'s old key', () => { const r = bind('keys', DEFAULTS.keys, 'horn', 0, 'KeyW'); expect(r.binds.horn).toEqual(['KeyW']); expect(r.binds.gas).toEqual(['KeyN', 'ArrowUp']); expect(r.from).toEqual({ act: 'gas', now: ['KeyN', 'ArrowUp'] }); });
  it('into an empty slot a taken key moves, unless a required action would be left with nothing', () => {
    const r = bind('keys', DEFAULTS.keys, 'horn', 1, 'KeyC'); expect(r.binds.horn).toEqual(['KeyN', 'KeyC']); expect(r.binds.camera).toEqual([]);
    const last = bind('keys', DEFAULTS.keys, 'horn', 1, 'Enter'); expect(last.refused).toBe('last'); expect(last.binds).toBe(DEFAULTS.keys);
  });
  it('the same action\'s other key changes places', () => { expect(bind('keys', DEFAULTS.keys, 'gas', 0, 'ArrowUp').binds.gas).toEqual(['ArrowUp', 'KeyW']); });
  it('Escape, Tab, E (it gets out of the car in the town), the F keys and the pad\'s Menu button cannot be bound', () => { for (const c of ['Escape', 'Tab', 'KeyE', 'F5', 'MetaLeft']) expect(bind('keys', DEFAULTS.keys, 'horn', 0, c).refused).toBe('fixed'); for (const c of ['b9', 'b16', 'a0', 'b', 'b07', 'x']) expect(bindable('pad', c), c).toBe(false); });
  it('a key that does not say which it is has no use of its own: it is refused for what it is', () => { for (const c of ['', 'Unidentified']) expect(bind('keys', DEFAULTS.keys, 'horn', 0, c)).toEqual({ binds: DEFAULTS.keys, refused: 'unknown' }); });
  it('every other button and pedal of a wheel or a box of switches can be bound, however many it has', () => {
    const ones = Array.from({ length: 128 }, (_, i) => 'b' + i).concat(Array.from({ length: 16 }, (_, i) => ['a' + i + '+', 'f' + i + '-']).flat()); expect(ones.filter(c => !bindable('pad', c))).toEqual(['b9', 'b16']);
    expect(resolve('pad', parseOverrides('pad', { shiftUp: ['b17'], shiftDn: ['b18'], gas: ['f10-'] }))).toMatchObject({ shiftUp: ['b17'], shiftDn: ['b18'], gas: ['f10-'] });
  });
  it('what the card says of a change is what the storage keeps: every action, slot and key', () => {
    const lost: string[] = [];
    for (const d of DEV) for (const a of ACTS) for (const slot of [0, 1]) for (const c of d === 'keys' ? BOARD : BUTTONS) {
      const r = bind(d, DEFAULTS[d], a, slot, c), over = overridesOf(d, r.binds), kept = parseOverrides(d, JSON.parse(JSON.stringify(over))), back = resolve(d, kept);
      if (JSON.stringify(kept) !== JSON.stringify(over) || ACTS.some(x => back[x].join() !== r.binds[x].join())) lost.push(`${a}[${slot}] <- ${c}`);
    }
    expect(lost).toEqual([]);
  });
  it('the pad\'s Menu button goes to no other action: pause moves to a button that was taken, and what that one did goes without', () => {
    const r = bind('pad', DEFAULTS.pad, 'pause', 0, 'b10'); expect(r.binds.pause).toEqual(['b10']); expect(r.binds.horn).toEqual([]); expect(r.from).toEqual({ act: 'horn', now: [] });
    expect(bind('pad', r.binds, 'pause', 0, 'b9').binds.pause).toEqual(['b9']); // it can have its own back
    expect(bind('pad', DEFAULTS.pad, 'pause', 0, 'b0').refused).toBe('last'); // starting would be left with nothing
  });
  it('R and M are the town\'s too (they park the car or fill it up, and open its map): only the action they come with can have them', () => {
    for (const [own, c] of [['reset', 'KeyR'], ['map', 'KeyM']] as const) {
      for (const a of ACTS) if (a !== own) for (const slot of [0, 1]) expect(bind('keys', DEFAULTS.keys, a, slot, c), a).toEqual({ binds: DEFAULTS.keys, refused: 'fixed' });
      const away = bind('keys', DEFAULTS.keys, own, 0, 'KeyQ').binds; expect(away[own]).toEqual(['KeyQ']); expect(bind('keys', away, own, 0, c).binds[own]).toEqual([c]);
      expect(bind('keys', DEFAULTS.keys, own, 0, 'KeyN')).toMatchObject({ binds: { [own]: ['KeyN'], horn: [] }, from: { act: 'horn', now: [] } }); // the horn does not get it in return
    }
    expect(resolve('keys', parseOverrides('keys', { gas: ['KeyW', 'KeyR'], reset: ['ArrowUp'] })).gas).toEqual(['KeyW']); // nor from storage
  });
  it('never two actions on one code nor a required one without any, nothing lost in storage and no fixed key anywhere but where it came from, over 4,000 random changes on each, 40 at a time', () => {
    const rnd = random(7), seen = new Set<string>(); let binds = 0;
    for (const d of DEV) { const all = d === 'keys' ? BOARD : BUTTONS;
      for (let walk = 0; walk < 100; walk++) { let b: Binds = DEFAULTS[d];
        for (let i = 0; i < 40; i++) {
          const a = ACTS[rnd(ACTS.length)], slot = rnd(2), c = rnd(3) ? all[rnd(all.length)] : codes(b)[rnd(codes(b).length)], at = () => `${d} walk ${walk} step ${i}: ${a}[${slot}] <- ${c}, ${JSON.stringify(b)}`; // a third of them take a key that another action has
          if (rnd(4)) { const r = bind(d, b, a, slot, c); if (!r.refused) { binds++; seen.add(d + a + slot + c); } b = r.binds; } else b = unbind(b, a, slot).binds;
          if (!once(b) || REQUIRED.some(x => !b[x].length) || ACTS.some(x => b[x].length > 2)) throw new Error(at());
          if (ACTS.some(x => b[x].some(k => !bindable(d, k) && !DEFAULTS[d][x].includes(k)))) throw new Error('a fixed key on another action, ' + at());
          const back = resolve(d, parseOverrides(d, JSON.parse(JSON.stringify(overridesOf(d, b))))); if (ACTS.some(x => back[x].join() !== b[x].join())) throw new Error('lost in storage, ' + at());
        } } }
    expect(binds).toBeGreaterThan(4000); expect(seen.size).toBeGreaterThan(2000); // it does change keys, and many different ones
  });
});

describe('stored bindings', () => {
  it('nothing stored, or nonsense, is the defaults', () => { for (const v of [undefined, null, 3, 'x', [], {}, { gas: 'KeyW' }, { nope: ['KeyW'] }]) expect(resolve('keys', parseOverrides('keys', v))).toEqual(DEFAULTS.keys); });
  it('only what differs is stored', () => { expect(overridesOf('keys', DEFAULTS.keys)).toEqual({}); expect(overridesOf('keys', bind('keys', DEFAULTS.keys, 'nos', 0, 'KeyQ').binds)).toEqual({ nos: ['KeyQ', 'AltRight'] }); });
  it('an override takes its key from a default added later', () => { const b = resolve('keys', parseOverrides('keys', { horn: ['KeyT'] })); expect(b.horn).toEqual(['KeyT']); expect(b.races).toEqual([]); expect(once(b)).toBe(true); });
  it('storage that leaves a required action with nothing gives the defaults', () => { expect(resolve('keys', { gas: [], brake: [] })).toEqual(DEFAULTS.keys); expect(resolve('keys', { horn: ['Enter'] })).toEqual(DEFAULTS.keys); });
});

describe('a gamepad', () => {
  it('reads buttons, sticks and pedals 0 to 1', () => {
    expect(padValue(P({ 7: .4 }), 'b7')).toBeCloseTo(.4); expect(padValue(P({ 0: 1 }), 'b0')).toBe(1); expect(padValue(P({}, [-.5]), 'a0-')).toBeCloseTo(.5); expect(padValue(P({}, [-.5]), 'a0+')).toBe(0);
    expect(padValue(P({}, [0, 0, 1]), 'f2-')).toBe(0); expect(padValue(P({}, [0, 0, -1]), 'f2-')).toBe(1); expect(padValue(P({}, [0, 0, .2]), 'f2-')).toBeCloseTo(.4); expect(padValue(P({}, [0, 0, 0]), 'f2-')).toBe(0); // not touched yet
    expect(padValue(P(), 'b99')).toBe(0); expect(padValue(P(), 'a9+')).toBe(0);
  });
  it('listens for a button, a stick or a pedal', () => { expect(padPressed(P({ 1: 1 }), P())).toBe('b1'); expect(padPressed(P({}, [0, -.9]), P())).toBe('a1-'); expect(padPressed(P({}, [0, 0, -.6]), P({}, [0, 0, 1]))).toBe('f2-'); expect(padPressed(P({}, [.1]), P())).toBeNull(); expect(padPressed(P({ 7: 1 }), P({ 7: 1 }))).toBeNull(); });
});

describe('the Options card waits for a key or a button', () => {
  const key = (code: string, isTrusted = true, repeat = false) => ({ code, isTrusted, repeat }), hears = (ear: PadEar, ...l: ReturnType<typeof P>[]) => l.map(p => ear.hear(p));
  it('on the keyboard\'s card the next key pressed is the one, and an Escape gives up, also the one a pad\'s B sends: with only a pad there is no other way out', () => {
    expect(keyHeard('keys', key('KeyO'))).toBe('KeyO'); expect(keyHeard('keys', key('KeyO', true, true))).toBeNull(); expect(keyHeard('keys', key('Enter', false))).toBeNull(); // the pad's A is no key of the keyboard's
    expect(keyHeard('keys', key('Escape'))).toBe('cancel'); expect(keyHeard('keys', key('Escape', false))).toBe('cancel');
    expect(bind('keys', DEFAULTS.keys, 'horn', 0, keyHeard('keys', key(''))!).refused).toBe('unknown'); // one that names no code is answered too: the card would wait on as if nothing had been pressed
  });
  it('on the pad\'s card a keyboard\'s Escape gives up, and the one a pad\'s B sends does not: B can be put on something there', () => { expect(keyHeard('pad', key('Escape'))).toBe('cancel'); expect(keyHeard('pad', key('Escape', false))).toBeNull(); expect(keyHeard('pad', key('KeyO'))).toBeNull(); });
  it('A, which opened the slot, counts once it was let go and pressed again; a press is heard once', () => {
    const ear = new PadEar('horn', P({ 0: 1 })); expect(hears(ear, P({ 0: 1 }), P(), P(), P({ 0: 1 }), P({ 0: 1 }))).toEqual([null, null, null, 'b0', null]);
    expect(hears(new PadEar('horn', P({ 0: 1 })), P({ 0: 1, 3: 1 }))).toEqual(['b3']); // another button need not wait for it
  });
  it('Menu gives up wherever it cannot be put, which is everywhere but on pause: a pad always has a way out', () => {
    for (const a of ACTS) expect(hears(new PadEar(a, P({ 0: 1 })), P({ 0: 1 }), P(), P({ 9: 1 })), a).toEqual([null, null, a === 'pause' ? 'b9' : 'cancel']);
  });
  it('pause gets Menu back by hand, as the card works it: the press that is heard is the one that is bound', () => {
    let b: Binds = DEFAULTS.pad; const press = (a: Act, slot: number, i: number) => { const c = new PadEar(a, P()).hear(P({ [i]: 1 })); if (c && c !== 'cancel') b = bind('pad', b, a, slot, c).binds; return [b.pause, b.camera]; };
    expect(press('pause', 0, 3)).toEqual([['b3'], []]); expect(press('pause', 0, 9)).toEqual([['b9'], []]); expect(press('camera', 0, 3)).toEqual([['b9'], ['b3']]); expect(b).toEqual(DEFAULTS.pad);
    expect(press('pause', 0, 9)).toEqual([['b9'], ['b3']]); expect(press('camera', 0, 9)).toEqual([['b9'], ['b3']]); // pressed where it already is, or on another action, it changes nothing
    press('pause', 0, 3); expect(press('pause', 1, 9)).toEqual([['b3', 'b9'], []]); press('camera', 0, 3); expect([b.pause, b.camera]).toEqual([['b9'], ['b3']]); // the button that pause gives up leaves it Menu
  });
  it('a stick still pushed as the slot was opened is no pedal when it comes back, and counts from there on', () => {
    const std = (y: number) => ({ ...P({}, [0, y]), std: true }), ear = new PadEar('gas', std(1)); expect(hears(ear, std(1), std(.4), std(-.03), std(.9))).toEqual([null, null, null, 'a1+']);
  });
  it('a wheel\'s pedal is heard from its rest, also when the wheel shows up only now', () => {
    const w = (y: number, b: Record<number, number> = {}) => P(b, [0, 0, y]); expect(hears(new PadEar('gas', w(1)), w(1), w(.2), w(-.6))).toEqual([null, null, 'f2-']);
    expect(hears(new PadEar('gas', null), w(1), w(1), w(-.6))).toEqual([null, null, 'f2-']); expect(hears(new PadEar('gas', null), w(1, { 4: 1 }))).toEqual(['b4']); // the press that woke it up
  });
});

describe('what a key is called', () => {
  afterEach(() => { printed.clear(); });
  it('in English and Spanish', () => { expect(['Space', 'Enter', 'ShiftLeft', 'ArrowUp', 'KeyQ', 'Digit4', 'Numpad8'].map(c => keyLabel(c, 'en'))).toEqual(['Space', 'Enter', 'Shift left', '↑', 'Q', '4', 'Num 8']); expect(['Space', 'Enter', 'ShiftRight', 'Backspace'].map(c => keyLabel(c, 'es'))).toEqual(['Espacio', 'Intro', 'Mayús der.', 'Retroceso']); });
  it('by the keyboard\'s own layout where the browser knows it', () => { expect(keyLabel('KeyW', 'en', new Map([['KeyW', 'z']]))).toBe('Z'); expect(keyLabel('KeyW', 'en', new Map())).toBe('W'); });
  it('and once that is known, everywhere: from the browser\'s list, or from the key as it is pressed; a digit stays a digit and the number pad says so', () => {
    for (const [c, k] of [['KeyW', 'z'], ['Semicolon', 'm'], ['Digit1', '&'], ['Minus', 'ß']]) printed.set(c, k);
    expect(['KeyW', 'Semicolon', 'Digit1', 'Numpad1', 'Minus'].map(c => keyLabel(c, 'en'))).toEqual(['Z', 'M', '1', 'Num 1', 'ß']); expect(actLabel(DEFAULTS.keys, 'gas', c => keyLabel(c, 'en'), 'en')).toBe('Z/↑');
    seeKey({ code: 'Quote', key: 'ñ' }); expect(keyLabel('Quote', 'es')).toBe('Ñ'); seeKey({ code: 'KeyW', key: 'ц' }); expect(keyLabel('KeyW', 'en')).toBe('Z'); // the browser's own word stands
    seeKey({ code: 'Comma', key: ';', shiftKey: true }); seeKey({ code: 'Comma', key: '@', getModifierState: k => k === 'AltGraph' }); seeKey({ code: 'BracketLeft', key: 'Dead' }); seeKey({ code: 'Numpad7', key: '7' }); // not what is printed on it
    expect(['Comma', 'BracketLeft', 'Numpad7'].map(c => keyLabel(c, 'en'))).toEqual([',', '[', 'Num 7']);
  });
  it('signs and the number pad by their signs, never by the name of their code', () => {
    expect(['Semicolon', 'Comma', 'Period', 'Slash', 'Backslash', 'IntlBackslash', 'Quote', 'Backquote', 'Minus', 'Equal', 'BracketLeft', 'BracketRight'].map(c => keyLabel(c, 'es'))).toEqual([';', ',', '.', '/', '\\', '<', '\'', '`', '-', '=', '[', ']']);
    expect(['NumpadAdd', 'NumpadSubtract', 'NumpadMultiply', 'NumpadDivide', 'NumpadDecimal', 'Numpad8'].map(c => keyLabel(c, 'en'))).toEqual(['Num +', 'Num -', 'Num *', 'Num /', 'Num .', 'Num 8']);
    for (const l of ['en', 'es'] as const) for (const c of BOARD) expect(keyLabel(c, l), c).not.toMatch(/[a-z][A-Z]|Key|Digit|Numpad|Left|Right|Context/); // the refused ones too: the card names them as it refuses them
  });
  it('the keys that stay the browser\'s or the system\'s by what is printed on them: the card names them as it refuses them', () => {
    expect(['MetaLeft', 'MetaRight', 'OSLeft', 'ContextMenu', 'PrintScreen'].map(c => keyLabel(c, 'en'))).toEqual(['Windows', 'Windows', 'Windows', 'Menu key', 'Print Screen']);
    expect(['MetaLeft', 'ContextMenu', 'PrintScreen'].map(c => keyLabel(c, 'es'))).toEqual(['Windows', 'Tecla Menú', 'Impr Pant']); expect(keyLabel('MetaLeft', 'es', new Map([['MetaLeft', '⌘']]))).toBe('⌘');
  });
  it('a menu\'s two keys, by what the driver last used', () => {
    expect(menuNames('keys', 'xbox', 'en')).toEqual({ ok: 'Enter', back: 'Esc' }); expect(menuNames('touch', 'xbox', 'es')).toEqual({ ok: 'Intro', back: 'Esc' });
    expect(menuNames('pad', 'xbox', 'es')).toEqual({ ok: 'A', back: 'B' }); expect(menuNames('pad', 'ps', 'en')).toEqual({ ok: '✕', back: '○' });
  });
  it('both of a pair is one name', () => { const n = (c: string) => keyLabel(c, 'en'); expect(actLabel(DEFAULTS.keys, 'shiftUp', n, 'en')).toBe('Shift'); expect(actLabel(DEFAULTS.keys, 'shiftUp', n, 'es')).toBe('Mayús'); expect(actLabel(DEFAULTS.keys, 'gas', n, 'en')).toBe('W/↑'); expect(actLabel({ ...DEFAULTS.keys, horn: [] }, 'horn', n, 'en')).toBe(''); });
  it('pads by their maker', () => { expect(padKind('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e)')).toBe('xbox'); expect(padKind('Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)')).toBe('ps'); expect(padLabel('b0', 'ps', 'en')).toBe('✕'); expect(padLabel('a0-', 'xbox', 'es')).toBe('L←'); expect(padLabel('f5+', 'xbox', 'es')).toBe('Eje 5+'); });
  it('every default has a name in both languages', () => { for (const l of ['en', 'es'] as const) { for (const c of codes(DEFAULTS.keys)) expect(keyLabel(c, l)).toMatch(/\S/); for (const k of ['xbox', 'ps'] as const) for (const c of codes(DEFAULTS.pad)) expect(padLabel(c, k, l)).not.toMatch(/undefined|#/); } });
});

describe('the town\'s own three keys', () => {
  const PLACES = [...'QWERTYUIOPASDFGHJKL'].map(c => 'Key' + c).concat('Semicolon', [...'ZXCVBNM'].map(c => 'Key' + c), 'Comma');
  /** what the letter keys print, in the order of PLACES */
  const PRINTS = { american: 'qwertyuiopasdfghjkl;zxcvbnm,', german: 'qwertzuiopasdfghjklöyxcvbnm,', french: 'azertyuiopqsdfghjklmwxcvbn,;', bepo: "bépoè^vdljauie,ctsrnàyx.k'qg", dvorak: "',.pyfgcrlaoeuidhtns;qjkxbmw", colemak: 'qwfpgjluy;arstdhneiozxcvbkm,',
    workman: 'qdrwbjfup;ashtgyneoizxmcvkl,', norman: 'qwdfkjurl;asetgyniohzxcvbpm,', turkishF: 'fgğıodrnhpuieaütkmlyjövcçzsb', russian: 'йцукенгшщзфывапролджячсмитьб' };
  const boards = Object.entries(PRINTS).map(([name, l]) => ({ name, keys: PLACES.map((code, i) => ({ code, key: l[i] })) })), put = (a: Act, code: string) => bind('keys', DEFAULTS.keys, a, 0, code).binds;
  const does = (b: Binds) => { const m = byCode(b); return (e: { code: string; key: string }) => [m.get(e.code), townKey(e, b)].filter(Boolean).join(); };
  it('in the car go by their place, like the driving keys: every key of every keyboard does one thing there, whatever is put on it, and the keys that cannot be bound are the three', () => {
    for (const { name, keys } of boards) for (const c of ['KeyN', ...PLACES]) if (bindable('keys', c)) for (const a of ['horn', 'gas', 'right'] as const) {
      const b = put(a, c), what = does(b), at = `${name}: ${a} on ${c}`;
      for (const e of keys) expect(what(e), `${at}, ${e.code}`).toMatch(/^(\w*|reset,r|map,m)$/); // R and M do on the Strip what they do in the town
      expect(keys.filter(e => /^Key[ERM]$/.test(e.code)).map(e => townKey(e, b)), at).toEqual(['e', 'r', 'm']);
    }
    for (const c of PLACES) expect(bindable('keys', c), c).toBe(!/^Key[ERM]$/.test(c));
  });
  it('on a French keyboard the key that says M is only the horn once it is that, and the comma key, which the card refuses, opens the map', () => {
    const what = does(put('horn', 'Semicolon')), M = { code: 'Semicolon', key: 'm' }; expect(what(M)).toBe('horn'); expect(what({ code: 'KeyM', key: ',' })).toBe('map,m'); expect(bind('keys', DEFAULTS.keys, 'horn', 0, 'KeyM').refused).toBe('fixed');
    expect(townKey(M, DEFAULTS.keys)).toBe('m'); // while it does nothing else it opens the map as well: a browser may not say what the keyboard prints, and then M is all that can be written on the map
  });
  it('steering right does not get the driver out where D prints an e (Dvorak)', () => { const D = { code: 'KeyD', key: 'e' }; expect(does(DEFAULTS.keys)(D)).toBe('right'); expect(townKey({ code: 'KeyE', key: '.' }, DEFAULTS.keys)).toBe('e'); });
  it('on foot go by the letter, as walking does: the key that says E is E, and no key that walks is one of them', () => {
    for (const { name, keys } of boards) for (const e of keys) { const t = townKey(e), at = `${name}, ${e.code} prints ${e.key}`; if ('wasd'.includes(e.key)) expect(t, at).toBeNull(); else if ('erm'.includes(e.key)) expect(t, at).toBe(e.key); else expect(t, at).toBe(/^Key([ERM])$/.exec(e.code)?.[1].toLowerCase() ?? null); }
    expect(townKey({ code: 'KeyE', key: 'E' })).toBe('e'); // with Caps Lock
  });
  it('and are found on a keyboard without the letter, and on one that names no code', () => { for (const b of [undefined, DEFAULTS.keys]) { expect(townKey({ code: 'KeyE', key: 'у' }, b)).toBe('e'); expect(townKey({ code: 'KeyR', key: 'Dead' }, b)).toBe('r'); expect(townKey({ code: '', key: 'm' }, b)).toBe('m'); for (const key of ['Enter', 'Escape', 'Meta', '']) expect(townKey({ code: '', key }, b)).toBeNull(); } });
});
