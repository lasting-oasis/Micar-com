import { useEffect, useState } from 'react';
import type { Entry } from './world/strings/entry';
import { WORLD_STRINGS } from './world/strings';

// Lightweight EN/ES internationalization for the landing page + pre-game setup.
// Persisted in localStorage; components re-render on change via a window event.
export type Lang = 'en' | 'es';
const KEY = 'cds_lang';

/** the language until one is chosen here (and what is chosen, where the page may keep nothing) */
let first: Lang = 'en';
export const getLang = (): Lang => {
  try { const kept = localStorage.getItem(KEY); return kept === 'es' || kept === 'en' ? kept : first; } catch { return first; }
};
/** The page says which language it is in: a screen reader picks its voice by it, and a browser whether to offer a translation. */
const markPage = (l: Lang) => { try { document.documentElement.lang = l; } catch { /* no page: the server, a test */ } };
markPage(getLang());
/** The driving game's own page (/strip) is where a challenge link leads, with no page before it: until a language is chosen it follows the
 *  browser's, as the main site's pages do. */
export const followBrowser = (): void => { try { first = /^es\b/i.test(navigator.languages?.[0] ?? navigator.language ?? '') ? 'es' : 'en'; } catch { /* no browser */ } markPage(getLang()); };
export const setLang = (l: Lang) => {
  first = l;
  try { localStorage.setItem(KEY, l); } catch { /* ignore */ }
  markPage(l);
  window.dispatchEvent(new CustomEvent('micar-langchange'));
};

// Re-renders the calling component whenever the language changes.
export const useLang = (): Lang => {
  const [lang, setL] = useState<Lang>(getLang());
  useEffect(() => {
    const h = () => setL(getLang());
    window.addEventListener('micar-langchange', h);
    return () => window.removeEventListener('micar-langchange', h);
  }, []);
  return lang;
};

export const DICT: Record<string, Entry> = {
  // the driving game's newer strings, a file for each part; first, so that one named like a string below shows up in its test
  ...WORLD_STRINGS,

  // ---- Gateway / landing page ----





  // ---- Pre-game setup screen ----
  'setup.title': { en: 'MiCar World', es: 'MiCar World' },
  'setup.subtitle': { en: 'Learn the car business without paying for your mistakes', es: 'Aprenda el negocio de los autos sin pagar por sus errores' },
  'setup.nameLabel': { en: 'Your name on the door', es: 'Su nombre en la puerta' },
  'setup.eyebrow': { en: 'a town you can drive in', es: 'un pueblo donde se maneja' },
  'setup.world': { en: 'World', es: 'World' },
  'setup.business': { en: 'Your business', es: 'Su negocio' },
  'setup.more': { en: 'More options', es: 'Más opciones' },
  'setup.free': { en: 'free to play · mistakes cost Octane, not money', es: 'gratis · los errores cuestan Octane, no dinero' },
  'setup.or': { en: 'or', es: 'o' },
  'setup.enterStrip': { en: 'Enter the Strip', es: 'Entre a La Pista' },
  'setup.enterStripDesc': { en: 'Just race. Rent a car at the lot — no dealership and no account needed.', es: 'Solo corra. Alquile un auto en el lote: sin concesionario y sin cuenta.' },
  'setup.placeGarage': { en: 'The Garage', es: 'El Garaje' },
  'setup.placeGarageDesc': { en: 'Your cards as cars. Where you start. (Opening with Garage accounts.)', es: 'Sus tarjetas como autos. Donde usted empieza. (Abre con las cuentas de Garage.)' },
  'setup.placeDealership': { en: 'The Dealership', es: 'El Concesionario' },
  'setup.placeDealershipDesc': { en: 'Buy at auction, recondition, sell. Run a lot or a shop. Playable today.', es: 'Compre en subasta, reacondicione, venda. Dirija un lote o un taller. Ya se puede jugar.' },
  'setup.placeStrip': { en: 'The Strip', es: 'La Pista' },
  'setup.placeStripDesc': { en: 'Ten world circuits to scale behind the Speedway gate. Playable today.', es: 'Diez circuitos del mundo a escala real tras la puerta del Speedway. Ya se puede jugar.' },
  'strip.title': { en: 'The Strip', es: 'La Pista' },
  'strip.nameLabel': { en: 'What do we call you?', es: '¿Cuál es su nombre?' },
  'strip.guest': { en: 'Race as guest', es: 'Correr como invitado' },
  'strip.google': { en: 'Sign in with Google', es: 'Entrar con Google' },
  'strip.emailLink': { en: 'Email me a link', es: 'Enviarme un enlace' },
  'strip.emailLabel': { en: 'Your email', es: 'Su correo' },
  'strip.footnote': { en: "A guest's progress lasts until you quit. Make an account to keep it and collect $1,000 a day.", es: 'El progreso de un invitado dura hasta que sale. Cree una cuenta para conservarlo y cobrar $1,000 al día.' },
  'strip.osm': { en: 'Map data © OpenStreetMap contributors (ODbL)', es: 'Datos del mapa © colaboradores de OpenStreetMap (ODbL)' },
  'strip.linkSent': { en: 'Check your email — the link works for 15 minutes.', es: 'Revise su correo: el enlace funciona 15 minutos.' },
  'strip.noGoogle': { en: 'Google sign-in is not set up here.', es: 'El acceso con Google no está disponible aquí.' },
  'strip.googleFail': { en: 'Could not reach Google.', es: 'No se pudo conectar con Google.' },
  'strip.joinFail': { en: "Couldn't join the Strip — check your connection and try again.", es: 'No se pudo entrar a La Pista: revise su conexión e inténtelo de nuevo.' },
  'strip.continue': { en: 'Race as guest while you wait', es: 'Corra como invitado mientras espera' },
  'strip.account': { en: 'Account', es: 'Cuenta' },
  'strip.signedGoogle': { en: 'Signed in with Google as {who}', es: 'Sesión con Google como {who}' },
  'strip.signedEmail': { en: 'Signed in with email as {who}', es: 'Sesión con correo como {who}' },
  'strip.yourGoogle': { en: 'your Google account', es: 'su cuenta de Google' },
  'strip.guestLine': { en: 'Guest — progress lasts until you quit', es: 'Invitado: el progreso dura hasta que sale' },
  'strip.collected': { en: 'Collected today', es: 'Cobrado hoy' },
  'strip.collect': { en: "Collect today's $1,000", es: 'Cobre los $1,000 de hoy' },
  'strip.signOut': { en: 'Sign out', es: 'Cerrar sesión' },
  'strip.close': { en: 'Close', es: 'Cerrar' },
  'strip.accountNudge': { en: 'Make an account to keep your progress and collect $1,000 a day.', es: 'Cree una cuenta para conservar su progreso y cobrar $1,000 al día.' },
  'strip.replace': { en: 'Your {money} from this session will be replaced by your saved account.', es: 'Sus {money} de esta sesión serán reemplazados por su cuenta guardada.' },
  'strip.replaceTitle': { en: 'Replace this session?', es: '¿Reemplazar esta sesión?' },
  'strip.confirm': { en: 'Confirm', es: 'Confirmar' },
  'strip.cancel': { en: 'Cancel', es: 'Cancelar' },
  'strip.joining': { en: 'Joining…', es: 'Entrando…' },
  'strip.googleButton': { en: "Google's sign-in pop-up didn't open — use the Google button below.", es: 'La ventana de Google no se abrió: use el botón de Google de abajo.' },
  'strip.elsewhere': { en: 'Signed in — go back to your game tab', es: 'Sesión iniciada: vuelva a la pestaña de su juego' },
  'strip.linkChoice': { en: 'A game tab asked to sign in as {email}.', es: 'Una pestaña del juego pidió entrar como {email}.' },
  'strip.signThatTab': { en: 'Sign in that tab', es: 'Iniciar sesión en esa pestaña' },
  'strip.signHere': { en: 'Sign in here', es: 'Iniciar sesión aquí' },
  'strip.continueHere': { en: 'Continue here', es: 'Continuar aquí' },
  'strip.counter': { en: 'Rental counter', es: 'Mostrador de alquiler' },
  // the race menu (RaceMenuScreen.tsx, raceMenu.ts)
  'races.title': { en: 'Races', es: 'Carreras' },
  'races.circuit': { en: 'Circuit', es: 'Circuito' },
  'races.event': { en: 'Event', es: 'Evento' },
  'races.of': { en: 'Circuit {n} of {m}', es: 'Circuito {n} de {m}' },
  'races.length': { en: 'Length', es: 'Longitud' },
  'races.corners': { en: 'Corners', es: 'Curvas' },
  'races.events': { en: 'Events', es: 'Eventos' },
  'races.best': { en: 'Your best', es: 'Su mejor marca' },
  'races.bestScore': { en: 'Best score', es: 'Mejor puntuación' },
  'races.oldBest': { en: 'Earlier rules', es: 'Reglas anteriores' },
  'races.sector': { en: 'Sector', es: 'Sector' },
  'races.startLine': { en: 'Start line', es: 'Salida' },
  'races.confirm': { en: 'Confirm', es: 'Confirmar' },
  'races.close': { en: 'Close', es: 'Cerrar' },
  'races.back': { en: 'Back', es: 'Volver' },
  'races.start': { en: 'Start', es: 'Empezar' },
  'races.practice': { en: 'Practice', es: 'Practicar' },
  'races.needCar': { en: 'Pick a car first', es: 'Primero elija un auto' },
  'races.stage': { en: 'Stage {n}', es: 'Etapa {n}' },
  'races.lap': { en: 'lap', es: 'vuelta' },
  'races.laps': { en: 'laps', es: 'vueltas' },
  'races.mapOf': { en: 'Map of {name}', es: 'Mapa de {name}' },
  'races.locked': { en: 'locked', es: 'bloqueado' },
  'races.continue': { en: 'Continue', es: 'Continuar' },
  'races.tap': { en: 'Tap a circuit', es: 'Toque un circuito' },
  // what each place pays, and what is on hand after it (raceMenu.ts prizeView)
  'races.p1': { en: '1st', es: '1.º' },
  'races.p2': { en: '2nd', es: '2.º' },
  'races.p3': { en: '3rd', es: '3.º' },
  'races.p4': { en: '4th', es: '4.º' },
  'races.prize': { en: 'Prize', es: 'Premio' },
  'races.after': { en: 'On hand', es: 'Tendría' },
  'races.now': { en: 'Prizes at stage {n}.', es: 'Premios en la etapa {n}.' },
  'races.have': { en: 'You have {money}.', es: 'Usted tiene {money}.' },
  'races.then': { en: 'Opens at stage {n}. It will pay:', es: 'Se abre en la etapa {n}. Pagará:' },
  'races.rentFirst': { en: 'Practice pays nothing. Rent this car for {price} and it pays:', es: 'La práctica no paga. Si alquila este auto por {price}, paga:' },
  'races.rentShort': { en: 'Practice pays nothing. To rent this car for {price} you are {short} short. It pays:', es: 'La práctica no paga. Para alquilar este auto por {price} le faltan {short}. Paga:' },
  'strip.testerSaved': { en: 'Tester key saved for this name', es: 'Clave de pruebas guardada para este nombre' },
  'strip.testerForget': { en: 'Forget it', es: 'Olvidarla' },
  'strip.testerLine': { en: 'Tester mode: take any car. It stays yours until you swap it.', es: 'Modo de pruebas: tome cualquier auto. Es suyo hasta que lo cambie.' },
  'strip.fleet': { en: 'Rental fleet', es: 'Flota de alquiler' },
  // the counter's three ways to race (DriveLayer.tsx Counter, world/counter.ts)
  'strip.ways': { en: 'Ways to race', es: 'Formas de correr' },
  'strip.way.practice': { en: 'Practice', es: 'Práctica' },
  'strip.way.prize': { en: 'Prize race', es: 'Con premio' },
  'strip.way.online': { en: 'Online', es: 'En línea' },
  'strip.free': { en: 'free', es: 'gratis' },
  'strip.from': { en: 'from {price}', es: 'desde {price}' },
  'strip.practiceLine': { en: 'Any car, any open race, as often as you like. No prize, and nothing is recorded.', es: 'Cualquier auto y cualquier carrera abierta, las veces que quiera. Sin premio y sin registro.' },
  'strip.prizeLine': { en: 'One rental, one event. At stage {n} a win pays {low} to {high}.', es: 'Un alquiler, un evento. En la etapa {n}, una victoria paga de {low} a {high}.' },
  'strip.onlineLine': { en: 'Race other people, all in the same car, lent free. No prize.', es: 'Corra contra otras personas, todos con el mismo auto, prestado gratis. Sin premio.' },
  'strip.rentLeft': { en: '{price} · leaves you {left}', es: '{price} · le quedan {left}' },
  'strip.rentShort': { en: '{price} · you are {short} short', es: '{price} · le faltan {short}' },
  'practice.tag': { en: 'Practice: no prize', es: 'Práctica: sin premio' },
  'practice.pays': { en: 'Practice: no prize, nothing recorded. A win here pays {cash} in a prize race.', es: 'Práctica: sin premio y sin registro. Ganar aquí paga {cash} en una carrera con premio.' },
  'practice.counter': { en: 'Back to the counter', es: 'Volver al mostrador' },
  'strip.car.civet': { en: "Front-drive hatch. Light, forgiving, understeers when pushed.", es: "Hatchback de tracción delantera. Ligero, noble, subvira si lo apura." },
  'strip.car.kanjo': { en: "Tiny high-revving front-driver. Lives above 6,000 rpm.", es: "Pequeño, de tracción delantera y muchas vueltas. Vive por encima de 6.000 rpm." },
  'strip.car.ronin': { en: "Rear-drive coupe. Balanced, and happy sideways.", es: "Cupé de propulsión. Equilibrado, y feliz de lado." },
  'strip.car.tsubasa': { en: "All-wheel-drive sedan. Launches hard, grips everywhere.", es: "Sedán de tracción total. Sale disparado y agarra en todas partes." },
  'strip.car.brute': { en: "Big-block muscle. Torque for days, needs a careful right foot.", es: "Muscle car de bloque grande. Par de sobra; pide un pie derecho cuidadoso." },
  'strip.counterNudge': { en: 'Make an account for a $1,000 daily allowance', es: 'Cree una cuenta para recibir $1,000 al día' },
  'strip.noMoney': { en: 'Not enough money', es: 'No le alcanza el dinero' },
  'strip.hasRental': { en: 'You already have a rental', es: 'Ya tiene un auto alquilado' },
  // ---- A challenge race: the counter's button, the setup card, the waiting room, the invitation (strip/Challenge.tsx) ----
  'strip.ch.button': { en: 'Challenge a friend', es: 'Retar a un amigo' },
  'strip.ch.title': { en: 'Challenge', es: 'Reto' },
  'strip.ch.pickRace': { en: 'The race', es: 'La carrera' },
  'strip.ch.pickCar': { en: 'The car, lent free to everyone', es: 'El auto, prestado gratis a todos' },
  'strip.ch.getLink': { en: 'Get the link', es: 'Obtener el enlace' },
  'strip.ch.back': { en: 'Back', es: 'Volver' },
  'strip.ch.room': { en: 'Waiting room', es: 'Sala de espera' },
  'strip.ch.link': { en: 'Send this link', es: 'Envíe este enlace' },
  'strip.ch.share': { en: 'Share', es: 'Compartir' },
  'strip.ch.copy': { en: 'Copy link', es: 'Copiar enlace' },
  'strip.ch.copied': { en: 'Link copied', es: 'Enlace copiado' },
  'strip.ch.shareText': { en: 'Race me on the Strip: {race}', es: 'Corre contra mí en La Pista: {race}' },
  'strip.ch.host': { en: 'host', es: 'anfitrión' },
  'strip.ch.you': { en: 'you', es: 'usted' },
  'strip.ch.start': { en: 'Start race', es: 'Iniciar carrera' },
  'strip.ch.needTwo': { en: 'A race needs two people', es: 'Una carrera necesita dos personas' },
  'strip.ch.waitingHost': { en: 'Waiting for {host} to start', es: 'Esperando a que {host} inicie' },
  'strip.ch.change': { en: 'Change the race', es: 'Cambiar la carrera' },
  'strip.ch.save': { en: 'Save', es: 'Guardar' },
  'strip.ch.leave': { en: 'Leave', es: 'Salir' },
  'strip.ch.loading': { en: 'Loading the circuit: {n} of {of} ready', es: 'Cargando el circuito: {n} de {of} listos' },
  'strip.ch.getReady': { en: 'Get ready', es: 'Prepárese' },
  'strip.ch.inProgress': { en: 'Race in progress. You are in the next one.', es: 'Carrera en curso. Usted está en la siguiente.' },
  'strip.ch.missed': { en: 'You missed the start. You are in the next one.', es: 'Se perdió la salida. Usted está en la siguiente.' },
  'strip.ch.calledOff': { en: 'Not enough racers were ready. Try again.', es: 'No había suficientes corredores listos. Inténtelo de nuevo.' },
  'strip.ch.calledOffQuick': { en: 'Not enough racers were ready: the room starts again by itself.', es: 'No había suficientes corredores listos: la sala vuelve a empezar sola.' },
  'strip.ch.last': { en: 'Last race', es: 'Última carrera' },
  'strip.ch.dnf': { en: 'DNF', es: 'No terminó' },
  // the results card and the race pause (race UI stage 1a)
  'res.won': { en: 'You won', es: 'Victoria' },
  'res.place': { en: '{n} place', es: 'Puesto {n}' },
  'res.again': { en: 'Race again', es: 'Correr otra vez' },
  'res.continue': { en: 'Continue', es: 'Continuar' },
  'res.time': { en: 'Time', es: 'Tiempo' },
  'res.best': { en: 'Best lap', es: 'Mejor vuelta' },
  'res.driver': { en: 'Driver', es: 'Piloto' },
  'res.noPrize': { en: 'No prize', es: 'Sin premio' },
  'res.checking': { en: 'Prize {cash}, once the run is checked', es: 'Premio de {cash}, al verificar la carrera' },
  'res.returned': { en: 'Rental returned — {money} on hand', es: 'Auto devuelto: tiene {money}' },
  'res.you': { en: 'You', es: 'Usted' },
  'pause.title': { en: 'Paused', es: 'En pausa' },
  'pause.resume': { en: 'Resume', es: 'Continuar' },
  'pause.restart': { en: 'Restart', es: 'Reiniciar' },
  'pause.quit': { en: 'Leave race', es: 'Salir de la carrera' },
  'pause.lap': { en: 'Lap', es: 'Vuelta' },
  'pause.pos': { en: 'Position', es: 'Posición' },
  'pause.last': { en: 'Last', es: 'Última' },
  'pause.best': { en: 'Best', es: 'Mejor' },
  'pause.car': { en: 'Car', es: 'Coche' },
  'strip.ch.racing': { en: 'Racing', es: 'En carrera' },
  'strip.ch.waitOthers': { en: 'Waiting for the others', es: 'Esperando a los demás' },
  'strip.ch.won': { en: 'You won', es: 'Victoria' },
  'strip.ch.place': { en: 'Place {n} of {of}', es: 'Puesto {n} de {of}' },
  'strip.ch.out': { en: 'Did not finish', es: 'No terminó' },
  'strip.ch.invited': { en: '{host} challenged you', es: 'Un reto de {host}' },
  'strip.ch.invitedPlain': { en: 'You were challenged to a race', es: 'Usted tiene un reto: una carrera' },
  'strip.ch.join': { en: 'Join the race', es: 'Entrar a la carrera' },
  'strip.ch.gone': { en: 'That challenge has ended.', es: 'Ese reto ya terminó.' },
  'strip.ch.full': { en: 'That race is full.', es: 'Esa carrera está llena.' },
  'strip.ch.onlyHost': { en: 'Only the host can do that.', es: 'Solo el anfitrión puede hacer eso.' },
  'strip.ch.busy': { en: 'The Strip is busy. Try again in a minute.', es: 'La Pista está ocupada. Inténtelo en un minuto.' },
  'strip.ch.holding': { en: 'Finish what you are driving first.', es: 'Termine primero lo que está manejando.' },
  'strip.ch.pick': { en: 'That race or car is not open to you.', es: 'Esa carrera o ese auto no está disponible para usted.' },
  'strip.ch.notNow': { en: 'Not right now.', es: 'Ahora no.' },
  'strip.ch.size': { en: 'That grid is smaller than the room, or too big for this race.', es: 'Esa parrilla es más pequeña que la sala o demasiado grande para esta carrera.' },
  'strip.ch.idle': { en: 'You are out of the quick race: your page did not load it in time.', es: 'Quedó fuera de la carrera rápida: su página no la cargó a tiempo.' },
  'strip.ch.quick': { en: 'Quick race', es: 'Carrera rápida' },
  'strip.ch.quickTitle': { en: 'Pick a circuit', es: 'Elija un circuito' },
  'strip.ch.waiting': { en: '{n} waiting', es: '{n} esperando' },
  'strip.ch.startsIn': { en: 'Starts in {s} s', es: 'Empieza en {s} s' },
  'strip.ch.quickNote': { en: 'Anyone racing here joins this room.', es: 'Cualquiera que corra aquí se une a esta sala.' },
  'setup.namePlaceholder': { en: 'e.g. Queen City Motors', es: 'ej. Queen City Motors' },
  'setup.careerPath': { en: 'Select Career Path', es: 'Elija su Carrera' },
  'setup.dealership': { en: 'Dealership', es: 'Concesionario' },
  'setup.mechanicShop': { en: 'Mechanic shop', es: 'Taller mecánico' },
  'setup.bodyShop': { en: 'Body shop', es: 'Taller de carrocería' },
  'setup.dual': { en: 'Both', es: 'Ambos' },
  'setup.dealerTier': { en: 'Starting size', es: 'Tamaño inicial' },
  'setup.small': { en: 'Small · $25K', es: 'Pequeño · $25K' },
  'setup.med': { en: 'Medium · $75K', es: 'Mediano · $75K' },
  'setup.large': { en: 'Large · $250K', es: 'Grande · $250K' },
  'setup.shopLogistics': { en: 'Shop Starting Logistics', es: 'Recursos Iniciales del Taller' },
  'setup.specialtyLbl': { en: 'Specialty:', es: 'Especialidad:' },
  'setup.startingCapital': { en: 'Starting Capital:', es: 'Capital Inicial:' },
  'setup.intakeCapacity': { en: 'Intake Capacity:', es: 'Capacidad de Servicio:' },
  'setup.mechanicSpecialty': { en: 'Mechanic Specialty', es: 'Especialidad Mecánica' },
  'setup.bodySpecialty': { en: 'Paint & Body Specialty', es: 'Pintura y Chapa' },
  'setup.dualCenter': { en: 'Dual-Service Center', es: 'Centro de Servicio Doble' },
  'setup.cash45': { en: '$45,000 Cash', es: '$45,000 en Efectivo' },
  'setup.cash35': { en: '$35,000 Cash', es: '$35,000 en Efectivo' },
  'setup.cash95': { en: '$95,000 Cash', es: '$95,000 en Efectivo' },
  'setup.capMech': { en: '2 Lifts & Diagnostics', es: '2 Elevadores y Diagnóstico' },
  'setup.capBody': { en: '2 Lifts & Paint Mixer', es: '2 Elevadores y Mezclador' },
  'setup.capDual': { en: '4 Lifts & Full Suite', es: '4 Elevadores y Suite Completa' },
  'setup.firstTime': { en: 'First Time Playing?', es: '¿Primera Vez Jugando?' },
  'setup.showGuide': { en: 'Show me around when I arrive', es: 'Muéstreme el lugar al llegar' },
  'setup.optOut': { en: 'Opt Out', es: 'Omitir' },
  'setup.establish': { en: 'Enter', es: 'Entrar' },

  // ---- In-game graphics quality button ----
  'graphics.high': { en: 'Graphics: high', es: 'Gráficos: alto' },
  'graphics.low': { en: 'Graphics: low', es: 'Gráficos: bajo' },
  'graphics.highShort': { en: 'HQ', es: 'Alto' },
  'graphics.lowShort': { en: 'LQ', es: 'Bajo' },
  'graphics.toHigh': { en: 'Switch to high graphics', es: 'Cambiar a gráficos altos' },
  'graphics.toLow': { en: 'Switch to low graphics', es: 'Cambiar a gráficos bajos' },
  'graphics.highAria': { en: 'Graphics quality: high. Switch to low.', es: 'Gráficos: alto. Cambiar a bajo.' },
  'graphics.lowAria': { en: 'Graphics quality: low. Switch to high.', es: 'Gráficos: bajo. Cambiar a alto.' },

  // ---- Loading screens & error notice ----
  'shop.brand': { en: 'Shop', es: 'Shop' },
  'shop.tag': { en: 'for real shops · the back office of your shop in MiCar World', es: 'para talleres reales · la oficina de tu taller en MiCar World' },
  'strip.value': { en: 'Value a car', es: 'Valor de un auto' },
  'strip.garage': { en: 'Garage', es: 'Garaje' },
  'strip.world': { en: 'World', es: 'World' },
  'strip.dealers': { en: 'For dealers', es: 'Para concesionarios' },
  'strip.shops': { en: 'For shops', es: 'Para talleres' },
  'strip.soon': { en: 'soon', es: 'pronto' },
  'shop.tab.body': { en: 'Body shop', es: 'Carrocería' },
  'shop.tab.mechanic': { en: 'Mechanic', es: 'Mecánica' },
  'shop.tab.tracker': { en: 'Customer tracker', es: 'Seguimiento para clientes' },
  'shop.world': { en: 'MiCar World', es: 'MiCar World' },
  'shop.footer': { en: 'MiCar Shop · the same job catalog as the garage in MiCar World · a finished job is a trail entry on the card', es: 'MiCar Shop · el mismo catálogo de trabajos que el garaje de MiCar World · un trabajo terminado es una entrada en el historial de la tarjeta' },
  'loading.default': { en: 'Loading…', es: 'Cargando…' },
  'loading.world': { en: 'Loading 3D world…', es: 'Cargando mundo 3D…' },
  'error.notice': { en: 'Something went wrong. If the game stops responding, reload the page.', es: 'Algo salió mal. Si el juego deja de responder, recarga la página.' },
  'error.dismiss': { en: 'Dismiss', es: 'Cerrar' },
  'error.screen': { en: "Couldn't load this screen.", es: 'No se pudo cargar esta pantalla.' },
  'error.reload': { en: 'Reload', es: 'Recargar' },

  // ---- The MiCar card's attributes on an owned car (world/CardStatsPanel.tsx) ----
  'card.title': { en: 'MiCar card · factory stats', es: 'Tarjeta MiCar · datos de fábrica' },
  'card.titleStandIn': { en: 'MiCar card · body-style stand-in', es: 'Tarjeta MiCar · referencia por carrocería' },
  'card.rating': { en: 'Power rating', es: 'Índice de poder' },
  'card.provisional': { en: '({n} of 7)', es: '({n} de 7)' },
  'card.power': { en: 'Power', es: 'Potencia' },
  'card.speed': { en: 'Speed', es: 'Velocidad' },
  'card.acceleration': { en: 'Acceleration', es: 'Aceleración' },
  'card.handling': { en: 'Handling', es: 'Manejo' },
  'card.durability': { en: 'Durability', es: 'Durabilidad' },
  'card.reliability': { en: 'Reliability', es: 'Confiabilidad' },
  'card.efficiency': { en: 'Efficiency', es: 'Eficiencia' },
  'card.unrated': { en: 'Not rated: the car table has no figure for this', es: 'Sin medir: la tabla de autos no tiene este dato' },
  'card.noteStandIn': { en: 'Illustrative figures for this body style, from 0 to 1000. They are not data about this model. ~ means estimated.', es: 'Cifras ilustrativas para este tipo de carrocería, de 0 a 1000. No son datos de este modelo. ~ significa estimado.' },
  'card.note': { en: 'Factory figures for the model, from 0 to 1000. They say nothing about this car’s condition. ~ means estimated.', es: 'Datos de fábrica del modelo, de 0 a 1000. No dicen nada del estado de este auto. ~ significa estimado.' },
};

export const t = (lang: Lang, key: string): string => DICT[key]?.[lang] ?? key;

// The brand is always written "MiCar", even inside an all-caps heading: wrap it so the
// heading's uppercase styling leaves it alone ("MiCar DEALER SIMULATOR").
export const withBrand = (text: string) =>
  text.split(/(MiCar)/).map((part, i) => part === 'MiCar' ? <span key={i} className="normal-case">MiCar</span> : part);

// EN | ES pill toggle, usable on any dark screen.
export const LangToggle = ({ className = '' }: { className?: string }) => {
  const lang = useLang();
  return (
    <div className={`inline-flex items-center rounded-full border border-white/15 bg-black/50 backdrop-blur-md overflow-hidden text-[10px] font-black uppercase tracking-widest shadow-lg ${className}`}>
      {(['en', 'es'] as Lang[]).map(l => (
        <button key={l} type="button" onClick={() => setLang(l)}
          className={`px-3 py-1.5 transition-colors ${lang === l ? 'bg-cyan-400 text-black' : 'text-gray-300 hover:text-white'}`}>
          {l === 'en' ? '🇺🇸 EN' : '🇪🇸 ES'}
        </button>
      ))}
    </div>
  );
};
