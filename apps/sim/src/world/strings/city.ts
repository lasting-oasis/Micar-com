import type { Entry } from './entry';

/** The hub's traffic and rivals, and the practice goals on its apron. */
export const CITY_STRINGS: Record<string, Entry> = {
  // on a rival's sign and on the map, after its name
  'city.to': { en: 'to {place}', es: 'hacia {place}' },
  // the warm-up and the first lap (strip/warmup.ts): free, nothing of them is recorded
  'warm.name': { en: 'Warm-up', es: 'Calentamiento' },
  'warm.free': { en: 'free', es: 'gratis' },
  'warm.lap': { en: 'First lap', es: 'Primera vuelta' },
  'warm.enter': { en: 'Warm-up · free', es: 'Calentamiento · gratis' },
  'warm.again': { en: 'Second pass, beside your first line', es: 'Segunda pasada, junto a su primera línea' },
  'warm.launch': { en: 'Full throttle to the white line', es: 'Acelere a fondo hasta la línea blanca' },
  'warm.brake': { en: 'Brake: stop inside the box', es: 'Frene: deténgase dentro del cuadro' },
  'warm.over': { en: 'Too far: back up into the box', es: 'Se pasó: retroceda hasta el cuadro' },
  'warm.slalom': { en: 'Off again: between the cones', es: 'Arranque de nuevo: pase entre los conos' },
  'warm.home': { en: 'Back to the ring', es: 'Vuelva al aro' },
  'warm.first': { en: 'First pass {t} s', es: 'Primera pasada {t} s' },
  'warm.second': { en: 'Second pass {t} s', es: 'Segunda pasada {t} s' },
  'warm.before': { en: 'first {t} s', es: 'primera {t} s' },
  'warm.cones': { en: 'cones down {n}', es: 'conos caídos {n}' },
  'warm.missed': { en: 'gates missed {n}', es: 'puertas falladas {n}' },
  'warm.ended': { en: 'Warm-up ended', es: 'Fin del calentamiento' },
  'warm.lapDone': { en: 'First lap done: the races are on the map', es: 'Primera vuelta completa: las carreras están en el mapa' },
};
