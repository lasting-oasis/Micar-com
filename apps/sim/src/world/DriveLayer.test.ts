import { createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RoomView } from './race';
import { t } from '../i18n';
import { NO_CAPS, useGameStore } from '../store';
import { STOCK_CFG } from './data';
import { useDriveUi } from './driveUi';
import { DriveLayer } from './DriveLayer';
import { goalFoot, helpBox, messageBox, messageFoot, messageType, panelTop, waitBox, type Touch } from './hudLayout';

vi.mock('react-dom', async real => ({ ...await real<typeof import('react-dom')>(), createPortal: (x: unknown) => x })); // (a server render has no portals)

// The driving layer as the page draws it with `ui` and `game` in the stores (a server render reads a store's first state): what lies on the
// road, under App's own panels, and what lies over them.
const stores = [useDriveUi.getInitialState(), useGameStore.getInitialState()] as const, clean = stores.map(s => ({ ...s }));
function drawn(W: number, H: number, ui: object, game: object = {}): { road: string; over: string } {
  Object.assign(stores[0], clean[0], ui); Object.assign(stores[1], clean[1], { playerId: 'b' }, game);
  vi.stubGlobal('window', { innerWidth: W, innerHeight: H, location: { origin: 'http://localhost' } }); vi.stubGlobal('document', { hidden: false, body: {}, activeElement: null });
  const [, road, over] = renderToStaticMarkup(createElement(DriveLayer, { canvasRef: createRef<HTMLCanvasElement>() })).split('<div data-drive-layer'); return { road, over };
}
afterEach(() => { stores.forEach((s, i) => Object.assign(s, clean[i])); vi.unstubAllGlobals(); });
const says = (key: string, s: string, over = {}) => ({ txt: t('en', key).replace('{s}', s), bad: false, hold: false, id: 1, ...over }), PHONES = [[667, 331], [740, 304], [812, 331], [375, 553], [360, 604], [340, 700]] as const;

describe('what is said on the road, on a phone', () => {
  it("has the layout's box, between the thumbs, in the type that fits it; the prompt and the goal's line are no wider", () => {
    const back = says('strip.away.back', '12'), on = { driving: true, district: 'strip' };
    for (const [W, H] of PHONES) for (const gears of [false, true]) {
      const p = { W, H }, c: Touch = { sticks: true, gears, nos: false, drift: true }, w = messageBox(p, c).w, f = messageType(p, c, back.txt.length), place = `style="top:auto;bottom:${messageFoot(p, c)}px;max-width:${w}px"`, at = `${W}x${H}${gears ? ' gears' : ''}`;
      expect(drawn(W, H, { ...on, gears, banner: back }).road, at).toMatch(new RegExp(`${place}><div data-banner="true"[^>]* style="font-size:${f.size}px;line-height:${f.row}px">${back.txt}<`));
      expect(drawn(W, H, { ...on, gears, prompt: '[Enter] Circuit: Harbour GP' }).over, at).toContain(`<button data-prompt="true" ${place}`);
      const up = goalFoot(p, c, 'lap'), goal = drawn(W, H, { ...on, gears, goal: 'circuit', evType: 'circuit' }).over;
      if (up === null) expect(goal, at).not.toContain('data-goal'); else expect(goal, at).toMatch(new RegExp(`data-goal="true"[^>]* style="bottom:${up}px;max-width:${w}px"`));
    }
  });
});

describe('a circuit on its way', () => {
  const on = { driving: true, district: 'strip', loading: true }, line = t('en', 'msg.loading'), button = '<button data-prompt', back = { prompt: '[Enter] Back to the paddock' };
  it('is said for as long as it is, where the messages go; a word that is said meanwhile only has the place until it fades', () => {
    for (const [W, H] of [...PHONES, [1280, 720]]) {
      expect(drawn(W, H, on).road, `${W}x${H}`).toMatch(new RegExp(`role="status"[^>]*>${line}<`)); expect(drawn(W, H, { ...on, loading: false }).road).not.toContain(line);
      const q = drawn(W, H, { ...on, banner: { txt: 'Drift assist on', bad: false, hold: false, id: 1 } }).road; expect(q).toContain('>Drift assist on<'); expect(q).not.toContain(line);
    }
  });
  it('leaves a phone its Enter button, which has the same place, and is said in the arrow\'s row meanwhile: a driver who changes their mind gets out by a ring, and knows what they give up. A desktop has room for both', () => {
    for (const [W, H] of PHONES) {
      const panel = panelTop({ W, H }) + 25, ring = { ...on, ...back, topInset: panel - 8 }, b = waitBox({ W, H }, panel), up = new RegExp(`style="top:${b.y}px;max-width:${b.w}px"><div data-wait="true" role="status"[^>]*>${line}<`), q = drawn(W, H, ring), at = `${W}x${H}`;
      expect(q.over, at).toContain(button); expect(q.over, at).toMatch(up); expect(q.road, at).not.toContain('data-banner');
      expect(/data-wait="true"[^>]* class="([^"]*)"/.exec(q.over)![1].split(' '), at + ': over the words that stand there on a low tank (App: "Low fuel"), and solid, so that they do not show through').toContain('bg-night');
      const word = drawn(W, H, { ...ring, banner: { txt: 'Drift assist on', bad: false, hold: false, id: 1 } }); expect(word.over, at).toMatch(up); expect(word.road, at).toContain('>Drift assist on<'); // (the place is its own)
      for (const o of [{ ...ring, prompt: '' }, { ...ring, loading: false }]) { const n = drawn(W, H, o); expect(n.road + n.over, at).not.toContain('data-wait'); }
    }
    const q = drawn(1280, 720, { ...on, ...back }); expect(q.over).toContain(button); expect(q.road).toContain(line); expect(q.road + q.over).not.toContain('data-wait');
  });
  it('and a word that was just said still has it to itself, until it fades', () => {
    for (const [W, H] of PHONES) expect(drawn(W, H, { ...on, ...back, banner: { txt: 'Drift assist on', bad: false, hold: false, id: 1 } }).over, `${W}x${H}`).not.toContain(button);
  });
  it('is said in the warm-up too, whose own line is held there as long as it is on: the driver has chosen a race since. It is there again when nothing is waited for, and a word that fades goes before both', () => {
    const now = t('en', 'warm.launch'), warm = { warmup: true, banner: { txt: 'Full throttle to the white line', bad: false, hold: true, id: 1 } };
    for (const [W, H] of [...PHONES, [1280, 720]]) {
      const q = drawn(W, H, { ...on, ...warm }).road, at = `${W}x${H}`; expect(q, at).toMatch(new RegExp(`role="status"[^>]*>${line}<`)); expect(q, at).not.toContain(now); expect(drawn(W, H, { ...on, ...warm, loading: false }).road, at).toContain(`>${now}<`);
      expect(drawn(W, H, { ...on, ...warm, ...back }).over, at).toContain(button); expect(drawn(W, H, { ...on, ...warm, banner: { ...warm.banner, txt: 'Drift assist on', hold: false } }).road, at).toContain('>Drift assist on<');
    }
  });
});

describe('on a grid of people', () => {
  it('a word on the scenery stands alone: who is ready is said again when it has faded', () => {
    const m = (id: string, state: string, slot: number) => ({ id, name: id, slot, state, time: null, score: 0, why: null }), race = { code: 'K7M2QX', eventId: 'harbour_gp', car: 'ronin', hostId: 'a', phase: 'loading', raceNo: 1, max: 4, members: [m('a', 'loading', 0), m('b', 'ready', 1)], goAt: null, closesAt: null, last: null, note: null } as unknown as RoomView;
    const on = { driving: true, district: 'strip', netRace: true, staging: true }, ready = 'Loading the circuit: 1 of 2 ready', late = t('en', 'msg.lateScenery');
    for (const [W, H] of [...PHONES, [1280, 720]]) { expect(drawn(W, H, on, { race }).road, `${W}x${H}`).toContain(ready); const q = drawn(W, H, { ...on, banner: { txt: late, bad: true, hold: false, id: 1 } }, { race }).road; expect(q).toContain(late); expect(q, `${W}x${H}`).not.toContain(ready); }
  });
});

describe('what is said in the lobby', () => {
  const member = (id: string, state: string, slot: number) => ({ id, name: id.toUpperCase(), slot, state, time: null, score: 0, why: null }), out = says('strip.away.out', '30', { bad: true, hold: true });
  const race = { code: 'K7M2QX', eventId: 'harbour_gp', car: 'ronin', hostId: 'a', phase: 'racing', raceNo: 1, max: 4, members: [member('a', 'racing', 0), member('b', 'dnf', 1)], goAt: 0, closesAt: null, last: null, note: null } as unknown as RoomView;
  const lobby = { lobby: true, counter: true, driving: false, district: 'strip', banner: out }, card = { title: 'Did not finish', sub: '', pos: 2, failed: null, rows: [] };
  it('lies over its cards: a driver taken out of a race of people for being away reads why, with the waiting room or that race\'s card already up', () => {
    for (const [W, H] of [...PHONES, [1280, 720]]) for (const [name, ui] of [['Waiting room', lobby], ['Did not finish', { ...lobby, results: card }]] as const) {
      const { road, over } = drawn(W, H, ui, { race }), at = over.indexOf(`aria-label="${name}"`);
      expect(road, `${W}x${H}`).not.toContain(out.txt); expect(at, name).toBeGreaterThan(0); expect(over.indexOf(out.txt), `${W}x${H} ${name}`).toBeGreaterThan(at);
    }
  });
  it('and hides nothing of the waiting room, and is whole: it has the row over it, between the MiCar link and a phone\'s pause button', () => {
    for (const [W, H] of [...PHONES, [1025, 640], [1280, 720]]) {
      const { over } = drawn(W, H, lobby, { race }), [l, r, h, size, row] = /class="absolute text-center left-\[(\d+)px\] right-\[(\d+)px\] top-0 h-\[(\d+)px\][^"]*"><div data-banner[^>]* style="font-size:(\d+)px;line-height:(\d+)px"/.exec(over)!.slice(1).map(Number);
      expect(l).toBeGreaterThanOrEqual(76); expect(r).toBeGreaterThanOrEqual(60); // (the link: x 16 to 76; the button: right-3, w-12)
      expect(over).toMatch(/aria-label="Waiting room" class="[^"]* bottom-6 [^"]*md:top-24 [^"]*max-h-\[calc\(100dvh-6rem\)\]/); expect(h).toBeLessThanOrEqual(6 * 16 - 6 * 4); // (the card: 96 px lower than the page, and 24 px from the bottom of a phone's or 96 px from the top)
      const most = Math.floor((W - l - r - 37) / (.445 * size)); // letters in a row, as in hudLayout.test.ts
      for (const lang of ['en', 'es'] as const) for (const txt of [t(lang, 'strip.away.out').replace('{s}', '30'), t(lang, 'res.returned').replace('{money}', '$1,012,840')]) {
        let rows = 1, at = 0; for (const w of txt.split(' ')) { at += w.length + (at ? 1 : 0); if (at > most) { rows++; at = w.length; } }
        expect(6 + rows * row, `${W}x${H} ${txt}`).toBeLessThanOrEqual(h);
      }
    }
  });
});

describe('the controls line', () => {
  it('names the bottle and the gears only for a car that has them', () => {
    const drive = (car: object, nos: number, ui = {}) => drawn(1366, 625, { driving: true, district: 'strip', gears: true, ...ui }, { drivingCarId: 'c', gameState: { players: { b: { inventory: [{ id: 'c', bodyStyle: 'sedan', year: 2024, ...car }] } } }, strip: { cars: { c: { cfg: { ...STOCK_CFG, perf: { ...STOCK_CFG.perf, nos } } } } } }), says = (car: object, nos: number) => /<div data-help="true"[^>]*>([^<]*)</.exec(drive(car, nos).road)![1], paused = (car: object) => drive(car, 0, { paused: true }).over;
    const motor = { make: 'Tezla', model: 'Modell 3' }, petrol = { make: 'Toyota', model: 'Camry' }; expect(says(petrol, 1)).toMatch(/nitrous/i); expect(says(petrol, 0)).not.toMatch(/nitrous/i); expect(says(motor, 1)).not.toMatch(/nitrous/i); // (a record from before may hold a tier no motor takes)
    const up = t('en', 'act.shiftUp'); expect(paused(petrol)).toContain(up); expect(paused(motor)).not.toContain(up);
  });
  const line = (district: string, ui = {}) => /<div data-help="true" class="([^"]*)" style="([^"]*)">W\/↑ [^<]*<\/div>/.exec(drawn(1366, 625, { driving: true, district, ...ui }).road)!, cls = (district: string) => line(district)[1];
  it('is not cut off in the town, which has nothing else that tells its keys: it takes as many rows as the page needs', () => {
    expect(cls('town')).not.toMatch(/truncate|nowrap/); expect(cls('town')).toMatch(/\bw-max max-w-/); // (without w-max it would have half the page: it starts in its middle)
    expect(cls('strip')).toMatch(/\btruncate whitespace-nowrap\b/); // (the start lights are right under it, and all of it is in the pause card)
  });
  it('stands under the car panel on The Strip, however far down that reaches, and in the town where it always did', () => {
    expect(line('strip', { topInset: 130 })[2]).toMatch(/^top:146px;/); expect(line('strip', { topInset: 0 })[2]).not.toContain('top:'); expect(line('town', { topInset: 130 })[2]).not.toContain('top:');
  });
  it("on a phone's screen (a pad or a keyboard in hand) it covers neither the guide's arrow nor the map, and is not cut off: upright beside the map, on its side in the messages' place, and only while nothing is said there", () => {
    const at = (w: number, h: number, ui = {}, district = 'strip') => /<div data-help="true" class="([^"]*)" style="([^"]*)">/.exec(drawn(w, h, { driving: true, district, topInset: 93, ...ui }).road)!, up = helpBox({ W: 390, H: 844 }, { sticks: true, gears: false, nos: false, drift: true }, 101);
    const [, cls, style] = at(390, 844); expect(cls).not.toMatch(/truncate|nowrap|-translate-x/); expect(style).toContain(`left:${up.x}px;top:${up.y}px;max-width:${up.w}px`); expect(at(844, 390)[2]).toMatch(/^bottom:\d+px;max-width:460px/); expect(at(844, 390)[1]).not.toMatch(/truncate|nowrap/);
    expect(at(390, 844, {}, 'town')[1]).toMatch(/left-1\/2/);
    expect(/<div data-help="true"[^>]*>([^<]*)</.exec(drawn(390, 844, { driving: true, district: 'strip' }).road)![1]).not.toMatch(/ · /); // (a row ends with its dot)
  });
});

describe('the results card', () => {
  it('gives a driver who is out, or still racing, a dash in the place of a place, in its list and in its table', () => {
    const rows = [{ name: 'Ana', me: false, txt: '21.00' }, { name: 'Beto', me: true, txt: 'DNF', out: true }], card = { title: 'Place', sub: '', pos: 1, failed: null };
    expect(drawn(1280, 720, { results: { ...card, rows } }).over).toMatch(/<span>1\. Ana<\/span>.*<span>– Beto<\/span>/);
    expect([...drawn(1280, 720, { results: { ...card, rows: rows.map(r => ({ ...r, gap: '' })) } }).over.matchAll(/<td class="pl-1 py-1">([^<]*)<\/td>/g)].map(m => m[1])).toEqual(['1', '–']);
  });
  // pressed too soon it took the place of the run that was still to be paid, and in a rental there was no car for the next one
  it('keeps "Race again" where it is while the answer to the run is still to come, and lets nobody press it; Continue is there all the while', () => {
    const on = { driving: true, district: 'strip', resultKey: 'a', results: { title: 'You win', sub: '', pos: 1, failed: null, rows: [], pays: 1800 } }, reward = { cash: 1800, octane: 0, rep: 0, stamps: [] };
    const again = (ui: object, caps = { ...NO_CAPS, runs: true }) => { const { over } = drawn(1280, 720, { ...on, ...ui }, { caps }), b = (word: string) => new RegExp(`<button([^>]*)>${word}`).exec(over)?.[1]; expect(b('Continue')).toMatch(/^ data-first="true"(?!.*disabled="")/); return b('Race again')?.includes('disabled=""'); };
    for (const settling of [null, 'saving', 'held']) expect(again({ settling }), String(settling)).toBe(true);
    for (const ui of [{ settling: 'saving', reward }, { settling: null, reward }, { settling: 'late' }, { settling: 'refused' }, { settling: 'noEntry', resultKey: null }, { settling: null, resultKey: null }]) expect(again(ui), JSON.stringify(ui)).toBe(false); // paid, or not to be paid any more, or a run nothing was to be paid for
    expect(again({ settling: null }, NO_CAPS)).toBe(false); // a server from before runs had names answers none
  });
});

describe('the cards over a drive', () => {
  it('begin under the MiCar link on a narrow upright phone, which would lie over their corner', () => {
    const on = { driving: true, district: 'strip' }, card = { title: 'Did not finish', sub: '', pos: 2, failed: null, rows: [] };
    for (const [name, ui] of [['Paused', { ...on, paused: true }], ['Did not finish', { ...on, results: card }]] as const) expect(+(new RegExp(`aria-label="${name}" class="[^"]*\\[@media\\(max-width:480px\\)\\]:pt-\\[(\\d+)px\\]`).exec(drawn(375, 667, ui).over)?.[1] ?? 0), name).toBeGreaterThan(16 + 37); // (the link: top-4, 37 px high)
  });
});
