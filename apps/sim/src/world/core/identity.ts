// What a catalogue car is when nobody has its test figures: its own engine for its year (fueleconomy.gov, by way of
// sound/catalogVoices.json), its drive and gearbox (the same record, identity.json) and its size as drawn (hulls.json).
// Its weight and power are on no register this repository has, so they are estimated here, from its size and from its
// engine, and the sheet marks them as estimates.
import { sheetFromIdentity } from '@micar/physics';
import type { BodyClass, Drivetrain, EngineLocation, PhysicsSheet, Powertrain, Source, TransmissionType } from '@micar/physics';
import { modelIdOf } from '../../carModels';
import voices from '../../sound/catalogVoices.json';
import type { BodyStyle } from '../data';
import { hullFor } from '../hull';
import table from './identity.json';

const VOICES = voices as unknown as Record<string, [number, [number, string, number][]] | undefined>;
const RECORDS = table as unknown as Record<string, [Drivetrain, TransmissionType, number, Powertrain] | undefined>;
/** A car saved without a year is taken for this one, as world/vehicle.ts takes it. */
const LATEST = 2024;

/** The car's engine from the year it came in, and the record it was read from: null for a car the catalogue does not have. */
export function engineOf(make: string, model: string, year?: number): { from: number; engine: string; record: number; wheelbaseM: number } | null {
  const v = VOICES[modelIdOf(make, model)]; if (!v) return null;
  let at = v[1][0]; for (const e of v[1]) if (e[0] <= (year ?? LATEST)) at = e;
  return { from: at[0], engine: at[1], record: at[2], wheelbaseM: v[0] };
}

// Engines behind the driver, by model id: common knowledge of the cars, on no register, so the sheet calls it an estimate.
const REAR = /^porsche-911$/;
const MID = /^(alfa-romeo-4c|audi-r8|bmw-i8|chevrolet-corvette$|ferrari-(296|458|488|f8|sf90|laferrari)|ford-gt$|acura-nsx|honda-nsx|lamborghini-(gallardo|huracan|murcielago|aventador|revuelto)|lotus-|maserati-(gt2|mc20)|mclaren-|porsche-(718|918|boxster|cayman))/;
export function engineLocationOf(id: string, year = LATEST): EngineLocation {
  if (REAR.test(id)) return 'rear';
  return MID.test(id) && !(id === 'chevrolet-corvette' && year < 2020) ? 'mid' : 'front';
}

/**
 * Curb weight from the area a car covers (its drawn length by its width at the tyres, m2): kg = e^C (area)^P, and more
 * for a tall body. Least squares over the 28 catalogue cars whose weight is on file; each left out in turn, it misses by 10% on
 * average and 22% at worst (one weight for a whole body class: 10% and 33%). A battery car weighs 15% more
 * (vehicle.ts electricStandIn).
 */
const WEIGHT = { c: 6.2541 - Math.log(1 / 0.45359237), p: 0.8574, tall: 0.1352, battery: 1.15 };
const TALL: ReadonlySet<BodyStyle> = new Set(['truck', 'suv', 'van']);
export function curbKgOf(lengthM: number, widthM: number, style: BodyStyle, electric: boolean): number {
  return Math.exp(WEIGHT.c + WEIGHT.p * Math.log(lengthM * widthM) + (TALL.has(style) ? WEIGHT.tall : 0)) * (electric ? WEIGHT.battery : 1);
}

/** Specific output of a mid-engined sports car's engine, hp per litre, below what such cars make (110 to 125 unboosted, 160 to 190 boosted). The resolver's own figures (72 and 110) are a family car's. */
export const SPORTS_HP_PER_LITRE = Object.freeze({ natural: 105, boosted: 150 });
function sportsPower(engine: string): number | undefined {
  const l = /^(\d+(?:\.\d+)?)L/.exec(engine); if (!l) return undefined;
  return Number(l[1]) * (/Turbo|Supercharged/.test(engine) ? SPORTS_HP_PER_LITRE.boosted : SPORTS_HP_PER_LITRE.natural);
}

/** The sheet of a catalogue car, by its real name and model year; null for a car the catalogue does not have. `electricHp`: what the game gives an electric car of its style. */
export function identitySheet(car: { make: string; model: string; year?: number }, style: BodyStyle, bodyClass: BodyClass, electricHp: number): PhysicsSheet | null {
  const e = engineOf(car.make, car.model, car.year), r = e && RECORDS[e.record]; if (!e || !r) return null;
  const [drive, transmission, gears, powertrain] = r, id = modelIdOf(car.make, car.model), hull = hullFor({ ...car, bodyStyle: style }), electric = powertrain === 'electric';
  const where = engineLocationOf(id, car.year), source: Source = { kind: 'agency', name: 'US EPA, fueleconomy.gov', url: `https://www.fueleconomy.gov/feg/noframes/${e.record}.shtml`, note: `One trim of the ${e.from} model year, standing for the years its engine lasted.` };
  const lengthM = hull.hl * 2, widthM = hull.hw * 2;
  return sheetFromIdentity({
    year: e.from, make: car.make, model: car.model, bodyClass, engine: e.engine, powertrain, drive, transmission, gears: gears > 0 ? gears : null,
    wheelbaseM: e.wheelbaseM, lengthM, widthM, curbKg: curbKgOf(lengthM, widthM, style, electric),
    ...(electric ? { hp: electricHp } : where === 'front' ? {} : { hp: sportsPower(e.engine) }), ...(electric ? {} : { engineLocation: where }),
    source, estimates: { kind: 'reference', name: 'MiCar estimate', note: 'Not a published figure: worked out from the size of the game\'s model and the kind of engine.' },
  });
}
