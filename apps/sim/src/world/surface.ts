/* What a wheel stands on. The one list of materials: how much each grips, how much it holds a rolling wheel back, how it shakes the car and
   whether it is loose. Grip, sound, marks and suspension all read the same four entries (Vehicle.on), so they cannot disagree. */

export type SurfaceId = 'asphalt' | 'kerb' | 'grass' | 'gravel';
/** What stands under the car's four wheels: front left, front right, rear left, rear right. */
export type Wheels = [SurfaceId, SurfaceId, SurfaceId, SurfaceId];
/** What the ground does to the car: grip under each axle (1 on asphalt), and extra rolling drag as a share of its weight. */
export type Ground = { f: number; r: number; drag: number };

/** `grip`: against asphalt; `drag`: a share of the weight; `bump`: metres of shake at speed. Chosen by measurement so that every car can leave
 *  every surface and reverse off it (gravel at .25 held 29 cars of 45): estimates of the materials, not measurements. */
export const SURFACES: Record<SurfaceId, { grip: number; drag: number; bump: number; loose: boolean }> = {
  asphalt: { grip: 1, drag: 0, bump: 0, loose: false },
  kerb: { grip: .92, drag: .01, bump: .010, loose: false },
  grass: { grip: .55, drag: .06, bump: .012, loose: true },
  gravel: { grip: .5, drag: .15, bump: .008, loose: true },
};
