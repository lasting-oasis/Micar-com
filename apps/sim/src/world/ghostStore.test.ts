import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { adoptRuns, keepRun, keptRun, keptRuns, runsOf, withDevice, type KeptRun, type Shelf } from './ghostStore';
import { EVENTS, freshStrip } from './data';

const gp = EVENTS.find(e => e.type === 'circuit')!, drift = EVENTS.find(e => e.type === 'drift')!;
const shelf = (limit = Infinity) => { const m = new Map<string, string>(); return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { if (v.length > limit) throw new Error('quota'); m.set(k, v); } } satisfies Shelf & { m: Map<string, string> }; };
const run = (r: string, t: number): KeptRun => ({ r, t, sec: [t / 3, t / 3, t / 3], cuts: [t / 3, t], slot: 1, style: 'coupe', g: 'G'.repeat(500) + t });

describe('the runs a device keeps', () => {
  it('keep the better run with its trace, apart for each driver', () => {
    const s = shelf(); expect(keepRun('u1', gp, run('a', 90), s)).toBe(true); expect(keepRun('u1', gp, run('a', 95), s)).toBe(false); expect(keepRun('u1', gp, run('a', 85), s)).toBe(true); expect(keptRun('u1', gp.id, 'a', s)).toEqual(run('a', 85)); expect(keptRun(null, gp.id, 'a', s)).toBeNull();
  });
  it('keep every rules\' result, and the traces of the last two', () => { const s = shelf(); for (const [r, t] of [['a', 90], ['b', 99], ['c', 98]] as const) keepRun(null, gp, run(r, t), s); expect(keptRuns(null, gp.id, s).map(b => [b.r, b.t, !!b.g])).toEqual([['a', 90, false], ['b', 99, true], ['c', 98, true]]); });
  it('without room, keep the result without its trace; without storage, for as long as the page lasts', () => {
    const s = shelf(400); expect(keepRun('u2', gp, run('a', 90), s)).toBe(true); expect(JSON.parse(s.m.get('micar.best.v1.u2.' + gp.id)!)).toEqual([{ ...run('a', 90), g: undefined }].map(({ g: _, ...b }) => b)); expect(keptRun('u2', gp.id, 'a', s)!.g).toBeDefined(); // the page still has it
    expect(keepRun('u3', gp, run('a', 90), null)).toBe(true); expect(keptRun('u3', gp.id, 'a', null)!.g).toBeDefined(); const none = shelf(0); expect(keepRun('u4', gp, run('a', 90), none)).toBe(true); expect(keptRun('u4', gp.id, 'a', none)!.t).toBe(90);
  });
  it('text that is not a list of runs is none', () => { const s = shelf(); s.m.set('micar.best.v1.guest.' + gp.id, '{"a":1'); expect(keptRuns(null, gp.id, s)).toEqual([]); s.m.set('micar.best.v1.guest.' + gp.id, '[1,{"t":3}]'); expect(keptRuns(null, gp.id, s)).toEqual([]); });
  it("a tester's runs, in any car with any part, are kept apart: no guest here drives against them, and no account takes them along", () => {
    const s = shelf(), tester = runsOf({ tester: true }), guest = runsOf({}); expect([guest, runsOf(undefined), runsOf({ accountId: 'u5' })]).toEqual([null, null, 'u5']);
    keepRun(tester, gp, run('a', 60), s); expect(keptRun(tester, gp.id, 'a', s)?.t).toBe(60); expect(keptRun(guest, gp.id, 'a', s)).toBeNull(); adoptRuns(guest, 'u5', s); expect(keptRun('u5', gp.id, 'a', s)).toBeNull(); expect(keptRun(tester, gp.id, 'a', s)?.t).toBe(60);
    for (const f of ['../VanillaThreeScene.tsx', './RaceMenuScreen.tsx', './GarageMenu.tsx']) { const src = readFileSync(fileURLToPath(new URL(f, import.meta.url)), 'utf8'); expect(src, f).toMatch(/runsOf\(/); expect(src, f).not.toMatch(/(?:withDevice|keptRun|keepRun)\([^;]*accountId/); }
  });
  it('a guest who signs in brings the better runs along', () => { const s = shelf(); keepRun(null, gp, run('a', 80), s); keepRun('u5', gp, run('a', 85), s); keepRun(null, drift, { r: 'a', p: 100 }, s); keepRun('u5', drift, { r: 'a', p: 900 }, s); adoptRuns(null, 'u5', s); expect(keptRun('u5', gp.id, 'a', s)!.t).toBe(80); expect(keptRun('u5', drift.id, 'a', s)!.p).toBe(900);
    expect(keptRuns(null, gp.id, s)).toEqual([]); adoptRuns(null, 'u6', s); expect(keptRuns('u6', gp.id, s)).toEqual([]); // moved: the next one to sign in here did not drive them
  });
  it('a best driven with no connection, which the server never hears of, is still the one to beat once it has said its own again: for an account as for a guest', () => { // (what the results card says of such a run: res.noEntry)
    const s = shelf(), old: KeptRun = { r: 'a', t: 90, sec: [30, 30, 30] };
    for (const who of ['u7', null]) { keepRun(who, gp, run('a', 90), s); expect(keepRun(who, gp, run('a', 80), s)).toBe(true); const back = freshStrip(); if (who) back.bests = { [gp.id]: [old] }; expect(withDevice(back, who, EVENTS, s).bests![gp.id].map(b => b.t)).toEqual([80]); expect(keptRun(who, gp.id, 'a', s)).toEqual(run('a', 80)); }
  });
  it('the menus see the device\'s runs and the account\'s, and no trace', () => { const s = shelf(); keepRun(null, gp, run('a', 80), s); const rec = freshStrip(), m = withDevice(rec, null, EVENTS, s); expect(m.bests![gp.id]).toEqual([{ r: 'a', t: 80, sec: [80 / 3, 80 / 3, 80 / 3] }]); expect(rec.bests).toBeUndefined(); expect(withDevice({ ...rec, bests: { [gp.id]: [{ r: 'a', t: 70 }] } }, null, EVENTS, s).bests![gp.id]).toEqual([{ r: 'a', t: 70 }]); });
});
