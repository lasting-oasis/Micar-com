/* The tyres on the HUD: four of them as they stand under the car, each in the colour of its tread's temperature (blue cold, green at its best,
   amber hot, red over it), as full as it has life left, with the disc beside it lit once its brake fades. On a desk with the degrees; on a phone
   the colours alone, in the dash. The new physics only: the old one's tyres have no temperature. No THREE, no DOM but the canvas it is given. */
import { clamp } from './physics';

/** The car's tyres and brakes as the physics holds them, read in place: front left, front right, rear left, rear right. Temperatures in C, life 1 (new) to 0. */
export type TyreView = { temp: ArrayLike<number>; life: ArrayLike<number>; brake: ArrayLike<number>; /** front, rear: a tyre's best temperature, and how far from it a step of the scale is */ best: readonly [number, number]; spread: readonly [number, number]; /** where a brake starts to fade */ fade: number };

/** The scale, by how many spreads the tread is from its best: grip goes with the square of that (6% at one). */
const SCALE: readonly (readonly [at: number, r: number, g: number, b: number])[] = [[-1.5, 74, 134, 255], [-.9, 86, 196, 232], [-.5, 76, 217, 100], [.4, 76, 217, 100], [.8, 255, 190, 50], [1.4, 255, 66, 82]];
/** The colour of a tread at `temp`. */
export function tyreTint(temp: number, best: number, spread: number): string {
  const d = clamp((temp - best) / spread, SCALE[0][0], SCALE[SCALE.length - 1][0]); let i = 1; while (i < SCALE.length - 1 && d > SCALE[i][0]) i++;
  const a = SCALE[i - 1], b = SCALE[i], k = (d - a[0]) / (b[0] - a[0]), at = (n: 1 | 2 | 3): number => Math.round(a[n] + (b[n] - a[n]) * k); return `rgb(${at(1)},${at(2)},${at(3)})`;
}
/** The disc's colour: nothing to say below where it fades, then amber to red over the next 150 degrees. */
export const discTint = (temp: number, fade: number): string => temp <= fade ? 'rgba(255,255,255,.16)' : `rgb(255,${Math.round(190 - 124 * clamp((temp - fade) / 150, 0, 1))},60)`;
export const degrees = (c: number, units: 'kmh' | 'mph'): string => Math.round(units === 'mph' ? c * 1.8 + 32 : c) + '°';

/** Four treads in a w x h box, discs on their inner sides; `txt` writes each one's degrees on its outer side. */
export function drawTyres(hx: CanvasRenderingContext2D, v: TyreView, x: number, y: number, w: number, h: number, txt?: { font: string; ink: string; units: 'kmh' | 'mph' }): void {
  const out = txt ? 27 : 0, disc = txt ? 3 : 2, tw = txt ? 13 : Math.min(8, (w - 2 * disc - 5) / 2), gap = txt ? 8 : 4, th = (h - gap) / 2;
  for (let i = 0; i < 4; i++) {
    const right = i % 2 === 1, axle = i < 2 ? 0 : 1, tx = right ? x + w - out - tw : x + out, ty = y + axle * (th + gap), life = clamp(v.life[i], 0, 1);
    hx.fillStyle = 'rgba(255,255,255,.14)'; hx.fillRect(tx, ty, tw, th);
    hx.fillStyle = tyreTint(v.temp[i], v.best[axle], v.spread[axle]); hx.fillRect(tx, ty + th * (1 - life), tw, th * life);
    hx.fillStyle = discTint(v.brake[i], v.fade); hx.fillRect(right ? tx - disc - 1 : tx + tw + 1, ty + th * .2, disc, th * .6);
    if (txt) { hx.font = txt.font; hx.fillStyle = txt.ink; hx.textBaseline = 'middle'; hx.textAlign = right ? 'left' : 'right'; hx.fillText(degrees(v.temp[i], txt.units), right ? tx + tw + 4 : tx - 4, ty + th / 2 + .5); }
  }
}
