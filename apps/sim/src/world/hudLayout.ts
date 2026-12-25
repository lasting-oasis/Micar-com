// Where everything on the driving screen sits on a phone, as plain rectangles in page pixels. Pure: no DOM, no canvas.
// The touch controls (TouchSticks.tsx, DriveLayer.tsx) take their sizes from TC, the canvas HUD (hud.ts) and the
// messages (DriveLayer.tsx) their places from the functions, and hudLayout.test.ts checks every combination of phone,
// build, hand and event: nothing may cover the road ahead (centreRegion), and nothing may cover anything else.
// Every function lays out for a right-handed driver; the left-handed layout is its mirror image (mirror, mirrored).
// No runtime import here, so App's own bundle can take what it places by it without the drawing code.
import type { Box, RaceLayout, RaceLayoutIn } from './raceHud';

/** the HUD canvas starts this far down the page (DriveLayer's top-16), under the top bar */
export const HUD_TOP = 64;
/** % of the tank at and under which the fuel shows during an event: the gauge's red, and at least one more lap of the
 *  longest circuit (Ardennes, 6.97 km: 18 % at 35 m/s with the throttle down all the way) */
export const FUEL_LOW = 20;
/** % at and under which the tank is empty: the car stands, and a delivery is offered */
export const FUEL_OUT = 2;
/** a page at least this wide is a phone on its side: the dash and the messages go between the thumbs */
export const WIDE = 560;
/** the touch controls (px): the stick, its margins, the rows above it, the gear taps, the old round buttons (at most: oldSize) */
export const TC = { stick: 140, side: 20, bottom: 24, row: 12, hold: 56, tapW: 56, tapH: 48, gap: 10, old: 68, oldSide: 16, driftGrow: 1.35, col: 168 } as const;
/** low: the least height its two rows need; slim: about the height of one row (dashBox) */
export const DASH = { w: 210, h: 70, min: 170, low: 58, slim: 34 } as const;
/** a message's height, and on a page with no such line free between the road ahead and the controls (messageH) */
export const MESSAGE_H = 42, MESSAGE_LOW = 34;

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

/** The first line in use on the HUD canvas, under the top bar. A browser's own bars leave a phone on its side as few as 300 px:
 *  there all that is over the road ahead starts up to 8 px higher, so that a lap race's timer (64 px) ends above it. */
const firstLine = (p: Page): number => p.W < WIDE ? 10 : Math.max(2, Math.min(10, Math.floor(centreRegion(p).y - head(p) - 64)));

/** App's car panel (25 px while it is the fuel pill), and with it the arrow or an outrun's lead (30 px) under it: down to
 *  the road ahead at most. */
export const panelTop = (p: Page): number => (p.W < WIDE ? 76 : Math.max(HUD_TOP + 1, Math.min(76, Math.floor(centreRegion(p).y - 25 - 4 - 30))));

/** An old round button's size: smaller where three rows of them would reach the top bar, or upright leave no line for a message
 *  under the road ahead. */
export function oldSize(p: Page): number {
  const road = centreRegion(p), over = p.W >= WIDE ? HUD_TOP + (p.insT ?? 0) + 4 : road.y + road.h + 2 + MESSAGE_H;
  return Math.min(TC.old, Math.floor((p.H - (p.insB ?? 0) - TC.bottom - 2 * TC.gap - over) / 3));
}

/** How far up from the bottom of the page each side's controls reach: the wheel's side and the pedals' side. */
export function touchReach(p: Page, c: Touch): { wheel: number; pedals: number } {
  const ins = (p.insB ?? 0) + TC.bottom;
  if (c.sticks) return { wheel: ins + TC.stick + (c.gears ? TC.row + TC.tapH : 0), pedals: ins + TC.stick + (c.nos || c.drift ? TC.row + TC.hold : 0) };
  const rows = 1 + (c.nos || c.drift ? 1 : 0) + (c.gears ? 1 : 0), old = oldSize(p);
  return { wheel: ins + old, pedals: ins + old * rows + TC.gap * (rows - 1) };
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
  const b = oldSize(p), g = T.gap, y = foot - b, blk = 2 * b + g, px = p.W - T.oldSide - blk, up = c.nos || c.drift ? 2 : 1;
  const at = (id: string, x: number, col: number, row: number) => out.push({ id, b: { x: x + col * (b + g), y: y - row * (b + g), w: b, h: b } });
  at('gas', px, 1, 0); at('brake', px, 0, 0); if (c.drift) at('ebrake', px, 1, 1); if (c.nos) at('nos', px, 0, 1);
  if (c.gears) { at('gearUp', px, 1, up); at('gearDn', px, 0, up); }
  if (c.left) out.forEach(o => { o.b = mirror(o.b, p.W); });
  const sx = c.left ? px : T.oldSide; at('left', sx, 0, 0); at('right', sx, 1, 0); // ◀ stays left of ▶ in either hand
  return out;
}

/** A message's height on this page: the usual, or the lower one where the usual has no line of its own over the controls. */
export function messageH(p: Page, c: Touch): number {
  if (p.W >= WIDE) return MESSAGE_H;
  const { wheel, pedals } = touchReach(p, c), road = centreRegion(p); return p.H - Math.max(wheel, pedals) - road.y - road.h < MESSAGE_H + 1 ? MESSAGE_LOW : MESSAGE_H;
}
/** The highest a message may have its bottom edge (from the bottom of the page): just under the road ahead. */
const messageMost = (p: Page, c: Touch): number => { const road = centreRegion(p); return Math.floor(p.H - road.y - road.h - 1 - messageH(p, c)); };

/** The dash, in every mode: on its side at the bottom edge between the thumbs, under the car's rear bumper; upright over
 *  the wheel's controls, beside the pedals' (or over both, on a page too narrow for DASH.min of it there). Upright on a low
 *  page it gives up some of its height, so that a message has a line between it and the road ahead; and where the gear
 *  taps leave no room for its two rows it is one row (DASH.slim), and a message covers it for its moment. */
export function dashBox(p: Page, c: Touch): Box {
  if (p.W >= WIDE) return { x: p.W / 2 - DASH.w / 2, y: p.H - (p.insB ?? 0) - 8 - DASH.h, w: DASH.w, h: DASH.h };
  const { wheel, pedals } = touchReach(p, c), w = Math.min(DASH.w, p.W - TC.col - 6 - 8), beside = w >= DASH.min, road = centreRegion(p);
  const foot = beside ? wheel + 8 : Math.max(wheel, pedals) + 6, room = Math.floor(p.H - foot - road.y - road.h - 1), under = messageMost(p, c) - 2 - foot; // under the road ahead, and under a message there
  const h = under >= DASH.low ? Math.min(DASH.h, under) : room >= DASH.low ? Math.min(DASH.h, room) : Math.min(DASH.slim, room);
  return { x: 8, y: p.H - foot - h, w: beside ? w : DASH.w, h };
}

/** Where the messages go (the banners, and the Enter prompt while there is no banner): their bottom edge's distance from
 *  the bottom of the page. Just over the dash (`dash` false: a drag has none), and upright over both columns of controls;
 *  but never up on the road ahead: a short phone with the gear buttons has them over the dash for their 1.6 s instead. */
export function messageFoot(p: Page, c: Touch, dash = true): number {
  const { wheel, pedals } = touchReach(p, c), d = dash ? p.H - dashBox(p, c).y : 0;
  return Math.min(4 + Math.max(d, p.W >= WIDE ? 0 : Math.max(wheel, pedals)), messageMost(p, c));
}

/** The messages' box: up to 460 px across, between the thumbs on a phone on its side. */
export function messageBox(p: Page, c: Touch, dash = true): Box {
  const w = Math.min(p.W >= WIDE ? p.W - 2 * 176 : p.W - 24, 460), h = messageH(p, c);
  return { x: p.W / 2 - w / 2, y: p.H - messageFoot(p, c, dash) - h, w, h };
}
/** A message's type (px) by how many letters it has, so that it fits the box (6 px of which are its edge): one row up to 34; a whole
 *  sentence has two, each half as high as the box, however close that is: they are capitals. */
export function messageType(p: Page, c: Touch, letters: number): { size: number; row: number } {
  const h = messageH(p, c); return letters > 34 ? { size: 14, row: (h - 6) / 2 } : h < MESSAGE_H || letters > 22 ? { size: 18, row: 28 } : { size: 24, row: 32 };
}

/** What the race asks for, on its grid: the distance of its bottom edge from the bottom of the page. A lap race counts with
 *  its lights, so the line has the messages' own place; a drag or a drift counts 3, 2, 1 there, so it goes in a row over
 *  them, or on a low page on its side to the top, where a drift has nothing yet. null where that would be on the road ahead or
 *  over the dash (short upright phones): the menu has said it already. */
export const GOAL_H = 32;
export function goalFoot(p: Page, c: Touch, event: 'lap' | 'drift' | 'drag'): number | null {
  const foot = messageFoot(p, c, event !== 'drag'), road = centreRegion(p);
  if (event === 'lap') return p.H - foot <= dashBox(p, c).y ? foot : null;
  const up = foot + messageH(p, c) + 4; return p.H - up - GOAL_H >= road.y + road.h ? up : p.W >= WIDE && event === 'drift' ? p.H - head(p) - firstLine(p) - GOAL_H : null;
}

/** What stands on the wheel's side outside a lap race: the cash, a drift's score, a drag's place and time. In the corner, or
 *  beside the gear taps when they reach up into it (a short phone on its side). */
const INFO = { free: { w: 60, h: 22 }, drift: { w: 168, h: 50 }, drag: { w: 56, h: 50 } } as const;
export function infoBox(p: Page, c: Touch, event: keyof typeof INFO): Box {
  const { w, h } = INFO[event], y = head(p) + firstLine(p) + 4;
  return { x: p.W >= WIDE && p.H - touchReach(p, c).wheel < y + h + 4 ? TC.col + 6 : 16, y, w, h };
}

/** The low-fuel chip during an event: in the top bar, right of the MiCar link. */
export const fuelChip = (p: Page): Box => ({ x: 84 + (p.insL ?? 0), y: 19 + (p.insT ?? 0), w: 64, h: 32 });

/** The drag's rev strip: over the horizon in the middle; upright under the place and the time. Always above the road ahead:
 *  on a low page less high (its row of numbers goes), and right of the place and the time where they are in its row beside
 *  the gear taps, narrower only when it would reach the nitrous button there. */
export function tachBox(p: Page, c: Touch): Box {
  const road = centreRegion(p), full = Math.min(p.W - 24, 328);
  if (p.W < WIDE) return { x: p.W / 2 - full / 2, y: Math.min(head(p) + 104, Math.floor(road.y) - 4 - 68), w: full, h: 68 };
  const y = head(p) + Math.max(0, firstLine(p) - 4), h = Math.min(68, Math.floor(road.y - y)), info = infoBox(p, c, 'drag');
  const from = info.x > 16 ? info.x + info.w + 6 : 12, to = p.H - touchReach(p, c).pedals < y + h + 4 ? p.W - TC.col : p.W - 12, w = Math.min(full, to - from);
  return { x: Math.max(from, Math.min(to - w, p.W / 2 - w / 2)), y, w, h };
}

/** The checkpoint or GPS arrow with its label beside it, outside a lap race (there it rides in the timer): one row,
 *  26 px high, under the fuel panel, and upright under an event's score; the middle of the row. */
export const cueY = (p: Page, event: boolean, panelBottom: number): number => Math.max(head(p) + (event && p.W < WIDE ? 70 : firstLine(p)), panelBottom + 4) + 13;
/** The middle of that row, and of the drift that is running under it, across the page: right of a drift's score that stands
 *  beside the gear taps. */
export function cueX(p: Page, c: Touch, event: boolean): number { const i = infoBox(p, c, 'drift'); return Math.max(p.W / 2, event && p.W >= WIDE ? i.x + i.w + 6 + 90 : 0); }
/** What is waited for (a circuit), while the Enter button has the messages' place: in the arrow's row, which the HUD leaves free then. One row of 20 px in the messages' box. */
export const waitBox = (p: Page, panelBottom: number): Box => ({ x: p.W / 2 - 120, y: cueY(p, false, panelBottom) - 13, w: 240, h: 26 });
/** The controls line, for whoever holds a pad or has keys on a page of this size (8 s on getting in, free roam only): the most it may take, its type and rows, `pad` for its edges. Upright beside the round map under
 *  the arrow's row; on its side in the messages' place, growing upwards to the road ahead, while no message is there. */
export const HELP = { size: 12, row: 15, pad: 10 } as const;
export function helpBox(p: Page, c: Touch, panelBottom: number): Box {
  const road = centreRegion(p), m = messageBox(p, c), foot = m.y + m.h, h = Math.min(4 * HELP.row + HELP.pad, Math.floor(foot - road.y - road.h - 1)); if (p.W >= WIDE) return { x: m.x, y: foot - h, w: m.w, h };
  const map = radar(p, c, false), x = map ? map.cx + map.r + 8 : 12, y = cueY(p, false, panelBottom) + 21; return { x, y, w: p.W - 12 - x, h: Math.floor(road.y - 1 - y) };
}
/** The points of the drift that is running: under the arrow. */
export const driftBox = (p: Page, c: Touch): Box => ({ x: cueX(p, c, true) - 50, y: cueY(p, true, 0) + 17, w: 100, h: 24 });

/** An outrun's one panel, in the arrow's place under App's car panel: the lead, with the arrow and the way to the finish in it. A row
 *  for each would end over the road ahead on a phone on its side, and over the radar upright. */
export const outrunBox = (p: Page, panelBottom: number): Box => ({ x: p.W / 2 - 121, y: cueY(p, false, panelBottom) - 13, w: 242, h: 30 });

/** The turning radar (free roam, a drift event): on its side at the top over the pedals when 28 px or more fit there,
 *  else (and upright) under the cash or the score, above the road ahead; null when neither has room. A drag has none:
 *  it is one straight line. */
export function radar(p: Page, c: Touch, event: boolean): { cx: number; cy: number; r: number } | null {
  const top = head(p) + firstLine(p), { wheel, pedals } = touchReach(p, c), wide = p.W >= WIDE, y = wide ? top + (event ? 60 : 34) : cueY(p, event, event ? 0 : 101) + 19;
  const most = event && !wide ? Math.min(56, Math.floor((driftBox(p, c).x - 16) / 2)) : 56, fit = (from: number, to: number) => Math.min(most, Math.floor((to - from - 6) / 2)), a = wide ? fit(top, p.H - pedals) : 0, b = fit(y, wide ? p.H - wheel : centreRegion(p).y);
  return a >= 28 ? { cx: p.W - 12 - a, cy: top + a, r: a } : b >= 28 ? { cx: 16 + b, cy: y + b, r: b } : null;
}

/** What a phone's lap-race HUD is laid out around (raceLayout's input, in the canvas's own pixels). `panel`: App's car
 *  panel, when it shows (page pixels). */
export function phoneRaceIn(p: Page, c: Touch, s: { rows: number; laps: boolean; lapDone: boolean; panel?: { bottom: number; left: number; right: number } | null }): RaceLayoutIn {
  const up = p.top ?? HUD_TOP, H = p.H - up, { wheel, pedals } = touchReach(p, c), d = dashBox(p, c), q = s.panel, road = centreRegion(p);
  // the tower (208 px across) ends over the road ahead, and over the messages, where it would reach into them: it drops
  // rows, never the player's
  const m = messageBox(p, c), floor = Math.min(H - wheel, road.x < 208 ? road.y - up + 6 : Infinity, m.x < 208 ? m.y - up : Infinity);
  return { W: p.W, H, insT: p.insT ?? 0, insB: p.insB ?? 0, inset: q ? Math.max(0, q.bottom - up) : 0, small: true, top: firstLine(p), dashH: d.h, rows: s.rows, laps: s.laps, lapDone: s.lapDone, cx: d.x + d.w / 2, cy: d.y + d.h / 2 - up, leftTop: floor, rightTop: H - pedals, colL: TC.col, colR: TC.col, roadTop: road.y - up, ...(q ? { panelL: q.left, panelR: q.right } : {}) };
}

/** A race layout for a left-handed driver: every box mirrored, the arrow still at the left of the timer's first row. */
export function mirrored(l: RaceLayout, W: number): RaceLayout {
  const m = (b: Box) => mirror(b, W), timer = m(l.timer);
  return { ...l, tower: l.tower && m(l.tower), timer, lights: m(l.lights), dash: m(l.dash), card: l.card && m(l.card), arrow: { ...l.arrow, x: timer.x + l.arrow.x - l.timer.x }, map: l.map && { ...l.map, cx: W - l.map.cx } };
}

export type Scene = { event: 'free' | 'lap' | 'drift' | 'drag'; outrun?: boolean; count?: boolean; fuel?: number; banner?: boolean; prompt?: boolean; /** the goal's line, on the grid */ goal?: boolean; /** a race of people waits for the others: who is ready, as a message (DriveLayer) */ staging?: boolean; /** a circuit is on its way: a message too, and over the prompt in a ring */ loading?: boolean; /** the controls line, for a pad or keys */ help?: boolean };
/** Everything on a phone's screen while driving, for the layout test and the browser check (which compares these boxes
 *  with the page's). `lay`: the lap race's layout, raceLayout(phoneRaceIn(...)). */
export function phoneHud(p: Page, c: Touch, s: Scene, lay?: RaceLayout): Part[] {
  const out: Part[] = [], iT = p.insT ?? 0, live = s.event !== 'free', panel = panelTop(p) + 25, add = (id: string, b: Box | null | undefined, dy = 0) => { if (b) out.push({ id, b: { ...b, y: b.y + dy } }); };
  const said = s.banner ? 'banner' : s.staging ? 'staging' : s.prompt ? 'prompt' : s.loading ? 'loading' : '';
  const disc = (m: { cx: number; cy: number; r: number } | null | undefined): Box | null => m ? { x: m.cx - m.r, y: m.cy - m.r, w: 2 * m.r, h: 2 * m.r } : null;
  if (s.event === 'lap' && lay) { add('tower', lay.tower, HUD_TOP); add(s.count ? 'lights' : 'timer', s.count ? lay.lights : lay.timer, HUD_TOP); add('dash', lay.dash, HUD_TOP); add('map', disc(lay.map), HUD_TOP); }
  else {
    if (!s.count) add('info', infoBox(p, c, s.event === 'lap' ? 'free' : s.event)); // the score or the place, from the start on, or the cash
    if (s.event === 'drag') add('tach', tachBox(p, c)); // its start tree and the reaction are in it
    else {
      add('dash', dashBox(p, c)); add('map', disc(radar(p, c, live)));
      if (s.outrun) add('lead', outrunBox(p, panel)); else if (s.loading && s.prompt) add('wait', waitBox(p, panel)); else if (!s.count) { const w = live ? 180 : 240; add('cue', { x: cueX(p, c, live) - w / 2, y: cueY(p, live, live ? 0 : panel) - 13, w, h: 26 }); if (live) add('running', driftBox(p, c)); }
    }
  }
  if (s.help && !live && (p.W < WIDE || !said)) add('help', helpBox(p, c, panel));
  if (c.left) out.forEach(o => { o.b = mirror(o.b, p.W); });
  out.push(...touchBoxes(p, c));
  add('brand', { x: 16, y: 16, w: 60, h: 38 }); // the top bar and the messages are the same in either hand
  for (let i = 0; i < (live ? 2 : 4); i++) add('top' + i, { x: p.W - 64 - i * 60, y: 16 + iT, w: 48, h: 48 });
  if (!live) add('fuel', { x: p.W / 2 - 76, y: panelTop(p), w: 152, h: 25 }); else if ((s.fuel ?? 100) <= FUEL_LOW) add('fuel', fuelChip(p));
  const msg = messageBox(p, c, s.event !== 'drag'); if (said) add(said, msg);
  const goal = s.goal && s.event !== 'free' && !(s.event === 'lap' && (s.banner || s.staging)) ? goalFoot(p, c, s.event) : null; if (goal != null) add('goal', { ...msg, y: p.H - goal - GOAL_H, h: GOAL_H });
  return out;
}

/** Of the `places` the same words may go to, the first that covers nothing; else the one that covers least, of other `words` before of the `marks`. */
export function freest(places: readonly Box[], words: readonly Box[], marks: readonly Box[] = []): Box {
  const over = (a: number, w: number, b: number, v: number): number => Math.max(0, Math.min(a + w, b + v) - Math.max(a, b)), cover = (p: Box, all: readonly Box[]): number => all.reduce((s, t) => s + over(p.x, p.w, t.x, t.w) * over(p.y, p.h, t.y, t.h), 0);
  const cost = places.map(p => 1e3 * cover(p, words) + cover(p, marks)); return places[cost.indexOf(Math.min(...cost))];
}

/** Words side by side on the big map (each portal's name, and its list of races), their middles at `x`: `parts` joined on one line where that keeps `gap` clear of the next one's; of two that would meet
 *  the wider takes two lines, broken where they are shortest. `width`: of a line, in the units of `x`. */
export function sideBySide(row: readonly { x: number; parts: readonly string[] }[], join: string, width: (line: string) => number, gap: number): string[][] {
  const out = row.map(q => [q.parts.join(join)]), wide = (lines: string[]): number => Math.max(...lines.map(width)), meet = (i: number): boolean => (wide(out[i]) + wide(out[i + 1])) / 2 + gap > row[i + 1].x - row[i].x;
  for (;;) {
    const k = row.slice(1).flatMap((_, i) => meet(i) ? [i, i + 1] : []).filter(i => out[i].length < 2 && row[i].parts.length > 1).sort((a, b) => wide(out[b]) - wide(out[a]))[0]; if (k === undefined) return out;
    const p = row[k].parts; out[k] = p.slice(1).map((_, n) => [p.slice(0, n + 1).join(join) + join.trimEnd(), p.slice(n + 1).join(join)]).reduce((a, b) => wide(b) < wide(a) ? b : a);
  }
}
