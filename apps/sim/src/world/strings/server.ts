import type { Lang } from '../../i18n';

/** What the server says when it refuses something. It says it in English, as it does not know the visitor's language, and
 *  the page looks the sentence up here (`heard`); server.test.ts reads the server's own source for one that is missing.
 *  `{}` stands for the part of a sentence that changes: a race's name, a stage, a number of minutes. */
export const SERVER_SAYS: Readonly<Record<string, string>> = {
  // the counter and the races
  'Rent a car to race for a prize.': 'Alquile un auto para correr por un premio.',
  'That car is not for rent.': 'Ese auto no se alquila.',
  'That car is not on the list.': 'Ese auto no está en la lista.',
  'Not enough money': 'No le alcanza el dinero',
  'You already have a rental': 'Ya tiene un auto alquilado',
  'A rental is for racing one event only': 'Un auto alquilado es solo para correr una carrera',
  'Finish or quit the event first.': 'Primero termine o abandone la carrera.',
  'Leave the challenge first.': 'Primero salga del reto.',
  'Finish the challenge first.': 'Primero termine el reto.',
  'Events are raced inside the Strip.': 'Las carreras se corren dentro de La Pista.',
  'Not available in the Strip': 'No disponible en La Pista',
  '{} opens at stage {}.': '{} se abre en la etapa {}.',
  'That run could not be verified, so it paid nothing.': 'No se pudo verificar esa carrera, así que no pagó nada.',
  'That outrun could not be verified, so it paid nothing.': 'No se pudo verificar esa persecución, así que no pagó nada.',
  'Not enough cash to refuel.': 'No le alcanza el dinero para cargar combustible.',
  'The Strip refused that.': 'La Pista no lo aceptó.',
  // the Garage
  'That part is not for sale.': 'Esa pieza no está a la venta.',
  'Unknown part.': 'Pieza desconocida.',
  'Needs stage {}.': 'Requiere la etapa {}.',
  'Buy that part first.': 'Primero compre esa pieza.',
  'Not enough cash for that part.': 'No le alcanza el dinero para esa pieza.',
  'Not enough cash for this order.': 'No le alcanza el dinero para este pedido.',
  'That order is not valid.': 'Ese pedido no es válido.',
  'Already fitted.': 'Ya está instalada.',
  'One choice per part.': 'Elija una sola opción por pieza.',
  'Too many lines.': 'Son demasiados trabajos para un solo pedido.',
  'Already on the order.': 'Ya está en el pedido.',
  'That fault is already fixed.': 'Esa falla ya está reparada.',
  'The price changed. Try again.': 'El precio cambió. Inténtelo de nuevo.',
  'The Dealership is for account holders with a car of their own.': 'El concesionario es para quienes tienen cuenta y un auto propio.',
  // accounts and testers
  'already signed in': 'esta cuenta ya tiene la sesión abierta',
  'Not signed in': 'No ha iniciado sesión',
  'Sign-in failed': 'No se pudo iniciar sesión',
  'Try again in a minute': 'Inténtelo de nuevo en un minuto',
  "Couldn't send the link — try Google or try again in a minute": 'No se pudo enviar el enlace: pruebe con Google o inténtelo de nuevo en un minuto',
  'Email sign-in is busy — try Google or try again later': 'El inicio de sesión por correo está ocupado: pruebe con Google o inténtelo más tarde',
  'Too many sign-in emails from here — try Google or try again later': 'Demasiados correos de inicio de sesión desde aquí: pruebe con Google o inténtelo más tarde',
  'That link has expired or was already used': 'Ese enlace venció o ya se usó',
  'The game tab that asked is gone — signing in here instead': 'La pestaña del juego que lo pidió ya no está abierta: la sesión se inicia aquí',
  'Your saved account was not found on this server': 'Su cuenta guardada no se encontró en este servidor',
  'Accounts are made from the Strip for now': 'Por ahora, las cuentas se crean desde La Pista',
  'Allowance already collected today': 'Ya cobró su dinero de hoy',
  'A tester session is not saved to an account': 'Una sesión de prueba no se guarda en una cuenta',
  'That key was not accepted.': 'Esa clave no fue aceptada.',
  'Tester mode is not switched on for this server.': 'El modo de prueba no está activado en este servidor.',
  'Too many wrong keys. Try again in {} minute.': 'Demasiadas claves incorrectas. Inténtelo de nuevo en {} minuto.',
  'Too many wrong keys. Try again in {} minutes.': 'Demasiadas claves incorrectas. Inténtelo de nuevo en {} minutos.',
};

const WHOLE = new Map(Object.entries(SERVER_SAYS));
const PATTERNS = Object.entries(SERVER_SAYS).filter(([en]) => en.includes('{}')).map(([en, es]) => ({ es, re: new RegExp('^' + en.split('{}').map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.+)') + '$') }));
/** The server's sentence in the visitor's language; one that is not here (the Dealership's own) stays as it came. */
export function heard(lang: Lang, said: string): string {
  if (lang === 'en') return said;
  const whole = WHOLE.get(said); if (whole) return whole;
  for (const { es, re } of PATTERNS) { const m = re.exec(said); if (m) { let i = 1; return es.replace(/\{\}/g, () => m[i++]); } }
  return said;
}
