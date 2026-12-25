// What the ground does to a tyre: one table of road surfaces and how each kind of tyre takes to them. The world says
// what lies under a wheel (SurfaceSample); the tyre says how it copes (TyreParams.wetGrip, looseGrip, snowGrip).
// The figures are the usual textbook bands for peak friction (dry asphalt 0.8 to 0.95 on a touring tyre, wet asphalt
// 0.5 to 0.7, gravel 0.55 to 0.65, packed snow 0.2 to 0.35, ice 0.05 to 0.15), as shares of dry asphalt. They are
// estimates, not tests of one road; nothing is fitted to them.
import type { SurfaceSample, TyreParams } from './types';

/** grip and rolling: as in SurfaceSample. wet, loose, snow: how far the surface is each, 0 to 1. bump: height of its roughness, m. */
export type SurfaceKind = Readonly<{ grip: number; rolling: number; wet: number; loose: number; snow: number; bump: number }>;
export type SurfaceName = 'asphalt' | 'asphalt-wet' | 'asphalt-flooded' | 'concrete' | 'kerb' | 'kerb-wet' | 'dirt' | 'gravel-road' | 'gravel-trap'
  | 'grass' | 'grass-wet' | 'sand' | 'snow' | 'ice';

const kind = (grip: number, rolling: number, wet = 0, loose = 0, snow = 0, bump = 0): SurfaceKind => Object.freeze({ grip, rolling, wet, loose, snow, bump });

/** Every surface the core knows. Rolling is over asphalt's 0.0085 to 0.012: grass about 0.06, a gravel trap 0.15. */
export const SURFACE: Readonly<Record<SurfaceName, SurfaceKind>> = Object.freeze({
  asphalt: kind(1, 1),
  'asphalt-wet': kind(0.76, 1.1, 0.6),
  'asphalt-flooded': kind(0.62, 1.6, 1),        // standing water
  concrete: kind(0.98, 1.05),
  kerb: kind(0.92, 1.2, 0, 0, 0, 0.010),        // painted, dry
  'kerb-wet': kind(0.50, 1.2, 0.7, 0, 0, 0.010),
  dirt: kind(0.68, 2.2, 0, 0.6, 0, 0.008),      // hard-packed
  'gravel-road': kind(0.62, 2.8, 0, 0.8, 0, 0.010),
  'gravel-trap': kind(0.50, 15, 0, 1, 0, 0.008),  // deep: made to stop a car
  grass: kind(0.55, 6, 0, 0.8, 0, 0.012),
  'grass-wet': kind(0.32, 7, 0.7, 0.8, 0, 0.012),
  sand: kind(0.45, 20, 0, 1, 0, 0.010),
  snow: kind(0.32, 3, 0, 0.5, 1, 0.006),        // packed
  ice: kind(0.12, 1, 0, 0, 1),
});

/** Writes a named surface into a sample, on level ground at height 0; the caller adds its own height and slope. */
export function setSurface(out: SurfaceSample, name: SurfaceName): void {
  const k = SURFACE[name];
  out.height = 0; out.gradX = 0; out.gradY = 0;
  out.grip = k.grip; out.rolling = k.rolling; out.wet = k.wet; out.loose = k.loose; out.snow = k.snow;
}

/** Share of a fully wet road's grip lost for each m/s of speed, as the tread has less time to clear the water... */
export const WET_LOSS_PER_MS = 0.007;
/** ...from this speed, m/s, up... */
export const WET_LOSS_FROM = 12;
/** ...and never below this share. */
export const WET_FLOOR = 0.45;

function share(x: number | undefined): number { return x !== undefined && x > 0 ? (x < 1 ? x : 1) : 0; }

/** The grip factor this tyre finds on a sample at a road speed, m/s: the surface's own, the tyre's way with it, and the wet's loss with speed. */
export function surfaceGrip(p: TyreParams, out: SurfaceSample, speed: number): number {
  let g = out.grip > 0 ? out.grip : 0;
  const wet = share(out.wet), loose = share(out.loose), snow = share(out.snow);
  if (wet > 0) {
    const over = (speed < 0 ? -speed : speed) - WET_LOSS_FROM;
    const kept = over > 0 ? 1 - wet * WET_LOSS_PER_MS * over : 1;
    g *= (1 + wet * (p.wetGrip - 1)) * (kept > WET_FLOOR ? kept : WET_FLOOR);
  }
  if (loose > 0) g *= 1 + loose * (p.looseGrip - 1);
  if (snow > 0) g *= 1 + snow * (p.snowGrip - 1);
  return g;
}

/** How much of its slip stiffness a tyre loses on fully loose ground: the ground shears under it as well as the rubber. */
export const LOOSE_SOFTENING = 0.6;
/** Sliding over peak friction on fully loose ground: a sliding wheel piles the ground up ahead of it, so it loses little. */
export const LOOSE_SLIDE_RATIO = 0.97;

/**
 * Writes into out the tyre as it behaves on loose ground (0 to 1): softer, its force peaking at a larger slip and
 * hardly falling after. That is why a car on gravel is driven sideways, and why a locked wheel stops well there.
 */
export function onLoose(p: TyreParams, loose: number, out: TyreParams): TyreParams {
  const soft = 1 - LOOSE_SOFTENING * loose;
  out.radius = p.radius; out.width = p.width; out.fz0 = p.fz0; out.muY0 = p.muY0; out.loadSens = p.loadSens;
  // Tread blocks do not key into loose ground better one way than the other.
  out.muXRatio = p.muXRatio + loose * (1 - p.muXRatio);
  out.slideRatio = p.slideRatio + loose * (LOOSE_SLIDE_RATIO - p.slideRatio);
  out.slideFall = p.slideFall;
  out.cAlpha0 = p.cAlpha0 * soft; out.cKappaPerFz = p.cKappaPerFz * soft; out.fzStiffPeak = p.fzStiffPeak;
  out.relaxLat = p.relaxLat; out.relaxLong = p.relaxLong; out.rollRes = p.rollRes; out.rollOnFile = p.rollOnFile;
  out.trail0 = p.trail0 * (1 - 0.5 * loose);
  return out;
}
