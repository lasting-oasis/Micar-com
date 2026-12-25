import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { t } from '../i18n';
import { DRIVE_STRINGS } from './strings/drive';
import { HELP, WIDE, centreRegion, freest, goalFoot, helpBox, hits, messageBox, messageType, panelTop, phoneHud, phoneRaceIn, sideBySide, waitBox, type Page, type Scene as Seen, type Touch } from './hudLayout';
import { raceLayout } from './raceHud';
import { DEFAULTS, keyLabel, padLabel } from './bindings';
import { helpLine } from './words';
import { WITHDRAW_S } from './away';

// whole screens, and what a browser's own bars leave of one (331, 340, 304, 553, 604)
const LAND: [number, number][] = [[667, 331], [667, 375], [720, 360], [740, 304], [740, 360], [812, 331], [812, 375], [844, 340], [844, 390], [896, 414], [932, 430]];
const PORT: [number, number][] = [[340, 700], [360, 604], [360, 740], [375, 553], [375, 667], [390, 844], [412, 915], [430, 932]];
const YN = [false, true];
type Scene = Seen & { laps?: boolean; lapDone?: boolean; rows?: number };
const all = (p: Page, c: Touch, s: Scene) => phoneHud(p, c, s, s.event === 'lap' ? raceLayout(phoneRaceIn(p, c, { rows: s.rows ?? 4, laps: !!s.laps, lapDone: !!s.lapDone })) : undefined);

const scenes: [string, Scene][] = [
  ['free roam', { event: 'free', prompt: true }], ['free roam, a banner', { event: 'free', banner: true }], ['a circuit on its way', { event: 'free', loading: true }], ['a circuit on its way, in a ring', { event: 'free', loading: true, prompt: true }], ['and a banner', { event: 'free', loading: true, prompt: true, banner: true }], ['an outrun', { event: 'free', outrun: true, banner: true }],
  ['the controls, for a pad or keys', { event: 'free', help: true }], ['the controls at a ring', { event: 'free', help: true, prompt: true }], ['the controls, a circuit on its way', { event: 'free', help: true, loading: true, prompt: true }], ['the controls in an outrun', { event: 'free', help: true, outrun: true, banner: true }],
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
        const tight = (b: string) => W < WIDE && H < 760 && (c.gears || W < 352) && a.id === 'dash' && (b === 'banner' || b === 'prompt' || b === 'staging' || b === 'loading');
        for (const b of parts.slice(i + 1)) if (hits(a.b, b.b) && !tight(b.id)) bad.push(at + a.id + ' covers ' + b.id);
      });
    }
    expect([...new Set(bad)]).toEqual([]);
  });
  it('and the page puts the waiting line where the layout has it: with the messages on a phone, never at a fixed height over the lights', () => {
    const src = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8'), layer = src('./DriveLayer.tsx');
    expect(layer).toContain("goalAt = foot && goal ? (words && rule === 'lap' ? null :"); // (the goal's line of a lap race has the messages' own place)
    expect(layer).toContain('{!foot && !words && <StagingLine />}'); expect(layer).toMatch(/wait = loading \? t\(lang, 'msg\.loading'\) : foot \? waiting : '', words = said \|\| \(foot && prompt \? '' : wait\)/); // (a banner's line, and its place)
    expect(src('../strip/Challenge.tsx')).toMatch(/export function useStaging\(\): string/);
  });
  it('what is waited for has the messages\' place, and in a ring, where the Enter button has that, the arrow\'s row, which is free of the arrow then; it fits there in one row', () => {
    const src = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8'), c: Touch = { sticks: true, gears: true, nos: true, drift: true };
    for (const [W, H] of [...LAND, ...PORT]) {
      const p = { W, H }, ids = (s: Scene) => all(p, c, s).map(q => q.id), at = `${W}x${H}`, b = waitBox(p, panelTop(p) + 25); expect(ids({ event: 'free', loading: true }), at).toEqual(expect.arrayContaining(['cue', 'loading']));
      const ring = ids({ event: 'free', loading: true, prompt: true }); expect(ring, at).toEqual(expect.arrayContaining(['wait', 'prompt'])); expect(ring, at).not.toContain('cue'); expect(all(p, c, { event: 'free', loading: true, prompt: true }).find(q => q.id === 'wait')!.b, at).toEqual(b);
      for (const l of ['en', 'es'] as const) expect(37 + .445 * 16 * t(l, 'msg.loading').length, `${at} ${l}`).toBeLessThan(b.w); // (.445: as below)
    }
    expect(src('./DriveLayer.tsx')).toMatch(/style=\{\{ fontSize: 16, lineHeight: '20px' \}\}>\{wait\}</); expect(waitBox({ W: 844, H: 390 }, 101).h).toBe(20 + 6); // (its row and the box's own edge)
    expect(src('../VanillaThreeScene.tsx')).toContain('h.waits = rowTaken(u, h.touch, fuelNow());'); expect(src('./DriveLayer.tsx')).toContain('foot && waitAbove({ loading, prompt }) ? waitBox(page, topInset + 8) : null');
  });
  it('the controls line, for whoever holds a pad or has keys there, has room for all of its words: upright beside the round map, on its side where the messages go while there is none', () => {
    const c: Touch = { sticks: true, gears: true, nos: true, drift: true }, high: string[] = [], rows = (txt: string, most: number) => txt.split(' ').reduce(([n, at], w) => at && at + 1 + w.length > most ? [n + 1, w.length] : [n, at && at + 1 + w.length || w.length], [1, 0])[0];
    for (const [W, H] of [...LAND, ...PORT]) for (const sticks of YN) for (const gears of YN) {
      const p = { W, H }, b = helpBox(p, { ...c, sticks, gears }, panelTop(p) + 25); // (a letter is .43 of the type's size wide in Barlow, .49 in the Arial that stands in for it; 26 px are the box's own sides)
      for (const l of ['en', 'es'] as const) for (const dev of ['keys', 'pad'] as const) { const txt = helpLine(dev, DEFAULTS[dev], k => dev === 'pad' ? padLabel(k, 'xbox', l) : keyLabel(k, l), l, 'strip', true), h = HELP.pad + HELP.row * rows(txt, Math.floor((b.w - 26) / (.49 * HELP.size))); if (h > b.h) high.push(`${W}x${H} ${l} ${dev}: ${h} of ${b.h} px`); }
    }
    expect([...new Set(high)]).toEqual([]);
    const ids = (W: number, H: number, s: Scene) => all({ W, H }, c, { help: true, ...s }).map(q => q.id); expect(ids(390, 844, { event: 'free', prompt: true })).toEqual(expect.arrayContaining(['help', 'prompt', 'cue', 'map']));
    expect(ids(844, 390, { event: 'free' })).toContain('help'); expect(ids(844, 390, { event: 'free', prompt: true })).not.toContain('help'); expect(ids(390, 844, { event: 'lap' })).not.toContain('help');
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

describe('a place for words that may go to more than one', () => {
  const b = (x: number, y: number) => ({ x, y, w: 10, h: 4 });
  it('the first that covers nothing, else the one that covers least, and words before marks', () => {
    expect(freest([b(0, 0), b(0, 10)], [])).toEqual(b(0, 0)); expect(freest([b(0, 0), b(0, 10), b(0, 20)], [b(5, 2)])).toEqual(b(0, 10)); expect(freest([b(0, 0), b(0, 10)], [b(10, 0)])).toEqual(b(0, 0)); // side by side is not over it
    expect(freest([b(0, 0), b(0, 10)], [b(1, 0), b(8, 10)])).toEqual(b(0, 10)); expect(freest([b(0, 0), b(0, 10)], [b(9, 0), b(9, 3), b(9, 10)])).toEqual(b(0, 10));
    expect(freest([b(0, 0), b(0, 10)], [b(9, 0)], [b(0, 10)])).toEqual(b(0, 10)); expect(freest([b(0, 0), b(0, 10)], [], [b(1, 0), b(8, 10)])).toEqual(b(0, 10));
  });
});

describe('words side by side on the big map', () => {
  const w = (s: string) => s.length, at = (...rows: [number, string][]) => sideBySide(rows.map(([x, s]) => ({ x, parts: s.split(' · ') })), ' · ', w, 2);
  it('one line each where they keep clear of each other; of two that would meet the wider takes two lines, broken where they are shortest', () => {
    expect(at([0, 'aaaa · bbbb'], [20, 'cc'])).toEqual([['aaaa · bbbb'], ['cc']]);
    expect(at([0, 'aaaa · bbbb · cc'], [10, 'dd'])).toEqual([['aaaa ·', 'bbbb · cc'], ['dd']]); expect(at([0, 'dd'], [10, 'aaaa · bbbb · cc'], [40, 'ee'])).toEqual([['dd'], ['aaaa ·', 'bbbb · cc'], ['ee']]);
    expect(at([0, 'aaaa · bbbb'], [9, 'cccc · dddd · ee'])).toEqual([['aaaa ·', 'bbbb'], ['cccc ·', 'dddd · ee']]); // both, if one is not enough
  });
  it('words that cannot be broken stay whole: the other one gives way, or neither can', () => {
    expect(at([0, 'aaaaaaaa'], [8, 'cc · dd'])).toEqual([['aaaaaaaa'], ['cc ·', 'dd']]); expect(at([0, 'aaaaaaaa'], [4, 'cccccc'])).toEqual([['aaaaaaaa'], ['cccccc']]); expect(at()).toEqual([]);
  });
});
