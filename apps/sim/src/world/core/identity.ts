// What a catalogue car is when nobody has its test figures: its own engine for its year (fueleconomy.gov, by way of
// sound/catalogVoices.json), its drive and gearbox that year (catalogYears.json, identity.json) and its size as drawn (hulls.json).
// Its power, weight, gearing and road load are what the EPA measured on a car like it (testcars.json, by
// scripts/build_testcars.py). Where it tested none, weight and power are estimated here, from the same model's other
// years, else from its size and its engine, and the sheet marks them as estimates.
import { sheetFromIdentity } from '@micar/physics';
import type { BodyClass, Drivetrain, EngineLocation, PhysicsSheet, Powertrain, Source, TransmissionType } from '@micar/physics';
import { modelIdOf } from '../../carModels';
import voices from '../../sound/catalogVoices.json';
import type { BodyStyle } from '../data';
import { hullFor } from '../hull';
import years from './catalogYears.json';
import table from './identity.json';
import tests from './testcars.json';

const VOICES = voices as unknown as Record<string, [number, [number, string, number][]] | undefined>;
/** The record of each model year in which the car changed: engine, driven wheels, gearbox, power or weight (scripts/build-identity.ts). */
const YEARS = years as unknown as Record<string, [year: number, record: number][] | undefined>;
const RECORDS = table as unknown as Record<string, [Drivetrain, TransmissionType, number, Powertrain] | undefined>;
const TESTS = tests as unknown as Record<string, [hp: number, testLb: number, axle: number, rpmPerMph: number, a: number, b: number, c: number, kin: number] | undefined>;
/** A car is tested at its curb weight and 300 lb (40 CFR 1037.801, loaded vehicle weight), to the nearest step of the list's own scale: 125 lb for most, 250 for heavy ones. */
const TEST_LOAD_LB = 300, LB = 0.45359237;
/** The list rates a hybrid's engine alone; with its motor it makes about a quarter more (Prius 98 and 121, Camry 184 and 225, Maverick 162 and 191 hp). */
export const HYBRID_TOTAL = 1.23;
/** Makes whose cars the register calls hybrid for a starter-generator on a 48 V circuit (a 330i, an X5 xDrive40i): the list's power for those is the car's whole. */
const MILD = /^(alfa-romeo|audi|bentley|bmw|jaguar|jeep|land-rover|maserati|mercedes-benz|mini|porsche|ram|rolls-royce|volvo)-/;
/** A car saved without a year is taken for this one, as world/vehicle.ts takes it. */
const LATEST = 2024;

/** The car's engine in a model year, the year the car was last changed, and that year's record: null for a car the catalogue does not have. */
export function engineOf(make: string, model: string, year?: number): { from: number; engine: string; record: number; wheelbaseM: number } | null {
  const id = modelIdOf(make, model), v = VOICES[id], steps = YEARS[id]; if (!v || !steps) return null;
  const upTo = <T extends readonly [number, ...unknown[]]>(list: readonly T[]): T => { let at = list[0]; for (const e of list) if (e[0] <= (year ?? LATEST)) at = e; return at; };
  const [from, record] = upTo(steps);
  return { from, engine: upTo(v[1])[1], record, wheelbaseM: v[0] };
}

/** Whether the EPA tested a car's very kind: then its sheet is that year's, though a hybrid's total power is worked out from the engine's. */
export function testedIn(make: string, model: string, year?: number): boolean { return ratedPowerOf(make, model, year) !== null; }

/** The power the EPA has for a car in a model year (a hybrid's engine alone), or null when it tested none. */
export function ratedPowerOf(make: string, model: string, year?: number): number | null {
  const e = engineOf(make, model, year), t = e && TESTS[e.record]; return t && !t[7] && t[0] > 0 ? t[0] : null;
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

/** The test car of the same model nearest in years, when this engine of it was never tested: the best word on what it weighs. */
function relative(id: string, from: number): readonly number[] | null {
  let best: readonly number[] | null = null, gap = Infinity;
  for (const [year, record] of YEARS[id] ?? []) { const t = TESTS[record], d = Math.abs(year - from); if (t && d < gap) { gap = d; best = t; } }
  return best;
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
  const where = engineLocationOf(id, car.year), source: Source = { kind: 'agency', name: 'US EPA, fueleconomy.gov', url: `https://www.fueleconomy.gov/feg/noframes/${e.record}.shtml`, note: `One trim of the ${e.from} model year, standing for the years until the car next changed.` };
  const lengthM = hull.hl * 2, widthM = hull.hw * 2;
  const t = TESTS[e.record], near = t ?? relative(id, e.from), full = powertrain === 'plug-in-hybrid' || (powertrain === 'hybrid' && !MILD.test(id)) ? HYBRID_TOTAL : 1;
  const guessed = electric ? electricHp : where === 'front' ? undefined : sportsPower(e.engine);
  // Of another badge or other driven wheels (kin), or the engine of a hybrid: near the truth, and called an estimate.
  const curbKg = near ? (near[1] - TEST_LOAD_LB) * LB : curbKgOf(lengthM, widthM, style, electric), hp = t && t[0] > 0 ? Math.round(t[0] * full) : guessed;
  const measured = t && { ...(full === 1 ? { hp: t[0] } : {}), ...(t[7] ? {} : { curbLb: t[1] - TEST_LOAD_LB }), axle: t[2], rpmPerMph: t[3], ...(t[6] > 0 ? { roadLoad: [t[4], t[5], t[6]] as const } : {}),
    source: { kind: 'agency', name: 'US EPA, test car list', url: 'https://www.epa.gov/compliance-and-fuel-economy-data/data-cars-used-testing-fuel-economy', note: 'Curb weight is the test weight less 300 lb, which the EPA rounds to 125 or 250 lb.' } as Source };
  return sheetFromIdentity({
    year: e.from, make: car.make, model: car.model, bodyClass, engine: e.engine, powertrain, drive, transmission, gears: gears > 0 ? gears : null,
    wheelbaseM: e.wheelbaseM, lengthM, widthM, curbKg,
    ...(hp === undefined ? {} : { hp }), ...(measured ? { measured } : {}), ...(electric ? {} : { engineLocation: where }),
    source, estimates: { kind: 'reference', name: 'MiCar estimate', note: 'Not a published figure: worked out from the size of the game\'s model and the kind of engine.' },
  });
}
