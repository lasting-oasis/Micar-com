import type { Entry } from './entry';

/** Racing other people: grid sizes, the waiting room, results that count. */
export const ONLINE_STRINGS: Record<string, Entry> = {
  // how many race: the host's pick, the waiting room, the card a link opens (strip/challengeCopy.ts)
  'strip.ch.grid': { en: 'Grid', es: 'Parrilla' },
  'strip.ch.gridCars': { en: '{n} cars', es: '{n} autos' },
  'strip.ch.dragFour': { en: 'A drag race has four lanes.', es: 'Los arrancones tienen cuatro carriles.' },
  'strip.ch.racers': { en: 'Racers {n} / {max}', es: 'Pilotos {n} / {max}' },
  'strip.ch.inOf': { en: '{n} of {max} are in', es: 'Hay {n} de {max}' },
  'strip.ch.noAnswer': { en: 'No answer from the server. Try again.', es: 'El servidor no respondió. Inténtelo de nuevo.' },
  // a finished run on its way to the server's disk (outbox.ts)
  'res.held': { en: 'No connection. Your result is kept on this device and will be sent again.', es: 'Sin conexión. Su resultado queda guardado en este dispositivo y se enviará de nuevo.' },
  'res.saving': { en: 'Saving your result…', es: 'Guardando su resultado…' },
  'res.late': { en: 'This result arrived too late to be paid.', es: 'Este resultado llegó demasiado tarde para pagarse.' },
  'res.refused': { en: 'This run could not be verified, so it paid nothing.', es: 'No se pudo verificar esta carrera, así que no pagó nada.' },
  'res.noEntry': { en: 'No connection to the server: this run is not paid or saved.', es: 'Sin conexión con el servidor: esta carrera no se paga ni se guarda.' },
  'res.guestLost': { en: 'The connection was lost, so this guest run was not saved. Sign in to keep your results.', es: 'Se perdió la conexión y esta carrera de invitado no se guardó. Inicie sesión para conservar sus resultados.' },
  'res.savedLate': { en: 'Your last race is saved: +${n}.', es: 'Su última carrera quedó guardada: +${n}.' },
  // the account is on another page now (strip/Superseded.tsx)
  // a page that slept while its driver opened the mail's link in another one
  'strip.moved': { en: 'Your game went on where you opened the link from your email. To play here instead, load this page again.', es: 'Su partida siguió donde abrió el enlace de su correo. Para jugar aquí, vuelva a cargar esta página.' },
  'strip.else.title': { en: 'Playing somewhere else', es: 'Juega en otro lugar' },
  'strip.else.text': { en: 'Your account was opened in another tab or on another device. It can play in one place at a time.', es: 'Su cuenta se abrió en otra pestaña o en otro dispositivo. Solo puede jugar en un lugar a la vez.' },
  'strip.else.here': { en: 'Play here', es: 'Jugar aquí' },
  // back from another tab in a race of people (away.ts)
  'strip.away.back': { en: 'Back on the road. You were away for {s} s and the race clock kept running.', es: 'De vuelta en la pista. Usted estuvo fuera {s} s y el reloj de la carrera siguió corriendo.' },
  'strip.away.out': { en: 'You are out of this race: you were away for more than {s} s.', es: 'Quedó fuera de esta carrera: usted estuvo ausente más de {s} s.' },
};
