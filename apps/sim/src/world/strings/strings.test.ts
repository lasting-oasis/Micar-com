import { describe, expect, it } from 'vitest';
import { t } from '../../i18n';
import { WORLD_STRING_FILES } from './index';

describe('the driving game\'s strings', () => {
  const all = Object.entries(WORLD_STRING_FILES).flatMap(([file, d]) => Object.entries(d).map(([key, e]) => ({ file, key, e })));
  it('every string has both languages, neither empty', () => {
    expect(all.filter(({ e }) => !e.en?.trim() || !e.es?.trim()).map(x => x.file + ': ' + x.key)).toEqual([]);
  });
  it('a key is defined once, in one file', () => {
    const seen = new Map<string, string>(), twice: string[] = [];
    for (const { file, key } of all) { if (seen.has(key)) twice.push(`${key} (${seen.get(key)}, ${file})`); seen.set(key, file); }
    expect(twice).toEqual([]);
  });
  it('both languages name the same blanks to fill', () => {
    const blanks = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(' ');
    expect(all.filter(({ e }) => blanks(e.en) !== blanks(e.es)).map(x => x.file + ': ' + x.key)).toEqual([]);
  });
  it('the dictionary serves them, and does not hide an older string of the same name', () => {
    for (const { key, e } of all) { expect(t('en', key)).toBe(e.en); expect(t('es', key)).toBe(e.es); }
  });
});
