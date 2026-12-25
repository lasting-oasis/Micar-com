// Real-world performance figures for every model the game can generate, used by the
// driving physics (world/data.ts specFor scales the body-style archetype to them) and shown on car cards.
// Figures are for a common US trim of the 2013–2024 model years the auction sells.

export type CarSpec = {
  engine: string;        // e.g. "2.5L I4"
  hp: number;
  weightLb: number;      // curb weight
  zeroToSixty: number;   // seconds
  topSpeedMph: number;   // governed / rated top speed
  drive: 'FWD' | 'RWD' | 'AWD' | '4WD';
  heldAt70?: number;     // what holds it back as it coasts at 70 mph, lbf: the middle one of the cars like it in the EPA's lists (world/lab/coastDowns.tsv)
};

const S = (engine: string, hp: number, weightLb: number, zeroToSixty: number, topSpeedMph: number, drive: CarSpec['drive'], heldAt70?: number): CarSpec =>
  ({ engine, hp, weightLb, zeroToSixty, topSpeedMph, drive, ...(heldAt70 && { heldAt70 }) });

const MODEL_SPECS: Record<string, CarSpec> = {
  // Toyota
  'Toyota Camry':     S('2.5L I4', 203, 3340, 7.6, 135, 'FWD', 119),
  'Toyota Corolla':   S('1.8L I4', 139, 2900, 9.8, 115, 'FWD', 125),
  'Toyota RAV4':      S('2.5L I4', 203, 3450, 8.1, 120, 'AWD', 160),
  'Toyota Tacoma':    S('3.5L V6', 278, 4400, 7.5, 112, '4WD', 230),
  'Toyota Tundra':    S('5.7L V8', 381, 5500, 6.3, 112, '4WD', 288),
  'Toyota Prius':     S('1.8L I4 Hybrid', 121, 3050, 10.0, 112, 'FWD', 107),
  'Toyota Sienna':    S('3.5L V6', 296, 4500, 7.4, 115, 'FWD', 184),
  'Toyota Supra':     S('3.0L Turbo I6', 382, 3400, 3.9, 155, 'RWD', 148),
  // Ford
  'Ford F-150':       S('2.7L EcoBoost V6', 325, 4700, 6.2, 107, '4WD', 216),
  'Ford Ranger':      S('2.3L EcoBoost I4', 270, 4150, 6.9, 112, '4WD', 212),
  'Ford Mustang':     S('5.0L V8', 460, 3800, 4.3, 155, 'RWD', 161),
  'Ford Explorer':    S('2.3L EcoBoost I4', 300, 4350, 7.0, 120, 'AWD', 184),
  'Ford Escape':      S('1.5L EcoBoost I3', 181, 3300, 8.7, 115, 'FWD', 153),
  'Ford Focus':       S('2.0L I4', 160, 2950, 8.4, 125, 'FWD', 132),
  'Ford Fusion':      S('2.5L I4', 175, 3450, 8.6, 125, 'FWD', 131),
  // Honda
  'Honda Civic':      S('2.0L I4', 158, 2900, 8.2, 125, 'FWD', 117),
  'Honda Accord':     S('1.5L Turbo I4', 192, 3150, 7.3, 125, 'FWD', 133),
  'Honda CR-V':       S('1.5L Turbo I4', 190, 3450, 8.0, 120, 'AWD', 162),
  'Honda Pilot':      S('3.5L V6', 280, 4300, 7.0, 112, 'AWD', 189),
  'Honda Odyssey':    S('3.5L V6', 280, 4500, 7.2, 115, 'FWD', 167),
  'Honda Fit':        S('1.5L I4', 130, 2600, 9.0, 115, 'FWD', 129),
  'Honda Ridgeline':  S('3.5L V6', 280, 4450, 6.9, 112, 'AWD', 198),
  // Chevrolet
  'Chevy Silverado':  S('5.3L V8', 355, 4900, 6.4, 105, '4WD', 233),
  'Chevy Colorado':   S('3.6L V6', 308, 4300, 6.6, 112, '4WD', 214),
  'Chevy Camaro':     S('6.2L V8', 455, 3700, 4.0, 165, 'RWD', 166),
  'Chevy Corvette':   S('6.2L V8', 490, 3550, 3.0, 184, 'RWD', 149),
  'Chevy Equinox':    S('1.5L Turbo I4', 170, 3300, 9.2, 115, 'FWD', 153),
  'Chevy Tahoe':      S('5.3L V8', 355, 5600, 7.0, 112, '4WD', 236),
  'Chevy Malibu':     S('1.5L Turbo I4', 160, 3150, 8.3, 120, 'FWD', 128),
  // BMW
  'BMW 3 Series':     S('2.0L Turbo I4', 255, 3550, 5.4, 130, 'RWD', 135),
  'BMW 5 Series':     S('2.0L Turbo I4', 248, 3800, 6.0, 130, 'RWD', 138),
  'BMW X5':           S('3.0L Turbo I6', 335, 4900, 5.3, 130, 'AWD', 197),
  'BMW X3':           S('2.0L Turbo I4', 248, 4100, 6.0, 130, 'AWD', 171),
  'BMW M4':           S('3.0L Twin-Turbo I6', 473, 3800, 3.8, 155, 'RWD', 168),
  'BMW 4 Series':     S('2.0L Turbo I4', 255, 3650, 5.5, 130, 'RWD', 135),
  'BMW Z4':           S('2.0L Turbo I4', 255, 3300, 5.2, 155, 'RWD', 144),
  // MiCar fleet (the Strip rentals; figures from the driving model)
  'Civet R': S('2.0L I4', 157, 2600, 8.2, 130, 'FWD'),
  'Kanjo S': S('1.6L I4', 168, 2250, 7.4, 135, 'FWD'),
  'Ronin GT': S('3.0L V6', 221, 2950, 6.1, 143, 'RWD'),
  'Tsubasa R4': S('2.5L Turbo I4', 264, 3400, 5.8, 147, 'AWD'),
  'Brute 440': S('7.2L V8', 301, 3790, 5.8, 146, 'RWD'),
};

// Old, tired cars of a body style (junkyard "Scrap Shell"s and anything unknown).
export const STYLE_SPECS: Record<string, CarSpec> = {
  sedan:     S('2.4L I4', 150, 3200, 9.5, 112, 'FWD'),
  coupe:     S('3.0L V6', 210, 3300, 7.8, 125, 'RWD'),
  hatchback: S('1.6L I4', 110, 2600, 10.5, 108, 'FWD'),
  suv:       S('4.0L V6', 210, 4300, 9.8, 108, '4WD'),
  truck:     S('4.6L V8', 230, 4600, 9.0, 100, '4WD'),
  van:       S('3.4L V6', 185, 4200, 10.5, 105, 'FWD'),
  sports:    S('3.8L V6', 300, 3400, 5.8, 150, 'RWD'),
};

const MAKE_ALIASES: Record<string, string> = { Chevrolet: 'Chevy' };

export function getCarSpec(car: { make?: string; model?: string; bodyStyle?: string }, fallbackStyle = 'sedan'): CarSpec {
  const make = MAKE_ALIASES[car.make || ''] || car.make || '';
  return MODEL_SPECS[`${make} ${car.model}`] || STYLE_SPECS[car.bodyStyle || fallbackStyle] || STYLE_SPECS.sedan;
}

/** The name a model with figures of its own goes by in this table; null for any other. */
export function modelKey(car: { make?: string; model?: string }): string | null {
  const key = `${MAKE_ALIASES[car.make || ''] || car.make || ''} ${car.model}`; return Object.prototype.hasOwnProperty.call(MODEL_SPECS, key) ? key : null;
}
export const hasModelSpec = (car: { make?: string; model?: string }): boolean => modelKey(car) !== null;

/** "0–60 mph 7.6 s": a time to a speed means nothing without its unit. */
export const sixtyText = (s: CarSpec) => `0–60 mph ${s.zeroToSixty.toFixed(1)} s`;
/** "2.5L I4 · 203 hp · 0–60 mph 7.6 s" */
export const specLine = (s: CarSpec) => `${s.engine} · ${s.hp} hp · ${sixtyText(s)}`;
