import { describe, expect, it } from 'vitest';
import { drivingSoundFacts } from './drivingSoundFacts';
import { CAR_MODELS, gameNameOf } from '../carModels';
import { soundFactsFor } from './carSound';
import { checkFiring } from './firing';
import { EngineSound } from './engineSound';
import { getCarSpec } from '../carSpecs';

describe('soundFactsFor', () => {
  it('voices the same engine under its real and game names, including models with class performance figures', () => {
    for (const [make, model, layout, cylinders, induction] of [
      ['Toyota', 'GR86', 'flat', 4, 'na'], ['Nissan', 'GT-R', 'v', 6, 'turbo'],
      ['Chevrolet', 'Camaro', 'v', 8, 'na'], ['Honda', 'Civic', 'inline', 4, 'na'],
    ] as const) {
      const alias = gameNameOf(make, model)!;
      const real = drivingSoundFacts({ make, model }, 'sports', 7000);
      expect(real && real !== 'electric' && real.engine).toMatchObject({ layout, cylinders, induction });
      expect(drivingSoundFacts(alias, 'sports', 7000)).toEqual(real);
    }
  });
  it('voices every finished model under both names, across model years', () => {
    for (const car of CAR_MODELS) {
      const alias = { make: car.gameMake, model: car.gameModel };
      for (const year of [2013, 2024, 2026]) {
        const voice = drivingSoundFacts({ ...car, year }, car.style, 6500);
        expect(voice, car.id).toBeTruthy();
        expect(drivingSoundFacts({ ...alias, year }, car.style, 6500)).toEqual(voice);
        if (voice && voice !== 'electric') {
          expect(voice.basis.exhaust).toBe('derived');
          expect(checkFiring(voice.engine)).toBeNull();
        }
      }
    }
  });
  it('distinguishes electric, rotary, flat-plane and ten- and twelve-cylinder models', () => {
    const voice = (make: string, model: string, year: number) => drivingSoundFacts({ make, model, year }, 'sports', 7500);
    expect(voice('Tesla', 'Model 3', 2022)).toBe('electric');
    expect(voice('Toyota', 'Mirai', 2022)).toBe('electric');
    expect(voice('Acura', 'ZDX', 2013)).toMatchObject({ engine: { cylinders: 6 } });
    expect(voice('Acura', 'ZDX', 2024)).toBe('electric');
    expect(voice('Mazda', 'RX-8', 2010)).toMatchObject({ engine: { layout: 'rotary', cylinders: 2 } });
    expect(voice('Ferrari', '458 Italia', 2014)).toMatchObject({ engine: { crank: 'flat', cylinders: 8 } });
    expect(voice('Lamborghini', 'Huracan', 2018)).toMatchObject({ engine: { cylinders: 10 } });
    expect(voice('Ferrari', '812 Superfast', 2020)).toMatchObject({ engine: { cylinders: 12 } });
  });
  it('reads layout, cylinders and displacement from the engine text', () => {
    const f = soundFactsFor({ engine: '2.5L I4', bodyStyle: 'sedan', redline: 6500 })!;
    expect(f.engine).toMatchObject({ layout: 'inline', cylinders: 4, displacementL: 2.5, induction: 'na' });
    expect(f.exhaust.layout).toBe('single');
    expect(f.redline).toBe(6500);
  });
  it('gives a V8 a cross-plane crank, dual pipes on a coupe and joined pipes on a truck', () => {
    const coupe = soundFactsFor({ engine: '5.0L V8', bodyStyle: 'coupe', redline: 7000 })!;
    expect(coupe.engine).toMatchObject({ layout: 'v', cylinders: 8, crank: 'cross' });
    expect(coupe.exhaust.layout).toBe('dual');
    expect(soundFactsFor({ engine: '5.3L V8', bodyStyle: 'truck', redline: 5800 })!.exhaust.layout).toBe('merge');
  });
  it('reads turbocharging in the ways the car table writes it', () => {
    for (const engine of ['3.0L Twin-Turbo I6', '2.7L EcoBoost V6', '1.5L Turbo I4']) expect(soundFactsFor({ engine, bodyStyle: 'sedan', redline: 6500 })!.engine.induction).toBe('turbo');
  });
  it('gives a supercharged engine a lobe order for its whine', () => {
    const f = soundFactsFor({ engine: '6.2L Supercharged V8', bodyStyle: 'sports', redline: 6500 })!;
    expect(f.engine.induction).toBe('super');
    expect(f.blowerOrder).toBeGreaterThan(10);
  });
  it('reads a boxer engine as flat', () => {
    expect(soundFactsFor({ engine: '2.5L H4', bodyStyle: 'suv', redline: 6000 })!.engine.layout).toBe('flat');
    expect(soundFactsFor({ engine: '3.0L Twin-Turbo Flat-6', bodyStyle: 'sports', redline: 7500 })!.engine).toMatchObject({ layout: 'flat', cylinders: 6 });
  });
  it('keeps the engine of a hybrid', () => {
    expect(soundFactsFor({ engine: '1.8L I4 Hybrid', bodyStyle: 'hatchback', redline: 5200 })!.engine.cylinders).toBe(4);
  });
  it('returns null when there is no piston engine to model', () => {
    expect(soundFactsFor({ engine: 'Dual Motor Electric', bodyStyle: 'sedan', redline: 16000 })).toBeNull();
    expect(soundFactsFor({ engine: '', bodyStyle: 'sedan', redline: 6000 })).toBeNull();
  });
  it('marks everything it guessed as a class value', () => {
    expect(soundFactsFor({ engine: '2.0L I4', bodyStyle: 'sedan', redline: 6500 })!.basis).toEqual({ engine: 'derived', exhaust: 'class' });
  });
  it('makes consistent, renderable facts for every body style the game has', () => {
    for (const bodyStyle of ['sedan', 'coupe', 'hatchback', 'suv', 'truck', 'van', 'sports']) {
      const spec = getCarSpec({ bodyStyle });
      const f = soundFactsFor({ engine: spec.engine, bodyStyle, redline: 6500 })!;
      expect(f, bodyStyle).not.toBeNull();
      expect(checkFiring(f.engine)).toBeNull();
      const s = new EngineSound(f, 48000); s.rpm = 3000; s.throttle = 1; s.load = 1;
      const L = new Float32Array(4800), R = new Float32Array(4800); s.render(L, R);
      expect(L.some(v => v !== 0)).toBe(true);
    }
  });
  it('runs the pipe the length of the car when the wheelbase is known', () => {
    const short = soundFactsFor({ engine: '2.0L I4', bodyStyle: 'sedan', redline: 6500, wheelbaseM: 2.6 })!, long = soundFactsFor({ engine: '2.0L I4', bodyStyle: 'sedan', redline: 6500, wheelbaseM: 3.1 })!;
    expect(long.exhaust.pipeM - short.exhaust.pipeM).toBeCloseTo(0.5, 5);
    expect(short.basis.exhaust).toBe('derived');
    expect(soundFactsFor({ engine: '2.0L I4', bodyStyle: 'sedan', redline: 6500 })!.basis.exhaust).toBe('class');
  });
  it('sizes the pipe bore for the gas the engine moves at its redline', () => {
    const bore = (engine: string, redline: number, bodyStyle = 'sedan') => soundFactsFor({ engine, bodyStyle, redline })!.exhaust.pipeDiaMm;
    expect(bore('2.0L I4', 6800)).toBeGreaterThan(52); expect(bore('2.0L I4', 6800)).toBeLessThan(64);          // road cars: about 57 to 60 mm
    expect(bore('5.3L V8', 5800, 'truck')).toBeGreaterThan(76); expect(bore('5.3L V8', 5800, 'truck')).toBeLessThan(92); // 3 to 3.5 inch
    expect(bore('2.5L I4', 6500)).toBeGreaterThan(bore('2.0L I4', 6500));
    expect(bore('2.0L I4', 7500)).toBeGreaterThan(bore('2.0L I4', 6000));
    expect(bore('2.0L I4 Turbo', 6500)).toBeGreaterThan(bore('2.0L I4', 6500));
    expect(bore('5.0L V8', 7000, 'coupe')).toBeLessThan(bore('5.0L V8', 7000, 'truck'));                          // two pipes share the gas
  });
});
