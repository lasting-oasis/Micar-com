import { describe, expect, it } from 'vitest';
import { ACTS, DEFAULTS, REQUIRED, actLabel, bind, bindable, byCode, keyLabel, overridesOf, padKind, padLabel, padPressed, padValue, parseOverrides, resolve, unbind, type Act, type Binds, type Device } from './bindings';

/** the game's keys before they could be changed (input.ts KM, 6e09395) */
const KM: Record<string, string> = {
  ArrowUp: 'fwd', KeyW: 'fwd', ArrowDown: 'back', KeyS: 'back', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  AltLeft: 'nos', AltRight: 'nos', Space: 'hb', KeyH: 'hyd', KeyB: 'look', ShiftLeft: 'shiftK', ShiftRight: 'shiftK', ControlLeft: 'ctrlK', ControlRight: 'ctrlK', KeyG: 'lights',
};

const DEV: Device[] = ['keys', 'pad'];
const codes = (b: Binds) => ACTS.flatMap(a => b[a]);
const once = (b: Binds) => { const c = codes(b); return new Set(c).size === c.length; };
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
  it('Escape, Tab, E (it gets out of the car in the town), the F keys and the pad\'s Menu button cannot be bound', () => { for (const c of ['Escape', 'Tab', 'KeyE', 'F5', 'MetaLeft', '']) expect(bind('keys', DEFAULTS.keys, 'horn', 0, c).refused).toBe('fixed'); for (const c of ['b9', 'b16', 'b17', 'a0', 'x']) expect(bindable('pad', c), c).toBe(false); });
  it('never two actions on one code nor a required one without any, over 4,000 random changes', () => {
    let seed = 7; const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    for (const d of DEV) { let b: Binds = DEFAULTS[d]; const all = d === 'keys' ? ['KeyA', 'KeyB', 'KeyC', 'KeyD', 'KeyW', 'KeyS', 'Space', 'Enter', 'ArrowUp', 'KeyQ', 'KeyZ', 'Digit1', 'Escape'] : ['b0', 'b1', 'b2', 'b3', 'b6', 'b7', 'b9', 'a0-', 'a0+', 'a2+', 'f5-'];
      for (let i = 0; i < 2000; i++) { const a = ACTS[rnd(ACTS.length)]; b = (rnd(4) ? bind(d, b, a, rnd(2), all[rnd(all.length)]) : unbind(b, a, rnd(2))).binds; if (!once(b) || REQUIRED.some(x => !b[x].length) || ACTS.some(x => b[x].length > 2)) throw new Error(d + ' step ' + i + ' ' + JSON.stringify(b)); const back = resolve(d, parseOverrides(d, JSON.parse(JSON.stringify(overridesOf(d, b))))); if (ACTS.some(x => back[x].join() !== b[x].join())) throw new Error('lost in storage: ' + JSON.stringify([b, back])); } }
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

describe('what a key is called', () => {
  it('in English and Spanish', () => { expect(['Space', 'Enter', 'ShiftLeft', 'ArrowUp', 'KeyQ', 'Digit4', 'Numpad8'].map(c => keyLabel(c, 'en'))).toEqual(['Space', 'Enter', 'Shift left', '↑', 'Q', '4', 'Num 8']); expect(['Space', 'Enter', 'ShiftRight', 'Backspace'].map(c => keyLabel(c, 'es'))).toEqual(['Espacio', 'Intro', 'Mayús der.', 'Retroceso']); });
  it('by the keyboard\'s own layout where the browser knows it', () => { expect(keyLabel('KeyW', 'en', new Map([['KeyW', 'z']]))).toBe('Z'); expect(keyLabel('KeyW', 'en', new Map())).toBe('W'); });
  it('both of a pair is one name', () => { const n = (c: string) => keyLabel(c, 'en'); expect(actLabel(DEFAULTS.keys, 'shiftUp', n, 'en')).toBe('Shift'); expect(actLabel(DEFAULTS.keys, 'shiftUp', n, 'es')).toBe('Mayús'); expect(actLabel(DEFAULTS.keys, 'gas', n, 'en')).toBe('W/↑'); expect(actLabel({ ...DEFAULTS.keys, horn: [] }, 'horn', n, 'en')).toBe(''); });
  it('pads by their maker', () => { expect(padKind('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e)')).toBe('xbox'); expect(padKind('Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)')).toBe('ps'); expect(padLabel('b0', 'ps', 'en')).toBe('✕'); expect(padLabel('a0-', 'xbox', 'es')).toBe('L←'); expect(padLabel('f5+', 'xbox', 'es')).toBe('Eje 5+'); });
  it('every default has a name in both languages', () => { for (const l of ['en', 'es'] as const) { for (const c of codes(DEFAULTS.keys)) expect(keyLabel(c, l)).toMatch(/\S/); for (const k of ['xbox', 'ps'] as const) for (const c of codes(DEFAULTS.pad)) expect(padLabel(c, k, l)).not.toMatch(/undefined|#/); } });
});
