// Driving input: keyboard, touch buttons and gamepad, ported from Night Tuner 09-main.js
// (KM, buildInput, the keydown/keyup handlers, the .tb touch buttons, padNav's driving edges).
// The InputMap reports held keys and one-shot edges; what an edge does (respawn, start an event, open the
// map, cycle the camera...) is the main scene's job: it reads them once a frame and calls `clearEdges()`.
// What a press asks of the car itself (a gear, a hop, the phone's pull on the hand brake) is not an edge of
// the frame: it goes into `actions`, where it waits for the physics step that takes it.
import { Actions } from './actions';
import { NO_INPUT, type Input } from './physics';
import { DRIFT_KICK_STEPS, releaseSticks, stickToInput, touchSticks } from './sticks';

/** Night Tuner's KM: physical key -> held control */
export const KM: Readonly<Record<string, string>> = {
  ArrowUp: 'fwd', KeyW: 'fwd', ArrowDown: 'back', KeyS: 'back', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  AltLeft: 'nos', AltRight: 'nos', Space: 'hb', KeyH: 'hyd', KeyB: 'look',
  ShiftLeft: 'shiftK', ShiftRight: 'shiftK', ControlLeft: 'ctrlK', ControlRight: 'ctrlK', KeyG: 'lights',
};

/** one-shot keys (not held): code -> edge */
const EDGE_KEYS: Readonly<Record<string, keyof Edges>> = {
  KeyC: 'camera', KeyR: 'reset', KeyN: 'horn', KeyX: 'drift', Enter: 'enter', KeyM: 'map', Escape: 'pause', KeyP: 'pause', KeyT: 'races',
};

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
  /** X: toggle free-roam drift mode */
  drift: boolean;
  /** Escape / P / pad Start */
  pause: boolean;
  /** T: open or close the race menu */
  races: boolean;
  /** a fresh left / right press (keys, touch or pad d-pad): drag lane change */
  laneL: boolean; laneR: boolean;
};

const freshEdges = (): Edges => ({ reset: false, enter: false, map: false, camera: false, lookBack: false, lights: false, horn: false, drift: false, pause: false, races: false, laneL: false, laneR: false });

type Pad = { connected: boolean; axes: readonly number[]; buttons: readonly { pressed: boolean; value: number }[] };
function pad(): Pad | null {
  try {
    const nav = typeof navigator !== 'undefined' ? navigator as Navigator & { getGamepads?: () => (Pad | null)[] } : null;
    const ps = nav && nav.getGamepads ? nav.getGamepads() : [];
    for (const p of ps) if (p && p.connected) return p;
  } catch { /* no gamepads */ }
  return null;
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
  private readonly gpPrev: Record<number, boolean> = {};
  private win: Window | null = null;
  private buttons: { b: HTMLElement; k: string; down: (e: PointerEvent) => void }[] = [];
  /** which button each finger is on (by pointer id); a finger that slid off every button is kept, on null */
  private fingers = new Map<number, string | null>();
  /** the phone's Drift button was held on the last frame */
  private driftWas = false;

  constructor(private readonly opts: { manual: () => boolean; hydraulics: () => boolean }) {}

  /** Listen for keys on the element's window, and wire any `[data-k]` touch buttons inside `el`.
   *  Each finger is followed on its own: it presses the button it lands on, a slide onto another steer or pedal button
   *  switches to it (so ◀ to ▶ needs no lift), and a slide off every button lets go. The finger is not captured by
   *  the button it started on, which is what used to leave a button held after the finger had moved away. */
  attach(el: HTMLElement): void {
    this.detach();
    this.win = el.ownerDocument?.defaultView ?? null;
    if (this.win) {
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
  readonly releaseAll = (): void => { for (const k in this.keys) this.keys[k] = false; for (const k in this.touch) this.touch[k] = false; this.fingers.clear(); this.paint(); releaseSticks(); this.driftWas = false; this.actions.clear(); };

  readonly onKeyDown = (e: KeyboardEvent): void => {
    if (typingTarget(e.target)) return;
    const k = KM[e.code];
    if (k) {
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
    if (e.code === 'KeyJ') { if (this.opts.hydraulics()) this.actions.hop(); e.preventDefault(); return; }
    const ed = EDGE_KEYS[e.code];
    if (!ed) return;
    this.edge[ed] = true; e.preventDefault();
  };

  readonly onKeyUp = (e: KeyboardEvent): void => {
    const k = KM[e.code];
    if (k) this.keys[k] = false;
  };

  /** Read the gamepad's one-shot buttons once per frame (Night Tuner's padNav, driving part):
   *  Y camera, RB/LB gears, Back map, A enter, Start pause, d-pad left/right lanes. */
  poll(): void {
    const gp = pad(); if (!gp) return;
    const E = this.edge;
    if (this.padEdge(gp, 3)) E.camera = true;
    if (this.padEdge(gp, 5)) this.actions.shift(1);
    if (this.padEdge(gp, 4)) this.actions.shift(-1);
    if (this.padEdge(gp, 8)) E.map = true;
    if (this.padEdge(gp, 0)) E.enter = true;
    if (this.padEdge(gp, 9)) E.pause = true;
    if (this.padEdge(gp, 14)) E.laneL = true;
    if (this.padEdge(gp, 15)) E.laneR = true;
  }
  private padEdge(gp: Pad, i: number): boolean { const p = !!(gp.buttons[i] && gp.buttons[i].pressed), was = !!this.gpPrev[i]; this.gpPrev[i] = p; return p && !was; }

  /** The phone's Drift button is held: the scene drives in drift mode while it is. */
  driftHeld(): boolean { return touchSticks.drift; }

  /** Night Tuner's buildInput: what is held now (gears and hops are in `actions`). Returns one reused object: copy it if you keep it past the frame. */
  build(): Input {
    const I = Object.assign(this.out, NO_INPUT), K = this.keys, T = this.touch, kit = this.opts.hydraulics();
    const hyd = !!(K.hyd && kit);
    I.fwd = (K.fwd && !hyd) || T.thr ? 1 : 0; I.back = (K.back && !hyd) || T.brk ? 1 : 0;
    I.steer = (((K.right && !hyd) || T.right) ? 1 : 0) - (((K.left && !hyd) || T.left) ? 1 : 0);
    I.nos = !!(K.nos || T.nos); I.hb = !!(K.hb || T.hb); I.manual = !!this.opts.manual();
    I.hyd = hyd; I.hydF = !!K.fwd; I.hydR = !!K.back; I.hydL = !!K.left; I.hydRt = !!K.right;
    // the phone's sticks and hold buttons, merged with the rest (the larger wins)
    const S = touchSticks, st = stickToInput(S.steerX, S.gasY);
    if (st.steer !== 0 && Math.abs(st.steer) >= Math.abs(I.steer)) I.steer = st.steer;
    I.fwd = Math.max(I.fwd, st.fwd); I.back = Math.max(I.back, st.back);
    if (S.nos) I.nos = true;
    if (S.drift && !this.driftWas) this.actions.pull(DRIFT_KICK_STEPS); // pressing Drift pulls the hand brake briefly
    this.driftWas = S.drift;
    if (S.laneL) { this.edge.laneL = true; S.laneL = false; }
    if (S.laneR) { this.edge.laneR = true; S.laneR = false; }
    for (; S.shiftUp > 0; S.shiftUp--) this.actions.shift(1);
    for (; S.shiftDn > 0; S.shiftDn--) this.actions.shift(-1);
    const gp = pad();
    if (gp) {
      const ax = gp.axes[0] || 0; if (Math.abs(ax) > .15) I.steer = Math.sign(ax) * Math.min(1, (Math.abs(ax) - .15) / .85);
      const rt = gp.buttons[7] ? gp.buttons[7].value : 0, lt = gp.buttons[6] ? gp.buttons[6].value : 0;
      if (rt > .05) I.fwd = Math.max(I.fwd, rt); if (lt > .05) I.back = Math.max(I.back, lt);
      if (gp.buttons[0] && gp.buttons[0].pressed) I.nos = true; if (gp.buttons[2] && gp.buttons[2].pressed) I.hb = true;
      if (gp.buttons[14] && gp.buttons[14].pressed) I.steer = -1; if (gp.buttons[15] && gp.buttons[15].pressed) I.steer = 1;
    }
    return I;
  }
}
