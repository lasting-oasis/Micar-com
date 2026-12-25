import { beforeAll, describe, expect, it } from 'vitest';
import path from 'node:path';
import { EVENTS } from '../data';
import { ROOM_MAX_LIMIT } from '../race';
import { TRACKS, routeFor, trackLoaded, trackOfEvent } from './district';
import { readTrackSync, setTrackDir } from './districtNode';
import { GRID_PLACES, gridPlace, type GridPlace } from './grid';
import { nearestRoadPoint, roadRoute, routePoint, type Pt } from './routes';
import { zoneRoads, zoneWalls } from './zone';

beforeAll(() => { setTrackDir(path.resolve(process.cwd(), 'public/strip/tracks')); for (const t of TRACKS) readTrackSync(t.id); });
const RACES = EVENTS.filter(e => e.type !== 'drag');
/** the footprint of the widest car a room lends (metres) */
const LEN = 4.82, WID = 2.41;
const corners = (g: GridPlace): Pt[] => { const f = [Math.sin(g.h), Math.cos(g.h)], r = [-f[1], f[0]];
  return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]): Pt => [g.x + f[0] * a * LEN / 2 + r[0] * b * WID / 2, g.z + f[1] * a * LEN / 2 + r[1] * b * WID / 2]); };
const segD = (p: Pt, a: Pt, b: Pt) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(a[0] + dx * t - p[0], a[1] + dz * t - p[1]); };
/** the widest gap a line along one of either car's sides leaves between them (separating axes); negative: they touch */
const apart = (A: Pt[], B: Pt[]) => Math.max(...[A, B].flatMap(P => [0, 1].map(i => { const ex = P[i + 1][0] - P[i][0], ez = P[i + 1][1] - P[i][1], l = Math.hypot(ex, ez), on = (Q: Pt[]) => Q.map(q => (q[0] * -ez + q[1] * ex) / l), a = on(A), b = on(B); return Math.max(Math.min(...a) - Math.max(...b), Math.min(...b) - Math.max(...a)); })));

describe('the grid', () => {
  it('has a place for everyone the biggest room holds', () => { expect(GRID_PLACES).toBe(ROOM_MAX_LIMIT); });
  it('every non-drag event has sixteen places on the road, clear of the walls and of each other', () => {
    expect(RACES).toHaveLength(18);
    for (const ev of RACES) {
      const zone = { kind: 'track', track: trackLoaded(trackOfEvent(ev.id))! } as const, road = zoneRoads(zone)[0], walls = zoneWalls(zone);
      const places = Array.from({ length: 16 }, (_, i) => gridPlace(ev.id, i)), cars = places.map(corners);
      cars.forEach((car, i) => {
        for (const c of car) {
          const n = nearestRoadPoint(c[0], c[1], [road]);
          expect(road.width / 2 - Math.hypot(n.x - c[0], n.z - c[1]), `${ev.id} place ${i} on the asphalt`).toBeGreaterThanOrEqual(.25);
          let wall = Infinity; for (const w of walls) for (let k = 0; k + 1 < w.length; k++) wall = Math.min(wall, segD(c, w[k], w[k + 1]));
          expect(wall, `${ev.id} place ${i} off the wall`).toBeGreaterThanOrEqual(.5);
        }
        for (let j = 0; j < i; j++) expect(apart(car, cars[j]), `${ev.id} places ${j} and ${i}`).toBeGreaterThanOrEqual(.25);
      });
    }
  });
  it('the front row stands where a race of four always had it', () => {
    for (const ev of RACES) {
      const p0 = routePoint(routeFor(ev.id), 0), h0 = Math.atan2(p0.tx, p0.tz);
      for (const [slot, side] of [[0, -3], [1, 3]]) {
        const g = gridPlace(ev.id, slot);
        expect(Math.hypot(g.x - (p0.x - p0.tz * side), g.z - (p0.z + p0.tx * side)), ev.id).toBeLessThan(.15);
        expect(Math.abs(Math.atan2(Math.sin(g.h - h0), Math.cos(g.h - h0))) * 180 / Math.PI, ev.id).toBeLessThan(3);
      }
    }
  });
  it('a car knows how far behind the line it starts', () => {
    expect([0, 1, 2, 15].map(n => gridPlace('harbour_gp', n).s)).toEqual([0, 0, -8, -56]);
    expect([gridPlace('lagoons_sprint', 0).s, gridPlace('lagoons_sprint', 15).s, gridPlace('harbour_drift', 15).s]).toEqual([0, 0, 0]);
    const road = zoneRoads({ kind: 'track', track: trackLoaded('monaco')! })[0], g = gridPlace('harbour_gp', 14), c = roadRoute(road);
    const n = nearestRoadPoint(g.x, g.z, [road]), p0 = routePoint(routeFor('harbour_gp'), 0), n0 = nearestRoadPoint(p0.x, p0.z, [road]);
    expect(Math.abs(Math.abs(((n0.s - n.s + c.len * 1.5) % c.len) - c.len / 2) - 56)).toBeLessThan(1); // 56 m back along the circuit, not as the crow flies
  });
  it('a place past the last is the last, and a broken slot is pole', () => {
    const at = (n: number) => gridPlace('royal_gp', n);
    expect(at(99)).toEqual(at(15)); for (const bad of [-3, NaN, Infinity]) expect(at(bad)).toEqual(at(0)); expect(at(2.7)).toEqual(at(2));
  });
});
