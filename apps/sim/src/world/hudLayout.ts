// Where everything on the driving screen sits on a phone, as plain rectangles in page pixels. Pure: no DOM, no canvas.
// The touch controls (TouchSticks.tsx, DriveLayer.tsx) take their sizes from TC, the canvas HUD (hud.ts) and the
// messages (DriveLayer.tsx) their places from the functions, and hudLayout.test.ts checks every combination of phone,
// build, hand and event: nothing may cover the road ahead (centreRegion), and nothing may cover anything else.
// Every function lays out for a right-handed driver; the left-handed layout is its mirror image (mirror, mirrored).
// No runtime import here, so App's own bundle can take FUEL_LOW and messageFoot without the drawing code.
import type { Box, RaceLayout, RaceLayoutIn } from './raceHud';

/** the HUD canvas starts this far down the page (DriveLayer's top-16), under the top bar */
export const HUD_TOP = 64;
/** % of the tank at and under which the fuel shows during an event: the gauge's red, and at least one more lap of the
 *  longest circuit (Ardennes, 6.97 km: 18 % at 35 m/s with the throttle down all the way) */
export const FUEL_LOW = 20;
/** a page at least this wide is a phone on its side: the dash and the messages go between the thumbs */
export const WIDE = 560;
/** the touch controls (px): the stick, its margins, the rows above it, the gear taps, the old round buttons */
export const TC = { stick: 140, side: 20, bottom: 24, row: 12, hold: 56, tapW: 56, tapH: 48, gap: 10, old: 68, oldSide: 16, driftGrow: 1.35, col: 168 } as const;
export const DASH = { w: 210, h: 70, min: 170 } as const;
export const MESSAGE_H = 42;

/** the page (px) and its safe-area insets; top: where the HUD canvas starts on it (HUD_TOP in the app) */
export type Page = { W: number; H: number; top?: number; insT?: number; insB?: number; insL?: number; insR?: number };
/** the first usable line of the HUD canvas, on the page */
const head = (p: Page) => (p.top ?? HUD_TOP) + (p.insT ?? 0);
/** what the car and the options put on the screen: nos (a bottle is fitted), drift (not in a drag), left (left-handed) */
export type Touch = { sticks: boolean; gears: boolean; nos: boolean; drift: boolean; left?: boolean };
export type Part = { id: string; b: Box };

export const mirror = (b: Box, W: number): Box => ({ ...b, x: W - b.x - b.w });
export const hits = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** The road ahead, which nothing may cover: from the horizon of a car at rest (.408 of the page's height with the chase
 *  camera, 6 m back and 2 m up at 62 degrees) down to the road 10 m in front of the car (.516), as wide as a corner's
 *  apex swings (.43 of the height each side of the middle: 55 m ahead on a bend of 50 m; the whole width in portrait). */
export function centreRegion(p: Page): Box {
  const hw = Math.min(p.W / 2, .43 * p.H);
  return { x: p.W / 2 - hw, y: .408 * p.H, w: 2 * hw, h: .108 * p.H };
}

/** How far up from the bottom of the page each side's controls reach: the wheel's side and the pedals' side. */
export function touchReach(p: Page, c: Touch): { wheel: number; pedals: number } {
  const ins = (p.insB ?? 0) + TC.bottom;
  if (c.sticks) return { wheel: ins + TC.stick + (c.gears ? TC.row + TC.tapH : 0), pedals: ins + TC.stick + (c.nos || c.drift ? TC.row + TC.hold : 0) };
  const rows = 1 + (c.nos || c.drift ? 1 : 0) + (c.gears ? 1 : 0);
  return { wheel: ins + TC.old, pedals: ins + TC.old * rows + TC.gap * (rows - 1) };
}

/** Every touch control's box, as TouchSticks and DriveLayer lay them out. */
export function touchBoxes(p: Page, c: Touch): Part[] {
  const T = TC, foot = p.H - (p.insB ?? 0) - T.bottom, out: Part[] = [];
  if (c.sticks) {
    const wx = Math.max(T.side, ((c.left ? p.insR : p.insL) ?? 0) + 12), gx = p.W - Math.max(T.side, ((c.left ? p.insL : p.insR) ?? 0) + 12) - T.stick, y = foot - T.stick;
    out.push({ id: 'steer', b: { x: wx, y, w: T.stick, h: T.stick } }, { id: 'pedal', b: { x: gx, y, w: T.stick, h: T.stick } });
    if (c.gears) for (const [i, id] of ['gearDn', 'gearUp'].entries()) out.push({ id, b: { x: wx + i * (T.tapW + T.gap), y: y - T.row - T.tapH, w: T.tapW, h: T.tapH } });
    const hy = y - T.row - T.hold, nw = c.drift ? (T.stick - T.gap) / (1 + T.driftGrow) : T.stick, dx = c.nos ? nw + T.gap : 0;
    if (c.nos) out.push({ id: 'nos', b: { x: gx, y: hy, w: nw, h: T.hold } });
    if (c.drift) out.push({ id: 'drift', b: { x: gx + dx, y: hy, w: T.stick - dx, h: T.hold } });
    return c.left ? out.map(o => ({ ...o, b: mirror(o.b, p.W) })) : out;
  }
  const b = T.old, g = T.gap, y = foot - b, blk = 2 * b + g, px = p.W - T.oldSide - blk, up = c.nos || c.drift ? 2 : 1;
  const at = (id: string, x: number, col: number, row: number) => out.push({ id, b: { x: x + col * (b + g), y: y - row * (b + g), w: b, h: b } });
  at('gas', px, 1, 0); at('brake', px, 0, 0); if (c.drift) at('ebrake', px, 1, 1); if (c.nos) at('nos', px, 0, 1);
  if (c.gears) { at('gearUp', px, 1, up); at('gearDn', px, 0, up); }
  if (c.left) out.forEach(o => { o.b = mirror(o.b, p.W); });
  const sx = c.left ? px : T.oldSide; at('left', sx, 0, 0); at('right', sx, 1, 0); // ◀ stays left of ▶ in either hand
  return out;
}

/** The dash, in every mode: on its side at the bottom edge between the thumbs, under the car's rear bumper; upright over
 *  the wheel's controls, beside the pedals' (or over both, on a page too narrow for DASH.min of it there). */
export function dashBox(p: Page, c: Touch): Box {
  if (p.W >= WIDE) return { x: p.W / 2 - DASH.w / 2, y: p.H - (p.insB ?? 0) - 8 - DASH.h, w: DASH.w, h: DASH.h };
  const { wheel, pedals } = touchReach(p, c), w = Math.min(DASH.w, p.W - TC.col - 6 - 8), beside = w >= DASH.min;
  return { x: 8, y: p.H - (beside ? wheel + 8 : Math.max(wheel, pedals) + 6) - DASH.h, w: beside ? w : DASH.w, h: DASH.h };
}

/** Where the messages go (the banners, and the Enter prompt while there is no banner): their bottom edge's distance from
 *  the bottom of the page. Just over the dash (`dash` false: a drag has none), and upright over both columns of controls;
 *  but never up on the road ahead: a short phone with the gear buttons has them over the dash for their 1.6 s instead. */
export function messageFoot(p: Page, c: Touch, dash = true): number {
  const { wheel, pedals } = touchReach(p, c), d = dash ? p.H - dashBox(p, c).y : 0, road = centreRegion(p);
  return Math.min(4 + Math.max(d, p.W >= WIDE ? 0 : Math.max(wheel, pedals)), Math.floor(p.H - road.y - road.h - 4 - MESSAGE_H));
}

/** The messages' box: up to 460 px across, between the thumbs on a phone on its side. */
export function messageBox(p: Page, c: Touch, dash = true): Box {
  const w = Math.min(p.W >= WIDE ? p.W - 2 * 176 : p.W - 24, 460);
  return { x: p.W / 2 - w / 2, y: p.H - messageFoot(p, c, dash) - MESSAGE_H, w, h: MESSAGE_H };
}

/** What the race asks for, on its grid: the distance of its bottom edge from the bottom of the page. A lap race counts with
 *  its lights, so the line has the messages' own place; a drag or a drift counts 3, 2, 1 there, so it goes in a row over
 *  them. null where that would be on the road ahead or over the dash (short upright phones): the menu has said it already. */
export const GOAL_H = 32;
export function goalFoot(p: Page, c: Touch, event: 'lap' | 'drift' | 'drag'): number | null {
  const foot = messageFoot(p, c, event !== 'drag'), road = centreRegion(p);
  if (event === 'lap') return p.H - foot <= dashBox(p, c).y ? foot : null;
  const up = foot + MESSAGE_H + 4; return p.H - up - GOAL_H >= road.y + road.h ? up : null;
}

/** Where a drift's score and a drag's place start, from the wheel's side: the corner, or beside the gear taps when they
 *  reach up into it (a short phone on its side). */
export const infoX = (p: Page, c: Touch): number => (p.W >= WIDE && p.H - touchReach(p, c).wheel < head(p) + 68 ? TC.col + 6 : 16);

/** The low-fuel chip during an event: in the top bar, right of the MiCar link. */
export const fuelChip = (p: Page): Box => ({ x: 84 + (p.insL ?? 0), y: 19 + (p.insT ?? 0), w: 64, h: 32 });

/** The drag's rev strip: over the horizon in the middle; upright under the place and the time. */
export function tachBox(p: Page): Box {
  const w = Math.min(p.W - 24, 328);
  return { x: p.W / 2 - w / 2, y: head(p) + (p.W >= WIDE ? 6 : 104), w, h: 68 };
}

/** The checkpoint or GPS arrow with its label beside it, outside a lap race (there it rides in the timer): one row,
 *  26 px high, under the fuel panel, and upright under an event's score; the middle of the row. */
export const cueY = (p: Page, event: boolean, panelBottom: number): number => Math.max(head(p) + (event && p.W < WIDE ? 70 : 10), panelBottom + 4) + 13;

/** An outrun's one panel, in the arrow's place under App's car panel: the lead, with the arrow and the way to the finish in it. A row
 *  for each would end over the road ahead on a phone on its side, and over the radar upright. */
export const outrunBox = (p: Page, panelBottom: number): Box => ({ x: p.W / 2 - 121, y: cueY(p, false, panelBottom) - 13, w: 242, h: 30 });

/** The turning radar (free roam, a drift event): on its side at the top over the pedals when 28 px or more fit there,
 *  else (and upright) under the cash or the score, above the road ahead; null when neither has room. A drag has none:
 *  it is one straight line. */
export function radar(p: Page, c: Touch, event: boolean): { cx: number; cy: number; r: number } | null {
  const top = head(p) + 10, { wheel, pedals } = touchReach(p, c), wide = p.W >= WIDE, y = wide ? top + (event ? 60 : 34) : cueY(p, event, event ? 0 : 101) + 19;
  const fit = (from: number, to: number) => Math.min(56, Math.floor((to - from - 6) / 2)), a = wide ? fit(top, p.H - pedals) : 0, b = fit(y, wide ? p.H - wheel : centreRegion(p).y);
  return a >= 28 ? { cx: p.W - 12 - a, cy: top + a, r: a } : b >= 28 ? { cx: 16 + b, cy: y + b, r: b } : null;
}

/** What a phone's lap-race HUD is laid out around (raceLayout's input, in the canvas's own pixels). `panel`: App's car
 *  panel, when it shows (page pixels). */
export function phoneRaceIn(p: Page, c: Touch, s: { rows: number; laps: boolean; lapDone: boolean; panel?: { bottom: number; left: number; right: number } | null }): RaceLayoutIn {
  const up = p.top ?? HUD_TOP, H = p.H - up, { wheel, pedals } = touchReach(p, c), d = dashBox(p, c), q = s.panel, road = centreRegion(p);
  // the tower (208 px across) ends over the road ahead, and over the messages, where it would reach into them: it drops
  // rows, never the player's
  const m = messageBox(p, c), floor = Math.min(H - wheel, road.x < 208 ? road.y - up + 6 : Infinity, m.x < 208 ? m.y - up : Infinity);
  return { W: p.W, H, insT: p.insT ?? 0, insB: p.insB ?? 0, inset: q ? Math.max(0, q.bottom - up) : 0, small: true, rows: s.rows, laps: s.laps, lapDone: s.lapDone, cx: d.x + d.w / 2, cy: d.y + d.h / 2 - up, leftTop: floor, rightTop: H - pedals, colL: TC.col, colR: TC.col, roadTop: road.y - up, ...(q ? { panelL: q.left, panelR: q.right } : {}) };
}

/** A race layout for a left-handed driver: every box mirrored, the arrow still at the left of the timer's first row. */
export function mirrored(l: RaceLayout, W: number): RaceLayout {
  const m = (b: Box) => mirror(b, W), timer = m(l.timer);
  return { ...l, tower: l.tower && m(l.tower), timer, lights: m(l.lights), dash: m(l.dash), card: l.card && m(l.card), arrow: { ...l.arrow, x: timer.x + l.arrow.x - l.timer.x }, map: l.map && { ...l.map, cx: W - l.map.cx } };
}

export type Scene = { event: 'free' | 'lap' | 'drift' | 'drag'; outrun?: boolean; count?: boolean; fuel?: number; banner?: boolean; prompt?: boolean; /** the goal's line, on the grid */ goal?: boolean };
/** Everything on a phone's screen while driving, for the layout test and the browser check (which compares these boxes
 *  with the page's). `lay`: the lap race's layout, raceLayout(phoneRaceIn(...)). */
export function phoneHud(p: Page, c: Touch, s: Scene, lay?: RaceLayout): Part[] {
  const out: Part[] = [], iT = p.insT ?? 0, live = s.event !== 'free', add = (id: string, b: Box | null | undefined, dy = 0) => { if (b) out.push({ id, b: { ...b, y: b.y + dy } }); };
  const disc = (m: { cx: number; cy: number; r: number } | null | undefined): Box | null => m ? { x: m.cx - m.r, y: m.cy - m.r, w: 2 * m.r, h: 2 * m.r } : null;
  if (s.event === 'lap' && lay) { add('tower', lay.tower, HUD_TOP); add(s.count ? 'lights' : 'timer', s.count ? lay.lights : lay.timer, HUD_TOP); add('dash', lay.dash, HUD_TOP); add('map', disc(lay.map), HUD_TOP); }
  else {
    add('info', { x: live ? infoX(p, c) : 16, y: 78 + iT, w: s.event === 'drift' ? 152 : live ? 80 : 60, h: live ? 50 : 22 }); // the score or the place, or the cash
    if (s.event === 'drag') add('tach', tachBox(p)); // its start tree and the reaction are in it
    else { add('dash', dashBox(p, c)); add('map', disc(radar(p, c, live))); if (s.outrun) add('lead', outrunBox(p, 101)); else add('cue', { x: p.W / 2 - (live ? 90 : 120), y: cueY(p, live, live ? 0 : 101) - 13, w: live ? 180 : 240, h: 26 }); }
  }
  if (c.left) out.forEach(o => { o.b = mirror(o.b, p.W); });
  out.push(...touchBoxes(p, c));
  add('brand', { x: 16, y: 16, w: 60, h: 38 }); // the top bar and the messages are the same in either hand
  for (let i = 0; i < (live ? 2 : 4); i++) add('top' + i, { x: p.W - 64 - i * 60, y: 16 + iT, w: 48, h: 48 });
  if (!live) add('fuel', { x: p.W / 2 - 76, y: 76, w: 152, h: 25 }); else if ((s.fuel ?? 100) <= FUEL_LOW) add('fuel', fuelChip(p));
  const msg = messageBox(p, c, s.event !== 'drag'); if (s.banner || s.prompt) add(s.banner ? 'banner' : 'prompt', msg);
  const goal = s.goal && s.event !== 'free' ? goalFoot(p, c, s.event) : null; if (goal != null) add('goal', { ...msg, y: p.H - goal - GOAL_H, h: GOAL_H });
  return out;
}
