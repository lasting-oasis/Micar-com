import { readdirSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TRACKS } from '../strip/district';
import { readTrackSync, setTrackDir } from '../strip/districtNode';
import { seedWorld } from '../random';
import { toCsv, type Suite } from './suite';

// Every suite of the driving lab, in its short form: a file in lab/suites/ is found and run here without being named.
const names = readdirSync(path.resolve(__dirname, 'suites')).filter(f => f.endsWith('.ts')).map(f => f.slice(0, -3));
beforeAll(() => { setTrackDir(path.resolve(process.cwd(), 'public/strip/tracks')); for (const t of TRACKS) readTrackSync(t.id); });
afterAll(() => { seedWorld(null); });

describe('the driving lab', () => {
  it('has its suites', () => { expect(names).toEqual(expect.arrayContaining(['clock', 'controls', 'ground', 'nitrous', 'races', 'rivals', 'routes'])); });
  it('writes tables whose columns stay apart, whatever they are called', () => { expect(toCsv([{ 'a, b': 1, c: 'x "y"' }, { c: 2 }])).toBe('"a, b",c\n1,"x ""y"""\n,2\n'); });
  it.each(names)('%s', async name => {
    const { suite } = await import(`./suites/${name}.ts`) as { suite: Suite };
    expect(suite.id).toBe(name); const r = suite.run(false);
    expect(r.checks.length).toBeGreaterThan(0); expect(r.rows.length).toBeGreaterThan(0); expect(toCsv(r.rows).split('\n').length).toBeGreaterThan(1);
    expect(r.checks.filter(c => !c.ok).map(c => `${c.name}: ${c.got}, wanted ${c.want}`)).toEqual([]);
  }, 60000);
});
