import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { t } from '../i18n';
import { DRIVE_STRINGS } from './strings/drive';
import { WIDE, centreRegion, goalFoot, hits, messageBox, messageType, phoneHud, phoneRaceIn, type Page, type Scene as Seen, type Touch } from './hudLayout';
import { raceLayout } from './raceHud';
import { WITHDRAW_S } from './away';

// whole screens, and what a browser's own bars leave of one (331, 340, 304, 553, 604)
const LAND: [number, number][] = [[667, 331], [667, 375], [720, 360], [740, 304], [740, 360], [812, 331], [812, 375], [844, 340], [844, 390], [896, 414], [932, 430]];
const PORT: [number, number][] = [[340, 700], [360, 604], [360, 740], [375, 553], [375, 667], [390, 844], [412, 915], [430, 932]];
const YN = [false, true];
type Scene = Seen & { laps?: boolean; lapDone?: boolean; rows?: number };
const all = (p: Page, c: Touch, s: Scene) => phoneHud(p, c, s, s.event === 'lap' ? raceLayout(phoneRaceIn(p, c, { rows: s.rows ?? 4, laps: !!s.laps, lapDone: !!s.lapDone })) : undefined);

const scenes: [string, Scene][] = [
  ['free roam', { event: 'free', prompt: true }], ['free roam, a banner', { event: 'free', banner: true }], ['an outrun', { event: 'free', outrun: true, banner: true }],
  ['the lights', { event: 'lap', laps: true, count: true, goal: true }], ['the lights, a banner still up', { event: 'lap', laps: true, count: true, goal: true, banner: true }], ['a drift on its line', { event: 'drift', count: true, goal: true, banner: true }], ['a drag on its line', { event: 'drag', count: true, goal: true, banner: true }], ['the first lap', { event: 'lap', laps: true, banner: true }],
  ['a lap done, low fuel', { event: 'lap', laps: true, lapDone: true, fuel: 12, banner: true }], ['sixteen cars', { event: 'lap', laps: true, lapDone: true, rows: 16, banner: true }], ['sixteen cars on the grid', { event: 'lap', laps: true, count: true, rows: 16, goal: true }], ['a sprint', { event: 'lap', banner: true }],
  ['waiting for the others', { event: 'lap', laps: true, count: true, staging: true, goal: true }], ['waiting on a grid of sixteen', { event: 'lap', laps: true, count: true, rows: 16, staging: true, goal: true }], ['waiting for a drift', { event: 'drift', count: true, staging: true, goal: true }], ['waiting for a drag', { event: 'drag', count: true, staging: true, goal: true }],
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
        const tight = (b: string) => W < WIDE && H < 760 && (c.gears || W < 352) && a.id === 'dash' && (b === 'banner' || b === 'prompt' || b === 'staging');
        for (const b of parts.slice(i + 1)) if (hits(a.b, b.b) && !tight(b.id)) bad.push(at + a.id + ' covers ' + b.id);
      });
    }
    expect([...new Set(bad)]).toEqual([]);
  });
  it('and the page puts the waiting line where the layout has it: with the messages on a phone, never at a fixed height over the lights', () => {
    const src = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8'), layer = src('./DriveLayer.tsx');
    expect(layer).toContain("goalAt = foot && goal ? (words && rule === 'lap' ? null :"); // (the goal's line of a lap race has the messages' own place)
    expect(layer).toContain('{!foot && <StagingLine />}'); expect(layer).toMatch(/words = said \|\| \(foot \? waiting : ''\)/); // (a banner's line, and its place)
    expect(src('../strip/Challenge.tsx')).toMatch(/export function useStaging\(\): string/);
  });
  it("and every message fits its box, a whole sentence in two rows", () => {
    // all that is said there: the race's own lines (words.ts), the scene's sentences, the wait on the grid. No line of them is wider on average than .445 of
    // its letters' size (measured in Chromium in the messages' face, both languages); 37 px are the box's own sides
    const high: string[] = [], src = readFileSync(fileURLToPath(new URL('../VanillaThreeScene.tsx', import.meta.url)), 'utf8'), scene = [...src.matchAll(/\bsay\(t\(getLang\(\), '([\w.]+)'\)/g)].map(m => m[1]), keys = [...Object.keys(DRIVE_STRINGS).filter(k => k.startsWith('msg.')), ...scene, 'strip.ch.loading', 'strip.ch.getReady'];
    expect(scene).toEqual(expect.arrayContaining(['strip.away.back', 'strip.away.out', 'practice.tag', 'res.returned']));
    const said = keys.flatMap(k => (['en', 'es'] as const).map(l => ({ k: `${k} ${l}`, txt: t(l, k).replace('{s}', String(WITHDRAW_S)).replace(/\{\w+\}/g, '12,840') })));
    const rows = (txt: string, most: number) => txt.split(' ').reduce(([n, at], w) => at && at + 1 + w.length > most ? [n + 1, w.length] : [n, at && at + 1 + w.length || w.length], [1, 0])[0];
    for (const [W, H] of [...LAND, ...PORT]) for (const sticks of YN) for (const gears of YN) {
      const p = { W, H }, c: Touch = { sticks, gears, nos: true, drift: true }, box = messageBox(p, c);
      const tall = (txt: string) => { const f = messageType(p, c, txt.length); return 6 + f.row * rows(txt, Math.floor((box.w - 37) / (.445 * f.size))); };
      for (const s of [...said, { k: 'the longest of one row', txt: 'lap '.repeat(9).slice(0, 34) }, { k: 'the longest in large letters', txt: 'lap '.repeat(6).slice(0, 22) }]) if (tall(s.txt) > box.h) high.push(`${W}x${H} ${s.k}: ${tall(s.txt)} px`);
    }
    expect([...new Set(high)]).toEqual([]);
  });
  it('says what the race asks for on the grid wherever there is room: on every phone on its side, and on one of 844 upright', () => {
    for (const [W, H] of [...LAND, [390, 844] as [number, number]]) for (const event of ['lap', 'drift', 'drag'] as const) for (const sticks of YN) for (const gears of YN)
      expect(goalFoot({ W, H }, { sticks, gears, nos: true, drift: event !== 'drag' }, event), `${W}x${H} ${event}`).not.toBeNull();
  });
});
