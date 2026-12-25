import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { OPTIONS_KEY, OPTION_DEFAULTS, STEER_CURVE, captionsOn, firstTime, getOption, getOptions, lowMotion, onOptions, parseOptions, raceOptions, resetOptions, resetOptionsCache, setOption } from './options';

const g = globalThis as { localStorage?: unknown };
const memStore = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, m }; };

afterEach(() => { delete g.localStorage; resetOptionsCache(); });

describe('drive options', () => {
  it('defaults when nothing or junk is stored', () => {
    expect(parseOptions(null)).toEqual(OPTION_DEFAULTS);
    expect(parseOptions('{nope')).toEqual(OPTION_DEFAULTS);
    expect(parseOptions(JSON.stringify({ manual: 'yes', units: 'knots', cam: 7, mute: 1 }))).toEqual(OPTION_DEFAULTS);
  });
  it('saves every option under one key and reads it back', () => {
    const s = memStore(); g.localStorage = s;
    setOption('manual', true); setOption('units', 'kmh'); setOption('cam', 2); setOption('mute', true); setOption('controls', 'buttons');
    setOption('models', false); setOption('falseStart', true);
    expect(JSON.parse(s.m.get(OPTIONS_KEY)!)).toEqual({ ...OPTION_DEFAULTS, manual: true, units: 'kmh', cam: 2, mute: true, controls: 'buttons', models: false, falseStart: true });
    resetOptionsCache();
    expect(getOptions()).toEqual({ ...OPTION_DEFAULTS, manual: true, units: 'kmh', cam: 2, mute: true, controls: 'buttons', models: false, falseStart: true });
  });
  it('touch controls default to the sticks, also for options saved before the setting existed', () => {
    expect(OPTION_DEFAULTS.controls).toBe('sticks');
    expect(parseOptions(JSON.stringify({ manual: true, units: 'kmh', cam: 1, mute: false })).controls).toBe('sticks');
    expect(parseOptions(JSON.stringify({ controls: 'joystick' })).controls).toBe('sticks');
  });
  it('car models are on by default, also for options saved before the setting existed, and a bad value is on', () => {
    expect(OPTION_DEFAULTS.models).toBe(true);
    expect(parseOptions(JSON.stringify({ manual: true, units: 'kmh', cam: 1, mute: false, controls: 'sticks' })).models).toBe(true);
    expect(parseOptions(JSON.stringify({ models: 'off' })).models).toBe(true);
    expect(parseOptions(JSON.stringify({ models: false })).models).toBe(false);
  });
  it('something offered once per device: true the first time and never again, and never where nothing can be kept', () => {
    expect(firstTime('micar.x')).toBe(false); const s = memStore(); g.localStorage = s; expect([firstTime('micar.x'), firstTime('micar.x'), firstTime('micar.y')]).toEqual([true, false, true]); expect(s.m.get(OPTIONS_KEY)).toBeUndefined(); // no option is touched by it
    g.localStorage = { getItem: () => null, setItem: () => { throw new Error('full'); } }; expect(firstTime('micar.x')).toBe(false); g.localStorage = { getItem: () => null, setItem: () => {} }; expect(firstTime('micar.x')).toBe(false); // a private window that forgets
  });
  it('ignores a bad value and keeps working when storage throws', () => {
    g.localStorage = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    expect(getOptions()).toEqual(OPTION_DEFAULTS);
    setOption('units', 'kmh'); setOption('cam', 9);
    expect(getOptions()).toEqual({ ...OPTION_DEFAULTS, units: 'kmh' });
  });
  it('options saved before the new fields existed keep their six choices; every new field is its default', () => {
    const old = { manual: true, units: 'kmh', cam: 2, mute: true, controls: 'buttons', models: false }, o = parseOptions(JSON.stringify(old));
    expect(o).toEqual({ ...OPTION_DEFAULTS, ...old });
    expect({ motion: o.motion, leftHanded: o.leftHanded, steer: o.steer, keys: o.keys, pad: o.pad, holds: o.holds, captions: o.captions, ghost: o.ghost, falseStart: o.falseStart })
      .toEqual({ motion: 'auto', leftHanded: false, steer: 'normal', keys: {}, pad: {}, holds: ['nos', 'drift'], captions: 'auto', ghost: true, falseStart: false });
    for (const k of ['volMaster', 'volEngine', 'volWorld', 'volFx', 'volUi'] as const) expect(o[k]).toBe(1);
  });
  it('a bad value in one field leaves the others alone', () => {
    const o = parseOptions(JSON.stringify({ motion: 'none', steer: 3, keys: 'W', pad: { gas: ['KeyW'], horn: ['b99'] }, holds: ['nos', 'nos'], volUi: 7, volFx: .33, ghost: 0, captions: 'on', leftHanded: true }));
    expect(o).toEqual({ ...OPTION_DEFAULTS, pad: { gas: [], horn: ['b99'] }, volFx: .3, captions: 'on', leftHanded: true }); // a pad has no key W; a box of switches does have a button 99
  });
  it('an option that is a list or a map can be set, is stored, and tells whoever listens', () => {
    const s = memStore(); g.localStorage = s; let n = 0; const off = onOptions(() => n++);
    setOption('keys', { nos: ['KeyQ'] }); setOption('holds', ['handbrake', 'drift']); expect(n).toBe(2);
    setOption('holds', ['drift', 'drift']); setOption('nope', 1); expect(n).toBe(2); off(); setOption('mute', true); expect(n).toBe(2);
    resetOptionsCache(); expect(getOption('keys')).toEqual({ nos: ['KeyQ'] }); expect(getOptions().holds).toEqual(['handbrake', 'drift']);
  });
  it('a reset puts back the named options only', () => {
    g.localStorage = memStore(); setOption('volUi', .2); setOption('mono', true); setOption('units', 'kmh'); resetOptions(['volUi', 'mono']);
    expect(getOptions()).toEqual({ ...OPTION_DEFAULTS, units: 'kmh' }); resetOptions(); expect(getOptions()).toEqual(OPTION_DEFAULTS);
  });
  it('low motion follows the system until the driver chooses, and captions follow the sound', () => {
    expect([lowMotion({ motion: 'auto' }, false), lowMotion({ motion: 'auto' }, true), lowMotion({ motion: 'low' }, false), lowMotion({ motion: 'full' }, true)]).toEqual([false, true, true, false]);
    const c = (o: object) => captionsOn({ ...OPTION_DEFAULTS, ...o }); expect([c({}), c({ mute: true }), c({ volMaster: 0 }), c({ captions: 'on' }), c({ captions: 'off', mute: true })]).toEqual([false, true, true, true, false]);
  });
  it('a race is run as they say wherever it is started: from the menu, at its ring, again or anew; all of these ask in one place', () => {
    g.localStorage = memStore(); expect(raceOptions()).toEqual({ falseStart: false, close: true }); setOption('falseStart', true); setOption('closeRacing', false); expect(raceOptions()).toEqual({ falseStart: true, close: false });
    const scene = readFileSync(fileURLToPath(new URL('../VanillaThreeScene.tsx', import.meta.url)), 'utf8'); expect(scene).toContain('strip!.startEvent(ev, { quick, ...raceOptions() });'); expect(scene).toContain('S.pressEnter(raceOptions());'); expect(scene).not.toMatch(/getOptions\(\)\.(falseStart|closeRacing)/);
  });
  it('the steering response never changes the middle or full lock', () => { for (const p of Object.values(STEER_CURVE)) { expect(0 ** p).toBe(0); expect(1 ** p).toBe(1); } expect(.5 ** STEER_CURVE.quick).toBeGreaterThan(.5); expect(.5 ** STEER_CURVE.soft).toBeLessThan(.5); });
});
