import { beforeAll, describe, expect, it } from 'vitest';
import { TRACKS, routeFor, trackLoaded, trackOfEvent } from './district';
import { roadRoute } from './routes';
import { zoneRoads } from './zone';
import { readTrackSync, setTrackDir } from './districtNode';
import { EVENTS } from '../data';
import { EDGE, courseOf, elsewhere, locate, paceOn, sample, spot, type Course } from './course';

beforeAll(() => { setTrackDir('public/strip/tracks'); for (const t of TRACKS) readTrackSync(t.id); });
const laps = EVENTS.filter(e => e.loop && e.type !== 'drift');
const of = (id: string): Course => courseOf(routeFor(id), trackLoaded(trackOfEvent(id))!.centre.width);

describe('a circuit as a driver knows it', () => {
  it('finds a car where it was put, wherever on the road, lap after lap', () => {
    for (const e of laps) { const c = of(e.id), at = { s: 0, o: 0 }, p = { x: 0, z: 0 };
      for (let i = 0; i < 40; i++) { const s = c.route.len * (i / 40 + (i % 3)), o = ((i * 7) % 9 - 4) * .9; spot(c, s, o, p); locate(c, p.x, p.z, s - 2, at); spot(c, at.s, at.o, p); const q = { x: 0, z: 0 }; spot(c, s, o, q); expect(Math.hypot(p.x - q.x, p.z - q.z), `${e.id} ${s}`).toBeLessThan(.15); } }
  });
  it('finds one that stands behind the start of a road that does not loop, or past its end: the road runs straight on there', () => {
    for (const id of ['lagoons_sprint', 'airfield_sprint', 'mountain_sprint', 'ardennes_sprint']) { const c = of(id), at = { s: 0, o: 0 }, p = { x: 0, z: 0 };
      for (const s of [-40, -16, -8, -.5, 2, c.end - 2, c.end + 6, c.end + 40]) for (const o of [-3, 3]) for (const from of [s - 8, s, s + 8]) { spot(c, s, o, p); locate(c, p.x, p.z, from, at); expect(Math.abs(at.s - s), `${id} ${s} from ${from}`).toBeLessThan(.2); expect(Math.abs(at.o - o), `${id} ${s} from ${from}`).toBeLessThan(.2); } }
  });
  it('finds one that is not where it was looked for, however far from there it is, on the lap it was looked for on', () => {
    for (const e of laps) { const c = of(e.id), L = c.route.len, at = { s: 0, o: 0 }, p = { x: 0, z: 0 };
      for (let i = 0; i < 24; i++) { const s = L * (i / 24 + 1), o = (i % 3 - 1) * 3, away = [60, 260, 700, -400][i % 4]; spot(c, s, o, p); at.s = at.o = 99; locate(c, p.x, p.z, s + away, at); const q = { x: 0, z: 0 }; spot(c, at.s, at.o, q); expect(Math.hypot(p.x - q.x, p.z - q.z), `${e.id} ${s} from ${away}`).toBeLessThan(.2); expect(Math.abs(at.o), `${e.id} ${s} from ${away}`).toBeLessThan(c.half); expect(Math.abs(at.s - s - away), `${e.id} ${s} from ${away}`).toBeLessThan(L / 2 + 2); } }
  });
  it('knows where a car stands on two pieces of the road at once: where figure8_gp crosses itself, and round the start of a sprint, where it ends', () => {
    const p = { x: 0, z: 0 }, q = { x: 0, z: 0 }, at = { s: 0, o: 0 }, twice: Record<string, number> = {};
    for (const e of EVENTS.filter(e => (e.loop && e.type !== 'drift') || e.type === 'sprint')) { const t = trackLoaded(trackOfEvent(e.id))!, c = courseOf({ ...routeFor(e.id) }, t.centre.width, roadRoute(zoneRoads({ kind: 'track', track: t })[0])); let n = 0;
      for (let s = e.loop ? 0 : -200; s < (e.loop ? c.end : c.route.len + 200); s += 7) for (const o of [-c.half, 0, c.half]) { spot(c, s, o, p); locate(c, p.x, p.z, s, at); const two = elsewhere(c, p.x, p.z, at.s); if (Number.isNaN(two)) continue;
        n++; expect(Math.abs(two - at.s), `${e.id} ${s}`).toBeGreaterThan(60); locate(c, p.x, p.z, two, at); expect(Math.abs(at.o), `${e.id} ${s}`).toBeLessThan(c.half + 2); spot(c, at.s, at.o, q); expect(Math.hypot(p.x - q.x, p.z - q.z), `${e.id} ${s}`).toBeLessThan(.2); }
      twice[e.id] = n; }
    for (const e of EVENTS.filter(e => e.type === 'sprint')) expect(twice[e.id], e.id).toBeGreaterThan(100); expect(twice.figure8_gp).toBeGreaterThan(8); expect(twice.figure8_gp).toBeLessThan(40); for (const e of laps) if (e.id !== 'figure8_gp') expect(twice[e.id], e.id).toBe(0);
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
