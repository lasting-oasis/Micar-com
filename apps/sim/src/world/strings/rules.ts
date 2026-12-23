import type { Entry } from './entry';

/** How a race ends and what it shows: outcomes, results, drift points, outruns, drag slips, splits and ghosts. */
export const RULES_STRINGS: Record<string, Entry> = {
  // the run against the driver's best (results.ts splitCard)
  'split.title': { en: 'Against your best', es: 'Frente a su mejor marca' },
  'split.sector': { en: 'Sector {n}', es: 'Sector {n}' },
  'split.run': { en: 'Whole run', es: 'Carrera completa' },
  'split.now': { en: 'Now', es: 'Ahora' },
  'split.best': { en: 'Best', es: 'Mejor' },
  'split.diff': { en: 'Difference', es: 'Diferencia' },
  'split.gained': { en: 'You gained the most in sector {n}: {d}.', es: 'Donde más ganó fue en el sector {n}: {d}.' },
  'split.lost': { en: 'You lost the most in sector {n}: {d}.', es: 'Donde más perdió fue en el sector {n}: {d}.' },
  'split.same': { en: 'The same as your best.', es: 'Igual que su mejor marca.' },
  'split.new': { en: 'New best.', es: 'Nueva mejor marca.' },
  'split.first': { en: 'Your first run under the new rules.', es: 'Su primera carrera con las reglas nuevas.' },
  'split.earlier': { en: 'Best under earlier rules: {v}', es: 'Mejor marca con reglas anteriores: {v}' },
  // an outrun, on the HUD's arrow line
  'outrun.finish': { en: 'FINISH', es: 'META' },
  'outrun.back': { en: 'BACK TO THE ROUTE: {n}', es: 'VUELVA A LA RUTA: {n}' },
};
