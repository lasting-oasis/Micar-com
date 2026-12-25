import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CoreDriver } from '../core/driver';
import { corePhysics } from '../core/switch';
import { STOCK_CFG, TUNE_DEF, FLEET_SPECS, driveSpecFor } from '../data';
import { STEP } from '../driver';
import { NO_INPUT, PHYSICS_VERSION, carParams } from '../physics';
import { PHYSICS, PHYSICS_PRINT } from '../rules';
import { seedWorld } from '../random';
import { soundFactsFor } from '../../sound/carSound';
import { TRACKS } from '../strip/district';
import { readTrackSync, setTrackDir } from '../strip/districtNode';
import { LabWorld } from './race';
import { cameraOf, paramsOf, redrive, replayed, rerace, soundOf, whyNot } from './replay';
import { BLOCK_STEPS, COLUMNS, cell, csv, inputAt, readTrace } from './trace';

beforeAll(() => { setTrackDir(path.resolve(process.cwd(), 'public/strip/tracks')); for (const t of TRACKS) readTrackSync(t.id); });
afterEach(() => { seedWorld(null); });
/** a race recorded from its first step, as a file would hold it */
const recorded = (event = 'mountain_sprint', seconds = 30, o: { seed?: number; rivals?: boolean; close?: boolean } = {}) => { const w = new LabWorld({ event, seed: 5, ...o }), r = w.record('test'); w.pilot(); w.play(seconds, 1 / 60); return { w, json: JSON.stringify(r.data()) }; };

describe('a recording of a drive', () => {
  it('has every step, what was asked for and what the car had, and comes back from a file to the last digit', () => {
    const { w, json } = recorded(), t = readTrace(json); expect(t.header).toMatchObject({ test: 'test', event: 'mountain_sprint', seed: 5, physics: PHYSICS, hz: 120, people: 0 }); expect(PHYSICS).toBe(`${PHYSICS_VERSION}-${PHYSICS_PRINT}`); // (its print too: a change to the cars between two releases says so)
    expect(t.blocks.reduce((a, b) => a + b.n, 0)).toBe(w.D.ticks); expect(w.D.ticks).toBe(3600);
    const last = t.blocks[t.blocks.length - 1]; for (const c of ['x', 'z', 'h', 'u', 'rpm', 'nos'] as const) expect(cell(last, last.n - 1, c)).toBe(w.D.V[c]);
    // on the grid the driver is steering for its line already (asked for) and the race holds the wheel straight (what the car had), in a block of its own
    expect(inputAt(t.blocks[0], 100, true).steer).not.toBe(0); expect(inputAt(t.blocks[0], 100).steer).toBe(0);
    const go = t.blocks.flatMap(b => b.events).find(e => e.kind === 'go')!; expect(t.blocks.filter(b => b.held).reduce((a, b) => a + b.n, 0)).toBe(go.tick); expect(t.blocks.map(b => !!b.held)).toEqual([true, false, false, false]);
    expect(t.blocks.flatMap(b => b.events).filter(e => e.kind === 'shift').length).toBeGreaterThan(2); expect(t.blocks.flatMap(b => b.events).some(e => e.who === 'race' && e.kind === 'sound')).toBe(true);
    const seq = t.blocks.flatMap(b => b.events).map(e => e.seq); expect(seq).toEqual(seq.map((_, i) => i + 1));
    expect(t.blocks.flatMap(b => b.frames).reduce((a, f) => a + f.steps, 0)).toBe(3600);
    expect(csv(t).split('\n')).toHaveLength(3602); expect(csv(t).split('\n')[0].split(',')).toEqual([...COLUMNS]);
  });
  it('keeps the end of a long drive and stays the same size', () => {
    const w = new LabWorld({ seed: 2, traffic: 0 }), r = w.record('long', 20); w.play(95, 1 / 30); const t = r.data(), n = t.blocks.reduce((a, b) => a + b.n, 0);
    expect(n * STEP).toBeGreaterThanOrEqual(20); expect(n * STEP).toBeLessThanOrEqual(30); expect(t.dropped).toBeGreaterThan(5); expect(cell(t.blocks[t.blocks.length - 1], t.blocks[t.blocks.length - 1].n - 1, 'tick')).toBe(w.D.ticks); expect(whyNot(t)).toBe('it is not of an event');
  });
  it('begins a new block where the car is put somewhere, so a replay starts from there', () => {
    const w = new LabWorld({ seed: 2, traffic: 0 }), r = w.record('tow'); w.hands = () => ({ fwd: 1, back: 0, steer: .1, nos: false, hb: false, manual: false, shiftUp: false, shiftDn: false, hyd: false, hydF: false, hydR: false, hydL: false, hydRt: false, hop: false });
    w.play(3); w.D.place(500, 500, 1); w.play(3); const t = r.data(); expect(t.blocks.map(b => b.n)).toEqual([360, 360]); expect(t.blocks[1].from).toMatchObject({ x: 500, z: 500, h: 1, u: 0 });
    expect(redrive(readTrace(JSON.stringify(t))).exact).toBe(true); expect(BLOCK_STEPS).toBe(1200);
  });
  it('says nothing about who drove', () => { expect(recorded().json).not.toMatch(/"(user|account|email|token|chat|money|player)"/i); });
  it('refuses a file that is not one, or of another version', () => {
    expect(() => readTrace('{}')).toThrow('not a recording'); const t = JSON.parse(recorded('royal_drag', 2).json); expect(() => readTrace(JSON.stringify({ ...t, v: 99 }))).toThrow('version 99');
    t.blocks[0].steps.pop(); expect(() => readTrace(JSON.stringify(t))).toThrow('steps missing');
  });
});

describe('a recording of a car on the physics core', () => {
  const ronin = { make: 'Ronin', model: 'GT', rental: true }, camry = { make: 'Toyota', model: 'Camry', bodyStyle: 'sedan', year: 2024 };
  const run = (o: ConstructorParameters<typeof LabWorld>[0], seconds: number) => { const w = new LabWorld({ seed: 5, ...o }), r = w.record('core'); if (o!.event) w.pilot(); else w.hands = () => { const t = w.D.ticks * STEP; return { ...NO_INPUT, fwd: t < 9 ? 1 : .6, back: t > 12 ? .5 : 0, steer: t < 9 ? 0 : .06 }; }; w.play(seconds, 1 / 60); return { w, t: readTrace(JSON.stringify(r.data())) }; };
  it('says which car, which aids and which physics it was', () => { const { t } = run({ circuit: 'bathurst', core: camry, aids: 'pure' }, 1); expect(t.header).toMatchObject({ core: camry, aids: 'pure', physics: corePhysics('pure') }); expect(PHYSICS).not.toBe(t.header.physics); });
  it('the same controls find the same road, grass and wall, from any block of it: the tyres are as warm as they were', () => {
    const { w, t } = run({ circuit: 'bathurst', core: ronin }, 32); expect(t.blocks.length).toBeGreaterThan(2); const all = redrive(t); expect(all.steps).toBe(w.D.ticks); expect(all.exact).toBe(true);
    expect(redrive({ ...t, blocks: t.blocks.slice(-1) }).exact).toBe(true);
  });
  it('a race and a drag are run again from the seed, rivals, tows and all', () => {
    for (const event of ['mountain_sprint', 'royal_drag']) { const { w, t } = run({ event, core: camry, aids: 'casual', stage: 2 }, 30), again = rerace(t); expect(again.difference.exact, event).toBe(true); expect(again.world.D.V.x).toBe(w.D.V.x); }
  }, 30_000);
  it('its controls alone follow it too, tows and all, until another car is touched', () => {
    const { t } = run({ event: 'mountain_sprint', core: ronin, stage: 5 }, 40), d = redrive(t); let touched = 0, towed = 0;
    for (const b of t.blocks) for (let i = 0; i < b.n; i++) { if (!touched && cell(b, i, 'hit') > 0) touched = cell(b, i, 'tick'); towed = Math.max(towed, cell(b, i, 'draft')); }
    expect(towed).toBeGreaterThan(.3); expect(touched).toBeGreaterThan(0); expect(d.first!.tick).toBeGreaterThanOrEqual(touched);
  });
  it('is heard and seen as it was driven', () => { const { t } = run({ circuit: 'bathurst', core: ronin }, 2); expect(paramsOf(t).mass).toBeCloseTo(new CoreDriver(ronin, driveSpecFor(ronin), { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 }).V.P.mass, 6); expect(cameraOf(t, 30).length).toBeGreaterThan(50); });
});

describe('a recording put through the game again', () => {
  it('the same controls drive the same line, and another set-up is told apart at once', () => {
    const t = readTrace(recorded('mountain_sprint', 40, { rivals: false }).json), same = redrive(t); expect(same.steps).toBeGreaterThan(4000); expect(same.exact).toBe(true); expect(same.gap).toBe(0);
    const other = redrive(t, carParams(FLEET_SPECS.ronin, { ...STOCK_CFG.perf, engine: 1 }, TUNE_DEF)); expect(other.first).not.toBeNull(); expect(other.gap).toBeGreaterThan(1);
  });
  it('over the grass and along a wall, the same controls find the same ground and the same wall, in an event and driving free', () => {
    for (const o of [{ event: 'mountain_sprint', rivals: false }, { circuit: 'bathurst' }]) {
      const w = new LabWorld({ seed: 5, ...o }), r = w.record('off'), seen = new Set<string>(); let hits = 0;
      w.hands = () => { w.D.V.on.forEach(s => seen.add(s)); if (w.D.V.hit > 0) hits++; const t = w.D.ticks * STEP; return { ...NO_INPUT, fwd: 1, steer: t < 9 ? 0 : .06 }; };
      w.play(16, 1 / 60); const t = readTrace(JSON.stringify(r.data())), again = redrive(t);
      expect(seen.has('grass')).toBe(true); expect(hits).toBeGreaterThan(5); expect(again.steps).toBeGreaterThan(1000); expect(again.exact).toBe(true);
      expect(t.header.event).toBe('event' in o ? 'mountain_sprint' : null); expect(t.blocks.every(b => b.track === 'bathurst')).toBe(true);
    }
  });
  it('a drive from the hub onto a circuit is against the walls of each in turn, and one that does not say where it was is of its event, or of the hub', () => {
    const w = new LabWorld({ circuit: 'spa' }), r = w.record('x'); w.play(.1); r.at(null); w.play(.1); r.at('monza'); w.play(.1); const t = r.data(); expect(t.blocks.map(b => b.track)).toEqual(['spa', undefined, 'monza']);
  });
  it('tells the last digit of another JavaScript engine from a real difference', () => {
    const t = readTrace(recorded('mountain_sprint', 12, { rivals: false }).json), rpm = COLUMNS.indexOf('rpm'), x = COLUMNS.indexOf('x'), at = (i: number, c: number) => i * COLUMNS.length + c, b = t.blocks[t.blocks.length - 1];
    b.steps[at(300, rpm)] *= 1 + 1e-14; b.steps[at(400, x)] += 1e-9; expect(redrive(t)).toMatchObject({ exact: false, first: null });
    b.steps[at(500, x)] += .001; expect(redrive(t).first).toMatchObject({ tick: b.steps[at(500, 0)], what: 'x' });
  });
  it('close racing is part of the race: again from its seed every rival is where it was, on the metre and the step', () => {
    const where = (w: LabWorld) => w.S.runner.active!.racers.map(R => [R.x, R.z, R.v]), { w, json } = recorded('mountain_sprint', 60, { close: true }), t = readTrace(json);
    expect(where(rerace(t).world)).toEqual(where(w)); expect(where(recorded('mountain_sprint', 60).w)).not.toEqual(where(w));
  }, 30_000);
  it('the whole race again from its seed: the same result, with every rival where it was', () => {
    const { w, json } = recorded('royal_drag', 25), again = rerace(readTrace(json)); expect(w.results).toHaveLength(1);
    expect(again.difference.exact).toBe(true); expect(again.world.results.map(r => [r.pos, r.time, r.list.map(p => p.ft)])).toEqual(w.results.map(r => [r.pos, r.time, r.list.map(p => p.ft)]));
    expect(again.world.doneAt).toBe(w.doneAt);
  });
  it('a race in which the car touched another comes out the same: the race decides, and not its controls with the other cars left out', () => {
    const w = new LabWorld({ event: 'mountain_sprint', seed: 7 }), r = w.record('touch'), p = w.pilot(); let touched = 0; const drive = w.hands; w.hands = x => { const a = w.S.runner.active!, near = a.racers.find(R => Math.hypot(R.x - w.D.V.x, R.z - w.D.V.z) < 12), I = drive(x); if (w.D.V.hit > 0) touched++; return near && !touched ? { ...I, steer: Math.sign((near.x - w.D.V.x) * -Math.cos(w.D.V.h) + (near.z - w.D.V.z) * Math.sin(w.D.V.h)) * .2 } : I; }; void p;
    w.play(25, 1 / 60); expect(touched).toBeGreaterThan(0); const t = readTrace(JSON.stringify(r.data())), again = replayed(t);
    expect(again.controls!.first).not.toBeNull(); expect(again.race!.difference.exact).toBe(true); expect(again).toMatchObject({ why: null, same: true });
    const alone = replayed({ ...readTrace(recorded('mountain_sprint', 20, { rivals: false }).json), dropped: 1 }); expect(alone).toMatchObject({ race: null, same: true }); expect(alone.controls!.exact).toBe(true);
    t.header.perf = { ...t.header.perf, engine: 2 }; expect(replayed(t).same).toBe(false); expect(replayed({ ...t, dropped: 1 })).toMatchObject({ race: null, same: false }); // (another car: the race tells, and where it cannot be run again the controls do)
  }, 30_000);
  it('says why a race cannot be run again', () => {
    const t = readTrace(recorded('royal_drag', 2).json); expect(whyNot(t)).toBeNull();
    expect(whyNot({ ...t, header: { ...t.header, people: 2 } })).toMatch(/people/); expect(whyNot({ ...t, dropped: 1 })).toMatch(/beginning/); expect(() => rerace({ ...t, header: { ...t.header, seed: null } })).toThrow(/seed/);
  });
  it('is heard again: the engine alone, finite, and louder on the throttle than on the grid', () => {
    const t = readTrace(recorded('royal_drag', 8).json), rate = 8000 * 3, [L, R] = soundOf(t, soundFactsFor({ engine: '2.0L Turbo I4', bodyStyle: 'sedan', redline: 6800 })!, rate); expect(L.length).toBe(960 * rate / 120);
    const rms = (a: number, b: number) => { let s = 0; for (let i = a * rate; i < b * rate; i++) s += L[i] * L[i] + R[i] * R[i]; return Math.sqrt(s / ((b - a) * rate * 2)); };
    expect(L.every(Number.isFinite)).toBe(true); expect(rms(5, 8)).toBeGreaterThan(rms(1, 3) * 1.1);
  });
  it('is seen again: the chase camera takes the same path at 30 and at 144 pictures a second, to within a hand', () => {
    const t = readTrace(recorded('mountain_sprint', 30, { rivals: false }).json), a = cameraOf(t, 144), b = cameraOf(t, 30); expect(b.length).toBeGreaterThan(890); let worst = 0;
    for (const q of b) { const p = a.reduce((m, r) => Math.abs(r.t - q.t) < Math.abs(m.t - q.t) ? r : m); worst = Math.max(worst, Math.hypot(p.x - q.x, p.z - q.z)); } expect(worst).toBeLessThan(.25);
  });
});
