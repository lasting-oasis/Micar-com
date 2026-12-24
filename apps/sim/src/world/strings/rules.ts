import type { Entry } from './entry';

/** How a race ends and what it shows: outcomes, results, drift points, outruns, drag slips, splits and ghosts. */
export const RULES_STRINGS: Record<string, Entry> = {
  // the run against the driver's best (results.ts splitCard)
  'split.title': { en: 'Against your best', es: 'Contra su mejor' },
  'split.sector': { en: 'Sector {n}', es: 'Sector {n}' },
  'split.run': { en: 'Total', es: 'Total' },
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
  // what each kind of race asks for: on its grid and in its menu
  'races.goal.circuit': { en: 'Beat the field, lap after lap.', es: 'Gane a los demás, vuelta tras vuelta.' },
  'races.goal.sprint': { en: 'One run to the flag: read the next bend.', es: 'Una sola pasada hasta la meta: lea la próxima curva.' },
  'races.goal.streetx': { en: 'No nitrous. Make every exit clean.', es: 'Sin nitro. Haga limpia cada salida de curva.' },
  'races.goal.drag': { en: 'Launch on the green, shift in the green band.', es: 'Salga con el verde y cambie en la franja verde.' },
  'races.goal.dragMotor': { en: 'Launch on the green.', es: 'Salga con el verde.' }, // a car with one gear
  'races.goal.drift': { en: 'Slide fast and wide: only bends give points.', es: 'Derrape rápido y amplio: solo las curvas dan puntos.' },
  // the results card: a guess at a time, a drag's slip, a sprint's splits, a Street X's clean exits
  'res.estimated': { en: '* Estimated: still racing when you finished.', es: '* Estimado: aún corría cuando usted terminó.' },
  'res.reaction': { en: 'Reaction', es: 'Reacción' },
  'res.elapsed': { en: 'Elapsed', es: 'En pista' },
  'res.ft60': { en: '60 ft', es: '60 pies' },
  'res.eighth': { en: '1/8 mile', es: '1/8 de milla' },
  'res.quarter': { en: '1/4 mile', es: '1/4 de milla' },
  'res.trap': { en: 'Trap speed', es: 'Velocidad final' },
  'res.split': { en: 'Split {n}', es: 'Parcial {n}' },
  'res.cleanExits': { en: 'Clean exits', es: 'Salidas limpias' },
};
