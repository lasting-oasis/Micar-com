import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import type { MemberState } from '../world/race';
import { called } from './challengeCopy';
import { askNow, replaceCopy } from './ReplacePrompt';

const src = readFileSync(fileURLToPath(new URL('./ReplacePrompt.tsx', import.meta.url)), 'utf8');

describe('replaceCopy', () => {
  it('names the money that will be replaced, with separators and no decimals', () => {
    expect(replaceCopy(1350)).toBe('Your $1,350 from this session will be replaced by your saved account.');
    expect(replaceCopy(1234567.8)).toBe('Your $1,234,568 from this session will be replaced by your saved account.');
    expect(replaceCopy(0)).toBe('Your $0 from this session will be replaced by your saved account.');
  });
});

describe('when the question is asked', () => {
  const free = { evType: null, paused: false, results: null }, card = { title: '', sub: '', pos: 1, failed: null, rows: [] };
  it('in the lobby and on the road at once; not over a race, whose keys would answer it, nor over its card: it waits', () => {
    expect(askNow(free, false)).toBe(true);
    expect([askNow({ ...free, evType: 'circuit' }, false), askNow({ ...free, evType: 'drag' }, true), askNow({ ...free, results: card }, false)]).toEqual([false, false, false]);
  });
  it('not from the moment a race of people calls its drivers: it begins by itself, and the car stands for a while as the circuit loads', () => {
    const room = (state: MemberState) => ({ members: [{ id: 'q', name: 'Beto', slot: 0, state: 'racing' as const, time: null, score: 0, why: null }, { id: 'p', name: 'Ana', slot: 1, state, time: null, score: 0, why: null }] });
    expect((['waiting', 'loading', 'ready', 'racing', 'finished', 'dnf'] as const).map(s => called(room(s), 'p'))).toEqual([false, true, true, true, false, false]);
    expect([called(null, 'p'), called(room('racing'), null), called(room('racing'), 'z')]).toEqual([false, false, false]);
    expect(askNow(free, true)).toBe(false);
  });
  it('in a pause, also of a race: the sign-in is asked for in its menu', () => { for (const c of [true, false]) expect(askNow({ ...free, evType: 'circuit', paused: true }, c)).toBe(true); });
  it('Escape is not taken while it waits, and the answer in focus is the one that changes nothing', () => {
    expect(src).toMatch(/if \(!ask\) return null;\s+return createPortal\(\s+<Card over modal /); expect(src, 'the menu keys work it by its [data-menu] card, and only while there is one').not.toContain('addEventListener');
    const buttons = [...src.matchAll(/<button type="button"([^>]*)>/g)].map(m => m[1]); expect(buttons).toHaveLength(2);
    expect(buttons.filter(b => /autoFocus/.test(b))).toEqual([expect.stringMatching(/data-first data-back onClick=\{cancel\}/)]);
  });
});
