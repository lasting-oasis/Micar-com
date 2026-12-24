import { describe, expect, it, vi } from 'vitest';
import { InputMap } from './input';
import { DRIFT_KICK_STEPS, releaseSticks, setSteerStick, touchSticks } from './sticks';
import { keyLabel, parseOverrides, printed } from './bindings';
import { afterEach } from 'vitest';
import type { Input } from './physics';

/** what the next physics step is asked for, with nothing under way */
const step = (im: InputMap): Input => { const I = im.build(); im.actions.take(I, false); if (im.actions.takePull()) I.hb = true; return I; };

/** an InputMap on a page of its own (its listeners by name, the capturing ones with a !), a pad, and the keys the page was sent */
const page = (kit = false, nav?: object) => {
  const pad = { id: 'Xbox', connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) }, sent: string[] = [];
  vi.stubGlobal('navigator', { getGamepads: () => [pad], ...nav });
  vi.stubGlobal('KeyboardEvent', class { constructor(type: string, o: object) { Object.assign(this, { type, target: null, preventDefault() {} }, o); } });
  const on: Record<string, ((e: unknown) => void)[]> = {}, body = { dispatchEvent: (e: { type: string; key: string; repeat: boolean }) => { sent.push((e.type === 'keyup' ? '-' : e.repeat ? '~' : '+') + e.key); [...(on[e.type + '!'] ?? []), ...(on[e.type] ?? [])].forEach(f => f(e)); return true; } };
  const win = { document: { activeElement: null, body }, addEventListener: (n: string, f: (e: unknown) => void, first?: unknown) => { (on[first === true ? n + '!' : n] ??= []).push(f); }, removeEventListener() {} };
  const im = new InputMap({ manual: () => false, hydraulics: () => kit }); im.attach({ ownerDocument: { defaultView: win }, querySelectorAll: () => [] } as unknown as HTMLElement);
  const btn = (i: number, down: boolean) => { pad.buttons[i].pressed = down; pad.buttons[i].value = down ? 1 : 0; };
  return { im, pad, btn, sent, on };
};

describe('InputMap', () => {
  it('T is the race menu edge, and clearEdges clears every edge there is (a stuck edge would fire every frame)', () => {
    const im = new InputMap({ manual: () => true, hydraulics: () => false });
    im.onKeyDown({ code: 'KeyT', repeat: false, preventDefault() {} } as unknown as KeyboardEvent);
    expect(im.edge.races).toBe(true);
    const e = im.edge as unknown as Record<string, boolean>;
    for (const k of Object.keys(e)) e[k] = true;
    im.clearEdges();
    expect(Object.entries(e).filter(([, v]) => v).map(([k]) => k)).toEqual([]);
  });

  it('builds an input from held keys and edges', () => {
    const im = new InputMap({ manual: () => true, hydraulics: () => false });
    im.keys.fwd = true; im.keys.left = true; im.actions.shift(1);
    im.clearEdges(); im.clearEdges(); // frames that ran no step: the press is still there
    const I = step(im);
    expect(I.fwd).toBe(1); expect(I.steer).toBe(-1); expect(I.manual).toBe(true); expect(I.shiftUp).toBe(true);
    expect(step(im).shiftUp).toBe(false);
  });

  it('touch buttons drive, and gear buttons ask for a gear instead of holding', () => {
    const im = new InputMap({ manual: () => true, hydraulics: () => false });
    im.setTouch('thr', true); im.setTouch('right', true); im.setTouch('up', true);
    const I = step(im);
    expect(I.fwd).toBe(1); expect(I.steer).toBe(1); expect(I.shiftUp).toBe(true); expect(im.touch.up).toBeUndefined();
    im.setTouch('thr', false);
    expect(im.build().fwd).toBe(0);
  });

  it('gas and a steer button held together drive a turning car; each gear press is one gear; releaseAll lets go', () => {
    const im = new InputMap({ manual: () => true, hydraulics: () => false });
    im.setTouch('thr', true); im.setTouch('left', true);
    const I = im.build();
    expect(I.fwd).toBe(1); expect(I.steer).toBe(-1);
    expect(step(im).shiftUp).toBe(false); im.setTouch('up', true); expect(step(im).shiftUp).toBe(true);
    im.setTouch('up', false); im.setTouch('up', true); expect(step(im).shiftUp).toBe(true); expect(step(im).shiftUp).toBe(false);
    im.setTouch('brk', true); expect(im.build().back).toBe(1); im.setTouch('brk', false); expect(im.build().back).toBe(0);
    im.setTouch('up', true); im.releaseAll(); expect(im.touch.thr).toBe(false); expect(step(im)).toMatchObject({ fwd: 0, shiftUp: false }); // a press still waiting is forgotten too
  });

  it('a finger slid from one steer button to the other switches the steer, and slid off any button lets go', () => {
    const im = new InputMap({ manual: () => false, hydraulics: () => false });
    im.pointerDown(1, 'left'); expect(im.build().steer).toBe(-1); expect(im.edge.laneL).toBe(true);
    im.pointerMove(1, 'right'); expect(im.build().steer).toBe(1); expect(im.edge.laneR).toBe(true);
    im.pointerMove(1, 'right'); expect(im.build().steer).toBe(1);
    im.pointerMove(1, null); expect(im.build().steer).toBe(0); expect(im.touch.right).toBe(false);
    im.pointerMove(1, 'left'); expect(im.build().steer).toBe(-1); // back onto a button while still down
    im.pointerUp(1); expect(im.build().steer).toBe(0);
    im.pointerMove(1, 'right'); expect(im.build().steer).toBe(0); // a finger that is up presses nothing
  });

  it('two fingers are separate: lifting one never lets go of the other, even on the same button', () => {
    const im = new InputMap({ manual: () => false, hydraulics: () => false });
    im.pointerDown(1, 'thr'); im.pointerDown(2, 'left');
    expect(im.build()).toMatchObject({ fwd: 1, steer: -1 });
    im.pointerUp(2); expect(im.build()).toMatchObject({ fwd: 1, steer: 0 });
    im.pointerDown(3, 'thr'); im.pointerUp(1); expect(im.build().fwd).toBe(1); // finger 3 still holds the gas
    im.pointerUp(3); expect(im.build().fwd).toBe(0);
  });

  it('a gear button fires once per tap and never by sliding onto it; releaseAll forgets every finger', () => {
    const im = new InputMap({ manual: () => true, hydraulics: () => false });
    im.pointerDown(1, 'up'); expect(step(im).shiftUp).toBe(true);
    im.pointerMove(1, 'up'); expect(step(im).shiftUp).toBe(false);
    im.pointerDown(2, 'thr'); im.pointerMove(2, 'dn'); expect(step(im)).toMatchObject({ shiftDn: false, fwd: 0 });
    im.pointerDown(3, 'brk'); im.releaseAll(); expect(im.build().back).toBe(0);
    im.pointerMove(3, 'left'); expect(im.build().steer).toBe(0); // the forgotten finger presses nothing until it is lifted and put down again
  });

  it('a key still held down when the window comes back drives again, but is no new press: only a fresh one changes gear', () => {
    const im = new InputMap({ manual: () => true, hydraulics: () => false }), key = (code: string, repeat = false) => im.onKeyDown({ code, repeat, preventDefault() {} } as unknown as KeyboardEvent);
    key('KeyW'); key('ShiftLeft'); expect(step(im)).toMatchObject({ fwd: 1, shiftUp: true });
    im.releaseAll(); im.clearEdges();                       // the window lost the focus: the browser says nothing of the keys
    key('KeyW', true); key('ShiftLeft', true); key('ArrowLeft', true); // it is back, and the keys that never came up repeat
    expect(step(im)).toMatchObject({ fwd: 1, steer: -1, shiftUp: false }); expect(im.edge.laneL).toBe(false);
    im.onKeyUp({ code: 'ShiftLeft' } as unknown as KeyboardEvent); key('ShiftLeft'); expect(step(im).shiftUp).toBe(true);
  });

  it('what is tapped on a card (a pause, the map, the results) is not for the car when it closes', () => {
    const im = new InputMap({ manual: () => true, hydraulics: () => true });
    touchSticks.shiftUp = 2; touchSticks.laneL = true; im.actions.shift(-1); im.actions.hop(); im.keys.fwd = true;
    im.dropPresses();
    expect(step(im)).toMatchObject({ fwd: 1, shiftUp: false, shiftDn: false, hop: false }); expect(im.edge.laneL).toBe(false);
  });

  it('hydraulics take the arrows off the car and hop needs the kit', () => {
    let kit = true;
    const im = new InputMap({ manual: () => false, hydraulics: () => kit });
    const J = () => im.onKeyDown({ code: 'KeyJ', repeat: false, preventDefault() {} } as unknown as KeyboardEvent);
    im.keys.hyd = true; im.keys.fwd = true; J();
    let I = step(im);
    expect(I.fwd).toBe(0); expect(I.hyd).toBe(true); expect(I.hydF).toBe(true); expect(I.hop).toBe(true);
    kit = false; J(); I = step(im);
    expect(I.fwd).toBe(1); expect(I.hyd).toBe(false); expect(I.hop).toBe(false);
  });

  it('keyboard events map through Night Tuner keys and raise edges once per press', () => {
    const im = new InputMap({ manual: () => true, hydraulics: () => false });
    const ev = (code: string, repeat = false) => ({ code, repeat, preventDefault() {} }) as unknown as KeyboardEvent;
    im.onKeyDown(ev('ShiftLeft')); im.onKeyDown(ev('ShiftLeft', true));
    expect(im.keys.shiftK).toBe(true); expect(step(im).shiftUp).toBe(true);
    im.onKeyDown(ev('ShiftLeft', true));
    expect(step(im).shiftUp).toBe(false);
    im.onKeyDown(ev('KeyC')); im.onKeyDown(ev('KeyR')); im.onKeyDown(ev('Enter')); im.onKeyDown(ev('KeyM'));
    expect(im.edge.camera && im.edge.reset && im.edge.enter && im.edge.map).toBe(true);
    im.onKeyDown(ev('KeyB'));
    expect(im.keys.look).toBe(true);
    im.onKeyUp(ev('KeyB'));
    expect(im.keys.look).toBe(false);
  });

  describe('the phone sticks', () => {
    afterEach(releaseSticks);
    it('drive the same input as the buttons, with the gas stick braking then reversing when pulled', () => {
      const im = new InputMap({ manual: () => false, hydraulics: () => false });
      setSteerStick(-1); touchSticks.gasY = 1;
      expect(im.build()).toMatchObject({ steer: -1, fwd: 1, back: 0 });
      touchSticks.gasY = -1; expect(im.build()).toMatchObject({ fwd: 0, back: 1 });
      setSteerStick(0); touchSticks.gasY = 0; expect(im.build()).toMatchObject({ steer: 0, fwd: 0, back: 0 });
    });
    it('a key still wins over a stick that is barely moved', () => {
      const im = new InputMap({ manual: () => false, hydraulics: () => false });
      im.keys.right = true; setSteerStick(-.3);
      expect(im.build().steer).toBe(1);
    });
    it('pressing Drift pulls the hand brake for 0.3 s, holding it keeps the drift assist on, NOS is held', () => {
      const im = new InputMap({ manual: () => false, hydraulics: () => false });
      touchSticks.drift = true; touchSticks.nos = true;
      let hb = 0; for (let i = 0; i < DRIFT_KICK_STEPS + 10; i++) { const I = step(im); if (I.hb) hb++; expect(I.nos).toBe(true); }
      expect(hb).toBe(DRIFT_KICK_STEPS);
      expect(im.driftHeld()).toBe(true);
      touchSticks.drift = false; im.build(); touchSticks.drift = true;
      expect(step(im).hb).toBe(true); // a fresh press pulls it again
    });
    it('a flick of the steering stick changes a drag lane once; releaseAll lets go of everything', () => {
      const im = new InputMap({ manual: () => true, hydraulics: () => false });
      touchSticks.shiftUp = 2; expect(step(im).shiftUp).toBe(true); expect(touchSticks.shiftUp).toBe(0); // two taps between two frames are two gears
      expect(step(im).shiftUp).toBe(true); expect(step(im).shiftUp).toBe(false);
      setSteerStick(.9); im.build(); expect(im.edge.laneR).toBe(true);
      im.clearEdges(); setSteerStick(1); im.build(); expect(im.edge.laneR).toBe(false);
      touchSticks.gasY = 1; touchSticks.drift = true; im.releaseAll();
      expect(step(im)).toMatchObject({ steer: 0, fwd: 0, hb: false });
      expect(im.driftHeld()).toBe(false);
    });
  });
});

describe('a pad in a menu', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it('sends the menu\'s keys, each press once: A is Enter, B and Menu are Escape, the d-pad and the stick are the arrows, and only an arrow repeats', () => {
    const { im, pad, btn, sent } = page();
    for (const i of [0, 1, 9, 12]) { btn(i, true); im.pollMenu(0); im.pollMenu(.1); btn(i, false); im.pollMenu(.2); }
    expect(sent).toEqual(['+Enter', '-Enter', '+Escape', '-Escape', '+Escape', '-Escape', '+ArrowUp', '-ArrowUp']);
    sent.length = 0; pad.axes[1] = 1; btn(0, true); for (let i = 0; i <= 20; i++) im.pollMenu(1 + i * .05); // both held for a second
    expect(sent.filter(k => k === '~ArrowDown').length).toBeGreaterThan(2); expect(sent).not.toContain('~Enter');
  });
  it('a direction still pushed as the map closes comes up: the car does not drive on by itself, and steers again once the stick was let go', () => {
    const { im, pad } = page(), I = () => { im.poll(); const { fwd, steer } = im.build(); return [fwd, steer]; };
    im.pollMenu(0); pad.axes[0] = pad.axes[1] = -1; im.pollMenu(.05); expect(im.edge.up).toBe(true); // the map reads it
    expect(I()).toEqual([0, 0]); pad.axes[0] = pad.axes[1] = 0; expect(I()).toEqual([0, 0]); pad.axes[0] = -1; expect(I()).toEqual([0, -1]);
  });
  it('and so does one held as the pad goes away', () => {
    const { im, pad, sent } = page(); im.pollMenu(0); pad.axes[1] = -1; im.pollMenu(.05); expect(im.keys.fwd).toBeFalsy(); // the menu's arrow, not the gas
    pad.connected = false; im.pollMenu(.1); expect(sent).toEqual(['+ArrowUp', '-ArrowUp']); expect(im.build().fwd).toBe(0);
  });
  it('works them whatever the keyboard\'s keys were changed to: A confirms, B goes back, and an arrow only moves', () => {
    const { im, pad, btn } = page(true), press = (i: number) => { im.clearEdges(); btn(i, true); im.pollMenu(0); btn(i, false); im.pollMenu(.05); return Object.entries(im.edge).filter(([, v]) => v).map(([k]) => k).join(); };
    im.use({ enter: ['KeyF'], horn: ['Enter', 'ArrowDown'], races: ['ArrowUp'], camera: ['ArrowLeft'], brake: ['KeyS'] }, {});
    expect([0, 1, 9, 12, 13, 14, 15].map(press)).toEqual(['enter', 'pause', 'pause', 'up', 'down', '', '']);
    pad.axes[0] = 1; im.pollMenu(.1); expect(im.edge.laneR).toBe(false); expect(im.keys).toEqual({});
    const enter = () => { im.clearEdges(); im.onKeyDown({ code: 'Enter', key: 'Enter', isTrusted: true, repeat: false, preventDefault() {} } as unknown as KeyboardEvent); return [im.edge.enter, im.edge.horn]; };
    expect(enter()).toEqual([true, false]); im.poll(); expect(enter()).toEqual([false, true]); // the keyboard's own Enter confirms there too, and is what it was made on the road
  });
  it('B that closed a card is not nitrous until it was let go', () => {
    const { im, btn } = page(), nos = () => { im.poll(); return im.build().nos; };
    btn(1, true); im.pollMenu(0); expect(nos()).toBe(false); btn(1, false); expect(nos()).toBe(false); btn(1, true); expect(nos()).toBe(true);
  });
});

describe('the arrows, Enter and Esc in the map', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const keyboard = () => { const { im, on } = page(); return { im, press: (code: string, repeat = false) => { im.clearEdges(); on.keydown.forEach(f => f({ type: 'keydown', code, key: code, isTrusted: true, repeat, preventDefault() {} })); return Object.entries(im.edge).filter(([, v]) => v).map(([k]) => k).join(); } }; };
  it('move through its list and do nothing else, whatever they were put on: "map" on one would close it at the first step', () => {
    const { im, press } = keyboard();
    im.use({ map: ['ArrowDown'], pause: ['ArrowUp'], gas: ['KeyW'], brake: ['KeyS'] }, {}); im.pollMenu(0); expect([press('ArrowDown'), press('ArrowUp')]).toEqual(['down', 'up']);
    im.poll(); expect([press('ArrowDown'), press('ArrowUp')]).toEqual(['map,down', 'pause,up']); // on the road they are what they were made
  });
  it('Enter sets the GPS whatever it was put on, and with "start, confirm" on an arrow too: the map would have no key left for it', () => {
    for (const enter of [['ArrowDown'], ['ArrowUp', 'ArrowDown'], ['KeyF']]) for (const [act, k] of [['brake', 'back'], ['horn', 'horn'], ['map', 'map']] as const) {
      const { im, press } = keyboard(), at = `enter on ${enter}, Enter on ${act}`; im.use({ gas: ['KeyW'], brake: ['KeyS'], [act]: act === 'brake' ? ['KeyS', 'Enter'] : ['Enter'], enter }, {});
      im.pollMenu(0); expect([press('Enter'), press('Enter', true), press('ArrowDown'), press('ArrowDown', true), press('Escape'), press('Escape', true)], at).toEqual(['enter', '', 'down', 'down', 'pause', '']); expect(im.keys, at).toEqual({});
      expect(press('KeyF'), at).toBe(enter[0] === 'KeyF' ? 'enter' : ''); // and what it is on does as well
      im.poll(); const road = press('Enter'); expect(act === 'brake' ? im.keys[k] : road === k, at).toBe(true); // on the road it is what it was made
    }
  });
});

describe('a pad on the road', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it('Menu pauses whatever pause was put on, as Escape does on a keyboard: the help line names it', () => {
    const { im, btn } = page(), press = (i: number) => { im.clearEdges(); btn(i, true); im.poll(); btn(i, false); im.poll(); return im.edge.pause; };
    im.use({}, { pause: ['b10'], horn: [] }); expect(press(10)).toBe(true); expect(press(9)).toBe(true); expect(press(11)).toBe(false);
  });
  it('the kit\'s button lifts the ends with the stick and the pedals, as its key does with the arrows, and only with the kit', () => {
    for (const kit of [true, false]) {
      const { im, pad, btn } = page(kit), at = (x: number, gas: number, brake: number) => { pad.axes[0] = x; pad.buttons[7].value = gas; pad.buttons[6].value = brake; im.poll(); return { ...im.build() }; };
      im.use({}, { hydraulics: ['b1'], nos: [] }); expect(at(-1, 1, 0)).toMatchObject({ hyd: false, fwd: 1, steer: -1 }); btn(1, true);
      expect(at(-1, 1, 0)).toMatchObject(kit ? { hyd: true, hydF: true, hydR: false, hydL: true, hydRt: false, fwd: 0, back: 0, steer: 0 } : { hyd: false, fwd: 1, steer: -1 });
      expect(at(1, 0, 1)).toMatchObject(kit ? { hyd: true, hydF: false, hydR: true, hydL: false, hydRt: true, fwd: 0, back: 0, steer: 0 } : { hyd: false, back: 1, steer: 1 });
    }
  });
  it('a wheel drives by all it has: what the card lets a driver choose past a pad\'s buttons and sticks is kept and read here too', () => {
    const { pad, btn } = page(), im = new InputMap({ manual: () => true, hydraulics: () => false });
    while (pad.buttons.length < 100) pad.buttons.push({ pressed: false, value: 0 }); pad.axes = [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; // its pedals rest at an end
    im.use({}, parseOverrides('pad', { shiftUp: ['b17'], shiftDn: ['b18'], horn: ['b99'], gas: ['f10-'], brake: ['f5-'] })); im.poll();
    const press = (i: number) => { im.clearEdges(); btn(i, true); im.poll(); const { shiftUp, shiftDn } = step(im); btn(i, false); im.poll(); return { shiftUp, shiftDn, horn: im.edge.horn }; };
    expect(press(17)).toEqual({ shiftUp: true, shiftDn: false, horn: false }); expect(press(18)).toEqual({ shiftUp: false, shiftDn: true, horn: false }); expect(press(99)).toEqual({ shiftUp: false, shiftDn: false, horn: true });
    const pedals = (gas: number, brake: number) => { pad.axes[10] = gas; pad.axes[5] = brake; im.poll(); const { fwd, back } = im.build(); return [fwd, back]; };
    expect(pedals(1, 1)).toEqual([0, 0]); expect(pedals(-1, 1)).toEqual([1, 0]); expect(pedals(1, -1)).toEqual([0, 1]);
  });
  it('and the hop\'s button hops', () => { const { im, btn } = page(true); im.use({}, { hop: ['b3'], camera: [] }); btn(3, true); im.poll(); expect(step(im).hop).toBe(true); expect(im.edge.camera).toBe(false); });
});

describe('what the driver used last', () => {
  afterEach(() => { releaseSticks(); printed.clear(); vi.unstubAllGlobals(); });
  /** a key pressed on the page (the capturing listeners first; `kept`: a card keeps it from the game) */
  const key = (on: ReturnType<typeof page>['on'], code: string, k = '', kept = false) => { for (const f of kept ? on['keydown!'] : [...on['keydown!'], ...on.keydown]) f({ type: 'keydown', code, key: k, isTrusted: true, repeat: false, preventDefault() {} }); };
  it('is the touch screen again once a stick or a button on it is used after a key; one at rest takes nothing from the keys', () => {
    const uses: (() => void)[] = [() => { touchSticks.gasY = 1; }, () => { setSteerStick(-.5); }, () => { setSteerStick(.1); /* a thumb laid on it, not steering yet */ }, () => { touchSticks.nos = true; }, () => { touchSticks.look = true; }, () => { touchSticks.drift = true; }, () => { touchSticks.hb = true; }, () => { touchSticks.shiftUp = 1; }, () => { touchSticks.shiftDn = 1; }];
    for (const use of uses) {
      releaseSticks(); const { im, on } = page(); im.device = 'touch'; key(on, 'KeyW'); im.build(); expect(im.device).toBe('keys');
      use(); im.build(); expect(im.device, String(use)).toBe('touch'); key(on, 'KeyW'); expect(im.device).toBe('keys');
    }
  });
  it('is the keyboard again also when a card keeps its keys (the race menu names them at its foot), and not for what is typed or sent by the pad', () => {
    const { im, btn, on } = page(); btn(0, true); im.pollMenu(0); expect(im.device).toBe('pad');
    for (const f of on['keydown!']) f({ type: 'keydown', code: 'KeyA', key: 'a', isTrusted: true, target: { tagName: 'INPUT' } }); expect(im.device).toBe('pad');
    key(on, 'ArrowRight', 'ArrowRight', true); expect(im.device).toBe('keys');
    btn(0, false); im.pollMenu(1); btn(0, true); im.pollMenu(2); expect(im.device).toBe('pad'); // a card that takes a key for itself alone leaves only its way up
    for (const f of on['keyup!']) f({ type: 'keyup', code: 'Escape', key: 'Escape', isTrusted: true }); expect(im.device).toBe('keys');
  });
  it('and its keyboard\'s own letters are known: from the browser\'s list where it has one, asked for before there is a car to drive (it takes a moment, and the first line of help names keys), else from the keys as they are pressed', async () => {
    vi.stubGlobal('navigator', { keyboard: { getLayoutMap: () => Promise.resolve(new Map([['KeyW', 'z'], ['Semicolon', 'm']])) } }); new InputMap({ manual: () => false, hydraulics: () => false }); await Promise.resolve(); await Promise.resolve();
    expect([keyLabel('KeyW', 'en'), keyLabel('Semicolon', 'en')]).toEqual(['Z', 'M']); printed.clear();
    const { on } = page(false, { keyboard: { getLayoutMap: () => Promise.reject(new Error('not in a frame')) } }); await Promise.resolve(); vi.unstubAllGlobals(); expect(keyLabel('KeyW', 'en')).toBe('W');
    key(on, 'KeyW', 'z'); expect(keyLabel('KeyW', 'en')).toBe('Z');
  });
  it('a Mac prints ⌘ where another keyboard has the Windows key: the browser\'s list does not say so', () => {
    for (const [platform, is] of [['MacIntel', '⌘'], ['iPad', '⌘'], ['Win32', 'Windows'], ['Linux x86_64', 'Windows'], [undefined, 'Windows']] as const) {
      printed.clear(); vi.stubGlobal('navigator', { platform }); new InputMap({ manual: () => false, hydraulics: () => false }); expect(['MetaLeft', 'MetaRight', 'OSLeft', 'OSRight'].map(c => keyLabel(c, 'es')), platform).toEqual([is, is, is, is]);
    }
  });
});
