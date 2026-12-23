import { describe, expect, it } from 'vitest';
import { buildRoute, routePoint, routeProgress, type Pt, type Route } from './routes';
import { EVENTS } from '../data';
import { routeFor, TRACKS } from './district';
import { readTrackSync } from './districtNode';

/** The nearest point by brute force, every 2 cm. */
const brute = (r: Route, x: number, z: number, at: number, span: number) => { let s = at, d = Infinity; for (let q = at - span; q <= at + span; q += .02) { const p = routePoint(r, q), k = Math.hypot(p.x - x, p.z - z); if (k < d - 1e-12) { d = k; s = q; } } return { s: r.loop ? s : Math.min(r.len, Math.max(0, s)), d }; };

describe('routeProgress: how far along the route a car is', () => {
  const L: Pt[] = [[0, 0], [100, 0], [100, 80], [0, 80]];
  it('is the exact place on the line, not a mark every half metre', () => {
    const r = buildRoute([[0, 0], [200, 0]], false);
    for (const x of [0, .1, 3.337, 99.99, 150.123]) expect(routeProgress(r, x, 4, x + 7, 45)).toEqual({ s: expect.closeTo(x, 9), d: expect.closeTo(4, 9) });
  });
  it('counts on over the laps of a loop, and back below the start line', () => {
    const r = buildRoute(L, true); expect(r.len).toBe(360);
    for (const lap of [0, 1, 7]) { expect(routeProgress(r, 40, 1, lap * 360 + 30).s).toBeCloseTo(lap * 360 + 40, 9); expect(routeProgress(r, 1, 6, lap * 360 + 350).s).toBeCloseTo(lap * 360 + 354, 9); }
    expect(routeProgress(r, 0, 8, 0, 30).s).toBeCloseTo(-8, 9); // the second row of the grid
  });
  it('stays on the line of an open route, and inside the window it was asked to look in', () => {
    const r = buildRoute([[0, 0], [100, 0]], false);
    expect(routeProgress(r, -20, 0, 0, 30)).toEqual({ s: 0, d: 20 }); expect(routeProgress(r, 130, 0, 95, 30)).toEqual({ s: 100, d: 30 });
    expect(routeProgress(r, 90, 0, 10, 45).s).toBeCloseTo(55, 9); // a car never jumps further than that
  });
  it('agrees with a search every 2 cm on every circuit, on and off the line', () => {
    let n = 0, rnd = 7; const next = () => (rnd = rnd * 16807 % 2147483647) / 2147483647;
    for (const t of TRACKS) readTrackSync(t.id);
    for (const e of EVENTS) { const r = routeFor(e.id);
      for (let k = 0; k < 6; k++) { const s = next() * r.len, p = routePoint(r, s), off = (next() - .5) * 14, x = p.x - p.tz * off, z = p.z + p.tx * off, at = s + (next() - .5) * 30;
        const a = routeProgress(r, x, z, at, 45), b = brute(r, x, z, at, 45); expect(a.d, e.id).toBeLessThanOrEqual(b.d + 1e-9); expect(b.d - a.d, e.id).toBeLessThan(.011); n++; } }
    expect(n).toBe(EVENTS.length * 6);
  });
});
