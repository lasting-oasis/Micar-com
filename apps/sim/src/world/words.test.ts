import { describe, expect, it } from 'vitest';
import { say } from './words';

describe('say', () => {
  it("puts the runner's lines in Spanish, and leaves English as it is", () => {
    const es: Record<string, string> = { GO: '¡YA!', Finish: 'Meta', 'Out of time': 'Se acabó el tiempo', 'False start': 'Salida en falso', 'Wrong way': 'Sentido contrario', 'Lap 2/3': 'Vuelta 2/3', 'Engine blown': 'Motor averiado',
      'Split 1 · 41.32 · +0.84': 'Parcial 1 · 41.32 · +0.84', 'Split 2 · 1:41.32': 'Parcial 2 · 1:41.32', '1/8 mile · 9.72': '1/8 de milla · 9.72', '1/4 mile · 14.80': '1/4 de milla · 14.80', 'Perfect shift': 'Cambio perfecto',
      'Outrun: get 300 m ahead': 'Carrera libre: saque 300 m de ventaja', 'Outrun won': 'Carrera libre ganada', 'Outrun lost': 'Carrera libre perdida', 'Outrun lost: off the route': 'Carrera libre perdida: fuera de la ruta' };
    for (const [en, x] of Object.entries(es)) { expect(say('es', en)).toBe(x); expect(say('en', en)).toBe(en); }
  });
  it('a line it does not know goes through as it came', () => { for (const x of ['3', '1', '+1,250', '', 'Royal Park']) expect(say('es', x)).toBe(x); });
});
