import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { carParams, makeVehicle, type Vehicle } from './physics';
import { ARCHETYPES, STOCK_CFG, TUNE_DEF } from './data';
import { SlideWords, feelStep, freshFeel, skidHeard, skidLevel, smokeLevel, wheelRollRate } from './carFeel';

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
  it('is of what is heard: tires that smoke on the spot make no sound (audio.ts), and the marks they leave are not words', () => {
    const V = car(); V.spinR = 1; expect([skidLevel(V), skidHeard(V)]).toEqual([1, false]);
    V.u = 3.3; expect(skidHeard(V)).toBe(true); V.u = -3.3; expect(skidHeard(V)).toBe(true);
    V.spinR = 0; V.u = 10; expect(skidHeard(V)).toBe(false); V.beta = .25; expect(skidHeard(V)).toBe(true); V.beta = 0; V.hand = true; expect(skidHeard(V)).toBe(true);
    V.on = ['grass', 'grass', 'grass', 'grass']; expect(skidHeard(V), 'no tyre squeals on grass').toBe(false); V.on = ['grass', 'asphalt', 'grass', 'asphalt']; expect(skidHeard(V), 'two of them on the road').toBe(true);
  });
  it('gas held on the grid, the car standing: the slide that is told is the one after the green light', () => {
    const V = car(); V.spinR = 1; const S = new SlideWords(), out: number[] = []; // five seconds of the count, then three of tires that spin as it pulls away
    for (let i = 0; i < 8 * 60; i++) { V.u = Math.max(0, i / 60 - 5) * 5; if (S.step(skidHeard(V), 1 / 60, true)) out.push(i / 60 - 5); }
    expect(out).toHaveLength(1); expect(out[0]).toBeGreaterThan(.4); expect(out[0]).toBeLessThan(1);
  });
  it('waits for the word GO to be off the screen, and is told while it still lasts', () => {
    expect(said([[true, 3.2], [false, 3]], t => t > 1.6)).toEqual([1.6]);
  });
  it('the scene says both of the sounds the option promises, the slide only where captions are on, it is heard and nothing else is in its place', () => {
    const scene = readFileSync(fileURLToPath(new URL('../VanillaThreeScene.tsx', import.meta.url)), 'utf8');
    expect(scene).toMatch(/captionsOn\(opt\)\) useDriveUi\.setState\(\{ caption: \{ key: 'msg\.impact'/);
    expect(scene).toMatch(/if \(captionsOn\(opt\) && slideWords\.step\(skidHeard\(V\), simDt, captionFree\(useDriveUi\.getState\(\)\)\)\) useDriveUi\.setState\(\{ caption: \{ key: 'msg\.sliding'/);
  });
});
