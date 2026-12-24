// Driving input: keyboard, touch buttons and gamepad, ported from Night Tuner 09-main.js
// (KM, buildInput, the keydown/keyup handlers, the .tb touch buttons, padNav's driving edges).
// The InputMap reports held keys and one-shot edges; what an edge does (respawn, start an event, open the
// map, cycle the camera...) is the main scene's job: it reads them once a frame and calls `clearEdges()`.
// What a press asks of the car itself (a gear, a hop, the phone's pull on the hand brake) is not an edge of
// the frame: it goes into `actions`, where it waits for the physics step that takes it.
import { Actions } from './actions';
import { NO_INPUT, type Input } from './physics';
import { byCode, padAct, padValue, printed, resolve, seeKey, type Act, type Binds, type Overrides } from './bindings';
import { repeats } from './menuNav';
import { DRIFT_KICK_STEPS, releaseSticks, stickToInput, touchSticks } from './sticks';

/** What an action's key holds down in `keys` (Night Tuner's names); the rest are one-shot edges of their own name. Which key
 *  or pad button does which action is bindings.ts's, and the driver's. */
const HOLDS: Readonly<Partial<Record<Act, string>>> = { gas: 'fwd', brake: 'back', left: 'left', right: 'right', nos: 'nos', handbrake: 'hb', hydraulics: 'hyd', lookBack: 'look', shiftUp: 'shiftK', shiftDn: 'ctrlK', lights: 'lights' };
/** the edges a pad's buttons raise */
const PAD_EDGES = ['enter', 'reset', 'camera', 'map', 'races', 'pause', 'drift', 'horn', 'lights'] as const;
/** a menu's keys on a pad, whatever is bound: the d-pad and the left stick move, A presses, B goes back, Menu is Escape */
const PAD_MENU: readonly [key: string, code: string, tokens: readonly string[]][] = [['ArrowUp', 'ArrowUp', ['b12', 'a1-']], ['ArrowDown', 'ArrowDown', ['b13', 'a1+']], ['ArrowLeft', 'ArrowLeft', ['b14', 'a0-']], ['ArrowRight', 'ArrowRight', ['b15', 'a0+']], ['Enter', 'Enter', ['b0']], ['Escape', 'Escape', ['b9', 'b1']]];
/** what those keys are to the scene, where no card took them (the map, a card without a way back), a keyboard's own too */
const PAD_KEYS: Readonly<Record<string, 'up' | 'down' | 'enter' | 'pause'>> = { ArrowUp: 'up', ArrowDown: 'down', Enter: 'enter', Escape: 'pause' };

export type Edges = {
  /** R: respawn on the road / the event route */
  reset: boolean;
  /** Enter / pad A: start the event or outrun you are parked at */
  enter: boolean;
  /** M / pad Back: toggle the map */
  map: boolean;
  /** C / pad Y: cycle the camera */
  camera: boolean;
  /** B pressed (hold state is keys.look; the camera's lookBack should follow keys.look) */
  lookBack: boolean;
  /** G pressed (hold state is keys.lights: Night Tuner toggled on a tap under 0.35 s and went to high beams on a longer hold) */
  lights: boolean;
  /** N: horn */
  horn: boolean;
  /** X: toggle the drift assist, driving free */
  drift: boolean;
  /** Escape / P / pad Start */
  pause: boolean;
  /** T: open or close the race menu */
  races: boolean;
  /** a fresh left / right press (keys, touch or pad d-pad): drag lane change */
  laneL: boolean; laneR: boolean;
  /** the arrow keys (or a pad's d-pad in a menu) up and down, whatever is bound to them: the map's list */
  up: boolean; down: boolean;
};

const freshEdges = (): Edges => ({ reset: false, enter: false, map: false, camera: false, lookBack: false, lights: false, horn: false, drift: false, pause: false, races: false, laneL: false, laneR: false, up: false, down: false });

type Pad = { id?: string; connected: boolean; axes: readonly number[]; buttons: readonly { pressed: boolean; value: number }[] };
function pad(): Pad | null {
  try {
    const nav = typeof navigator !== 'undefined' ? navigator as Navigator & { getGamepads?: () => (Pad | null)[] } : null;
    const ps = nav && nav.getGamepads ? nav.getGamepads() : [];
    for (const p of ps) if (p && p.connected) return p;
  } catch { /* no gamepads */ }
  return null;
}
/** What the driver's keyboard prints on its keys, where the browser says (Chromium). It takes a moment, so it is asked for as the
 *  scene comes up: the first words that name a key are the line of help on getting into a car. */
function askLayout(): void {
  const nav = typeof navigator !== 'undefined' ? navigator as Navigator & { keyboard?: { getLayoutMap?(): Promise<Iterable<[string, string]>> } } : null;
  if (/^(Mac|iP)/.test(nav?.platform ?? '')) for (const c of ['MetaLeft', 'MetaRight', 'OSLeft', 'OSRight']) printed.set(c, '⌘'); // (a Mac's, an iPad's: no list has it)
  nav?.keyboard?.getLayoutMap?.().then(m => { for (const [code, k] of m) printed.set(code, k); }, () => { /* not in a frame */ });
}

const typingTarget = (t: EventTarget | null): boolean => {
  const el = t as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || !!el.isContentEditable;
};

export class InputMap {
  /** held controls by KM name (fwd, back, left, right, nos, hb, hyd, look, shiftK, ctrlK, lights) */
  keys: Record<string, boolean> = {};
  /** held touch buttons by data-k (left, right, thr, brk, nos, hb) */
  touch: Record<string, boolean> = {};
  edge: Edges = freshEdges();
  /** gear up (Shift, RB, ▲ GEAR), gear down (Ctrl, LB, ▼ GEAR), a hop (J, with the kit) and the Drift button's pull, waiting for a physics step */
  readonly actions = new Actions();

  private readonly out: Input = { ...NO_INPUT };
  /** the pad's tokens that were down at the last look, so a button is a press once, whichever of poll and pollMenu looked */
  private padWas = new Set<string>();
  /** what is bound, and what it was resolved from */
  private binds: { keys: Binds; pad: Binds } = { keys: resolve('keys', {}), pad: resolve('pad', {}) };
  private from: { keys?: Overrides; pad?: Overrides } = {};
  private codes = byCode(this.binds.keys);
  /** the exponent on the pad's and the stick's steering (options.ts STEER_CURVE) */
  curve = 1;
  /** what the driver last used: the prompts name its keys or its buttons, or (touch) none */
  device: 'keys' | 'pad' | 'touch' = 'keys';
  padId = '';
  private padLook = false;
  /** tokens that were down in a menu: B closed the card, and must be let go before it is nitrous */
  private padMute = new Set<string>();
  private win: Window | null = null;
  private buttons: { b: HTMLElement; k: string; down: (e: PointerEvent) => void }[] = [];
  /** which button each finger is on (by pointer id); a finger that slid off every button is kept, on null */
  private fingers = new Map<number, string | null>();
  /** the phone's Drift button was held on the last frame */
  private driftWas = false;

  constructor(private readonly opts: { manual: () => boolean; hydraulics: () => boolean }) { askLayout(); }

  /** The driver's own bindings (DriveOptions.keys / .pad): called every frame, resolved only when they changed. */
  use(keys: Overrides, pad: Overrides): void {
    if (keys !== this.from.keys) { this.releaseAll(); this.binds.keys = resolve('keys', keys); this.codes = byCode(this.binds.keys); this.from.keys = keys; }
    if (pad !== this.from.pad) { this.binds.pad = resolve('pad', pad); this.from.pad = pad; }
  }
  bound(): Readonly<{ keys: Binds; pad: Binds }> { return this.binds; }

  /** Listen for keys on the element's window, and wire any `[data-k]` touch buttons inside `el`.
   *  Each finger is followed on its own: it presses the button it lands on, a slide onto another steer or pedal button
   *  switches to it (so ◀ to ▶ needs no lift), and a slide off every button lets go. The finger is not captured by
   *  the button it started on, which is what used to leave a button held after the finger had moved away. */
  attach(el: HTMLElement): void {
    this.detach();
    this.win = el.ownerDocument?.defaultView ?? null;
    if (this.win) {
      for (const n of ['keydown', 'keyup'] as const) this.win.addEventListener(n, this.onAnyKey, true);
      this.win.addEventListener('keydown', this.onKeyDown); this.win.addEventListener('keyup', this.onKeyUp); this.win.addEventListener('blur', this.releaseAll);
      this.win.addEventListener('pointermove', this.onMove, { passive: true });
      for (const n of ['pointerup', 'pointercancel'] as const) this.win.addEventListener(n, this.onUp);
    }
    el.querySelectorAll<HTMLElement>('[data-k]').forEach(b => {
      const k = b.dataset.k as string;
      const down = (e: PointerEvent) => {
        e.preventDefault();
        try { if (b.hasPointerCapture(e.pointerId)) b.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
        this.pointerDown(e.pointerId, k);
      };
      b.addEventListener('pointerdown', down);
      b.addEventListener('contextmenu', this.noMenu);
      this.buttons.push({ b, k, down });
    });
  }

  detach(): void {
    if (this.win) {
      for (const n of ['keydown', 'keyup'] as const) this.win.removeEventListener(n, this.onAnyKey, true);
      this.win.removeEventListener('keydown', this.onKeyDown); this.win.removeEventListener('keyup', this.onKeyUp); this.win.removeEventListener('blur', this.releaseAll);
      this.win.removeEventListener('pointermove', this.onMove);
      for (const n of ['pointerup', 'pointercancel'] as const) this.win.removeEventListener(n, this.onUp);
    }
    for (const { b, down } of this.buttons) { b.removeEventListener('pointerdown', down); b.removeEventListener('contextmenu', this.noMenu); }
    this.releaseAll();
    this.buttons = []; this.win = null;
  }

  private readonly noMenu = (e: Event): void => { e.preventDefault(); };
  private readonly onMove = (e: PointerEvent): void => { if (this.fingers.has(e.pointerId)) this.pointerMove(e.pointerId, this.buttonAt(e.clientX, e.clientY)); };
  private readonly onUp = (e: PointerEvent): void => { this.pointerUp(e.pointerId); };
  /** the touch button under a point, if it is one of ours and showing */
  private buttonAt(x: number, y: number): string | null {
    const doc = this.win?.document; if (!doc) return null;
    const hit = doc.elementFromPoint(x, y)?.closest<HTMLElement>('[data-k]');
    const own = hit && this.buttons.find(o => o.b === hit);
    return own && own.b.offsetParent !== null ? own.k : null;
  }

  /** A finger landed on button `k`. */
  pointerDown(id: number, k: string): void {
    this.device = 'touch';
    const was = this.fingers.get(id);
    if (was !== undefined) this.pointerUp(id);
    this.fingers.set(id, k);
    if (k === 'up' || k === 'dn') this.setTouch(k, true); else this.hold(k);
    this.paint();
  }
  /** A finger that is down moved onto button `k` (null: onto no button). Gear buttons fire only on a fresh tap. */
  pointerMove(id: number, k: string | null): void {
    if (!this.fingers.has(id)) return;
    const was = this.fingers.get(id) ?? null;
    if (was === k) return;
    const next = k === 'up' || k === 'dn' ? null : k;
    if (was === next) return;
    this.fingers.set(id, next);
    if (was && was !== 'up' && was !== 'dn') this.letGo(was);
    if (next) this.hold(next);
    this.paint();
  }
  /** A finger lifted (or the browser took it back). */
  pointerUp(id: number): void {
    if (!this.fingers.has(id)) return;
    const was = this.fingers.get(id) ?? null;
    this.fingers.delete(id);
    if (was && was !== 'up' && was !== 'dn') this.letGo(was);
    this.paint();
  }
  private hold(k: string): void { if (!this.touch[k]) this.setTouch(k, true); }
  /** let go of `k` unless another finger is still on it */
  private letGo(k: string): void { for (const v of this.fingers.values()) if (v === k) return; this.setTouch(k, false); }
  private paint(): void { for (const { b, k } of this.buttons) b.classList.toggle('on', k !== 'up' && k !== 'dn' && !!this.touch[k]); }

  /** A touch button changed: `up` / `dn` ask for a gear on press, the rest are held. */
  setTouch(k: string, on: boolean): void {
    if (k === 'up') { if (on) this.actions.shift(1); return; }
    if (k === 'dn') { if (on) this.actions.shift(-1); return; }
    if (on && !this.touch[k]) { if (k === 'left') this.edge.laneL = true; if (k === 'right') this.edge.laneR = true; }
    this.touch[k] = on;
  }

  /** every edge, whatever edges there are (one left out would fire on every frame after its key) */
  clearEdges(): void { const e = this.edge as unknown as Record<string, boolean>; for (const k in e) e[k] = false; }

  /** Forget every press not taken yet, and keep what is held: a card is up (a pause, the map, the results), and a tap on it is not for the car when it closes. */
  dropPresses(): void { this.actions.clear(); Object.assign(touchSticks, { shiftUp: 0, shiftDn: 0, laneL: false, laneR: false }); this.edge.laneL = this.edge.laneR = false; }

  /** Release every held key and button, and forget the presses still waiting (blur, pause). */
  readonly releaseAll = (): void => { this.downCodes.clear(); for (const k in this.keys) this.keys[k] = false; for (const k in this.touch) this.touch[k] = false; this.fingers.clear(); this.paint(); releaseSticks(); this.driftWas = false; this.actions.clear(); };

  /** The keyboard was used, on a card too (one keeps its keys from everyone else, but not their way up): its keys are named, by what it prints on them. */
  private readonly onAnyKey = (e: KeyboardEvent): void => { if (e.isTrusted && !typingTarget(e.target)) { this.device = 'keys'; seeKey(e); } };
  readonly onKeyDown = (e: KeyboardEvent): void => {
    const own = PAD_KEYS[e.code]; if (this.sending) { if (own) this.edge[own] = true; e.preventDefault(); return; } // the pad's own, whatever the keyboard's Enter and arrows were put on
    if (typingTarget(e.target)) return;
    if (this.inMenu && own) { if (!e.repeat || own === 'up' || own === 'down') { this.edge[own] = true; e.preventDefault(); } return; } // and so are a keyboard's in a menu: "map" on an arrow would close the map, and "start, confirm" on one would leave its list with no key that sets the GPS
    if (own === 'up' || own === 'down') this.edge[own] = true;
    const act = this.codes.get(e.code), k = act && HOLDS[act];
    if (k) {
      this.downCodes.add(e.code);
      if (e.repeat) this.keys[k] = true; // still held: after the window lost the focus the repeats are all that says so, and a held key is no new press
      else if (!this.keys[k]) {
        this.keys[k] = true;
        if (k === 'shiftK') this.actions.shift(1);
        if (k === 'ctrlK') this.actions.shift(-1);
        if (k === 'left') this.edge.laneL = true;
        if (k === 'right') this.edge.laneR = true;
        if (k === 'look') this.edge.lookBack = true;
        if (k === 'lights') this.edge.lights = true;
      }
      e.preventDefault(); return;
    }
    if (e.repeat) return;
    if (act === 'hop') { if (this.opts.hydraulics()) this.actions.hop(); e.preventDefault(); return; }
    const ed = e.code === 'Escape' ? 'pause' : act as keyof Edges | undefined; // Escape pauses whatever is bound
    if (!ed) return;
    this.edge[ed] = true; e.preventDefault();
  };

  /** another key of the same action is still down */
  private readonly downCodes = new Set<string>();
  private heldBy(act: Act, but: string): boolean { return this.binds.keys[act].some(c => c !== but && this.downCodes.has(c)); }

  readonly onKeyUp = (e: KeyboardEvent): void => {
    if (this.sending) return;
    this.downCodes.delete(e.code);
    const act = this.codes.get(e.code), k = act && HOLDS[act];
    if (k && !(this.heldBy(act, e.code))) this.keys[k] = false;
  };

  /** the pad's look: which tokens are down now; `fresh` was not down at the last one */
  private look(gp: Pad): { fresh: (l: readonly string[]) => boolean; down: Set<string> } {
    const was = this.padWas, down = new Set<string>();
    for (let i = 0; i < gp.buttons.length; i++) if (padValue(gp, 'b' + i) > .5) down.add('b' + i);
    for (let i = 0; i < gp.axes.length; i++) for (const s of ['a' + i + '-', 'a' + i + '+', 'f' + i + '-', 'f' + i + '+']) if (padValue(gp, s) > (s[0] === 'a' ? .5 : .75)) down.add(s);
    this.padWas = down; if (gp.id) this.padId = gp.id; for (const c of this.padMute) if (!down.has(c)) this.padMute.delete(c);
    for (const c of down) if (c[0] !== 'f' && !was.has(c)) this.device = 'pad';
    return { down, fresh: l => l.some(c => down.has(c) && !was.has(c)) };
  }
  /** Read the gamepad's one-shot buttons once per frame while driving, each as bound (bindings.ts). A button bound to
   *  steering is also a lane change. Menu always pauses, as Escape does. */
  poll(): void {
    this.inMenu = false; this.menuUp();
    const gp = pad(); if (!gp) return;
    const E = this.edge, B = this.binds.pad, { fresh, down } = this.look(gp), btn = (l: readonly string[]) => l.filter(c => c[0] === 'b');
    if (fresh(B.shiftUp)) this.actions.shift(1); if (fresh(B.shiftDn)) this.actions.shift(-1); if (fresh(B.hop) && this.opts.hydraulics()) this.actions.hop();
    for (const k of PAD_EDGES) if (fresh(B[k])) E[k] = true;
    if (fresh(['b9'])) E.pause = true;
    if (fresh(btn(B.left))) E.laneL = true;
    if (fresh(btn(B.right))) E.laneR = true;
    this.padLook = B.lookBack.some(c => down.has(c));
  }
  /** The same while a menu shows: the pad sends the menu's keys (a held direction repeats), so it goes wherever the
   *  keyboard goes: the cards (useMenuKeys.ts), the race menu, the Garage, the map. `now` in seconds. */
  private padHeld = new Map<string, { at: number; was: number }>();
  /** a menu shows (it was pollMenu that ran last) */
  private inMenu = false;
  pollMenu(now: number): void {
    this.inMenu = true; const gp = pad(); if (!gp || !this.win) { this.menuUp(); return; }
    const { fresh, down } = this.look(gp);
    this.padLook = false; this.padMute = new Set(down);
    for (const [key, code, tokens] of PAD_MENU) {
      const h = this.padHeld.get(key), on = tokens.some(c => down.has(c));
      if (!on) { if (h) { this.padHeld.delete(key); this.send('keyup', key, code); } continue; }
      if (!h) { if (fresh(tokens)) { this.padHeld.set(key, { at: now, was: 0 }); this.send('keydown', key, code); } continue; }
      const t = now - h.at; if (key.startsWith('Arrow') && repeats(t, h.was)) this.send('keydown', key, code, true); h.was = t;
    }
  }
  private sending = false;
  private send(type: string, key: string, code: string, repeat = false): void {
    const doc = this.win?.document; this.sending = true;
    try { (doc?.activeElement ?? doc?.body)?.dispatchEvent(new KeyboardEvent(type, { key, code, repeat, bubbles: true, cancelable: true })); } finally { this.sending = false; }
  }
  /** What the pad still holds as a menu closes (or as the pad goes away) comes up, for whoever took it as a key held down. */
  private menuUp(): void { for (const [key, code] of PAD_MENU) if (this.padHeld.delete(key)) this.send('keyup', key, code); }
  /** looking back: the key, the pad's button, or a hold button set to it */
  lookBack(): boolean { return !!this.keys.look || this.padLook || touchSticks.look; }

  /** The phone's Drift button is held: the scene drives with the drift assist while it is. */
  driftHeld(): boolean { return touchSticks.drift; }

  /** Night Tuner's buildInput: what is held now (gears and hops are in `actions`). Returns one reused object: copy it if you keep it past the frame. */
  build(): Input {
    const I = Object.assign(this.out, NO_INPUT), K = this.keys, T = this.touch, gp = pad(), B = this.binds.pad;
    const on = (a: Act) => gp ? padAct(gp, this.padMute.size ? B[a].filter(c => !this.padMute.has(c)) : B[a]) : 0;
    const hyd = this.opts.hydraulics() && (!!K.hyd || on('hydraulics') > .5); // with the kit's key or button held, the controls lift the car's ends and do not drive it
    I.fwd = (K.fwd && !hyd) || T.thr ? 1 : 0; I.back = (K.back && !hyd) || T.brk ? 1 : 0;
    I.steer = (((K.right && !hyd) || T.right) ? 1 : 0) - (((K.left && !hyd) || T.left) ? 1 : 0);
    I.nos = !!(K.nos || T.nos); I.hb = !!(K.hb || T.hb); I.manual = !!this.opts.manual();
    I.hyd = hyd; I.hydF = !!K.fwd; I.hydR = !!K.back; I.hydL = !!K.left; I.hydRt = !!K.right;
    // the phone's sticks and hold buttons, merged with the rest (the larger wins)
    const S = touchSticks, st = stickToInput(S.steerX, S.gasY, this.curve);
    if (st.steer !== 0 && Math.abs(st.steer) >= Math.abs(I.steer)) I.steer = st.steer;
    I.fwd = Math.max(I.fwd, st.fwd); I.back = Math.max(I.back, st.back);
    if (S.steerX || S.gasY || S.nos || S.hb || S.drift || S.look || S.shiftUp || S.shiftDn) this.device = 'touch'; // a thumb is on one of them
    if (S.nos) I.nos = true; if (S.hb) I.hb = true;
    if (S.drift && !this.driftWas) this.actions.pull(DRIFT_KICK_STEPS); // pressing Drift pulls the hand brake briefly
    this.driftWas = S.drift;
    if (S.laneL) { this.edge.laneL = true; S.laneL = false; }
    if (S.laneR) { this.edge.laneR = true; S.laneR = false; }
    for (; S.shiftUp > 0; S.shiftUp--) this.actions.shift(1);
    for (; S.shiftDn > 0; S.shiftDn--) this.actions.shift(-1);
    if (gp) {
      const ax = on('right') - on('left'), g = on('gas'), b = on('brake');
      if (hyd) { if (g > .5) I.hydF = true; if (b > .5) I.hydR = true; if (ax < -.5) I.hydL = true; if (ax > .5) I.hydRt = true; }
      else {
        if (Math.abs(ax) > .15) I.steer = Math.sign(ax) * Math.min(1, (Math.abs(ax) - .15) / .85) ** this.curve;
        if (g > .05) I.fwd = Math.max(I.fwd, g); if (b > .05) I.back = Math.max(I.back, b);
      }
      if (on('nos') > .5) I.nos = true; if (on('handbrake') > .5) I.hb = true;
    }
    return I;
  }
}
