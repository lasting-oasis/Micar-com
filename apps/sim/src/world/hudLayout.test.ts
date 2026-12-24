import { describe, expect, it } from 'vitest';
import { WIDE, centreRegion, goalFoot, hits, phoneHud, phoneRaceIn, type Page, type Scene as Seen, type Touch } from './hudLayout';
import { raceLayout } from './raceHud';

const LAND: [number, number][] = [[667, 375], [720, 360], [740, 360], [812, 375], [844, 340], [844, 390], [896, 414], [932, 430]];
const PORT: [number, number][] = [[340, 700], [360, 740], [375, 667], [390, 844], [412, 915], [430, 932]];
const YN = [false, true];
type Scene = Seen & { laps?: boolean; lapDone?: boolean; rows?: number };
const all = (p: Page, c: Touch, s: Scene) => phoneHud(p, c, s, s.event === 'lap' ? raceLayout(phoneRaceIn(p, c, { rows: s.rows ?? 4, laps: !!s.laps, lapDone: !!s.lapDone })) : undefined);

const scenes: [string, Scene][] = [
  ['free roam', { event: 'free', prompt: true }], ['free roam, a banner', { event: 'free', banner: true }], ['an outrun', { event: 'free', outrun: true, banner: true }],
  ['the lights', { event: 'lap', laps: true, count: true, goal: true }], ['a drift on its line', { event: 'drift', count: true, goal: true, banner: true }], ['a drag on its line', { event: 'drag', count: true, goal: true, banner: true }], ['the first lap', { event: 'lap', laps: true, banner: true }],
  ['a lap done, low fuel', { event: 'lap', laps: true, lapDone: true, fuel: 12, banner: true }], ['sixteen cars', { event: 'lap', laps: true, lapDone: true, rows: 16, banner: true }], ['sixteen cars on the grid', { event: 'lap', laps: true, count: true, rows: 16, goal: true }], ['a sprint', { event: 'lap', banner: true }],
  ['a drift event, low fuel', { event: 'drift', fuel: 12, banner: true }], ['a drag, low fuel', { event: 'drag', fuel: 12, banner: true }],
];

describe('the driving screen on a phone: nothing covers the road ahead, nothing covers anything else', () => {
  for (const [W, H] of [...LAND, ...PORT]) it(`${W}x${H}`, () => {
    const p = { W, H }, road = centreRegion(p), bad: string[] = [];
    for (const [name, s] of scenes) for (const sticks of YN) for (const gears of YN) for (const nos of YN) for (const left of YN) {
      const c: Touch = { sticks, gears: gears || s.event === 'drag', nos, drift: s.event !== 'drag', left }, parts = all(p, c, s);
      const at = `${name}, ${sticks ? 'sticks' : 'buttons'}${c.gears ? ' + gears' : ''}${nos ? ' + nos' : ''}${left ? ', left-handed' : ''}: `;
      parts.forEach((a, i) => {
        if (hits(a.b, road)) bad.push(at + a.id + ' covers the road');
        if (a.b.x < 0 || a.b.y < 0 || a.b.x + a.b.w > W + .01 || a.b.y + a.b.h > H + .01) bad.push(at + a.id + ' is off the screen');
        // a short phone upright has no free line between the road and the dash once the gear buttons (or a page too narrow
        // for the dash beside the pedals) push the dash up: a message covers the dash for its moment
        const tight = (b: string) => W < WIDE && H < 760 && (c.gears || W < 352) && a.id === 'dash' && (b === 'banner' || b === 'prompt');
        for (const b of parts.slice(i + 1)) if (hits(a.b, b.b) && !tight(b.id)) bad.push(at + a.id + ' covers ' + b.id);
      });
    }
    expect([...new Set(bad)]).toEqual([]);
  });
  it('says what the race asks for on the grid wherever there is room: on every phone on its side, and on one of 844 upright', () => {
    for (const [W, H] of [...LAND, [390, 844] as [number, number]]) for (const event of ['lap', 'drift', 'drag'] as const) for (const sticks of YN) for (const gears of YN)
      expect(goalFoot({ W, H }, { sticks, gears, nos: true, drift: event !== 'drag' }, event), `${W}x${H} ${event}`).not.toBeNull();
  });
});
