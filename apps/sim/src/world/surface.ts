/* What a wheel stands on: the one list of materials, and where each lies. Grip, sound, marks, dust and the body's shake all read the same four
   entries (Vehicle.on) through this table, so they cannot disagree. A circuit's kerbs and gravel are the ones the builder draws (tools/tracks/
   surfaces.py writes them into its file). No THREE, no DOM. */
import type { Params, Vehicle } from './physics';
import type { TrackData } from './strip/district';

export type SurfaceId = 'asphalt' | 'kerb' | 'grass' | 'gravel';
/** What stands under the car's four wheels: front left, front right, rear left, rear right. */
export type Wheels = [SurfaceId, SurfaceId, SurfaceId, SurfaceId];
/** What the ground does to the car: grip under each axle (1 on asphalt), and extra rolling drag as a share of its weight. */
export type Ground = { f: number; r: number; drag: number };
export type Rgb = readonly [number, number, number];

/** `grip`: against asphalt; `drag`: a share of the weight; `bump`: metres of shake at speed. Chosen by measurement so that every car can leave
 *  every surface and reverse off it (gravel at .25 held 29 cars of 45): estimates of the materials, not measurements.
 *  `loud`, `hz`: the rumble or the hiss of four wheels rolling over it, and its pitch; `mark`: the colour of the earth a wheel turns up (null: it is hard, and takes rubber). */
export const SURFACES: Record<SurfaceId, { grip: number; drag: number; bump: number; loose: boolean; loud: number; hz: number; mark: Rgb | null }> = {
  asphalt: { grip: 1, drag: 0, bump: 0, loose: false, loud: 0, hz: 0, mark: null },
  kerb: { grip: .92, drag: .01, bump: .010, loose: false, loud: .10, hz: 90, mark: null },
  grass: { grip: .55, drag: .06, bump: .012, loose: true, loud: .05, hz: 420, mark: [.16, .13, .07] },
  gravel: { grip: .5, drag: .15, bump: .008, loose: true, loud: .12, hz: 1800, mark: [.30, .25, .17] },
};

/** The ground of a circuit, or of the hub (strip/zone.ts), in world metres. `edge`: how far inside the road's edge a point is (outside: below 0). */
export type GroundMap = { at(x: number, z: number): SurfaceId; edge(x: number, z: number): number };
/** Metres along the centreline, from and to. One that ends at a smaller number than it starts at runs over the start line. */
export type Range = [number, number];

/** A kerb: from this far inside the road's edge to this far outside it, as it is drawn (trackside.py). The verge starts SEAM outside the edge. */
const KERB_IN = .05, KERB_OUT = .9, SEAM = .05;
/** The road is found by squares of CELL metres, as far out as REACH from its edge: further than any barrier stands. */
const CELL = 16, REACH = 6;
const cell = (gx: number, gz: number): number => gx * 100003 + gz;
const within = (r: Range[], s: number): boolean => { for (const [a, b] of r) if (a <= b ? s >= a && s < b : s >= a || s < b) return true; return false; };

/** Where a circuit's asphalt, kerbs, gravel and grass are. A file that says nothing about its ground has a road, and grass beside it. */
export function groundOf(track: TrackData): GroundMap {
  const [ox, oz] = track.offset, { pts, width } = track.centre, n = pts.length, half = width / 2, R = half + REACH, kerb = track.ground?.kerb ?? [[], []], gravel = track.ground?.gravel ?? [[], []];
  const S = new Float64Array(n * 6), cells = new Map<number, number[]>(), at = (v: number) => Math.floor(v / CELL); // each piece: where it starts, its direction, its length and how far along it starts
  for (let i = 0, s = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-9, x0 = a[0] + ox, z0 = a[1] + oz, x1 = b[0] + ox, z1 = b[1] + oz;
    S.set([x0, z0, (b[0] - a[0]) / L, (b[1] - a[1]) / L, L, s], i * 6); s += L;
    for (let gx = at(Math.min(x0, x1) - R); gx <= at(Math.max(x0, x1) + R); gx++) for (let gz = at(Math.min(z0, z1) - R); gz <= at(Math.max(z0, z1) + R); gz++) { const k = cell(gx, gz), l = cells.get(k); if (l) l.push(i); else cells.set(k, [i]); }
  }
  return {
    edge(x, z) {
      const l = cells.get(cell(at(x), at(z))); let best = R * R; if (l) for (const i of l) {
        const k = i * 6, dx = x - S[k], dz = z - S[k + 1], q = dx * S[k + 2] + dz * S[k + 3], t = q < 0 ? 0 : q > S[k + 4] ? S[k + 4] : q, px = dx - S[k + 2] * t, pz = dz - S[k + 3] * t, d = px * px + pz * pz; if (d < best) best = d;
      }
      return half - Math.sqrt(best);
    },
    at(x, z) {
      const l = cells.get(cell(at(x), at(z))); if (!l) return 'grass'; let best = Infinity, s = 0, side = 0;
      for (const i of l) {
        const k = i * 6, dx = x - S[k], dz = z - S[k + 1], ex = S[k + 2], ez = S[k + 3], L = S[k + 4], q = dx * ex + dz * ez, t = q < 0 ? 0 : q > L ? L : q, d = Math.hypot(dx - ex * t, dz - ez * t);
        if (d < best) { best = d; s = S[k + 5] + t; side = ez * dx - ex * dz > 0 ? 0 : 1; }
      }
      if (best >= half - KERB_IN && best <= half + KERB_OUT && within(kerb[side], s)) return 'kerb'; // it lies over whatever else is there
      return best <= half + SEAM ? 'asphalt' : within(gravel[side], s) ? 'gravel' : 'grass';
    },
  };
}

/** Further inside the road than this, all four wheels are on it, whatever the car: no wheel stands that far from its middle. */
export const INSIDE = 2.8;
/** From the outside of a tyre to its middle. */
const TYRE = .11;
/** How far ahead of and behind the car's middle its axles are. */
export const axlesOf = (P: Params): { f: number; r: number } => ({ f: P.hull.f ?? P.a, r: P.hull.r ?? P.b });
/** Writes what each wheel stands on, and what that does to the car: an axle grips as its two wheels do on average, and all four drag. No map (the town, a drag strip): asphalt. */
export function standOn(V: Vehicle, G: GroundMap | null, axles: { f: number; r: number }): void {
  const on = V.on, g = V.ground;
  if (!G || G.edge(V.x, V.z) > INSIDE) on.fill('asphalt');
  else {
    const s = Math.sin(V.h), c = Math.cos(V.h), w = V.P.hull.hw - TYRE;
    for (let i = 0; i < 4; i++) { const p = i < 2 ? axles.f : -axles.r, q = i % 2 ? -w : w; on[i] = G.at(V.x + s * p + c * q, V.z + c * p - s * q); }
  }
  const a = SURFACES[on[0]], b = SURFACES[on[1]], d = SURFACES[on[2]], e = SURFACES[on[3]];
  g.f = (a.grip + b.grip) / 2; g.r = (d.grip + e.grip) / 2; g.drag = (a.drag + b.drag + d.drag + e.drag) / 4;
}

/** How much of the car stands on grass or gravel, 0..1. */
export const looseShare = (on: Wheels): number => on.reduce((n, id) => n + (SURFACES[id].loose ? .25 : 0), 0);
/** The sound of the ground going by at `speed` (m/s): the loudest of what the wheels are on, by how many of them are. Its pitch is 0 where there is nothing to hear. */
export function groundSound(on: Wheels, speed: number): { gain: number; hz: number } {
  let gain = 0, hz = 0; for (const id of on) { const S = SURFACES[id], q = S.loud * on.filter(o => o === id).length / 4; if (q > gain) { gain = q; hz = S.hz; } }
  return { gain: gain * Math.min(1, speed / 12), hz };
}
