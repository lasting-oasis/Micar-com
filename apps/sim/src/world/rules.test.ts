import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { PHYSICS, routePrint, rulesStamp, stampNow, underRules } from './rules';
import { EVENTS } from './data';
import { TRACKS, forgetTrack, routeFor } from './strip/district';
import { readTrackSync, setTrackDir } from './strip/districtNode';
import { buildRoute, type Pt } from './strip/routes';

beforeAll(() => { setTrackDir(path.resolve(process.cwd(), 'public/strip/tracks')); for (const t of TRACKS) readTrackSync(t.id); });
const road: Pt[] = [[0, 0], [0, 100], [80, 160]];
describe('the rules\' stamp', () => {
  it('changes with the physics, the road, its checkpoints, its direction, the laps, a drift\'s scoring and a Street X\'s own rules, and with nothing else', () => {
    const p = (pts: Pt[], loop = false, cps?: number[]) => routePrint(buildRoute(pts, loop, cps)), a = p(road);
    expect(p(road)).toBe(a); expect(p(road.map(([x, z]) => [x + 5000, z - 26000]))).toBe(a); expect(p(road.map(([x, z]) => [x + .001, z]))).toBe(a);
    for (const b of [p([[0, 0], [0, 100], [80, 160.1]]), p(road.slice().reverse()), p(road, true), p(road, false, [0, 50, 200])]) expect(b).not.toBe(a);
    const r = buildRoute(road, true), of = (o: object, physics?: string) => rulesStamp({ type: 'circuit', laps: 3, ...o }, r, physics); expect(of({ laps: 2 })).not.toBe(of({})); expect(of({}, 'core-1-abc')).not.toBe(of({})); expect(of({ type: 'drift' })).toMatch(/\.d\d+$/); expect(of({ type: 'streetx' })).toMatch(/\.x\d+$/); expect(of({})).not.toMatch(/\.[dx]\d+$/);
  });
  it('is its own for every event in the library', () => { const all = EVENTS.map(e => rulesStamp(e, routeFor(e.id))); for (const s of all) expect(s.startsWith(PHYSICS + '.')).toBe(true); const drag = EVENTS.filter(e => e.type === 'drag').length; expect(new Set(all).size).toBeGreaterThanOrEqual(EVENTS.length - drag + 1); });
  it('stands for any road until the circuit has loaded', () => { const e = EVENTS.find(x => x.track === 'bathurst')!; expect(stampNow(e)).toBe(rulesStamp(e, routeFor(e.id))); forgetTrack('bathurst'); try { const s = stampNow(e); expect(s).toBe(PHYSICS + '.'); expect(underRules(PHYSICS + '.abcx1', s)).toBe(true); expect(underRules('other-1.abcx1', s)).toBe(false); } finally { readTrackSync('bathurst'); } });
});
