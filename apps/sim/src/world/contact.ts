/* What a car touches: its own size as a box, and one contact as everything that hears, shows or answers it reads it. */

/** The box a car is to walls and other cars: half its length, and half its width at the tyres, in metres. */
export type Hull = { hl: number; hw: number };
/** A car whose size nobody gave: the two circles every car was before (r .98 m, 1.25 m either side of the middle). */
export const HULL_BOX: Hull = { hl: 2.23, hw: .98 };

/** The contacts of one step. `hit`: the closing speed of the hardest (m/s); `slide`: the speed along what it leans on; (x, z): where; (jx, jz): the
 *  last push it got (kg m/s), which the other car takes the other way. */
export type Touch = { hit: number; slide: number; x: number; z: number; jx: number; jz: number };
export const noTouch = (T: Touch = { hit: 0, slide: 0, x: 0, z: 0, jx: 0, jz: 0 }): Touch => { T.hit = T.slide = T.x = T.z = T.jx = T.jz = 0; return T; };
