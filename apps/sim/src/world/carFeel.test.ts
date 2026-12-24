import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { carParams, makeVehicle, NO_INPUT, stepVehicle, type Input, type Vehicle } from './physics';
import { ARCHETYPES, STOCK_CFG, TUNE_DEF } from './data';
import { SlideWords, TireWords, feelStep, freshFeel, skidLevel, smokeLevel, wheelRollRate } from './carFeel';

const car = (): Vehicle => makeVehicle(carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF));

describe('carFeel', () => {
  it('a left turn rolls the body, and roll is clamped at 0.08 rad', () => {
    const V = car(); V.u = 20; V.w = .8;
    let F = freshFeel();
    for (let i = 0; i < 60; i++) F = feelStep(V, 1 / 60, F);
    expect(F.roll).toBeGreaterThan(0);
    V.w = 5;
    for (let i = 0; i < 600; i++) F = feelStep(V, 1 / 60, F);
    expect(F.roll).toBeLessThanOrEqual(.08 + 1e-9);
    expect(F.roll).toBeCloseTo(.08, 6);
  });

  it('braking pitches by the formula sign (ax -8 gives pitch > 0) and pitch settles back within 0.02 rad of zero', () => {
    const V = car(); V.u = 20; V.ax = -8;
    let F = freshFeel();
    for (let i = 0; i < 60; i++) F = feelStep(V, 1 / 60, F);
    expect(F.pitch).toBeGreaterThan(0);
    V.ax = 0;
    for (let i = 0; i < 60; i++) F = feelStep(V, 1 / 60, F);
    expect(Math.abs(F.pitch)).toBeLessThan(.02);
  });

  it('dt 0 and NaN acceleration leave F unchanged and finite', () => {
    const V = car(); V.u = 15; V.w = .4;
    const F = freshFeel();
    const before = { ...F };
    const G = feelStep(V, 0, F);
    expect(G).toEqual(before);
    V.ax = NaN;
    const H = feelStep(V, 1 / 60, F);
    expect(H).toEqual(before);
    expect(Number.isFinite(H.roll) && Number.isFinite(H.pitch) && Number.isFinite(H.lift)).toBe(true);
  });

  it('wheel overspin scales the rear roll rate with spinR', () => {
    const V = car(); V.u = 10; V.spinR = 1;
    expect(wheelRollRate(V, false)).toBeCloseTo(V.u * 2.5, 9);
    expect(wheelRollRate(V, true)).toBeCloseTo(V.u, 9);
  });

  it('smoke is 0 when cruising straight and 1 under handbrake at speed', () => {
    const V = car(); V.u = 20;
    expect(smokeLevel(V)).toBe(0);
    V.hand = true; V.u = 15;
    expect(smokeLevel(V)).toBe(1);
  });

  it('skid is 1 for a large slip angle at speed and 0 for a small one', () => {
    const V = car(); V.u = 10; V.beta = .25;
    expect(skidLevel(V)).toBe(1);
    V.beta = .1;
    expect(skidLevel(V)).toBe(0);
  });
});

describe('a slide in words (the sound captions)', () => {
  /** which frames say it: `run` is pieces of [sliding, seconds], at 60 a second; `free` tells whether nothing else is being said at a time */
  const said = (run: [boolean, number][], free: (t: number) => boolean = () => true): number[] => {
    const S = new SlideWords(), out: number[] = []; let n = 0;
    for (const [on, s] of run) for (let i = 0; i < Math.round(s * 60); i++, n++) if (S.step(on, 1 / 60, free(n / 60))) out.push(Math.round(n / 6) / 10);
    return out;
  };
  it('is told once it has lasted a moment, once for each slide, however long', () => {
    expect(said([[false, 1], [true, 5], [false, 2]])).toEqual([1.4]);
    expect(said([[true, 2], [false, 6], [true, 2]])).toEqual([.4, 8.4]);
  });
  it('a twitch is not told, and a slide that catches for an instant is still the same one', () => {
    expect(said([[true, .2], [false, 1], [true, .2], [false, 1]])).toEqual([]);
    expect(said([[true, .3], [false, .1], [true, .3], [false, .2], [true, 2]])).toHaveLength(1);
  });
  it('is not told again for some seconds: the slides of a drift, one after the other, are one', () => {
    expect(said(Array.from({ length: 12 }, (_, i): [boolean, number] => i % 2 ? [false, 1.5] : [true, 3]))).toEqual([.4]);
    expect(said([[true, .3], [false, 1], [true, .3], [false, 1], [true, .3]])).toEqual([]); // twitches do not add up to a slide
  });
  it('waits while an impact is being told, and is dropped when it is over before that', () => {
    expect(said([[true, 3]], t => t > 1.5)).toEqual([1.5]); expect(said([[true, 1], [false, 3]], t => t > 1.5)).toEqual([]);
  });
  it('the paused game counts nothing', () => { const S = new SlideWords(); for (let i = 0; i < 600; i++) expect(S.step(true, 0, true)).toBe(false); });
  /** what is said of a car driven for `secs` seconds from `v` m/s, in its order */
  const told = (v: number, secs: number, input: Partial<Input>, on?: Vehicle['on']): string[] => { const V = car(), S = new TireWords(), out: string[] = []; V.u = V.vz = v; V.gear = v > 17 ? 3 : 1; if (on) V.on = on; for (let i = 0; i < secs * 120; i++) { stepVehicle(V, { ...NO_INPUT, ...input }, 1 / 120, false); const k = i % 2 ? S.step(V, 1 / 60, true) : null; if (k) out.push(k); } return out; };
  it('says which end slides and why, as the four sounds do: the front, the rear, wheels that are locked, wheels that spin', () => {
    expect(told(26, 1.5, { steer: 1, fwd: .2 })).toEqual(['msg.slide.front']); expect(told(20, 1.2, { steer: .6, hb: true })[0]).toBe('msg.slide.rear'); expect(told(35, 1.5, { back: 1 })).toEqual(['msg.slide.lock']);
    const V = car(), S = new TireWords(); V.u = 6; V.spinR = 1; V.thr = 1; expect(Array.from({ length: 40 }, () => S.step(V, 1 / 60, true)).filter(Boolean)).toEqual(['msg.slide.spin']);
  });
  it('is of what is heard: nothing of a car that rolls, of tires that smoke on the spot, or of any on grass', () => {
    expect(told(20, 3, { fwd: .3 })).toEqual([]); const V = car(), S = new TireWords(); V.spinR = 1; V.thr = 1; expect(skidLevel(V)).toBe(1); for (let i = 0; i < 120; i++) expect(S.step(V, 1 / 60, true)).toBeNull();
    const all = (id: 'grass' | 'asphalt') => [id, 'asphalt', id, 'asphalt'] as Vehicle['on']; V.u = 10; const say = (on: Vehicle['on']) => { const T = new TireWords(); V.on = on; return Array.from({ length: 40 }, () => T.step(V, 1 / 60, true)).filter(Boolean).length; };
    expect(say(['grass', 'grass', 'grass', 'grass']), 'no tyre squeals on grass').toBe(0); expect(say(all('grass')), 'two of them on the road').toBe(1);
  });
  it('one at a time: the rear that steps out after the front has run wide is told as well, when the first is off the screen', () => {
    const V = car(), S = new TireWords(), out: [number, string][] = []; V.u = 20; let until = -1; for (let i = 0; i < 6 * 60; i++) { const t = i / 60; V.delta = t < 2 ? .3 : 0; V.hand = t >= 2; const k = S.step(V, 1 / 60, t > until); if (k) { out.push([Math.round(t * 10) / 10, k]); until = t + 2; } } expect(out).toEqual([[.4, 'msg.slide.front'], [2.4, 'msg.slide.rear']]);
  });
  it('gas held on the grid, the car standing: the slide that is told is the one after the green light', () => {
    const V = car(); V.spinR = V.thr = 1; const S = new TireWords(), out: number[] = []; // five seconds of the count, then three of tires that spin as it pulls away
    for (let i = 0; i < 8 * 60; i++) { V.u = Math.max(0, i / 60 - 5) * 5; if (S.step(V, 1 / 60, true)) out.push(i / 60 - 5); }
    expect(out).toHaveLength(1); expect(out[0]).toBeGreaterThan(.4); expect(out[0]).toBeLessThan(1);
  });
  it('waits for the word GO to be off the screen, and is told while it still lasts', () => {
    expect(said([[true, 3.2], [false, 3]], t => t > 1.6)).toEqual([1.6]);
  });
  it('the scene says both of the sounds the option promises, the slide only where captions are on, it is heard and nothing else is in its place', () => {
    const scene = readFileSync(fileURLToPath(new URL('../VanillaThreeScene.tsx', import.meta.url)), 'utf8');
    expect(scene).toMatch(/captionsOn\(opt\)\) useDriveUi\.setState\(\{ caption: \{ key: 'msg\.impact'/);
    expect(scene).toMatch(/const slid = captionsOn\(opt\) \? tireWords\.step\(V, simDt, captionFree\(useDriveUi\.getState\(\)\)\) : null; if \(slid\) useDriveUi\.setState\(\{ caption: \{ key: slid,/);
  });
});
