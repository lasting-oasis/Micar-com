import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { bendAt, planBend, planSpeed, speedPlan } from './plan';
import { buildRoute, type Pt } from './routes';
import { EVENTS } from '../data';
import { TRACKS, routeFor } from './district';
import { readTrackSync, setTrackDir } from './districtNode';

beforeAll(() => { setTrackDir(path.resolve(process.cwd(), 'public/strip/tracks')); for (const t of TRACKS) readTrackSync(t.id); });
const G = { lat: 9, brake: 8 };
/** 300 m straight, a left turn of this radius through half a circle, and back */
const hairpin = (R: number, left = 1): Pt[] => {
  const out: Pt[] = []; for (let z = 0; z <= 300; z += 5) out.push([0, z]);
  const n = Math.ceil(Math.PI * R / 3); for (let i = 1; i < n; i++) { const a = Math.PI * i / n; out.push([left * (R - R * Math.cos(a)), 300 + R * Math.sin(a)]); } // points 3 m apart, as the tracks' are
  for (let z = 300; z >= 0; z -= 5) out.push([left * 2 * R, z]); return out;
};

describe('the speed a line round a route allows', () => {
  it('measures a bend: its radius, which way it goes, and the tighter line inside it', () => {
    for (const R of [15, 40, 120]) {
      const L = buildRoute(hairpin(R), false), mid = 300 + Math.PI * R / 2;
      const right = buildRoute(hairpin(R, -1), false);
      expect(Math.abs(bendAt(L, mid) * R - 1)).toBeLessThan(.2); expect(Math.abs(bendAt(right, mid) * R + 1)).toBeLessThan(.2); // (within one side of the drawing)
      // 3 m to the left of the route is inside a left bend: radius R - 3
      expect(1 / bendAt(L, mid, -3)).toBeCloseTo(1 / bendAt(L, mid) - 3, 5); expect(1 / bendAt(L, mid, 3)).toBeCloseTo(1 / bendAt(L, mid) + 3, 5);
      expect(Math.abs(bendAt(L, 150))).toBeLessThan(1e-9);
    }
  });
  it('asks no more than the grip in the bend, and brakes for it no harder than it may', () => {
    const r = buildRoute(hairpin(20), false), p = speedPlan(r, G), mid = 300 + Math.PI * 10;
    expect(Math.abs(planSpeed(p, mid) - Math.sqrt(G.lat * 20))).toBeLessThan(1);
    p.v.forEach((v, i) => { expect(v * v * Math.abs(p.k[i])).toBeLessThan(G.lat * 1.0001); if (i + 1 < p.v.length) expect((v * v - p.v[i + 1] ** 2) / (2 * p.ds)).toBeLessThan(G.brake * 1.0001); });
    expect(planBend(p, mid)).toBeCloseTo(bendAt(r, mid), 2);
    expect(planSpeed(p, 100)).toBeGreaterThan(40); expect(planSpeed(p, -50)).toBe(p.v[0]); expect(planSpeed(p, 1e5)).toBe(p.v[p.v.length - 1]);
  });
  it('brakes across the start line of a loop for its first bend', () => {
    const R = 30, pts: Pt[] = hairpin(R); for (let i = 1; i < 40; i++) { const a = Math.PI * i / 40; pts.push([R + R * Math.cos(a), -R * Math.sin(a)]); }
    // the same loop, its line drawn just before the bend
    const from = pts.findIndex(p => p[1] >= 295), r = buildRoute([...pts.slice(from), ...pts.slice(0, from)], true), p = speedPlan(r, G);
    const end = planSpeed(p, r.len - 1), start = planSpeed(p, 0); expect((end * end - start * start) / 2).toBeLessThan(G.brake * 1.05); expect(planSpeed(p, r.len - 20)).toBeLessThan(30);
    expect(planSpeed(p, r.len + 7)).toBeCloseTo(planSpeed(p, 7), 9); expect(planSpeed(p, -3)).toBeCloseTo(planSpeed(p, r.len - 3), 9);
  });
  it('gives every event\'s route a speed everywhere, in both lanes', () => {
    for (const e of EVENTS) for (const lane of [-2.7, 0, 2.7]) {
      const r = routeFor(e.id), p = speedPlan(r, G, lane); expect(p.v.length * p.ds).toBeGreaterThanOrEqual(r.len - 1e-6);
      for (const v of p.v) { expect(v).toBeGreaterThan(3); }
    }
  });
});
