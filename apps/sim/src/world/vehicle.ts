/* Which car a car is. Everything that needs to know asks here and gets the same answer: the road (specFor), the panels (panelSpecOf),
   the sound (drivingSoundFacts), the parts it takes (partFits), what it touches (hull.ts). In this order:
     1. a rental, or a tester's fleet car: the fleet's own
     2. a researched car (vehicleRecords.ts) of its own model years
     3. a car with a row of figures (carSpecs.ts), fitted to them
     4. a researched car of another year, or of none: nearer than any body style, and everything about it an estimate
     5. a car nobody has figures for: its body style's, with a motor when it is electric that year
   No THREE, no DOM: the server asks too, so what it answers is never words for a visitor. */
import { modelIdOf, realNameOf, rowByGameName } from '../carModels';
import { getCarSpec, hasModelSpec, type CarSpec } from '../carSpecs';
import voices from '../sound/catalogVoices.json';
import { ARCHETYPES, FLEET_NAMES, FLEET_SPECS, STOCK_CFG, TUNE_DEF, chassisOf, rowFor, type BodyStyle, type PartValue } from './data';
import { FIT_VERSION, fitCar, fitRecord, recordFrom, type Got, type RecordRow } from './fit';
import type { Hull } from './contact';
import { hullFor } from './hull';
import { carParams, type Tune, type VehicleSpec } from './physics';
import { MPH, peaks } from './predict';
import { DRIVER_KG, checkable, engineWords, marksOf, recordFor, recordSpec, type FieldKey, type Mark, type VehicleRecord } from './vehicleRecords';
import table from './vehicles.json';

export type Power = 'combustion' | 'electric';
export type Kind = 'fleet' | 'record' | 'table' | 'style';
/** What is known of a car in the world. Without a year it is taken for a 2024 when only its engine depends on it. */
export type CarRef = { make?: string; model?: string; year?: number; bodyStyle?: string; rental?: boolean; testCar?: boolean };
export type ResolvedVehicle = {
  kind: Kind; /** the researched car's id; null for every other */ recordId: string | null; /** of the figures or the rules behind it: only to be compared within one kind */ version: number;
  style: BodyStyle; power: Power; /** its engine in words, as carSound.ts reads them, or 'electric' */ engine: string; /** between its axles (m), when it is known: how long its exhaust is */ wheelbaseM?: number;
  spec: VehicleSpec; /** as big as it is drawn, to what it touches */ hull: Hull; /** how much of its weight there is the driver's (kg): a listed weight is driven as it is, a researched car's own is without one */ driverKg: number; /** what it does on the road, for a panel */ panel: CarSpec;
  /** how each figure of a researched car may be called; nothing for the others */ marks: Partial<Record<FieldKey, Mark>>; /** its figures that nobody has looked up at their source yet */ unread: FieldKey[]; /** how many have a source to look at */ figures: number; /** the model years those figures belong to, when this car is of none of them */ ofYears: string | null;
};
/** The fleet's cars are nobody's real cars: they have a version of their own. Raise it when one of them changes. */
export const FLEET_VERSION = 1;
/** Raise it when a body style's car or the electric one below does. */
export const STYLE_VERSION = 1;

type Road = Pick<Got, 'hp' | 't60' | 'topMph'>;
/** What each body style's car does on the road (vehicle.test.ts drives them): a panel must not wait for a drive. Thousandths of a second: rounded twice, a tenth on the panel would now and then be another than in the Garage. */
const ROAD: Record<BodyStyle, Road> = {
  hatchback: { hp: 157, t60: 8.034, topMph: 131 }, coupe: { hp: 221, t60: 6.049, topMph: 144 }, sedan: { hp: 264, t60: 5.829, topMph: 149 }, sports: { hp: 255, t60: 5.736, topMph: 151 },
  truck: { hp: 301, t60: 7.051, topMph: 128 }, suv: { hp: 256, t60: 7.203, topMph: 128 }, van: { hp: 264, t60: 8.797, topMph: 134 },
};
const ROAD_ELECTRIC: Record<BodyStyle, Road> = {
  hatchback: { hp: 154, t60: 7.728, topMph: 105 }, coupe: { hp: 221, t60: 7.31, topMph: 135 }, sedan: { hp: 261, t60: 6.562, topMph: 125 }, sports: { hp: 255, t60: 6.697, topMph: 145 },
  truck: { hp: 302, t60: 7.885, topMph: 110 }, suv: { hp: 255, t60: 8.395, topMph: 115 }, van: { hp: 261, t60: 7.975, topMph: 100 },
};
/** What an ordinary electric car of each body style is held to (mph). */
export const ELECTRIC_TOP: Record<BodyStyle, number> = { sedan: 125, coupe: 135, sports: 145, hatchback: 105, suv: 115, van: 100, truck: 110 };
/** An ordinary electric car of a body style, for a model without figures: the style's own power, the weight of a battery, a motor that holds its power from about a third of its revs, and one reduction that brings it to its limiter at nine tenths of them. */
export function electricStandIn(base: VehicleSpec, topMph: number): VehicleSpec {
  const kW = Math.round(peaks(carParams(base, STOCK_CFG.perf, TUNE_DEF)).hp * .7457 / 5) * 5, maxRpm = 16000, vmax = topMph * MPH, nm = Math.round(kW * 1000 / (.35 * maxRpm * Math.PI / 30) / 5) * 5;
  return { ...base, id: base.id + '-electric', mass: Math.round(base.mass * 1.15), gears: [1], fin: Math.round(maxRpm * .9 * 2 * Math.PI / 60 * base.r / vmax * 100) / 100, redline: maxRpm, vmax: Math.round(vmax * 1000) / 1000, tq: [[0, nm], [maxRpm, 0]], motor: { nm, kW, maxRpm, regenG: .15, regenKW: kW * .3 } };
}

/** By model: the metres between its axles, measured on the game's model, and its engine from a model year on (with its fueleconomy.gov id). */
const VOICES = voices as unknown as Record<string, [number, [number, string, number][]] | undefined>;
const LATEST = 2024;
const FITTED = table.records as unknown as Record<string, RecordRow>;
const fittedOf = (rec: VehicleRecord): RecordRow => { const row = FITTED[rec.id]; return row && row.from === recordFrom(rec) ? row : fitRecord(rec); }; // its figures were changed and scripts/build-vehicles.ts not run: the same fit, now
const panelOf = (engine: string, road: Road, weightLb: number, drive: CarSpec['drive']): CarSpec => ({ engine, hp: road.hp, weightLb: Math.round(weightLb), zeroToSixty: road.t60, topSpeedMph: Math.round(road.topMph), drive });

type Unsized = Omit<ResolvedVehicle, 'hull'>;
function ofRecord(rec: VehicleRecord, name: string, own: boolean): Unsized {
  const row = fittedOf(rec), engine = engineWords(rec), marks = marksOf(rec), pages = checkable(rec);
  return { kind: 'record', recordId: rec.id, version: rec.version, style: rec.style, power: rec.power, engine, wheelbaseM: rec.figures.wheelbaseIn[0] * .0254, spec: { ...recordSpec(rec, row.fit), name }, driverKg: DRIVER_KG, panel: panelOf(engine, row.got, rec.figures.curbLb[0], rec.figures.drive[0]),
    marks: own ? marks : Object.fromEntries(Object.keys(marks).map(k => [k, 'estimated'])), unread: pages.filter(k => !rec.read.includes(k)), figures: pages.length, ofYears: own ? null : rec.years[0] === rec.years[1] ? String(rec.years[0]) : rec.years.join('–') };
}
function resolve(car: CarRef, style: BodyStyle): Unsized {
  const real = realNameOf(car.make ?? '', car.model ?? '') ?? { make: car.make, model: car.model }, name = `${car.make} ${car.model}`, year = car.year, none = { recordId: null, style, driverKg: 0, marks: {}, unread: [], figures: 0, ofYears: null };
  const rec = recordFor(real); if (rec && year !== undefined && year >= rec.years[0] && year <= rec.years[1]) return ofRecord(rec, name, true);
  const voice = VOICES[modelIdOf(real.make ?? '', real.model ?? '')], base = chassisOf(style);
  if (hasModelSpec(real)) {
    const listed = getCarSpec(real, style), row = rowFor(real, style, base), fit = row ?? fitCar(base, listed), spec: VehicleSpec = { ...base, ...fit.spec, name };
    return { ...none, kind: 'table', version: FIT_VERSION, power: spec.motor ? 'electric' : 'combustion', engine: listed.engine, wheelbaseM: voice?.[0], spec, panel: panelOf(listed.engine, fit.got, listed.weightLb, spec.drive) };
  }
  if (rec) return ofRecord(rec, name, false);
  let engine = getCarSpec({}, style).engine; if (voice) { engine = voice[1][0][1]; for (const [from, is] of voice[1]) if (from <= (year ?? LATEST)) engine = is; }
  const electric = engine === 'electric', car1 = electric ? electricStandIn(base, ELECTRIC_TOP[style]) : base, spec = rowByGameName(car.make, car.model) ? { ...car1, name } : car1; // a finished model keeps its own name
  return { ...none, kind: 'style', version: STYLE_VERSION, power: electric ? 'electric' : 'combustion', engine, wheelbaseM: voice?.[0], spec, panel: panelOf(engine, (electric ? ROAD_ELECTRIC : ROAD)[style], spec.mass / .4536, spec.drive) };
}

/** The body style of a car that was saved without one (an old save, a customer's car), by the name of its model. */
export function deriveStyle(model: string): BodyStyle {
  const m = (model || '').toLowerCase();
  if (/f-150|silverado|tacoma|tundra|ranger|colorado|ridgeline|truck|pickup/.test(m)) return 'truck';
  if (/rav4|cr-v|explorer|tahoe|x5|x3|pilot|equinox|escape|suv/.test(m)) return 'suv';
  if (/mustang|camaro|corvette|supra|\bz4\b|sport/.test(m)) return 'sports';
  if (/\bm4\b|4 series|coupe/.test(m)) return 'coupe';
  if (/prius|\bfit\b|focus|hatch/.test(m)) return 'hatchback';
  if (/sienna|odyssey|\bvan\b/.test(m)) return 'van';
  return 'sedan';
}
const isStyle = (s: unknown): s is BodyStyle => typeof s === 'string' && Object.prototype.hasOwnProperty.call(ARCHETYPES, s);
// A car traded in is named by the page that sent it, so a name may be anything, and there may be any number of them.
const word = (s: unknown): string => typeof s === 'string' ? s.slice(0, 80) : '', yearOf = (y: unknown): number | undefined => typeof y === 'number' || typeof y === 'string' ? Number(y) || undefined : undefined;
/** How many cars are kept at once; past it the oldest goes, and is worked out again if it is ever asked for. */
export const KEEP = 4000;
const known = new Map<string, ResolvedVehicle>();
/** How many cars have been worked out (tests). */
export const knownVehicles = (): number => known.size;
/** The one answer for a car. It is kept and shared: read it, do not write to it (driveSpecFor gives a copy to drive). */
export function resolveVehicle(named: CarRef): ResolvedVehicle {
  const car = { ...named, make: word(named.make), model: word(named.model), year: yearOf(named.year) }, style = isStyle(car.bodyStyle) ? car.bodyStyle : deriveStyle(car.model), fleet = car.rental || car.testCar ? FLEET_NAMES[`${car.make} ${car.model}`] : undefined, key = fleet ?? `${car.make}|${car.model}|${style}|${car.year ?? ''}`; // a tester's fleet car is the fleet's car
  const kept = known.get(key); if (kept) return kept; let what: Unsized;
  if (fleet) { const panel = getCarSpec(car); what = { kind: 'fleet', recordId: null, version: FLEET_VERSION, style, power: 'combustion', engine: panel.engine, spec: FLEET_SPECS[fleet], driverKg: 0, panel, marks: {}, unread: [], figures: 0, ofYears: null }; }
  else what = resolve(car, style);
  const v: ResolvedVehicle = { ...what, hull: hullFor({ make: car.make, model: car.model, bodyStyle: style }) };
  if (known.size >= KEEP) known.delete(known.keys().next().value!);
  known.set(key, v); return v;
}
/** What a car drives as, for a panel: its engine, power, weight, 0-60 and top speed on the road, what kind of car it is, and how many of its figures have a source and how many of those nobody has looked at. */
export type PanelSpec = CarSpec & Pick<ResolvedVehicle, 'kind' | 'style' | 'power' | 'figures' | 'ofYears'> & { unread: number };
export function panelSpecOf(car: CarRef): PanelSpec { const v = resolveVehicle(car); return { ...v.panel, kind: v.kind, style: v.style, power: v.power, figures: v.figures, ofYears: v.ofYears, unread: v.unread.length }; }

/** The parts that do nothing for a motor, and the tuning that turns nothing on one. */
export const NOT_ELECTRIC: readonly string[] = ['perf.turbo', 'perf.trans', 'perf.nos'], TUNE_NOT_ELECTRIC: readonly (keyof Tune)[] = ['turbo', 'nitrous', 'gears'];
/** Whether a part does anything for a car. The factory's own always fits. */
export const partFits = (power: Power, key: string, v: PartValue): boolean => power !== 'electric' || v === 0 || !NOT_ELECTRIC.includes(key);
/** What a car gives its driver to work besides the wheel and the pedals: a bottle, and gears to change. */
export type Kit = { nos: boolean; gears: boolean };
export const kitOf = (power: Power, nosTier: number): Kit => ({ nos: power !== 'electric' && nosTier > 0, gears: power !== 'electric' });
export const tuneFits = (power: Power, key: keyof Tune): boolean => power !== 'electric' || !TUNE_NOT_ELECTRIC.includes(key);
