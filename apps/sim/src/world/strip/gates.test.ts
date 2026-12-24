import path from 'node:path';
import { beforeAll, describe, it, expect } from 'vitest';
import { crossGate, gateAt, gatesOf, GATE_OVER_M, type Gate } from './gates';
import { buildRoute, routePoint, routeProgress } from './routes';
import { routeFor, trackLoaded, TRACKS } from './district';
import { readTrackSync, setTrackDir } from './districtNode';
import { zoneWalls } from './zone';
import { EVENTS } from '../data';

beforeAll(() => { setTrackDir(path.resolve(process.cwd(), 'public/strip/tracks')); for (const t of TRACKS) readTrackSync(t.id); });
/** a gate at the origin, driven through towards +z, ten metres to each side */
const G: Gate = { x: 0, z: 0, tx: 0, tz: 1, half: 10 };

describe('crossGate', () => {
  it('is the fraction of the step at which the path went over', () => {
    expect(crossGate(G, 0, -1, 0, 3)).toBeCloseTo(.25, 12);
    expect(crossGate(G, -4, -2, 4, 2)).toBeCloseTo(.5, 12);
  });
  it('on the line is over it, and a car that starts on the line has not crossed it', () => {
    expect(crossGate(G, 0, -1, 0, 0)).toBe(1);
    expect(crossGate(G, 0, 0, 0, 1)).toBeNull();
    expect(crossGate(G, 0, -2, 0, -.001)).toBeNull();
  });
  it('never counts against the route', () => { expect(crossGate(G, 0, 1, 0, -1)).toBeNull(); });
  it('ends at its width, measured where the path meets the line', () => {
    expect(crossGate(G, 10, -1, 10, 1)).not.toBeNull();
    expect(crossGate(G, 10.01, -1, 10.01, 1)).toBeNull();
    expect(crossGate(G, 9, -1, 13, 1)).toBeNull();      // starts inside, meets the line at 11 m
    expect(crossGate(G, 13, -3, 5, 1)).not.toBeNull();  // starts outside, meets it at 7 m
  });
  it('a pose that is not a number is not a crossing', () => { expect(crossGate(G, NaN, -1, 0, 1)).toBeNull(); expect(crossGate(G, 0, -1, 0, NaN)).toBeNull(); });
  it('finds the same instant whatever the step', () => {
    for (const hz of [20, 30, 60, 120, 144]) {
      let t = -1; const v = 61.3, z0 = -40;
      for (let i = 0; t < 0; i++) { const f = crossGate(G, 1, z0 + v * i / hz, 1, z0 + v * (i + 1) / hz); if (f != null) t = (i + f) / hz; }
      expect(t).toBeCloseTo(40 / v, 9);
    }
  });
});

describe('gatesOf', () => {
  it("a loop's last gate is its start line; an open route's is its finish", () => {
    const loop = buildRoute([[0, 0], [0, 100], [100, 100], [100, 0]], true, [0, 150]), open = buildRoute([[0, 0], [0, 300]], false, [0, 150, 300]);
    expect(gatesOf(loop, 9)).toEqual([gateAt(loop, 150, 9), gateAt(loop, 0, 9)]);
    expect(gatesOf(open, 9).map(g => g.z)).toEqual([150, 300]);
  });
  it('on every circuit, a lap at any offset a car can have crosses every gate, and only at its own place', () => {
    for (const e of EVENTS) {
      if (e.type === 'drag') continue;
      const r = routeFor(e.id), w = trackLoaded(e.track)!.centre.width, gates = gatesOf(r, w / 2 + GATE_OVER_M), at = [...r.cps.slice(1), ...(r.loop ? [r.len] : [])];
      for (const lat of [-9, -5, 0, 5, 9]) {
        const n = gates.map(() => 0), P = (s: number) => { const p = routePoint(r, s), over = r.loop ? 0 : Math.max(0, s - r.len); return { x: p.x + p.tx * over - p.tz * lat, z: p.z + p.tz * over + p.tx * lat }; };
        const from = 10 /* a sprint starts on its own finish */, end = r.len + 5; let p = P(from);
        for (let s = from + 2; s <= end + 2; s += 2) {
          const q = P(Math.min(s, end));
          gates.forEach((g, i) => { if (crossGate(g, p.x, p.z, q.x, q.z) != null) { n[i]++; expect(Math.abs(s - at[i]), `${e.id} gate ${i} at ${lat} m, crossed at ${s}`).toBeLessThan(12); } });
          p = q;
        }
        // nearer the middle of a bend than its own radius an offset path runs backwards: no line a car could take
        gates.forEach((_, i) => { const a = routePoint(r, at[i] - 6), b = routePoint(r, at[i] + 6), bend = Math.atan2(a.tx * b.tz - a.tz * b.tx, a.tx * b.tx + a.tz * b.tz) / 12; if (lat * bend < 1) expect(n[i], `${e.id} gate ${i} at ${lat} m`).toBeGreaterThanOrEqual(1); });
      }
    }
  });
  it('nobody on the asphalt can drive past beside a gate, however wide the road is in a bend', () => {
    let n = 0; for (const e of EVENTS) {
      if (e.type === 'drag') continue; const r = routeFor(e.id), half = trackLoaded(e.track)!.centre.width / 2, gates = gatesOf(r, half + GATE_OVER_M), at = [...r.cps.slice(1), ...(r.loop ? [r.len] : [])];
      gates.forEach((g, i) => { for (const side of [1, -1]) { let far = 0; while (far < 45 && routeProgress(r, g.x - g.tz * far * side, g.z + g.tx * far * side, at[i], 70).d <= half) far += .25; n++; expect(far, `${e.id} gate ${i}, ${side > 0 ? 'right' : 'left'}`).toBeLessThan(g.half - 1); } });
    }
    expect(n).toBeGreaterThan(300);
  });
  it('no race against the clock can be cut: where the walls leave a way straight across to a later leg, a checkpoint stands in between', () => {
    for (const e of EVENTS) { if (e.type === 'drag' || e.type === 'drift') continue; // (a drift pays for the road it slides along: a way across earns nothing)
      const T = readTrackSync(e.track), r = routeFor(e.id), walls = zoneWalls({ kind: 'track', track: T });
      const P: number[][] = []; for (let s = 0; s < r.len; s += 5) { const p = routePoint(r, s); P.push([p.x, p.z, s]); }
      const side = (a: number[], b: number[], c: number[]) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      const blocked = (a: number[], b: number[]) => walls.some(w => w.some((c, i) => { const d = w[i + 1]; return !!d && side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0; }));
      for (let i = 0; i < P.length; i++) for (let j = i + 8; j < Math.min(P.length, i + 80); j++) { const [a, b] = [P[i], P[j]], D = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (D > 30 || b[2] - a[2] - D < 40 || r.cps.some(c => c > a[2] && c < b[2])) continue;
        expect(blocked(a, b), `${e.id}: ${D.toFixed(0)} m across from ${a[2]} to ${b[2]}`).toBe(true); }
    }
  });
});
