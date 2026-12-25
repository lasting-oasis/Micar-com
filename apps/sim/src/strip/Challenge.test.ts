import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RoomView } from '../world/race';
import { useGameStore } from '../store';
import { WaitingRoom } from './Challenge';
import { placeText, rowsOf } from './challengeCopy';

/** the waiting room as the page draws it with `over` in the store (a server render reads the store's first state) */
const first = useGameStore.getInitialState(), clean = { ...first };
const drawn = (over: object): string => { Object.assign(first, { playerId: 'b' }, over); vi.stubGlobal('window', { location: { origin: 'http://localhost' } }); return renderToStaticMarkup(createElement(WaitingRoom)); };
const texts = (html: string, tag: string) => [...html.matchAll(new RegExp(`<${tag}\\b[^>]*>(.*?)</${tag}>`, 'g'))].map(m => m[1].replace(/<[^>]+>/g, '|').replace(/\|+/g, '|').replace(/^\||\|$/g, ''));
afterEach(() => { Object.assign(first, clean); vi.unstubAllGlobals(); });

const member = (id: string, state: string, slot = 0) => ({ id, name: id.toUpperCase(), slot, state, time: null, score: 0, why: null });
const row = (id: string, pos: number, time: number | null, why: string | null = null) => ({ id, name: id.toUpperCase(), pos, time, score: 0, why });
const room = (over: Record<string, unknown> = {}) => ({ code: 'K7M2QX', eventId: 'royal_drag', car: 'ronin', hostId: 'a', phase: 'open', raceNo: 2, max: 4, members: ['a', 'b', 'c'].map(id => member(id, 'waiting')), goAt: null, closesAt: null, last: null, note: null, ...over }) as unknown as RoomView;

describe('the waiting room: the race to come', () => {
  it('has its circuit fetched while the drivers wait, whatever the host changes it to', () => {
    const src = readFileSync(fileURLToPath(new URL('./Challenge.tsx', import.meta.url)), 'utf8'), waiting = src.slice(src.indexOf('export function WaitingRoom()'));
    expect(waiting).toMatch(/track = EVENTS\.find\(e => e\.id === room\?\.eventId\)\?\.track;/); expect(waiting).toContain('useEffect(() => { if (track) useDriveUi.setState({ ahead: track }); }, [track]);');
    expect(waiting.indexOf('ahead: track')).toBeLessThan(waiting.indexOf('if (!room) return null;')); // (a hook, before the way out)
  });
});

describe('the waiting room: the last race', () => {
  const last = { raceNo: 2, eventId: 'royal_drag', rows: [row('a', 1, 21), row('b', 2, 75.5), row('c', 3, null, 'quit')] };
  it('numbers who came home, and gives a driver who is out a dash, not a place', () => {
    const html = drawn({ race: room({ last }) });
    expect(texts(html.slice(html.indexOf('<ol')), 'li')).toEqual(['1. A|21.00', '2. B|1:15.50', '– C|DNF']);
  });
  it('by the one rule for the place on every card with a race on it (the results card: DriveLayer.test.ts)', () => {
    const rows = rowsOf([...last.rows, row('d', 4, null)], 'b', false, { dnf: 'DNF', racing: 'Racing' });
    expect(rows.map((r, i) => placeText(r, i))).toEqual(['1.', '2.', '–', '–']); expect(rows.map((r, i) => placeText(r, i, ''))).toEqual(['1', '2', '–', '–']); // (in a table without the dot)
  });
});
