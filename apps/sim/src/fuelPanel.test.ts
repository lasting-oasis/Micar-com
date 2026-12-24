import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DICT } from './i18n';

// The fuel panel over the drive (App.tsx, RacingHud): what is written in it, read from its source as App brings the whole game along
const src = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8');
const panel = (() => { const a = src('./App.tsx'), i = a.indexOf('const RacingHud = '); return a.slice(i, a.indexOf('\n};', i)); })();

describe('the fuel panel', () => {
  it('has its words, and those for a screen reader, from the dictionary: it was in English on a Spanish page', () => {
    const jsx = panel.slice(panel.indexOf('return (\n')).replace(/\{\/\*[\s\S]*?\*\/\}/g, '');
    const texts = [...jsx.matchAll(/>([^<>{}]*)</g)].map(m => m[1].trim()).filter(x => /\p{L}{2}/u.test(x) && !/&&|=>|;/.test(x)), labels = [...jsx.matchAll(/aria-label=("[^"]*"|\{`[^`]*`\})/g)].map(m => m[1]);
    expect(jsx.length).toBeGreaterThan(3000); expect([...texts, ...labels]).toEqual([]);
    const keys = [...panel.matchAll(/\bt\(lang, '([^']+)'/g)].map(m => m[1]); expect(keys.length).toBeGreaterThan(5); expect(keys.filter(k => !DICT[k])).toEqual([]);
  });
  it('gives the speed in the driver\'s unit, the number the dash gives', () => {
    expect(src('./VanillaThreeScene.tsx')).toContain('drivingSpeed: spdNum(kmhOf(V), opt.units)'); expect(panel).toMatch(/\{drivingSpeed\}<\/span>\s*<span[^>]*>\{t\(lang, units === 'mph' \? 'opt\.units\.1' : 'opt\.units\.0'\)\}/);
  });
  it('puts the delivery button of a race where the page has room for it now, not where it had when the panel was last drawn', () => {
    expect(panel).toMatch(/const [^;\n]*\bpage = usePage\(\)/); expect(panel).toContain('messageFoot(page, '); expect(panel).not.toContain('window.inner');
  });
  it('and gives it the height a message has there; the pill starts where the layout has it on The Strip, off the road ahead of a low page', () => {
    expect(panel).toMatch(/bottom: messageFoot\(page, (\w+)\), minHeight: messageH\(page, \1\)/); expect(panel).toMatch(/style=\{inStrip \? \{ top: panelTop\(page\)(, [^}]*)? \} : undefined\}/);
  });
});
