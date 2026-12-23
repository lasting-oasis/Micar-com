import type { Entry } from './entry';

/** Racing other people: grid sizes, the waiting room, results that count. */
export const ONLINE_STRINGS: Record<string, Entry> = {
  // back from another tab in a race of people (away.ts)
  'strip.away.back': { en: 'Back on the road. You were away for {s} s and the race clock kept running.', es: 'De vuelta en la pista. Usted estuvo fuera {s} s y el reloj de la carrera siguió corriendo.' },
  'strip.away.out': { en: 'You are out of this race: you were away for more than {s} s.', es: 'Quedó fuera de esta carrera: usted estuvo ausente más de {s} s.' },
};
