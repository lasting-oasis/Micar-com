/* The driver's best run, driven again (pure, metres). A run is sampled at even times whatever the frame rate, packed into
   about three bytes a sample, and played back on a smooth curve: within .3 m of the car that drove it. A ghost is a picture:
   it is in no list of cars, so nothing collides with it, makes way for it or counts it. */

/** a sample each GHOST_DT seconds from the green; at most as many as the longest race lasts (30 min) */
export const GHOST_DT = .2, GHOST_MAX = 9000;
const POS = 100, ANG = 200; // kept to the centimetre and to 1/200 rad
export type GhostPose = { x: number; z: number; h: number };
export type Ghost = { n: number; q: Float32Array };

export class GhostRecorder {
  private readonly q: number[] = []; private n = 0; private t = 0; private p: GhostPose | null = null;
  constructor(private readonly max = GHOST_MAX) {}
  /** The car at race time `t`: every sample due since the last call is taken between the two places. */
  step(t: number, x: number, z: number, h: number): void {
    const a = this.p, hh = a ? a.h + Math.atan2(Math.sin(h - a.h), Math.cos(h - a.h)) : h, m = a ?? { x, z, h: hh };
    while (this.n < this.max && this.n * GHOST_DT <= t + 1e-9) {
      const u = a && t > this.t ? Math.max(0, (this.n * GHOST_DT - this.t) / (t - this.t)) : 1;
      this.q.push(Math.round((m.x + (x - m.x) * u) * POS), Math.round((m.z + (z - m.z) * u) * POS), Math.round((m.h + (hh - m.h) * u) * ANG)); this.n++;
    }
    this.p = { x, z, h: hh }; this.t = t;
  }
  /** The run is over: one sample more, straight on, so that the ghost crosses the line too. */
  close(): void { if (this.n < 2 || this.n >= this.max) return; const i = this.q.length; for (let c = 0; c < 3; c++) this.q.push(2 * this.q[i - 3 + c] - this.q[i - 6 + c]); this.n++; }
  get samples(): number { return this.n; }
  /** How far each sample is from where the last two point (small numbers), as text. */
  encode(): string {
    const b: number[] = [1]; // the format's version
    for (let i = 0; i < this.q.length; i++) { const p1 = i > 2 ? this.q[i - 3] : 0, p2 = i > 5 ? this.q[i - 6] : p1, d = this.q[i] - (2 * p1 - p2); let z = d < 0 ? -2 * d - 1 : 2 * d; while (z > 127) { b.push((z % 128) | 128); z = Math.floor(z / 128); } b.push(z); }
    let s = ''; for (let i = 0; i < b.length; i += 4096) s += String.fromCharCode(...b.slice(i, i + 4096)); return btoa(s);
  }
}
/** Null for anything that is not a trace (an old format, a cut-off text). */
export function decodeGhost(s: string): Ghost | null {
  let raw: string; try { raw = atob(s); } catch { return null; } if (raw.charCodeAt(0) !== 1) return null;
  const v: number[] = [];
  for (let i = 1; i < raw.length;) { let z = 0, m = 1, c = 128; while (c > 127) { if (i >= raw.length || m > 2 ** 35) return null; c = raw.charCodeAt(i++); z += (c & 127) * m; m *= 128; } const k = v.length, p1 = k > 2 ? v[k - 3] : 0, p2 = k > 5 ? v[k - 6] : p1; v.push((z % 2 ? -(z + 1) / 2 : z / 2) + 2 * p1 - p2); }
  if (v.length < 6 || v.length % 3) return null;
  return { n: v.length / 3, q: Float32Array.from(v, (x, k) => x / (k % 3 === 2 ? ANG : POS)) };
}
/** Where the ghost is at race time `t` (its last place after the end); writes into `out`. */
export function ghostAt(g: Ghost, t: number, out: GhostPose = { x: 0, z: 0, h: 0 }): GhostPose {
  const x = Math.max(0, Math.min(g.n - 1, t / GHOST_DT)), i = Math.min(g.n - 2, Math.floor(x)), u = x - i, u2 = u * u, u3 = u2 * u;
  const one = (c: number): number => {
    const at = (k: number) => g.q[k * 3 + c], a = at(i), b = at(i + 1), before = i > 0 ? at(i - 1) : 2 * a - b, after = i + 2 < g.n ? at(i + 2) : 2 * b - a; // straight on past both ends
    return (2 * u3 - 3 * u2 + 1) * a + (u3 - 2 * u2 + u) * (b - before) / 2 + (3 * u2 - 2 * u3) * b + (u3 - u2) * (after - a) / 2;
  };
  out.x = one(0); out.z = one(1); out.h = one(2); return out;
}
