import { beforeAll, describe, expect, it } from 'vitest';
import { TRACKS, routeFor, trackLoaded, trackOfEvent } from './district';
import { readTrackSync, setTrackDir } from './districtNode';
import { EVENTS } from '../data';
import { EDGE, courseOf, locate, paceOn, sample, spot, type Course } from './course';

beforeAll(() => { setTrackDir('public/strip/tracks'); for (const t of TRACKS) readTrackSync(t.id); });
const laps = EVENTS.filter(e => e.loop && e.type !== 'drift');
const of = (id: string): Course => courseOf(routeFor(id), trackLoaded(trackOfEvent(id))!.centre.width);

describe('a circuit as a driver knows it', () => {
  it('finds a car where it was put, wherever on the road, lap after lap', () => {
    for (const e of laps) { const c = of(e.id), at = { s: 0, o: 0 }, p = { x: 0, z: 0 };
      for (let i = 0; i < 40; i++) { const s = c.route.len * (i / 40 + (i % 3)), o = ((i * 7) % 9 - 4) * .9; spot(c, s, o, p); locate(c, p.x, p.z, s - 2, at); spot(c, at.s, at.o, p); const q = { x: 0, z: 0 }; spot(c, s, o, q); expect(Math.hypot(p.x - q.x, p.z - q.z), `${e.id} ${s}`).toBeLessThan(.15); } }
  });
  it('the line that opens the bends stays on the road and is quicker round than the middle of it', () => {
    const g = { lat: 9, wing: 1e-4, brake: 8 }, lap = (c: Course, k: Float64Array) => { const q = paceOn(c, i => k[i], g); let t = 0; for (let i = 0; i < c.n; i++) t += c.ds / Math.sqrt(Math.min(q[i], 3600)); return t; };
    for (const e of laps) { const c = of(e.id); for (let i = 0; i < c.n; i++) expect(Math.abs(c.line[i])).toBeLessThanOrEqual(c.half - EDGE + 1e-9); expect(lap(c, c.kl), e.id).toBeLessThan(lap(c, c.k)); }
  });
  it('the pace is never above what a bend allows, and never falls faster than the brakes', () => {
    const c = of('harbour_gp'), g = { lat: 9, wing: 1e-4, brake: 8 }, q = paceOn(c, i => c.kl[i], g);
    for (let i = 0; i < c.n; i++) { expect(q[i] * Math.abs(c.kl[i])).toBeLessThanOrEqual(g.lat + g.wing * q[i] + 1e-6); expect(q[i] - q[(i + 1) % c.n]).toBeLessThanOrEqual(2 * g.brake * c.ds + 1e-6); }
  });
  it('is made once for a route, and the same every time', () => { const a = of('drylagoon_x'); expect(of('drylagoon_x')).toBe(a); const b = courseOf({ ...a.route }, a.half * 2); expect(sample(b, b.line, 500)).toBe(sample(a, a.line, 500)); });
});
