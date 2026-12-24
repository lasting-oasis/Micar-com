/* Five real cars, looked up figure by figure: what each one is, where every figure was seen, and how it becomes a car on the road.
   The figures were read in the excerpts a web search shows. Nobody has opened the pages behind them yet, so `read` is empty for all
   five, and a figure is marked by the best of what was seen: a maker's sheet on the maker's own pages is the manufacturer's, the same
   sheet copied to a forum is not. What no page gave is a class value and says so.
   A record has everything a car needs (body, gears, tyres, engine or motor, limiter, the engine a listener hears) and one published
   test. fit.ts meets that test's 0-60, stop and skidpad; its quarter mile is left alone, so that it can prove the rest.
   No THREE, no DOM: the server reads this too. */
import { realNameOf } from '../carModels';
import type { BodyStyle } from './data';
import type { Drive, VehicleSpec } from './physics';

/** The shape of a record. Raise it when the shape changes; raise a record's own `version` when one of its figures does. */
export const SCHEMA = 1;
export type Mark = 'measured' | 'manufacturer' | 'derived' | 'estimated';
/** Who a figure comes from: a published test; an agency's file; the maker's own page; a copy, on somebody else's page, of any of those; a listing, an article or a simulation's catalogue;
 *  arithmetic on the record's other figures; or no page at all, only what cars of its class have. */
export type SourceKind = 'test' | 'agency' | 'maker' | 'copy' | 'listing' | 'formula' | 'class';
/** What a source of each kind lets a figure be called. */
export const MARKS: Record<SourceKind, Mark> = { test: 'measured', agency: 'measured', maker: 'manufacturer', formula: 'derived', copy: 'estimated', listing: 'estimated', class: 'estimated' };
export type Source = { kind: SourceKind; who: string; url?: string };
/** A figure: its value, the source it was seen in (a key of the record's `sources`), and what a reader should know about it. */
export type Figure<T = number> = readonly [v: T, from: string, note?: string];
export type TyreClass = 'summer' | 'all-season' | 'all-terrain';

type Body = {
  wheelbaseIn: Figure; trackFrontIn: Figure; trackRearIn: Figure; lengthIn: Figure; widthIn: Figure; heightIn: Figure; curbLb: Figure; /** the part of its weight on the front wheels */ frontShare: Figure;
  /** how high its centre of gravity is (m) */ cgM: Figure; cd: Figure; areaM2: Figure; tyreFront: Figure<string>; tyreRear: Figure<string>; tyres: Figure<TyreClass>;
  drive: Figure<Drive>; gears: Figure<readonly number[]>; /** the final drive: one, or one for each gear where the gearbox has two */ finals: Figure<readonly number[]>; reverse?: Figure; /** the speed its limiter holds it to; none was found: no limiter */ limitMph?: Figure;
};
type Engine = { displacementL: Figure; cylinders: Figure; layout: Figure<'I' | 'V' | 'H'>; induction: Figure<'na' | 'turbo'>; hp: Figure; hpRpm: Figure; lbft: Figure; /** the revs its most torque lasts from and to */ lbftFrom: Figure; lbftTo: Figure; redline: Figure };
/** The motor, or two as one. */
type ElectricMotor = { motorKw: Figure; motorNm: Figure; motorRpm: Figure; /** what lifting the pedal gives back: deceleration at most (g), and power at most */ regenG: Figure; regenKw: Figure };
/** One published test, of one car. `testLb`: that car's weight, where it was a heavier one than the record's. */
type Tested = { sixty: Figure; quarter: Figure; trapMph: Figure; stop?: Figure<readonly [fromMph: number, ft: number]>; skidpadG?: Figure; testLb?: Figure };
export type FieldKey = keyof (Body & Engine & ElectricMotor & Tested);
export type VehicleRecord = {
  id: string; version: number; /** its real name */ make: string; model: string; /** the model years that are this car: its generation, which nobody has looked up */ years: readonly [number, number]; style: BodyStyle;
  /** which car exactly */ car: string; sources: Record<string, Source>; /** the figures whose page somebody has opened and found them on */ read: FieldKey[];
} & ({ power: 'combustion'; figures: Body & Engine & Tested } | { power: 'electric'; figures: Body & ElectricMotor & Tested });

const CLASS: Source = { kind: 'class', who: 'no page gives it: what cars of its class have' }, SUM: Source = { kind: 'formula', who: 'worked out from the other figures here' }, AREA = '0.84 of its width times its height, as other cars have';
const EDMUNDS = 'Edmunds, its own test';

export const RECORDS: readonly VehicleRecord[] = [
  { id: 'vw-golf-gti-2024', version: 1, make: 'Volkswagen', model: 'Golf GTI', years: [2024, 2024], style: 'hatchback', car: '2024 Golf GTI 380, 6-speed manual, US', power: 'combustion', read: [],
    sources: {
      sheet: { kind: 'maker', who: 'Volkswagen of America, 2024 Golf GTI technical specifications', url: 'https://media.vw.com/assets/documents/original/17302-2024GolfGTITechnicalSpecsFINAL.pdf' },
      press: { kind: 'maker', who: 'Volkswagen of America, 2024 Golf GTI press kit', url: 'https://media.vw.com/press-kits/2024-golf-gti-press-kit' },
      wheels: { kind: 'maker', who: 'Volkswagen of America, on the wheels of the manual GTI', url: 'https://media.vw.com/releases/1759' },
      cars: { kind: 'listing', who: 'Cars.com', url: 'https://www.cars.com/research/volkswagen-golf_gti-2024/specs' },
      canada: { kind: 'listing', who: 'Canadian pages on the 2024 GTI: the search did not say which, and this buyer\'s guide is the likeliest', url: 'https://www.vw.ca/idhub/content/dam/onehub_pkw/importers/ca/2023/en/showroom/my24-general/buyers-guides/MY24_BG_GolfGTI_EN_Oct18.pdf' },
      sim: { kind: 'listing', who: 'Motor Matchup, a simulation\'s catalogue', url: 'https://www.motormatchup.com/catalog/Volkswagen/Golf-GTI/2024/2.0T-380-S-Manual' },
      simRevs: { kind: 'listing', who: 'Motor Matchup, a simulation\'s catalogue', url: 'https://www.motormatchup.com/catalog/Volkswagen/Golf-GTI/2024/2.0T-380-Autobahn-Manual' },
      test: { kind: 'test', who: EDMUNDS, url: 'https://www.edmunds.com/car-news/2024-vw-golf-gti-380-track-tested.html' }, sum: SUM, class: CLASS,
    },
    figures: {
      wheelbaseIn: [103.6, 'sheet'], trackFrontIn: [60.7, 'sheet'], trackRearIn: [59.6, 'sheet'], lengthIn: [168.8, 'sheet'], widthIn: [70.4, 'sheet'], heightIn: [57.9, 'sheet'], curbLb: [3137, 'sheet'], frontShare: [.61, 'sim', 'the catalogue names no source of its own'],
      cgM: [.53, 'class'], cd: [.32, 'sheet'], areaM2: [2.21, 'class', AREA], tyreFront: ['235/35R19', 'sheet'], tyreRear: ['235/35R19', 'sheet'], tyres: ['summer', 'wheels'],
      drive: ['FWD', 'cars'], gears: [[3.77, 2.09, 1.48, 1.09, 1.1, .91], 'sheet'], finals: [[3.45, 3.45, 3.45, 3.45, 2.76, 2.76], 'sum', 'the maker\'s sheet prints both, 3.45 and 2.76, and not which gears use which: only this way are the steps between them even'], reverse: [4.55, 'sheet'],
      displacementL: [2, 'press'], cylinders: [4, 'cars'], layout: ['I', 'class', 'known of this engine, not seen on a page'], induction: ['turbo', 'press'], hp: [241, 'sheet'], hpRpm: [5000, 'sheet'], lbft: [273, 'sheet'], lbftFrom: [1750, 'sheet'], lbftTo: [4300, 'canada'], redline: [6500, 'simRevs', 'a placeholder: no page of the maker gives one'],
      sixty: [6.1, 'test'], quarter: [14.4, 'test'], trapMph: [99, 'test'], stop: [[60, 108], 'test'], skidpadG: [.99, 'test'],
    } },
  { id: 'ford-mustang-gt-2024', version: 1, make: 'Ford', model: 'Mustang', years: [2024, 2026], style: 'sports', car: '2024 Mustang GT fastback, 6-speed manual, with the GT Performance Package: the car that was tested', power: 'combustion', read: [],
    sources: {
      sheet25: { kind: 'maker', who: 'Ford, 2025 Mustang technical specifications, US (the same car)', url: 'https://www.fromtheroad.ford.com/content/dam/fordmediasite/us/en/library/2025/specs/2025_Mustang_Technical_Specs.pdf' },
      sheet26: { kind: 'maker', who: 'Ford, 2026 Mustang technical specifications, US (the same car)', url: 'https://www.fromtheroad.ford.com/content/dam/fordmediasite/us/en/library/2026/specs/2026_Mustang_Technical_Specs.pdf' },
      europe: { kind: 'maker', who: 'Ford of Europe, 2024 Mustang technical specification', url: 'https://media.ford.com/content/dam/fordmedia/Europe/en/2024/01/NewMustang/2024_Ford_Mustang_technical_specification_EU.pdf' },
      guide: { kind: 'maker', who: 'Ford, 2024 Mustang order guide, US', url: 'https://www.fromtheroad.ford.com/content/dam/fordmediasite/us/en/library/2024/order-guides/2024_Ford_Mustang_Order_Guide.pdf' },
      crate: { kind: 'maker', who: 'Ford, the 2024 Mustang\'s 5.0L engine sold on its own', url: 'https://www.ford.com/product/50l-gen-4-mustang-crate-engine-auto-p2905862210' },
      release: { kind: 'maker', who: 'Ford, on the 2024 Mustang GT as a pace car', url: 'https://www.fromtheroad.ford.com/us/en/articles/2023/all-new-2024-ford-mustang-gt-ready-to-hit-the-track-as-pace-car' },
      epa: { kind: 'agency', who: 'US EPA, fueleconomy.gov record 47558', url: 'https://fueleconomy.gov/feg/noframes/47558.shtml' }, carb: { kind: 'agency', who: 'California Air Resources Board, DriveClean', url: 'https://driveclean.ca.gov/taxonomy/term/36136' },
      motor1: { kind: 'listing', who: 'Motor1, a first drive', url: 'https://www.motor1.com/reviews/678478/2024-mustang-gt-review/' }, biscuit: { kind: 'listing', who: 'MotorBiscuit', url: 'https://www.motorbiscuit.com/just-how-fast-is-the-2024-ford-mustang-gt' },
      test: { kind: 'test', who: EDMUNDS, url: 'https://www.edmunds.com/car-news/tested-ford-mustang-performance-numbers.html' }, class: CLASS,
    },
    figures: {
      wheelbaseIn: [107, 'sheet25'], trackFrontIn: [62.4, 'europe', '62.0 on the US sheets of 2024 and 2025, whose base car has narrower wheels'], trackRearIn: [64.65, 'europe', '64.7 on the US sheet of 2025, 64.9 on that of 2026'], lengthIn: [189.4, 'sheet25'], widthIn: [75.4, 'sheet25'], heightIn: [55, 'sheet25'],
      curbLb: [3866, 'test', 'as weighed, with the package; the maker gives 3,827 without it'], frontShare: [.54, 'class'], cgM: [.5, 'class'], cd: [.35, 'class'], areaM2: [2.25, 'class', AREA], tyreFront: ['255/40R19', 'guide'], tyreRear: ['275/40R19', 'guide'], tyres: ['summer', 'guide'],
      drive: ['RWD', 'carb'], gears: [[3.237, 2.104, 1.422, 1, .814, .622], 'europe'], finals: [[3.73], 'sheet26', 'the package\'s axle; 3.55 without it'], reverse: [3.32, 'sheet26'], limitMph: [155, 'biscuit', '"governed"; no page of the maker says so for the US car'],
      displacementL: [5, 'epa'], cylinders: [8, 'epa'], layout: ['V', 'release'], induction: ['na', 'release'], hp: [480, 'crate'], hpRpm: [7150, 'crate'], lbft: [415, 'crate'], lbftFrom: [4900, 'crate'], lbftTo: [4900, 'crate', 'a peak, not a plateau'], redline: [7500, 'motor1'],
      sixty: [4.8, 'test', 'the slowest of the published ones: others print 4.2 and 4.3'], quarter: [12.7, 'test'], trapMph: [111.6, 'test'], stop: [[60, 103], 'test'], skidpadG: [.97, 'test'],
    } },
  { id: 'toyota-rav4-xle-awd-2024', version: 1, make: 'Toyota', model: 'RAV4', years: [2019, 2025], style: 'suv', car: '2024 RAV4 XLE AWD, 8-speed automatic, US', power: 'combustion', read: [],
    sources: {
      brochure: { kind: 'maker', who: 'Toyota, 2024 RAV4 brochure, US', url: 'https://www.toyota.com/content/dam/toyota/brochures/pdf/2024/rav4_ebrochure.pdf' },
      release: { kind: 'maker', who: 'Toyota, on this generation of the RAV4 when it was new', url: 'https://pressroom.toyota.com/all-new-2019-toyota-rav4-breaks-the-mold-for-the-segment-it-created/' },
      canada: { kind: 'maker', who: 'Toyota Canada, 2023 RAV4 brochure (the same generation)', url: 'https://certified.toyota.ca/content/dam/toyota/documents/brochures/rav/23_cuv_rav_en.pdf' },
      truecar: { kind: 'listing', who: 'TrueCar, 2020 RAV4 Limited AWD (the same engine and gearbox)', url: 'https://www.truecar.com/toyota/rav4/2020/limited-awd/specs/' },
      kbb: { kind: 'listing', who: 'Kelley Blue Book, 2024 RAV4 XLE', url: 'https://www.kbb.com/toyota/rav4/2024/xle-sport-utility-4d/' }, kbbSays: { kind: 'listing', who: 'Kelley Blue Book, on the 2024 RAV4', url: 'https://www.kbb.com/toyota/rav4/2024/expert-review/' },
      seecars: { kind: 'listing', who: 'iSeeCars, 2024 RAV4 dimensions', url: 'https://www.iseecars.com/car/2024-toyota-rav4-dimensions' }, seecarsLb: { kind: 'listing', who: 'iSeeCars, 2024 RAV4 AWD XLE', url: 'https://www.iseecars.com/car/2024-toyota-rav4-specs' },
      test: { kind: 'listing', who: '0-60specs, a list of other people\'s tests', url: 'https://www.0-60specs.com/toyota/rav4-0-60-times' }, class: CLASS,
    },
    figures: {
      wheelbaseIn: [105.9, 'brochure'], trackFrontIn: [63, 'release'], trackRearIn: [63.7, 'release'], lengthIn: [180.9, 'kbb'], widthIn: [73, 'seecars'], heightIn: [67, 'seecars'], curbLb: [3515, 'seecarsLb'], frontShare: [.59, 'class'], cgM: [.62, 'class'], cd: [.32, 'class'], areaM2: [2.65, 'class', AREA],
      tyreFront: ['225/65R17', 'canada'], tyreRear: ['225/65R17', 'canada'], tyres: ['all-season', 'class'], drive: ['AWD', 'release', 'on demand: up to half to the rear'], gears: [[5.25, 3.028, 1.95, 1.456, 1.22, 1, .81, .673], 'truecar', 'the maker\'s brochures of 2022 and 2023 print six of the eight'], finals: [[3.177], 'truecar'], reverse: [4.014, 'truecar'],
      limitMph: [120, 'class', 'the figure this game has always had for it'], displacementL: [2.5, 'brochure'], cylinders: [4, 'brochure'], layout: ['I', 'class'], induction: ['na', 'kbbSays'], hp: [203, 'brochure'], hpRpm: [6600, 'brochure'], lbft: [184, 'brochure'], lbftFrom: [5000, 'brochure'], lbftTo: [5000, 'brochure', 'a peak, not a plateau'], redline: [6800, 'class', 'pages disagree: 6,850 and 7,400'],
      sixty: [8.3, 'test'], quarter: [16.5, 'test'], trapMph: [87, 'test'], testLb: [3735, 'test', 'a 2024 TRD Off-Road: the same engine, gearbox and drive in a heavier car; no test of an XLE was found'],
    } },
  { id: 'toyota-tacoma-trd-off-road-2024', version: 1, make: 'Toyota', model: 'Tacoma', years: [2024, 2026], style: 'truck', car: '2024 Tacoma TRD Off-Road 4x4, double cab, 5-ft bed, 8-speed automatic, US', power: 'combustion', read: [],
    sources: {
      overview: { kind: 'maker', who: 'Toyota, 2024 Tacoma overview, US', url: 'https://engage.toyota.com/static/articles/3_11_2024_2024_toyota_tacoma_overview_pdf/2024_Toyota_Tacoma_Overview.pdf' },
      release: { kind: 'maker', who: 'Toyota, on the 2024 Tacoma', url: 'https://pressroom.toyota.com/all-new-2024-toyota-tacoma-is-adventure-ready-out-of-the-box/' },
      sheet: { kind: 'copy', who: 'Toyota, 2024 Tacoma product information, on an owners\' forum', url: 'https://www.tacoma4g.com/forum/attachments/2024_toyota_tacoma_product_information-pdf.12235' },
      sheetToo: { kind: 'copy', who: 'the same sheet, another copy on that forum', url: 'https://www.tacoma4g.com/forum/attachments/2024_toyota_tacoma_product_information-pdf.7063' },
      quoted: { kind: 'copy', who: 'Toyota\'s 2024 Tacoma specifications, quoted by Pickup Truck + SUV Talk', url: 'https://pickuptrucktalk.com/2023/11/2024-toyota-tacoma-by-the-specs/' },
      manual: { kind: 'copy', who: 'Toyota, 2024 Tacoma owner\'s manual, typed out on a forum', url: 'https://4gtaco.com/threads/2024-tacoma-vehicle-dimensions-length-width-height.1546/' },
      test: { kind: 'copy', who: 'Car and Driver, its test beside a Colorado ZR2, quoted on an owners\' forum', url: 'https://www.tacoma4g.com/forum/threads/c-d-comparison-test-2024-tacoma-trd-off-road-versus-2023-chevy-colorado-zr2.2061/' }, class: CLASS,
    },
    figures: {
      wheelbaseIn: [131.9, 'sheetToo'], trackFrontIn: [66, 'manual'], trackRearIn: [66, 'manual'], lengthIn: [213, 'manual'], widthIn: [77.9, 'manual'], heightIn: [74.6, 'manual'], curbLb: [4671, 'test', 'as weighed, with its options'], frontShare: [.57, 'class'], cgM: [.72, 'class'], cd: [.42, 'class'], areaM2: [3.15, 'class', AREA],
      tyreFront: ['265/70R17', 'sheetToo'], tyreRear: ['265/70R17', 'sheetToo'], tyres: ['all-terrain', 'quoted'], drive: ['AWD', 'release', 'part-time: the driver chooses it. The game drives it in four'], gears: [[4.413, 2.808, 1.95, 1.511, 1.274, 1, .793, .651], 'sheet'], finals: [[3.583], 'quoted'], reverse: [3.645, 'sheet'], limitMph: [107, 'test'],
      displacementL: [2.4, 'overview'], cylinders: [4, 'overview'], layout: ['I', 'overview'], induction: ['turbo', 'release'], hp: [278, 'overview'], hpRpm: [6000, 'overview'], lbft: [317, 'overview'], lbftFrom: [1700, 'overview'], lbftTo: [3600, 'class', 'the maker gives no upper end'], redline: [6000, 'class', 'no page gives one'],
      sixty: [6.8, 'test'], quarter: [15.2, 'test'], trapMph: [92, 'test', 'seen once and not found again'], stop: [[70, 179], 'test'], skidpadG: [.77, 'test'],
    } },
  { id: 'tesla-model-3-long-range-2024', version: 1, make: 'Tesla', model: 'Model 3', years: [2024, 2026], style: 'sedan', car: '2024 Model 3 Long Range AWD, 18-inch wheels, US', power: 'electric', read: [],
    sources: {
      manual: { kind: 'maker', who: 'Tesla, Model 3 owner\'s manual, US', url: 'https://www.tesla.com/ownersmanual/model3/en_us/GUID-56562137-FC31-4110-A13C-9A9FC6657BF0.html' }, emirates: { kind: 'maker', who: 'Tesla, Model 3 owner\'s manual, UAE', url: 'https://www.tesla.com/ownersmanual/model3/en_ae/Owners_Manual.pdf' },
      epa: { kind: 'maker', who: 'Tesla, its certification filing for this car, kept by the US EPA', url: 'https://dis.epa.gov/otaqpub/display_file.jsp?docid=59810&flag=1' },
      motortrend: { kind: 'copy', who: 'MotorTrend, its table of the 2024 Model 3, on another site', url: 'https://jeandmorris.netlify.app/reviews/2024-tesla-model-3-highland-0-60-mph-and-quarter-mile-times-tested/' },
      air: { kind: 'listing', who: 'InsideEVs, repeating Tesla', url: 'https://insideevs.com/news/684644/new-model-3-is-tesla-most-aerodynamic-car-ever-cd-0-219/' }, specs: { kind: 'listing', who: 'InsideEVs, the 2024 Model 3\'s specifications', url: 'https://insideevs.com/news/704076/2024-tesla-model3-highland-range-specs-pricing/' },
      test: { kind: 'test', who: EDMUNDS, url: 'https://www.edmunds.com/tesla/model-3/2024/long-term-road-test/' }, class: CLASS,
    },
    figures: {
      wheelbaseIn: [113.2, 'manual'], trackFrontIn: [62.4, 'manual'], trackRearIn: [62.4, 'manual'], lengthIn: [185.8, 'manual'], widthIn: [72.8, 'manual'], heightIn: [56.7, 'manual'], curbLb: [4030, 'epa'], frontShare: [.5, 'motortrend'], cgM: [.45, 'class'], cd: [.219, 'air', 'the maker\'s claim; no trim is named'], areaM2: [2.24, 'class', AREA],
      tyreFront: ['235/45R18', 'epa'], tyreRear: ['235/45R18', 'epa'], tyres: ['all-season', 'test'], drive: ['AWD', 'epa'], gears: [[1], 'epa'], finals: [[9.03], 'emirates'], limitMph: [125, 'specs'],
      motorKw: [294, 'motortrend', '88 front and 206 rear. The filing lists 85 and 191, too little for the speed it reached'], motorNm: [511, 'motortrend'], motorRpm: [18000, 'class'], regenG: [.2, 'class'], regenKw: [85, 'class'],
      sixty: [4.2, 'test', 'from a standstill: the first foot is counted'], quarter: [12.3, 'test'], trapMph: [114, 'test'], skidpadG: [.92, 'test'],
    } },
];

type Named = { make?: string; model?: string };
const names = (car: Named): string => { const n = realNameOf(car.make ?? '', car.model ?? '') ?? car; return `${n.make}|${n.model}`; };
/** The record of this make and model, by its real name or its name in the world, whatever its year. */
export const recordFor = (car: Named): VehicleRecord | null => { const n = names(car); return RECORDS.find(r => `${r.make}|${r.model}` === n) ?? null; };

const entries = (rec: VehicleRecord): [FieldKey, Figure<unknown>][] => Object.entries(rec.figures) as [FieldKey, Figure<unknown>][];
/** What each figure may be called: by the kind of its source, never higher. */
export const marksOf = (rec: VehicleRecord): Partial<Record<FieldKey, Mark>> => Object.fromEntries(entries(rec).map(([k, f]) => [k, MARKS[rec.sources[f[1]].kind]]));
/** The figures there is a page to check on. */
export const checkable = (rec: VehicleRecord): FieldKey[] => entries(rec).filter(([, f]) => rec.sources[f[1]].url !== undefined).map(([k]) => k);
/** Its engine, in the words the rest of the game uses (carSpecs.ts, carSound.ts). */
export const engineWords = (rec: VehicleRecord): string => { if (rec.power === 'electric') return 'electric'; const f = rec.figures; return `${f.displacementL[0].toFixed(1)}L ${f.induction[0] === 'turbo' ? 'Turbo ' : ''}${f.layout[0]}${f.cylinders[0]}`; };

const LB = .45359237, HP = 745.6998715822702, LBFT = 1.3558179483314004, IN = .0254, MPH = .44704, IDLE = 750;
const round = (v: number, places: number): number => Math.round(v * 10 ** places) / 10 ** places;
/** Full-throttle torque through the published peaks (rpm, N m): up from idle to where the most of it begins, flat for as long as it lasts, down to what the most power needs at its revs, and after that never more than that power. */
export function torqueCurve(o: { hp: number; hpRpm: number; nm: number; from: number; to: number; redline: number; turbo: boolean }): [number, number][] {
  const top = o.hp * HP / (o.hpRpm * Math.PI / 30), idle = (o.turbo ? .45 : .6) * o.nm;
  const bend = (x0: number, y0: number, m0: number, x1: number, y1: number, m1: number, x: number): number => { const h = x1 - x0, t = (x - x0) / h, t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * m0 + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * m1; };
  const at = (r: number): number => r <= o.from ? bend(IDLE, idle, (o.nm - idle) / (o.from - IDLE) * 1.6, o.from, o.nm, 0, r) : r <= o.to ? o.nm : r <= o.hpRpm ? bend(o.to, o.nm, 0, o.hpRpm, top, -top / o.hpRpm, r)
    : Math.min(top * (1 - .12 * (r - o.hpRpm) / Math.max(1, o.redline - o.hpRpm)), top * o.hpRpm / r);
  const revs = new Set([o.from, o.to, o.hpRpm, o.redline]); for (let i = 0; i < 24; i++) revs.add(Math.round(IDLE + (o.redline - IDLE) * i / 24));
  return [...revs].sort((a, b) => a - b).map(r => [r, round(at(r), 1)]);
}

/** What fit.ts found for a car: its grip against a road tyre's, what its launch and its stops ask of its tyres beyond that, and its power against the listed one. */
export type RecordFit = { gripMul: number; launch: number; stop: number; power: number };
/** The grip of a tyre of its class, for a car nobody has had on a skidpad. */
const GRIP: Record<TyreClass, number> = { summer: 1, 'all-season': .94, 'all-terrain': .8 };
/** How far a tyre rolls against its size on paper, with the car on it. */
const LOADED = .97;
const radius = (tyre: string): number => { const [w, share, rim] = tyre.split(/[/R]/).map(Number); return (rim * IN / 2 + w * share / 1e5) * LOADED; };
/** What the car weighs on the road beside its own weight (kg). */
export const DRIVER_KG = 75;
/** The car on the road: the record's own figures, a driver, and what the fit found (without one: its tyres' grip, nothing extra, its listed power). `lb`: another car's weight, to drive its test. */
export function recordSpec(rec: VehicleRecord, fit?: Partial<RecordFit>, lb: number = rec.figures.curbLb[0]): VehicleSpec {
  const f = rec.figures, L = f.wheelbaseIn[0] * IN, front = f.frontShare[0], fin = f.finals[0], drive = f.drive[0], power = fit?.power ?? 1;
  const body = { id: rec.id, name: `${rec.make} ${rec.model}`, drive, mass: round(lb * LB + DRIVER_KG, 1), a: round(L * (1 - front), 4), b: round(L * front, 4), h: f.cgM[0], cd: f.cd[0], area: f.areaM2[0], r: round(radius(drive === 'FWD' ? f.tyreFront[0] : f.tyreRear[0]), 4),
    fin: fin[0], gears: f.gears[0].map((g, i) => round(g * (fin[i] ?? fin[0]) / fin[0], 5)), gripMul: fit?.gripMul ?? GRIP[f.tyres[0]], launch: fit?.launch ?? 1, stop: fit?.stop ?? 1, ...(f.limitMph && { vmax: round(f.limitMph[0] * MPH, 3) }) };
  if (rec.power === 'electric') { const m = rec.figures, maxRpm = m.motorRpm[0]; return { ...body, redline: maxRpm, tq: [[0, m.motorNm[0]], [maxRpm, 0]], motor: { nm: round(m.motorNm[0] * power, 1), kW: round(m.motorKw[0] * power, 1), maxRpm, regenG: m.regenG[0], regenKW: m.regenKw[0] } }; }
  const e = rec.figures, tq = torqueCurve({ hp: e.hp[0], hpRpm: e.hpRpm[0], nm: e.lbft[0] * LBFT, from: e.lbftFrom[0], to: e.lbftTo[0], redline: e.redline[0], turbo: e.induction[0] === 'turbo' });
  return { ...body, redline: e.redline[0], tq: power === 1 ? tq : tq.map(([r, t]) => [r, round(t * power, 1)]) };
}
