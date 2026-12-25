/* The names over the other racers' cars in a race of people: the number on a chip in the car's colour, the name after it.
   They are painted on the HUD's canvas, so sixteen of them cost the 3D scene nothing (a sign each was a draw call each).
   Pure: the scene projects the places (it has the camera), the HUD gives the canvas. */
import { clamp } from './physics';

/** Another person's car: where it is (metres), their number (their grid place, 1 is pole), their name, the car's colour. */
export type LabelCar = { x: number; z: number; num: number; name: string; color: string; parked?: boolean };
/** A label's foot (canvas px), how large and how solid it is, and what it says; `name` is '' when only the number fits. */
export type Label = { x: number; y: number; scale: number; alpha: number; num: string; name: string; color: string };
/** A place on the canvas (px) and how far in front of the camera it is (metres); null behind it. */
export type Project = (x: number, y: number, z: number) => { x: number; y: number; depth: number } | null;

/** A name is shown to FAR_M, and gives way from FADE_M on; it is full size to FULL_M and never smaller than LEAST; it
 *  stands ROOF_M over the road (just over the tallest rental's roof). */
export const FAR_M = 150, FADE_M = 120, FULL_M = 30, LEAST = .55, ROOF_M = 1.9, NAME_CH = 12;
/** about how wide a digit and a letter are, a chip's margins and a label's height, px at full size: enough to keep two labels apart */
const DIGIT = 10, LETTER = 8, PAD = 8, TALL = 20;

const cut = (name: string): string => { const c = [...name]; return c.length > NAME_CH ? c.slice(0, NAME_CH - 1).join('').trimEnd() + '…' : name; };
/** The labels of a frame, the nearest first. One that would stand over a nearer one gives up its name, then its place. */
export function labelsFor(cars: readonly LabelCar[], project: Project, w: number, h: number): Label[] {
  const seen = cars.flatMap(c => { const p = c.parked ? null : project(c.x, ROOF_M, c.z); return p && p.depth > 0 && p.depth <= FAR_M && p.x >= 0 && p.x <= w && p.y >= 0 && p.y <= h ? [{ c, p }] : []; }).sort((a, b) => a.p.depth - b.p.depth);
  const out: Label[] = [], taken: { l: number; r: number; t: number; b: number }[] = [];
  for (const { c, p } of seen) {
    const scale = clamp(FULL_M / p.depth, LEAST, 1), num = String(c.num);
    for (const name of [cut(c.name), '']) {
      const half = (num.length * DIGIT + PAD + (name ? [...name].length * LETTER + PAD : 0)) * scale / 2, box = { l: p.x - half, r: p.x + half, t: p.y - TALL * scale, b: p.y };
      if (taken.some(o => box.l < o.r && o.l < box.r && box.t < o.b && o.t < box.b)) continue;
      taken.push(box); out.push({ x: p.x, y: p.y, scale, alpha: clamp((FAR_M - p.depth) / (FAR_M - FADE_M), 0, 1), num, name, color: c.color }); break;
    }
  }
  return out;
}

const NIGHT = '#0e1217', INK = '#ffffff', EDGE = '#ffd23f', FACE = "'Barlow Condensed','Arial Narrow',sans-serif";
const lin = (hex: string, i: number): number => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; };
/** the ink that reads best on a chip of this colour */
const inkOn = (hex: string): string => .2126 * lin(hex, 1) + .7152 * lin(hex, 3) + .0722 * lin(hex, 5) > .19 ? NIGHT : INK;

/** Paint them: a night panel with a yellow edge, the farthest first so that a nearer one is never covered. */
export function drawLabels(hx: CanvasRenderingContext2D, labels: readonly Label[], small: boolean): void {
  if (!labels.length) return;
  hx.textAlign = 'left'; hx.textBaseline = 'middle'; hx.lineWidth = 1;
  for (let i = labels.length - 1; i >= 0; i--) {
    const L = labels[i], px = Math.round((small ? 13 : 15) * L.scale), h = Math.round(px * 1.35), pad = Math.max(2, Math.round(px * .27));
    hx.globalAlpha = L.alpha; hx.font = `italic 800 ${px}px ${FACE}`;
    const chip = Math.ceil(hx.measureText(L.num).width) + pad * 2, w = chip + (L.name ? Math.ceil(hx.measureText(L.name).width) + pad * 2 : 0), x = Math.round(L.x - w / 2), y = Math.round(L.y - h), mid = y + h / 2 + 1;
    hx.fillStyle = NIGHT; hx.fillRect(x, y, w, h); hx.fillStyle = L.color; hx.fillRect(x, y, chip, h);
    hx.fillStyle = inkOn(L.color); hx.fillText(L.num, x + pad, mid);
    if (L.name) { hx.fillStyle = INK; hx.fillText(L.name, x + chip + pad, mid); }
    hx.strokeStyle = EDGE; hx.strokeRect(x + .5, y + .5, w - 1, h - 1);
  }
  hx.globalAlpha = 1;
}
