import { describe, expect, it } from 'vitest';
import { ROWS, at, groupFields, rowsFor, shownHolds, stepped, valueOf } from './optionRows';
import { HOLDS, OPTION_DEFAULTS, parseOptions, type DriveOptions } from './options';
import { ACTS } from './bindings';
import { t } from '../i18n';

const words = (k: string) => (['en', 'es'] as const).map(l => t(l, k));
describe('the option rows', () => {
  it('every row, value, note and group has words in both languages, none of them the key', () => {
    for (const k of [...ROWS.flatMap(r => ['opt.' + r.id, ...r.lab, ...(r.note ? ['opt.' + r.id + '.d'] : [])]), ...ROWS.map(r => 'opt.g.' + r.group), ...ACTS.map(a => 'act.' + a), ...HOLDS.flatMap(h => ['ctl.' + h, 'ctl.' + h + '.aria'])]) for (const w of words(k)) { expect(w, k).toBeTruthy(); expect(w, k).not.toBe(k); }
  });
  it('steps through every value and round, each one a value the storage keeps', () => {
    for (const r of ROWS) { let o: DriveOptions = { ...OPTION_DEFAULTS }; const seen = new Set<unknown>(), from = at(r, o); for (let i = 0; i < r.vals.length; i++) { o = parseOptions(JSON.stringify({ ...o, [r.k]: stepped(r, o) })); seen.add(valueOf(r, o)); } expect(seen.size, r.id).toBe(r.vals.length); expect(at(r, o), r.id).toBe(from); }
  });
  it('a default is one of each row\'s values', () => { for (const r of ROWS) expect(r.vals, r.id).toContain(valueOf(r, OPTION_DEFAULTS)); });
  it('the two hold buttons never do the same thing: taking the other one\'s swaps them', () => { const h1 = ROWS.find(r => r.id === 'hold1')!; expect(stepped(h1, OPTION_DEFAULTS)).toEqual(['drift', 'nos']); });
  it('hold buttons: none for a bottle the car does not have, none in a drag but nitrous and looking back', () => {
    expect(shownHolds(['nos', 'drift'], false, false)).toEqual([null, 'drift']); expect(shownHolds(['nos', 'drift'], true, true)).toEqual(['nos', null]); expect(shownHolds(['handbrake', 'lookBack'], false, true)).toEqual([null, 'lookBack']);
  });
  it('without a touch screen there are no touch rows', () => { expect(rowsFor(false).some(r => r.touch)).toBe(false); expect(rowsFor(true).length).toBe(ROWS.length); expect(groupFields('controls')).toEqual(['steer', 'controls', 'leftHanded', 'holds']); });
});
