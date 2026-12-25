import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { DICT } from './i18n';
it('every string key written out in the code has its words', () => {
  const files: string[] = [], walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.tsx?$/.test(f) && !/\.test\./.test(f)) files.push(p); } }; walk(join(__dirname));
  const bad: string[] = []; for (const f of files) { const s = readFileSync(f, 'utf8'); for (const m of s.matchAll(/(?<![\w.])t\((?:[\w.]+(?:\(\))?(?:\?\.\(\))?(?: \?\? '\w+')?),\s*'([\w.-]+)'\s*\)/g)) if (!(m[1] in DICT)) bad.push(f.slice(__dirname.length) + ': ' + m[1]); for (const m of s.matchAll(/(?<![\w.])t\('([\w-]+\.[\w.-]+)'\)/g)) if (!(m[1] in DICT)) bad.push(f.slice(__dirname.length) + ': ' + m[1]); }
  expect(files.length).toBeGreaterThan(100); expect([...new Set(bad)]).toEqual([]);
});
