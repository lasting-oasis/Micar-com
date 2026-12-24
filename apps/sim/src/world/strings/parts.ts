import type { Lang } from '../../i18n';

/** The Garage's menus, parts, paints and sliders in Spanish, by their English words: data.ts (CATS, PERF, TUNES) and garage.ts
 *  (MENU) stay one table in one language, and garage.test.ts walks all of them for one that is missing here. `part/word`
 *  where one English word needs another Spanish one on that part. */
export const PART_WORDS: Readonly<Record<string, string>> = {
  // the menus
  Garage: 'Garage', Drive: 'Manejar', 'Quick race': 'Carrera rápida', Visual: 'Apariencia', Performance: 'Rendimiento', 'Your cars': 'Sus autos', Options: 'Opciones',
  Paint: 'Pintura', Rims: 'Rines', 'Body kit': 'Carrocería', Graphics: 'Gráficos', Lights: 'Luces', 'Dyno tuning': 'Dinamómetro',
  'Back to the street in this car.': 'Vuelva a la calle en este auto.',
  'Race any unlocked event straight from the garage.': 'Corra cualquier carrera desbloqueada sin salir a buscarla.',
  'Paint, rims, body kits, vinyls, lights and hydraulics. Raises your star rating.': 'Pintura, rines, carrocería, vinilos, luces e hidráulicos. Le suma estrellas de estilo.',
  'Engine, turbo, nitrous and handling parts, plus dyno tuning.': 'Piezas de motor, turbo, nitro y manejo, y el ajuste en el dinamómetro.',
  'Switch to another car you own. Each keeps its own parts.': 'Cambie a otro de sus autos. Cada uno conserva sus piezas.',
  'Transmission, units, camera, sound, touch controls, car models.': 'Transmisión, unidades, cámara, sonido, controles táctiles y modelos de los autos.',
  'Fine-tune the setup with sliders and read the dyno chart.': 'Afine el auto con los controles y lea la gráfica del dinamómetro.',

  // paint
  'Paint color': 'Color de pintura', 'Paint finish': 'Acabado',
  'Original color': 'Color original', Silver: 'Plata', Rosso: 'Rosso', 'Bayside Blue': 'Azul bahía', 'Lime Rush': 'Lima eléctrico', 'Midnight Purple': 'Morado medianoche', 'Sunset Orange': 'Naranja atardecer', 'Pearl White': 'Blanco perla', Gunmetal: 'Gris plomo',
  'Jet Black': 'Negro azabache', Canary: 'Amarillo canario', Teal: 'Verde azulado', 'Hot Pink': 'Rosa intenso', Bronze: 'Bronce', 'Ice Blue': 'Azul hielo', 'Racing Green': 'Verde inglés', 'Black Cherry': 'Cereza negra',
  Gloss: 'Brillante', Metallic: 'Metálico', Pearl: 'Perlado', Candy: 'Candy', Matte: 'Mate',
  'Factory clear coat.': 'Barniz de fábrica.', 'Metal flake under the clear.': 'Partículas metálicas bajo el barniz.', 'Soft shimmer that shifts with the light.': 'Un brillo suave que cambia con la luz.',
  'Deep, wet, mirror-bright.': 'Profundo, como mojado, un espejo.', 'Flat finish, no reflections.': 'Sin brillo ni reflejos.',

  // rims
  'Rim size': 'Tamaño de rines', 'Rim color': 'Color de rines',
  'Stock 6-spoke': 'De fábrica, 6 rayos', 'Rally 5': 'Rally 5', 'Cross Mesh': 'Malla cruzada', 'Deep Dish': 'Plato hondo', Turbofan: 'Turbofan', 'Split 7': '7 rayos dobles',
  '17 inch': '17 pulgadas', '18 inch': '18 pulgadas', '19 inch': '19 pulgadas', '20 inch': '20 pulgadas',
  Chrome: 'Cromo', 'Gloss black': 'Negro brillante', Gold: 'Dorado', 'Body color': 'Color de la carrocería', White: 'Blanco',

  // body
  'Front bumper': 'Defensa delantera', 'Rear bumper': 'Defensa trasera', 'Side skirts': 'Faldones laterales', Spoiler: 'Alerón', Hood: 'Cofre', 'Roof scoop': 'Toma de techo',
  Stock: 'De fábrica', 'Street lip': 'Labio de calle', Canards: 'Canards', 'Wide splitter': 'Splitter ancho', Diffuser: 'Difusor', 'Race diffuser': 'Difusor de carreras', Slim: 'Delgados', Deep: 'Profundos',
  None: 'Ninguno', 'roof/None': 'Ninguna', Ducktail: 'Cola de pato', 'Low wing': 'Alerón bajo', 'GT wing': 'Alerón GT', 'Swan neck': 'Cuello de cisne', 'Ram scoop': 'Toma de aire', 'Twin vents': 'Dos salidas de aire', Carbon: 'Carbono',

  // graphics and lights
  Vinyl: 'Vinilo', 'Vinyl color': 'Color del vinilo', 'Window tint': 'Polarizado', Underglow: 'Neón inferior', Headlights: 'Faros', Hydraulics: 'Hidráulicos',
  'Twin stripes': 'Dos franjas', 'Center stripe': 'Franja central', 'Side stripe': 'Franja lateral', 'Race number': 'Número de carrera',
  Black: 'Negro', Red: 'Rojo', Yellow: 'Amarillo', Cyan: 'Cian', Lime: 'Verde lima', Pink: 'Rosa', Magenta: 'Magenta', Purple: 'Morado',
  Clear: 'Sin polarizar', Light: 'Claro', Dark: 'Oscuro', Limo: 'Limusina', Halogen: 'Halógeno', Xenon: 'Xenón', Amber: 'Ámbar', 'Hydraulic kit': 'Kit hidráulico',

  // performance parts and their tiers
  Engine: 'Motor', ECU: 'ECU', Turbo: 'Turbo', Transmission: 'Transmisión', Suspension: 'Suspensión', Nitrous: 'Nitro', Tires: 'Llantas', Brakes: 'Frenos', 'Weight reduction': 'Reducción de peso',
  Street: 'Calle', Pro: 'Pro', Extreme: 'Extremo',
  'Factory part.': 'Pieza de fábrica.',
  'Bottle and flow. Refills slowly.': 'Botella y flujo. Se recarga despacio.',
  'More torque across the range.': 'Más torque a cualquier régimen.',
  'Remapped fuel and timing. Raises the redline.': 'Combustible y encendido reprogramados. Sube el límite de revoluciones.',
  'Forced induction. Spools with revs, hits up top.': 'Aire a presión. Carga con las revoluciones y empuja en lo alto.',
  'Quicker shifts, less drivetrain loss.': 'Cambios más rápidos y menos pérdida en la transmisión.',
  'Sharper turn-in, more composure.': 'Entra mejor en la curva y se mueve menos.',
  'More grip for cornering, braking and launches.': 'Más agarre en curvas, frenadas y salidas.',
  'Shorter stops.': 'Frena en menos distancia.',
  'Lighter car: faster everywhere.': 'Un auto más ligero es más rápido en todo.',

  // the dyno's sliders
  Aerodynamics: 'Aerodinámica', 'Brake bias': 'Reparto de freno', 'Ride height': 'Altura', Steering: 'Dirección', 'Final drive': 'Relación final',
  'Low end spools fast with less peak boost. High end waits, then hits harder.': 'Hacia abajo carga rápido, con menos presión. Hacia arriba tarda y luego empuja más.',
  'Trade bottle time for a bigger hit.': 'Menos segundos de botella a cambio de más empuje.',
  'Downforce adds grip at speed and costs top end.': 'La carga aerodinámica da agarre al ir rápido y quita velocidad máxima.',
  'Rear bias rotates the car under braking. Front bias is stable.': 'Con más freno atrás el auto gira al frenar. Con más adelante es estable.',
  'Lower center of gravity: less weight transfer, more grip.': 'Un centro de gravedad más bajo: menos peso que se mueve, más agarre.',
  'Stiff turns in sharper. Soft is calmer when it slides.': 'Dura entra mejor en la curva. Suave es más dócil al derrapar.',
  'How much the wheels turn for a given input.': 'Cuánto giran las ruedas con cada movimiento.',
  'Long gears': 'Marchas largas', 'Short gears': 'Marchas cortas',
  'Long gears reach further and change less. Short gears pull harder and change sooner.': 'Las marchas largas llegan más lejos y piden menos cambios. Las cortas empujan más y piden el cambio antes.',
};
/** One of the Garage's words in the driver's language. */
export const partWord = (lang: Lang, en: string, part = ''): string => (lang === 'es' ? PART_WORDS[part + '/' + en] ?? PART_WORDS[en] : undefined) ?? en;
