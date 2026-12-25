// The driving HUD canvas, ported from Night Tuner 08-hud.js drawHud: gauge cluster (tach, speed,
// gear, nitrous arc, boost bar, SHIFT light), cash, race position / lap / time / gap, drift score,
// outrun gap bar, checkpoint / GPS arrow, drag tach and the corner minimap. Brand colours: accent
// #ffd23f where Night Tuner used cyan, tube blue #79a6ff, Barlow Condensed numbers, Barlow text.
// Everything comes in through HudState; the HUD reads no game globals. World positions are metres
// (physics space), as in Night Tuner. The full-screen map (M) is StripScene.drawMapInto, not here.
import { clamp, type Vehicle } from './physics';
import { EV_COL, type EventDef } from './data';
import { cpPoint, routePoint, type Pt } from './strip/routes';
import { NEAR_M } from './strip/nav';
import { OUTRUN, backIn } from './strip/outrun';
import { splitCue } from './strip/splits';
import { t, type Lang } from '../i18n';
import type { AI } from './strip/ai';
import type { ActiveEvent, Outrun, Standing } from './strip/events';
import { HUD_TXT, TYRES, drawDash, drawTyrePanel, LINE, PANEL, drawRaceHud, drawRouteMap, drawLamps, drawTree, panel, raceLayout, raceView, tree, type Box, type RaceLayout } from './raceHud';
import { cueX, cueY, dashBox, driftBox, infoBox, mirrored, outrunBox, phoneRaceIn, radar, tachBox, type Page, type Touch } from './hudLayout';
import { fmtTime } from './fmtTime';
import type { TyreView } from './tyreView';
import { bendCue, type BendCue } from './strip/bends';
import { drawLabels, type Label } from './raceLabels';

export type HudMarker = { ev: EventDef; x: number; z: number };
/** `path`: what is left of the way, the car first. `aim`: the point of it to steer for (default: the target); `left`: metres left along it (default: straight there). */
export type HudGps = { label: string; target: Pt; path: Pt[]; aim?: Pt; left?: number };

export type HudState = {
  PV: Vehicle;
  /** its tyres and brakes, on the new physics (tyreView.ts) */
  tyres?: TyreView | null;
  event: ActiveEvent | null;
  /** the active event's standings, leader first (EventRunner's sorted list); [] when none */
  standings: Standing[];
  /** the names over the other racers' cars in a race of people (raceLabels.ts), under everything else on the screen */
  labels?: readonly Label[];
  outrun: Outrun | null;
  /** the best solo run's value at each cut (ghostStore.ts), for the difference shown as the player passes one */
  best?: readonly number[] | null;
  gps: HudGps | null;
  /** its name in the player's language */
  gpsLabel?: string;
  /** the roads to stroke on the minimap (the hub's, or the circuit's centre line) */
  roads: readonly { pts: Pt[]; loop: boolean; width: number }[];
  markers: readonly HudMarker[];
  ais: readonly AI[];
  money: number;
  units: 'kmh' | 'mph';
  manual: boolean;
  /** narrow layout (Night Tuner: width < 700) */
  small: boolean;
  /** touch controls are showing: lift the cluster above them */
  touch: boolean;
  /** the phone's stick layout is showing (taller than the buttons): the cluster sits between the sticks, or above the
   *  steering stick (and its gear buttons) when the screen is too narrow for that */
  sticks?: boolean;
  gears?: boolean;
  /** the left-handed layout: the wheel on the right, the pedals on the left */
  leftHanded?: boolean;
  /** the last thing used was the touch screen: the hints name its controls, not keys */
  byTouch?: boolean;
  /** which of the phone's two hold buttons show (shownHolds) */
  holds?: readonly [unknown, unknown];
  /** px the checkpoint / GPS arrow drops to clear App's car panel (DriveLayer measures it; default 0) */
  topInset?: number;
  /** the car panel's left and right edges (page px; the canvas spans the page's width) */
  topPanelL?: number;
  topPanelR?: number;
  /** on a phone: the GPS arrow's row has other words in it (driveUi.ts, rowTaken), so there is no arrow */
  waits?: boolean;
  /** the minimap, GPS arrow, cash and event readouts draw only in the Strip */
  district: 'town' | 'strip';
  /** career stage: markers above it are hidden on the minimap (default: all shown) */
  stage?: number;
  /** ms clock for the SHIFT flash and a refused gear press (default performance.now()) */
  now?: number;
  /** when (on that clock) the car last could not take a gear press: the gear turns red for a moment */
  refusedAt?: number;
  /** the player's language for the lap-race HUD's labels (default English) */
  lang?: 'en' | 'es';
  /** the driven car's model, for the lap-race HUD's car card */
  carName?: string;
};

const ACCENT = '#ffd23f', ACCENT_HI = '#fff1b0', BLUE = '#79a6ff', CHROME = '#f3f6fb', GOLD = '#ffd23f', DIM = '#8e9bb0', INK = '#dfe7f2', RED = '#ff5a6a', EDGE = 'rgba(5,7,10,.85)';
/** Words that stand before the open world with no panel behind them: edged in the dark, to be read before a pale sky or a portal's beam of light. */
const edged = (hx: CanvasRenderingContext2D, text: string, x: number, y: number): void => { hx.strokeStyle = EDGE; hx.lineWidth = 3; hx.lineJoin = 'round'; hx.strokeText(text, x, y); hx.fillText(text, x, y); };
const DF = "'Barlow Condensed','Arial Narrow',sans-serif", UF = "'Barlow',sans-serif";

/** The foot of the big map, in the 40 px under it: what is chosen, and beside it which keys choose, set and close; where a screen is too narrow for both, those below it and smaller. */
export function mapFoot(hx: CanvasRenderingContext2D, w: number, h: number, name: string, help: string): void {
  const all = [name, help].filter(Boolean).join('   ·   '); hx.fillStyle = ACCENT; hx.textAlign = 'center'; hx.textBaseline = 'alphabetic'; hx.font = `italic 800 20px ${DF}`;
  if (!help || hx.measureText(all).width <= w - 24) { hx.fillText(all, w / 2, h - 16, w - 16); return; }
  hx.fillText(name, w / 2, h - 23, w - 16); hx.fillStyle = INK; hx.font = `600 13px ${UF}`; hx.fillText(help, w / 2, h - 7, w - 16);
}

/** how long (ms) the gear stays red after a press the car could not take */
export const REFUSED_MS = 220;
/** a gear press was just refused */
export function justRefused(s: Pick<HudState, 'now' | 'refusedAt'>): boolean {
  if (s.refusedAt == null) return false;
  const d = (s.now ?? (typeof performance !== 'undefined' ? performance.now() : 0)) - s.refusedAt; return d >= 0 && d < REFUSED_MS;
}
/** the nitrous bar's colour: bright while it pushes, dim once the bottle ran out, until it can fire again */
export function nosColour(V: Vehicle): string { return V.nosDry ? DIM : V.nosOn ? ACCENT_HI : ACCENT; }

/** what the gear reads: R going backwards, D in a car with one gear (an electric one), else its number */
export const gearText = (V: Vehicle): string => V.gear === -1 ? 'R' : V.P.gears.length === 1 ? 'D' : String(V.gear);
/** how far apart a rev counter's numbers stand: a motor turns so fast that one for every thousand would run together */
const revStep = (maxR: number): number => maxR > 12000 ? 2000 : 1000;

export const kmhOf = (V: Vehicle): number => Math.abs(V.u) * 3.6;
export const spdNum = (kmh: number, units: 'kmh' | 'mph'): number => Math.round(units === 'mph' ? kmh * .6214 : kmh);
export const spdUnit = (units: 'kmh' | 'mph'): string => units === 'mph' ? 'MPH' : 'KM/H';
export const distStr = (m: number, units: 'kmh' | 'mph'): string => units === 'mph' ? Math.round(m * 3.281) + ' ft' : Math.round(m) + ' m';
export const moneyStr = (n: number): string => '$' + Math.round(n).toLocaleString('en-US');
export const fmtT = (s: number | null | undefined): string => s == null || !isFinite(s) ? '--' : fmtTime(s);
/** Night Tuner cleared the GPS inside 14 m of its target; the HUD does not mutate state, so the caller checks this. */
export const gpsReached = (PV: Vehicle, gps: HudGps): boolean => Math.hypot(PV.x - gps.target[0], PV.z - gps.target[1]) < NEAR_M;

type Fonts = { tick: string; speed: string; unit: string; gear: string; boost: string; nos: string; shift: string; cash: string; big: string; sub: string; driftCur: string };
const fontsFor = (small: boolean): Fonts => {
  const R = small ? 56 : 100;
  return {
    tick: `italic 800 ${R * .16}px ${DF}`, speed: `italic 900 ${R * .46}px ${DF}`, unit: `700 ${R * .12}px ${UF}`, gear: `italic 900 ${R * .26}px ${DF}`, boost: `700 ${R * .1}px ${UF}`,
    nos: `italic 800 ${small ? 12 : 15}px ${DF}`, shift: `italic 900 ${small ? 16 : 22}px ${DF}`, cash: `italic 800 ${small ? 22 : 28}px ${DF}`,
    big: `italic 900 ${small ? 34 : 46}px ${DF}`, sub: `700 ${small ? 11 : 13}px ${UF}`, driftCur: `italic 900 ${small ? 26 : 34}px ${DF}`,
  };
};
const FONTS: Record<'s' | 'l', Fonts> = { s: fontsFor(true), l: fontsFor(false) };
const F_OUT = `700 12px ${UF}`, F_DRAG_T = `700 10px ${UF}`, F_DRAG_BIG = `italic 900 44px ${DF}`, F_DRAG_BIG_S = `italic 900 28px ${DF}`, F_DRAG_SUB = `700 11px ${UF}`, F_DRAG_MSG = `italic 800 14px ${DF}`;
/** how far the arrow turns for a sprint's next bend (radians): the tighter, the further round */
const CUE_TURN: Record<BendCue['word'], number> = { tight: 1.9, bend: 1.35, fast: .7 };
/** the minimap draws road segments with an end within this many metres of the player */
export const MINIMAP_ROAD_M = 600;
/** Add a polyline to the current path, only the segments with an end within `r` m of (cx, cz); a skipped stretch starts a new sub-path. */
export function nearPolyline(g: CanvasRenderingContext2D, pts: readonly (readonly [number, number])[], loop: boolean, cx: number, cz: number, r: number): void {
  const n = pts.length, r2 = r * r;
  const near = (p: readonly [number, number]) => { const dx = p[0] - cx, dz = p[1] - cz; return dx * dx + dz * dz <= r2; };
  let pen = false, prevNear = false, all = true;
  for (let i = 0; i < n; i++) {
    const p = pts[i], on = near(p); if (!on) all = false;
    if (i > 0 && (on || prevNear)) { if (!pen) g.moveTo(pts[i - 1][0], pts[i - 1][1]); g.lineTo(p[0], p[1]); pen = true; }
    else pen = false;
    prevNear = on;
  }
  if (!loop || n < 2) return;
  if (all) g.closePath();
  else if (prevNear || near(pts[0])) { g.moveTo(pts[n - 1][0], pts[n - 1][1]); g.lineTo(pts[0][0], pts[0][1]); }
}

/** What leads the player in an outrun: a point 40 m on along the agreed road from where they are on it, and the metres left to its
 *  finish; off the road (toGo null) the seconds left to get back. */
const wayOf = (o: Outrun, lang: Lang = 'en'): { x: number; z: number; label: string; toGo: number | null } => {
  const at = o.at ?? o.A.s, q = routePoint(o.route, Math.min(o.finish, at + 40)), back = backIn(o);
  return { x: q.x, z: q.z, label: back === null ? t(lang, 'outrun.finish') : t(lang, 'outrun.back').replace('{n}', String(back)), toGo: back === null ? Math.max(0, o.finish - at) : null };
};
/** What is left of an outrun's road to its finish, from where the player is on it: the line on the ground, for the minimap. */
const roadLeft = ({ route: r, at, A, finish }: Outrun): [number, number][] => { const s = at ?? A.s, a = routePoint(r, s), e = routePoint(r, finish); return [[a.x, a.z], ...r.pts.filter((_, i) => r.cum[i] > s && r.cum[i] < finish), [e.x, e.z]]; };

export class Hud {
  private readonly hx: CanvasRenderingContext2D | null;
  private HW = 0; private HH = 0; private HD = 1;
  private insB = 0; private insT = 0; private offT = 0; // offT: how far down the page the canvas starts

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.hx = canvas.getContext('2d');
    this.resize();
  }

  /** Match the backing store to the canvas's CSS size and the device pixel ratio (call on window resize). */
  resize(): void {
    const g = globalThis as unknown as { devicePixelRatio?: number; innerWidth?: number; innerHeight?: number; getComputedStyle?: (e: Element) => CSSStyleDeclaration; document?: Document };
    const w = this.canvas.clientWidth || g.innerWidth || 800, h = this.canvas.clientHeight || g.innerHeight || 600;
    this.HD = Math.min(2, g.devicePixelRatio || 1); this.HW = w; this.HH = h;
    this.canvas.width = Math.round(w * this.HD); this.canvas.height = Math.round(h * this.HD);
    try {
      if (g.getComputedStyle && g.document) { const cs = g.getComputedStyle(g.document.documentElement); this.insB = parseFloat(cs.paddingBottom) || 0; this.insT = parseFloat(cs.paddingTop) || 0; }
    } catch { this.insB = this.insT = 0; }
    try { this.offT = this.canvas.getBoundingClientRect?.().top || 0; } catch { this.offT = 0; }
  }

  /** The canvas as a camera's picture falls on it: its size, and how far down the page its top is (px). */
  get view(): { w: number; h: number; top: number } { return { w: this.HW, h: this.HH, top: this.offT }; }
  clear(): void { const hx = this.hx; if (!hx) return; hx.setTransform(this.HD, 0, 0, this.HD, 0, 0); hx.clearRect(0, 0, this.HW, this.HH); }

  draw(s: HudState): void {
    const hx = this.hx; if (!hx) return;
    const { HW, HH } = this; hx.setTransform(this.HD, 0, 0, this.HD, 0, 0); hx.clearRect(0, 0, HW, HH);
    if (s.labels?.length && s.district === 'strip') { hx.save(); drawLabels(hx, s.labels, s.small); hx.restore(); }
    const PV = s.PV, P0 = PV.P, small = s.small, strip = s.district === 'strip', a = strip ? s.event : null, outrun = strip ? s.outrun : null, units = s.units;
    const insB = this.insB, insT = this.insT, Fo = FONTS[small ? 's' : 'l'];
    const kmh = kmhOf(PV), rv = raceView(s);
    /* gauge cluster (a lap race draws its own dash) */
    const phone = small && !!s.touch; // a phone has the dash in every mode, not the dial
    const txt = HUD_TXT[s.lang ?? 'en'];
    const page: Page = { W: HW, H: HH + this.offT, top: this.offT, insT, insB }, ctl: Touch = { sticks: !!s.sticks, gears: !!s.gears, nos: s.holds ? !!s.holds[0] : P0.nos.cap > 0 && a?.type !== 'streetx', drift: s.holds ? !!s.holds[1] : a?.type !== 'drag', left: s.leftHanded }, hand = <T extends Box>(b: T): T => s.leftHanded ? { ...b, x: HW - b.x - b.w } : b; // the left-handed layout is the mirror image
    const R = small ? 56 : 100, cx = HW - R - (small ? 20 : 40), cy = HH - R - (small ? 22 : 34) - insB, P = PV.P, red = P.redline, maxR = Math.ceil((red + 800) / 1000) * 1000, rev = revStep(maxR);
    if (phone && !rv && a?.type !== 'drag') { const d = hand(dashBox(page, ctl)); hx.save(); drawDash(hx, s, { ...d, y: d.y - this.offT }, txt, true); hx.restore(); }
    else if (!(a && a.type === 'drag') && !rv) {
      hx.save(); hx.translate(cx, cy);
      hx.fillStyle = PANEL; hx.beginPath(); hx.arc(0, 0, R + 14, 0, Math.PI * 2); hx.fill(); hx.strokeStyle = LINE; hx.lineWidth = 1; hx.stroke(); // the panels' look
      const a0 = Math.PI * .75, a1 = Math.PI * 2.25, ang = (v: number) => a0 + (a1 - a0) * v / maxR;
      hx.lineWidth = R * .07; hx.strokeStyle = 'rgba(255,210,63,.15)'; hx.beginPath(); hx.arc(0, 0, R + 6, a0, a1); hx.stroke();
      if (P.nos.cap > 0) { hx.strokeStyle = nosColour(PV); hx.shadowColor = ACCENT; hx.shadowBlur = PV.nosOn ? 16 : PV.nosDry ? 0 : 6; hx.beginPath(); hx.arc(0, 0, R + 6, a0, a0 + (a1 - a0) * (PV.nos / P.nos.cap)); hx.stroke(); hx.shadowBlur = 0; }
      hx.lineWidth = R * .1; hx.strokeStyle = 'rgba(255,60,80,.7)'; hx.beginPath(); hx.arc(0, 0, R * .86, ang(red), ang(maxR)); hx.stroke();
      hx.font = Fo.tick; hx.textAlign = 'center'; hx.textBaseline = 'middle';
      for (let v = 0; v <= maxR; v += rev / 2) {
        const an = ang(v), big = v % rev === 0; const r1 = R * (big ? .72 : .78);
        hx.strokeStyle = v >= red ? RED : INK; hx.lineWidth = big ? 3 : 1.5; hx.beginPath(); hx.moveTo(Math.cos(an) * r1, Math.sin(an) * r1); hx.lineTo(Math.cos(an) * R * .86, Math.sin(an) * R * .86); hx.stroke();
        if (big) { hx.fillStyle = v >= red ? RED : INK; hx.fillText(String(v / 1000), Math.cos(an) * R * .56, Math.sin(an) * R * .56); }
      }
      const na = ang(Math.min(maxR, PV.rpm)); hx.strokeStyle = '#ff3b5c'; hx.lineWidth = 3; hx.shadowColor = '#ff3b5c'; hx.shadowBlur = 10; hx.beginPath(); hx.moveTo(-Math.cos(na) * R * .12, -Math.sin(na) * R * .12); hx.lineTo(Math.cos(na) * R * .84, Math.sin(na) * R * .84); hx.stroke(); hx.shadowBlur = 0;
      hx.fillStyle = '#0e1217'; hx.beginPath(); hx.arc(0, 0, R * .1, 0, 7); hx.fill();
      hx.fillStyle = '#fff'; hx.textAlign = 'center'; hx.textBaseline = 'alphabetic'; hx.font = Fo.speed; hx.fillText(String(spdNum(kmh, units)), 0, R * .6);
      hx.font = Fo.unit; hx.fillStyle = DIM; hx.fillText(spdUnit(units), 0, R * .78);
      hx.font = Fo.gear; hx.fillStyle = justRefused(s) ? RED : PV.gear === -1 ? GOLD : PV.shift > 0 ? DIM : ACCENT; hx.fillText(gearText(PV), 0, -R * .2);
      if (P.turbo) { hx.fillStyle = 'rgba(255,255,255,.12)'; hx.fillRect(-R * .4, R * .88, R * .8, 5); hx.fillStyle = BLUE; hx.fillRect(-R * .4, R * .88, R * .8 * PV.boost, 5); hx.fillStyle = DIM; hx.font = Fo.boost; hx.fillText(txt.boost, 0, R * .88 + 14); }
      hx.restore();
      if (s.tyres && !small) { hx.save(); drawTyrePanel(hx, s, cx - R - 14 - 12 - TYRES.w, cy + R + 14 - TYRES.h, txt); hx.restore(); } // left of the dial, on its foot
      if (P.nos.cap > 0) { hx.font = Fo.nos; hx.fillStyle = nosColour(PV); hx.textAlign = 'center'; hx.fillText(txt.nitrous, cx, cy - R - 24); }
      if (s.manual && PV.rpm > red * .9 && PV.gear < P.gears.length) { const now = s.now ?? (typeof performance !== 'undefined' ? performance.now() : 0); hx.font = Fo.shift; hx.fillStyle = Math.sin(now / 60) > 0 ? RED : '#fff'; hx.textAlign = 'center'; hx.fillText(txt.shift, cx, cy - R - (small ? 44 : 50)); }
    }
    if (!strip) return;
    /* a lap race: the tower, the lap timer, the lights, the dash and the car card; otherwise top-left cash / event info */
    const flush = phone && s.leftHanded, info = phone ? infoBox(page, ctl, !a ? 'free' : a.type === 'drift' ? 'drift' : 'drag') : null, ix = info?.x ?? 16, lx = flush ? HW - ix : small ? ix : 34, ty = info ? info.y - this.offT : (small ? 14 : 24) + insT;
    const cueAt = phone ? cueX(page, ctl, !!a) : HW / 2, mid = flush ? HW - cueAt : cueAt; // the arrow's row, and the running drift under it
    // a lap race lays its HUD out around the car panel (measured in page pixels, so less the canvas's own offset) and the
    // touch controls (hudLayout.ts: how far up each side they reach, and where the dash goes between or over them)
    const panelB = s.topInset ? s.topInset + 8 : 0;
    const flip = (l: RaceLayout) => s.leftHanded && phone ? mirrored(l, HW) : l;
    const lay = !rv ? null : flip(raceLayout(phone
      ? phoneRaceIn(page, ctl, { rows: rv.rows.length, laps: rv.laps, lapDone: rv.lapDone, panel: panelB ? { bottom: panelB, left: s.topPanelL ?? 0, right: s.topPanelR ?? 0 } : null })
      : { W: HW, H: HH, insT, insB, inset: Math.max(0, (s.topInset ?? 0) + 8 - this.offT), small, rows: rv.rows.length, laps: rv.laps, lapDone: rv.lapDone, cx: HW / 2, cy: HH - (small ? 60 : 80) - insB, leftTop: HH, rightTop: HH, colL: 0, colR: 0, panelL: s.topPanelR ? s.topPanelL : undefined, panelR: s.topPanelR || undefined }));
    if (rv && lay) drawRaceHud(hx, rv, s, lay);
    else { hx.textAlign = flush ? 'right' : 'left'; hx.textBaseline = 'top'; hx.font = Fo.cash; hx.fillStyle = GOLD; if (!(phone && a)) edged(hx, moneyStr(s.money), lx, ty); } // on a phone an event has the corner to itself
    if (!rv && a && (a.state === 'race' || a.state === 'done')) {
      const st = s.standings; let me = -1; for (let i = 0; i < st.length; i++) if (st[i].me) { me = i; break; }
      const pos = me + 1, y = ty + (phone ? 0 : small ? 30 : 38), n = Math.max(1, st.length);
      hx.font = Fo.big; hx.fillStyle = '#fff';
      if (a.type === 'drift') {
        const D = a.drift; hx.fillText(Math.round(D.score).toLocaleString('en-US'), lx, y);
        hx.font = Fo.sub; hx.fillStyle = DIM; hx.fillText(txt.driftScore + ' · ' + txt.pos + ' ' + pos + '/' + n + ' · ' + txt.lap + ' ' + Math.min(a.laps, a.pLap + 1) + '/' + a.laps, lx, y + (small ? 38 : 50));
        if (D.cur > 0) { hx.font = Fo.driftCur; hx.fillStyle = BLUE; hx.textAlign = 'center'; hx.fillText(Math.round(D.cur).toLocaleString('en-US') + (D.mult > 1 ? '  x' + D.mult : ''), mid, phone ? driftBox(page, ctl).y - this.offT : ty + (small ? 64 : 78)); }
      } else {
        hx.fillText(pos + '/' + n, lx, y);
        hx.font = Fo.sub; hx.fillStyle = DIM; const lapTxt = a.route.loop && a.type !== 'drag' ? txt.lap + ' ' + Math.min(a.laps, a.pLap + 1) + '/' + a.laps + ' · ' : ''; const rt = a.type === 'drag' ? a.drag.slip.rt : null, et = rt != null ? fmtT((a.pFt ?? a.time) - rt) : ''; hx.fillText(rt != null ? (phone ? et : txt.reaction + ' ' + rt.toFixed(3) + ' · ' + txt.elapsed + ' ' + et) : lapTxt + fmtT(a.time), lx, y + (small ? 38 : 50)); // a drag: how late the car left (on a phone the rev strip says it), and how long it has run since
        if (a.type !== 'drag' && st.length > 1 && me >= 0) { const lead = st[0].me ? st[1] : st[0]; const gap = (st[me].s ?? 0) - (lead.s ?? 0); hx.fillText((gap >= 0 ? '+' : '') + Math.round(gap) + ' m ' + (gap >= 0 ? txt.to2nd : txt.toLeader), lx, y + (small ? 54 : 70)); }
      }
    }
    hx.textAlign = 'left'; // the corner's text runs the other way for a left hand (flush); nothing after it does
    const barY = Math.max(ty + (small ? 4 : 10), s.topInset ? s.topInset + 22 - this.offT : 0); // 8 px under the car panel
    if (outrun) {
      // the lead. On a phone the way is in the same panel, as a second row would lie over the road ahead: the arrow with the
      // finish, or off the road, in red, how long is left to get back
      const o = outrun, b = phone ? outrunBox(page, (s.topInset ?? 0) + 8) : null, W = b && o.state === 'run' ? wayOf(o, s.lang) : null, w = small ? 200 : 300, x = b ? b.x + (W ? 34 : 21) : HW / 2 - w / 2, y = b ? b.y + 8 - this.offT : barY, g = clamp(o.gap / OUTRUN.LEAD, -1, 1);
      const lead = o.A.name.toUpperCase() + '  ' + (o.gap >= 0 ? '+' : '') + distStr(o.gap, units);
      if (b) panel(hx, b.x, b.y - this.offT, b.w, b.h); else panel(hx, x - 8, y - 6, w + 16, 34); hx.fillStyle = 'rgba(255,255,255,.12)'; hx.fillRect(x, y + 10, w, 8);
      hx.fillStyle = g >= 0 ? '#8cff5a' : '#ff4d5e'; hx.fillRect(x + w / 2, y + 10, g * w / 2, 8);
      if (W) { hx.save(); hx.translate(x - 17, y + 7); hx.rotate(PV.h - Math.atan2(W.x - PV.x, W.z - PV.z)); hx.scale(.75, .75); hx.fillStyle = ACCENT; hx.beginPath(); hx.moveTo(0, -16); hx.lineTo(11, 10); hx.lineTo(0, 4); hx.lineTo(-11, 10); hx.closePath(); hx.fill(); hx.restore(); }
      hx.font = F_OUT; hx.fillStyle = W && W.toGo === null ? '#ff4d5e' : '#fff';
      if (W && W.toGo !== null) { hx.fillText(lead, x, y - 4); const far = distStr(W.toGo, units), all = W.label + '  ' + far; hx.textAlign = 'right'; hx.fillText(hx.measureText(lead).width + hx.measureText(all).width + 10 > w ? far : all, x + w, y - 4); } // beside a long name the metres alone
      else { hx.textAlign = 'center'; hx.fillText(W ? W.label : txt.outrun + ' ' + lead, x + w / 2, y - 4); }
      hx.textAlign = 'left';
    }
    /* checkpoint / gps arrow */
    let tx = 0, tz = 0, label = '', has = false, toGo: number | null = null, turn: BendCue | null = null;
    const cue = s.best && a && !a.net && a.state === 'race' ? splitCue(a.splits.at, s.best, a.time - a.cutAt, a.type === 'drift') : null; // for 2.5 s after each checkpoint and sector: ahead of the best run, or behind it
    if (a && a.state === 'race' && a.type !== 'drag') {
      const n = a.route.cps.length, k = a.pCp % n, p = cpPoint(a.route, k); tx = p.x; tz = p.z; has = true;
      turn = a.type === 'sprint' && !a.wrongShown ? bendCue(a.route, a.pS) : null; // a sprint is one unknown road: the arrow reads the next bend, and after the last one the flag (to a car gone wrong, the way back to its gate)
      label = turn ? txt.bend[turn.word][turn.right ? 1 : 0] : k === 0 || (!a.route.loop && k === n - 1) ? txt.finishLine : txt.checkpoint; if (turn) toGo = turn.d;
    }
    else if (!a && outrun && outrun.state === 'run') { if (!phone) { const q = wayOf(outrun, s.lang); tx = q.x; tz = q.z; label = q.label; toGo = q.toGo; has = true; } } // (on a phone it is in the lead's panel)
    else if (!a && s.gps && !s.waits) { [tx, tz] = s.gps.aim ?? s.gps.target; toGo = s.gps.left ?? null; label = s.gpsLabel || s.gps.label; has = true; }
    if (has) {
      const inset = s.topInset ?? 0, row = phone && !lay ? cueY(page, !!a, outrun ? barY + 30 + this.offT : inset ? inset + 8 : 0) - this.offT : null, ay = lay ? lay.arrow.y : row ?? ty + (small ? 14 : 22) + inset, ly = lay ? lay.arrow.ly : row != null ? row + 4 : ty + (small ? 34 : 46) + inset;
      const dx = tx - PV.x, dz = tz - PV.z, dist = Math.hypot(dx, dz), an = turn ? (turn.right ? -1 : 1) * CUE_TURN[turn.word] : Math.atan2(dx, dz) - PV.h, k = lay?.cueIn || row != null ? .8 : 1;
      // in the bend there is no distance left to say; on a phone the arrow rides in the race timer's first row, with just the distance beside it, and outside a lap race has a row of its own
      const togo = turn && turn.d < 1 ? '' : distStr(toGo ?? dist, units), far = cue ? cue.txt : togo, text = lay?.cueIn || !label || (cue && !turn) ? far : [label, togo, cue?.txt].filter(Boolean).join(' · '); // (a sprint keeps its bend beside the difference)
      hx.font = Fo.sub; const ax = lay ? lay.arrow.x : row != null ? mid - (hx.measureText(text).width + 17) / 2 : mid;
      hx.save(); hx.translate(ax, ay); hx.rotate(-an); hx.scale(k, k); hx.fillStyle = ACCENT; hx.beginPath(); hx.moveTo(0, -16); hx.lineTo(11, 10); hx.lineTo(0, 4); hx.lineTo(-11, 10); hx.closePath(); if (!lay?.cueIn) { hx.strokeStyle = EDGE; hx.lineWidth = 3; hx.lineJoin = 'round'; hx.stroke(); } hx.fill(); hx.restore();
      hx.font = Fo.sub; hx.fillStyle = cue ? (cue.good ? '#8cff5a' : '#ff4d5e') : INK;
      if (lay?.cueIn || row != null) { hx.textAlign = 'left'; hx.textBaseline = 'alphabetic'; if (lay?.cueIn) hx.fillText(text, ax + 16, ly); else edged(hx, text, ax + 17, ly); }
      else { hx.textAlign = 'center'; edged(hx, text, ax, ly); }
      hx.textAlign = 'left';
    }
    /* drag: the start tree under the car panel, and the tach */
    const lamps = a && tree(a); if (lamps && !phone) drawTree(hx, lamps, HW / 2, Math.max(ty, (s.topInset ?? 0) + 8 - this.offT + (small ? 6 : 10)), small);
    if (a && a.type === 'drag') {
      const tb = phone ? hand(tachBox(page, ctl)) : null, w = tb ? tb.w - 28 : Math.min(HW - 40, 560), x = tb ? tb.x + 14 : HW / 2 - w / 2, y = tb ? tb.y + 28 - this.offT : HH - (small ? 70 : 90) - insB;
      panel(hx, x - 14, tb ? y - 28 : y - 54, w + 28, tb ? tb.h : 96); hx.textBaseline = 'alphabetic';
      const X = (r: number) => x + clamp(r / maxR, 0, 1) * w;
      hx.fillStyle = 'rgba(255,255,255,.1)'; hx.fillRect(x, y, w, 22);
      const shifts = P.gears.length > 1; if (shifts) { hx.fillStyle = 'rgba(140,255,90,.35)'; hx.fillRect(X(red * .9), y, X(red + 150) - X(red * .9), 22); }
      hx.fillStyle = 'rgba(255,60,80,.45)'; hx.fillRect(X(red + 150), y, X(maxR) - X(red + 150), 22);
      const frac = PV.rpm / maxR; const grd = hx.createLinearGradient(x, 0, x + w, 0); grd.addColorStop(0, BLUE); grd.addColorStop(.7, ACCENT); grd.addColorStop(1, '#ff3b5c'); hx.fillStyle = grd; hx.fillRect(x, y + 4, w * clamp(frac, 0, 1), 14);
      hx.font = F_DRAG_T; hx.textAlign = 'center'; const numbers = !tb || tb.h >= 68; // (a low page has no height for them)
      for (let r = 0; r <= maxR; r += rev) { hx.fillStyle = INK; hx.fillRect(X(r), tb ? y : y - 6, 1.5, tb ? 24 : 34); if (numbers) hx.fillText(String(r / 1000), X(r), y + (tb ? 36 : 40)); }
      const up = tb ? 6 : 14; hx.fillStyle = justRefused(s) ? RED : '#fff'; hx.font = tb ? F_DRAG_BIG_S : F_DRAG_BIG; hx.textAlign = 'left'; hx.fillText(gearText(PV), x, y - up);
      hx.textAlign = 'right'; const u = tb ? spdUnit(units) : spdUnit(units) + ' · ' + Math.round(PV.rpm) + ' RPM'; hx.font = F_DRAG_SUB; hx.fillStyle = DIM; hx.fillText(u, x + w, y - (tb ? up : 2));
      hx.font = tb ? F_DRAG_BIG_S : F_DRAG_BIG; hx.fillStyle = '#fff'; hx.fillText(String(spdNum(kmh, units)), tb ? x + w - 30 : x + w, y - up);
      hx.textAlign = 'center'; hx.fillStyle = PV.perfectT > 0 ? '#8cff5a' : DIM; hx.font = F_DRAG_MSG; const rt = a.drag.slip.rt;
      const clear = (half: number) => Math.min(x + w / 2, x + w - 76 - half); // the middle of what is said over the strip: the strip's own, or further from the speed on a narrow one
      if (tb && lamps && rt == null) drawLamps(hx, lamps, clear(44), y - 14, 8, 24); // a phone's tree, until the car leaves; then how late it left, and the two hints in turn (a car with one gear has nothing to shift)
      else { const hint = PV.perfectT > 0 ? txt.perfect : tb ? (rt != null && a.time - rt < 3 ? txt.reaction + ' ' + rt.toFixed(3) : !shifts || rt != null && a.time - rt < 6 ? txt.laneTouch : txt.green) : (shifts ? txt.green + ' · ' : '') + (s.byTouch ?? s.touch ? txt.laneTouch : txt.laneKeys); hx.fillText(hint, tb ? clear(hx.measureText(hint).width / 2) : HW / 2, tb ? y - 9 : y - 20); }
      if (P.nos.cap > 0) { const ny = y + (tb ? 24 : 30); hx.fillStyle = 'rgba(255,210,63,.2)'; hx.fillRect(x, ny, w, 4); hx.fillStyle = nosColour(PV); hx.fillRect(x, ny, w * PV.nos / P.nos.cap, 4); } // (on a phone between the strip and its numbers)
      hx.textAlign = 'left';
    }
    /* minimap */
    // in the stick layout on a wide (landscape) phone the corner is above the steering stick: the map moves just right of it
    // a lap race places the map with the rest of its HUD (smaller where it has to be), or leaves it out: the map is the
    // last thing drawn, so leaving it out ends the frame. A lap race's map is its whole route, north up (drawRouteMap);
    // drag, drift and free roam keep the radar, which turns with the car
    if (lay && !lay.map) return;
    if (rv && lay?.map && a) { drawRouteMap(hx, a, PV, lay.map, small); return; }
    if (phone && a?.type === 'drag') return; // one straight line: nothing a radar would show
    const rd = phone && !lay ? radar(page, ctl, !!(a || outrun)) : null; if (phone && !lay && !rd) return;
    const mr0 = small ? 56 : 84, mr = lay?.map ? lay.map.r : rd ? rd.r : mr0;
    const mx = lay?.map ? lay.map.cx : rd ? (s.leftHanded ? HW - rd.cx : rd.cx) : mr + (small ? 16 : 34), my = lay?.map ? lay.map.cy : rd ? rd.cy - this.offT : small ? mr + 16 + insT + (a || outrun ? 74 : 50) : HH - mr - 34 - insB;
    hx.save(); hx.translate(mx, my); hx.beginPath(); hx.arc(0, 0, mr, 0, 7); hx.fillStyle = PANEL; hx.fill(); hx.clip();
    const sc = (small ? .3 : .4) * mr / mr0; hx.rotate(Math.PI + PV.h); hx.scale(sc, sc); hx.translate(-PV.x, -PV.z);
    hx.strokeStyle = 'rgba(150,170,200,.45)'; for (const rd of s.roads) { hx.lineWidth = rd.width * .8; hx.beginPath(); nearPolyline(hx, rd.pts, !!rd.loop, PV.x, PV.z, MINIMAP_ROAD_M); hx.stroke(); }
    if (a && a.type !== 'drag') { hx.strokeStyle = EV_COL[a.type]; hx.lineWidth = 6; hx.beginPath(); const pts = a.route.pts; for (let i = 0; i < pts.length; i++) i ? hx.lineTo(pts[i][0], pts[i][1]) : hx.moveTo(pts[i][0], pts[i][1]); if (a.route.loop) hx.closePath(); hx.stroke(); }
    const p = a ? null : outrun ? (outrun.state === 'run' ? roadLeft(outrun) : null) : s.gps?.path; // the way the arrow points
    if (p?.length) { hx.strokeStyle = ACCENT; hx.lineWidth = 7; hx.beginPath(); for (let i = 0; i < p.length; i++) i ? hx.lineTo(p[i][0], p[i][1]) : hx.moveTo(p[i][0], p[i][1]); hx.stroke(); }
    if (!a) { const stg = s.stage ?? Infinity; for (const m of s.markers) { if (m.ev.stage > stg) continue; hx.fillStyle = EV_COL[m.ev.type]; hx.beginPath(); hx.arc(m.x, m.z, 9, 0, 7); hx.fill(); } }
    for (const c of s.ais) { if (c.parked) continue; if (Math.abs(c.x - PV.x) > 400 || Math.abs(c.z - PV.z) > 400) continue; hx.fillStyle = c.kind === 'racer' ? CHROME : c.kind === 'rival' ? BLUE : '#ff6a6a'; hx.beginPath(); hx.arc(c.x, c.z, c.kind === 'traffic' ? 5 : 7, 0, 7); hx.fill(); }
    if (a && a.type === 'drag') for (const o of a.drag.ai) { hx.fillStyle = CHROME; hx.beginPath(); hx.arc(o.V.x, o.V.z, 7, 0, 7); hx.fill(); }
    hx.restore();
    hx.save(); hx.translate(mx, my); hx.fillStyle = ACCENT; hx.beginPath(); hx.moveTo(0, -9); hx.lineTo(6, 7); hx.lineTo(0, 3); hx.lineTo(-6, 7); hx.closePath(); hx.fill(); hx.strokeStyle = 'rgba(255,210,63,.5)'; hx.lineWidth = 2; hx.beginPath(); hx.arc(0, 0, mr, 0, 7); hx.stroke(); hx.restore();
  }
}
