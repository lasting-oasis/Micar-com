import { afterEach, describe, expect, it } from 'vitest';
import { RHO_AIR, enginePeaks, sheetFromResearch } from '@micar/physics';
import type { PhysicsSheet } from '@micar/physics';
import { clearCoreModels, coreModelFor, coreSheetFor, researchedFor } from './model';
import { researchedSheets, useResearchedSheets } from './sheets';
import { CAR_CATALOG, ORIGINAL_MAKES } from '../../carCatalog';
import { getCarSpec } from '../../carSpecs';
import catalogYears from './catalogYears.json';
import identity from './identity.json';
import { CAR_MODELS } from '../../carModels';
import { heldBack, middleCoastDown } from '../lab/coastDowns';
import listedDrag from './listedDrag.json';
import { resolveVehicle } from '../vehicle';
import { engineLocationOf } from './identity';
import { paramsFor } from './params';
import { FLEET_SPECS, driveSpecFor, STOCK_CFG, TUNE_DEF } from '../data';
import type { PerfCfg } from '../physics';
import gtr from '../../../../../packages/physics/data/research/2024-nissan-gt-r-nismo.json';

const HP = 745.7, LB = 0.45359237, RPM = 2 * Math.PI / 60;
const stock = STOCK_CFG.perf;
const hpOf = (m: { engine: Parameters<typeof enginePeaks>[0] }) => enginePeaks(m.engine).power / HP;
const tier = (k: keyof PerfCfg, v: 0 | 1 | 2 | 3): PerfCfg => ({ ...stock, [k]: v });

afterEach(() => { useResearchedSheets(null); clearCoreModels(); });

describe('coreModelFor: a car of the game as a model of the core', () => {
  it('a rental drives on its drawn record, one to one: mass, gears, final drive, redline and torque curve', () => {
    const m = coreModelFor({ make: 'Ronin', model: 'GT', rental: true }, stock, TUNE_DEF);
    const ronin = FLEET_SPECS.ronin;
    expect(m.source).toBe('rental');
    expect(m.model.chassis.mass).toBeCloseTo(ronin.mass, 6);            // 1340 kg as driven
    expect(m.model.chassis.a).toBeCloseTo(ronin.a, 3);                  // 1.28 m to the front axle
    expect(Array.from(m.model.driveline.gears)).toEqual(ronin.gears);  // 3.55 ... 0.76
    expect(m.model.driveline.finalDrive).toBeCloseTo(ronin.fin, 9);     // 4.0
    expect(m.model.driveline.layout).toBe('RWD');
    expect(m.model.engine.redline / RPM).toBeCloseTo(ronin.redline, 6);  // 7300 rpm
    // The drawn curve peaks at 258 N m at 5500 rpm; the model's full-throttle curve is that curve.
    expect(enginePeaks(m.model.engine).torque).toBeCloseTo(258, 0);
    expect(m.model.tyreRear.radius).toBeCloseTo(ronin.r, 3);           // 0.32 m loaded radius
  });

  it('the same rental gives the same model to a tester, and none to a car of the same name that is not a fleet car', () => {
    const rented = coreModelFor({ make: 'Ronin', model: 'GT', rental: true }, stock, TUNE_DEF);
    expect(coreModelFor({ make: 'Ronin', model: 'GT', testCar: true }, stock, TUNE_DEF)).toBe(rented);
    expect(coreSheetFor({ make: 'Ronin', model: 'GT', bodyStyle: 'coupe' }).source).not.toBe('rental');
  });

  it('a world car with no researched record drives on the car table: a Corolla makes its 139 hp and weighs its 2,900 lb', () => {
    const m = coreModelFor({ make: 'Toyota', model: 'Corolla', bodyStyle: 'sedan' }, stock, TUNE_DEF);
    expect(m.source).toBe('table');
    expect(m.sheet.id).toBe('table-toyota-corolla');
    expect(hpOf(m.model)).toBeGreaterThan(139 * 0.95);
    expect(hpOf(m.model)).toBeLessThan(139 * 1.05);
    expect(m.model.chassis.mass).toBeCloseTo(2900 * LB + 75, 0);         // curb weight and a 75 kg driver
    expect(m.model.driveline.layout).toBe('FWD');
  });

  it('the world\'s Camry, Mustang, Civic and every other car with a researched record drive on it, at the record\'s own figures', () => {
    // A world car by its make and model as the world names it: the original five makes by their real names, the rest
    // by their game names (Nizzan GT-RR is the Nissan GT-R).
    const expected: Record<string, string> = {
      'Toyota Camry': '2024-toyota-camry-le', 'Toyota RAV4': '2024-toyota-rav4-xle-awd', 'Toyota Tacoma': '2024-toyota-tacoma-trd-off-road',
      'Ford Mustang': '2024-ford-mustang-gt', 'Honda Civic': '2024-honda-civic-sedan-lx', 'Honda Odyssey': '2024-honda-odyssey-ex-l',
      'Chevy Corvette': '2024-chevrolet-corvette-stingray-z51', 'Jeap Rangler': '2024-jeep-wrangler-rubicon', 'Nizzan GT-RR': '2024-nissan-gt-r-nismo',
      'Porshe 911X': '2024-porsche-911-carrera', 'Tezla Modell 3': '2024-tesla-model-3-long-range-awd', 'Folkswagen Golph GTI': '2024-volkswagen-golf-gti-s',
    };
    const onRecord: Record<string, string> = {};
    for (const [make, rows] of Object.entries(CAR_CATALOG)) for (const r of rows) {
      const c = coreSheetFor({ make, model: r.model, bodyStyle: r.style });
      if (c.source === 'researched') onRecord[`${make} ${r.model}`] = c.sheet.id;
    }
    expect(onRecord).toEqual(expected);
    // Each makes its record's horsepower, not the table's: the Camry its 203, the Mustang GT its 480 (the table's
    // older 460), the Civic LX its 158; and weighs the record's curb weight with the driver.
    for (const [make, model, hp] of [['Toyota', 'Camry', 203], ['Ford', 'Mustang', 480], ['Honda', 'Civic', 158], ['Chevy', 'Corvette', 495]] as const) {
      const m = coreModelFor({ make, model, bodyStyle: 'sedan' }, stock, TUNE_DEF);
      expect(m.source, `${make} ${model}`).toBe('researched');
      expect(hpOf(m.model), `${make} ${model}`).toBeGreaterThan(hp * 0.97);
      expect(hpOf(m.model), `${make} ${model}`).toBeLessThan(hp * 1.03);
      const curb = m.sheet.curbWeightLb?.value;
      if (curb != null) expect(m.model.chassis.mass, `${make} ${model}`).toBeCloseTo(curb * LB + 75, 0);
    }
    // The Mustang is a 5.0 V8 driving its rear wheels through a six-speed manual, as researched.
    const gt = coreModelFor({ make: 'Ford', model: 'Mustang', bodyStyle: 'sports' }, stock, TUNE_DEF).model;
    expect(gt.driveline.layout).toBe('RWD');
    expect(gt.driveline.transmission).toBe('manual');
    expect(gt.driveline.gears.length).toBe(6);
  });

  it('a record of another configuration of the model is not that car: the F-150 Raptor and the 194 hp Prius leave the table\'s F-150 and Prius on the table', () => {
    // The records are on file (make and model match), but 450 hp is 38% over the table's 2.7 EcoBoost's 325, and the
    // fifth-generation Prius's 194 hp is 60% over the 121 hp car the table describes.
    expect(researchedSheets().some(sh => sh.id === '2024-ford-f-150-raptor')).toBe(true);
    expect(researchedSheets().some(sh => sh.id === '2024-toyota-prius-le-fwd')).toBe(true);
    for (const [make, model, hp] of [['Ford', 'F-150', 325], ['Toyota', 'Prius', 121]] as const) {
      const m = coreModelFor({ make, model, bodyStyle: 'truck' }, stock, TUNE_DEF);
      expect(m.source, `${make} ${model}`).toBe('table');
      expect(hpOf(m.model), `${make} ${model}`).toBeLessThan(hp * 1.05);
    }
  });

  it('of two records of the same model, the one whose engine is the table row\'s wins over one nearer in power', () => {
    const gt = researchedSheets().find(sh => sh.id === '2024-ford-mustang-gt')!;
    // A made-up four-cylinder Mustang rated 465 hp: 5 hp from the table's 460 where the V8 GT is 20 off, but the row says 5.0L V8.
    const four: PhysicsSheet = { ...gt, id: '2024-ford-mustang-four', displacementL: { value: 2.3, source: gt.horsepower!.source }, cylinders: { value: 4, source: gt.horsepower!.source }, horsepower: { value: 465, source: gt.horsepower!.source } };
    const row = getCarSpec({ make: 'Ford', model: 'Mustang' });
    expect(researchedFor({ make: 'Ford', model: 'Mustang' }, row, [four, gt])).toBe(gt);
    // With no V8 on file the four is the nearest thing: it is a Mustang within the power band.
    expect(researchedFor({ make: 'Ford', model: 'Mustang' }, row, [four])).toBe(four);
    // Another make's or model's record is never a match.
    expect(researchedFor({ make: 'Chevy', model: 'Mustang' }, row, [gt])).toBeNull();
    expect(researchedFor({ make: 'Ford', model: 'Mustang Mach-E' }, row, [gt])).toBeNull();
  });

  it('a world car with a researched record drives on it, not on the table; without it on file it falls back', () => {
    const research = sheetFromResearch(gtr as Parameters<typeof sheetFromResearch>[0]);
    useResearchedSheets(id => (id === research.id ? research : null), [research]);
    const m = coreModelFor({ make: 'Nizzan', model: 'GT-RR', bodyStyle: 'sports' }, stock, TUNE_DEF);
    expect(m.source).toBe('researched');
    expect(m.sheet).toBe(research);
    // The NISMO's 600 hp and 3,867 lb, not anything the table would have estimated.
    expect(hpOf(m.model)).toBeGreaterThan(600 * 0.95);
    expect(hpOf(m.model)).toBeLessThan(600 * 1.05);
    expect(m.model.chassis.mass).toBeCloseTo(3867 * LB + 75, 0);
    expect(m.model.driveline.layout).toBe('AWD');
    // and without it on file, the same car falls back (no table row for it either: what the register says of it)
    useResearchedSheets(() => null, []); clearCoreModels();
    expect(coreModelFor({ make: 'Nizzan', model: 'GT-RR', bodyStyle: 'sports' }, stock, TUNE_DEF).source).toBe('register');
  });

  it('a car with no figures at all still drives, on its body style\'s archetype (an unknown style is a sedan)', () => {
    const m = coreModelFor({ make: 'Zz', model: 'Qq', bodyStyle: 'weird' }, stock, TUNE_DEF);
    expect(m.source).toBe('style');
    expect(m.bodyClass).toBe('sedan');
    expect(m.model.chassis.mass).toBeCloseTo(1540, 3);                    // the sedan archetype's 1540 kg
    expect(() => coreModelFor({}, stock, TUNE_DEF)).not.toThrow();
  });

  it('is cached per car and build: the same build is the same object; a part is a new model that has the part', () => {
    const car = { make: 'Toyota', model: 'Corolla', bodyStyle: 'sedan' };
    const a = coreModelFor(car, stock, TUNE_DEF);
    expect(coreModelFor(car, { ...stock }, { ...TUNE_DEF })).toBe(a);
    const engine = coreModelFor(car, tier('engine', 3), TUNE_DEF);
    expect(engine).not.toBe(a);
    expect(hpOf(engine.model)).toBeGreaterThan(hpOf(a.model) * 1.04);    // intake, exhaust, cams: more power
    const turbo = coreModelFor(car, tier('turbo', 1), TUNE_DEF);
    expect(a.model.engine.kind).toBe('na');
    expect(turbo.model.engine.kind).toBe('turbo');                        // a turbo kit on the naturally aspirated 1.8
    const light = coreModelFor(car, tier('weight', 3), TUNE_DEF);
    expect(light.model.chassis.mass).toBeLessThan(a.model.chassis.mass - 100); // 12% off the curb weight
    expect(coreModelFor(car, stock, TUNE_DEF)).toBe(a);
  });
});

describe('every car of the catalogue is itself (identity.ts)', () => {
  const cars = CAR_MODELS.map(r => ({ row: r, car: { make: r.gameMake, model: r.gameModel, bodyStyle: r.style } }));
  it('none is left on its body style\'s archetype, and each resolves to a car with an engine, gears and a weight of its own', () => {
    const seen = new Set<string>(); let register = 0;
    for (const { row, car } of cars) {
      const m = coreModelFor(car, stock, TUNE_DEF); expect(m.source, row.id).not.toBe('style'); if (m.source === 'register') register++;
      const { chassis, engine, driveline } = m.model; expect(hpOf(m.model), row.id).toBeGreaterThan(50); expect(chassis.mass, row.id).toBeGreaterThan(850); expect(chassis.mass, row.id).toBeLessThan(3900); expect(driveline.gears.length, row.id).toBeGreaterThan(0);
      seen.add([Math.round(chassis.mass), Math.round(hpOf(m.model)), driveline.layout, driveline.gears.length, engine.kind].join('|'));
    }
    expect(register).toBeGreaterThan(300); expect(seen.size).toBeGreaterThan(250); // the old model has seven for these
  });
  it('each model year drives its own gearbox and power, not those of the year its engine last changed', () => {
    const at = (id: string, year: number) => coreModelFor({ ...cars.find(x => x.row.id === id)!.car, year }, stock, TUNE_DEF);
    expect(at('nissan-altima', 2005).model.driveline).toMatchObject({ transmission: 'automatic' }); expect(at('nissan-altima', 2005).model.driveline.gears).toHaveLength(4);
    expect(at('nissan-altima', 2016).model.driveline.transmission).toBe('cvt');
    const truck = at('ford-f-150', 2018); expect(truck.model.driveline.gears).toHaveLength(10); expect(truck.sheet.horsepower!.value).toBe(375); // not the Raptor's 450
    // The best-known models too: the car table has one trim for all years, so it speaks only for a car of no year.
    const civic = at('honda-civic', 2005), carrera = at('porsche-911', 2007); expect(civic.source).toBe('register'); expect(civic.sheet.horsepower!.value).toBe(117); // the petrol one's
    expect(carrera.sheet.horsepower!.value).toBeLessThan(400); // the 3.6 without the GT2's turbos
    expect(at('toyota-camry', 2005).sheet.identity.year).toBeLessThan(2012); expect(at('toyota-camry', 2024).source).toBe('researched');
    for (const [id, steps] of Object.entries(catalogYears)) for (let i = 0; i < steps.length; i++) {
      expect(identity, id).toHaveProperty(String(steps[i][1])); if (i) expect(steps[i][0], id).toBeGreaterThan(steps[i - 1][0]);
    }
  });
  it('an electric car is one by its year: a motor, one gear, no idle, no nitrous', () => {
    const e = cars.filter(({ car }) => coreSheetFor(car).sheet.powertrain?.value === 'electric'); expect(e.length).toBeGreaterThan(20);
    for (const { row, car } of e) { const m = coreModelFor(car, stock, TUNE_DEF).model, P = paramsFor(m, driveSpecFor(car), stock, TUNE_DEF); expect(m.engine.kind, row.id).toBe('electric'); expect(m.driveline.gears.length, row.id).toBe(1); expect(P.motor, row.id).not.toBeNull(); expect([P.idle, P.nos.cap, P.gears.length], row.id).toEqual([0, 0, 1]); }
    for (const { row, car } of cars) expect(coreSheetFor(car).sheet.powertrain?.value === 'electric', row.id).toBe(resolveVehicle(car).power === 'electric');
  });
  it('drives on what the EPA measured on a car like it: power, weight, gearing and road load off its list, a hybrid with its motor, and the rest called estimates', () => {
    const of = (make: string, model: string, bodyStyle: string, year: number) => coreModelFor({ make, model, bodyStyle, year }, stock, TUNE_DEF);
    const c = coreModelFor({ ...cars.find(x => x.row.id === 'chevrolet-camaro')!.car, year: 2019 }, stock, TUNE_DEF);
    if (c.source === 'register') { expect(c.sheet.horsepower).toMatchObject({ value: 455, source: { kind: 'agency' } }); expect(c.sheet.curbWeightLb!.value).toBe(3700); }
    let measured = 0, all = 0;
    for (const { row, car } of cars) {
      const m = coreModelFor(car, stock, TUNE_DEF); if (m.source !== 'register') continue; all++;
      const s = m.sheet, hybrid = /hybrid/.test(s.powertrain!.value); if (hybrid && s.horsepower) expect(s.horsepower.source.name, row.id).toBe(s.powertrain!.value === 'hybrid' && /^(alfa-romeo|audi|bentley|bmw|jaguar|jeep|land-rover|maserati|mercedes-benz|mini|porsche|ram|rolls-royce|volvo)-/.test(row.id) && s.horsepower.source.kind === 'agency' ? 'US EPA, test car list' : 'MiCar estimate'); // a mild hybrid's rating is the whole car's
      if (s.horsepower?.source.name === 'US EPA, test car list') measured++;
      // the gearing is the car's own: engine rpm at 60 mph in top is what the list says, to the tyre's loaded radius
      if (s.topGearRpmPerMph && m.model.driveline.gears.length > 2) { const d = m.model.driveline, r = (m.model.tyreFront.radius + m.model.tyreRear.radius) / 2, rpm = d.gears[d.gears.length - 1] * d.finalDrive / r * 0.44704 * 30 / Math.PI; expect(Math.abs(rpm / s.topGearRpmPerMph.value - 1), row.id).toBeLessThan(0.03); }
    }
    expect(measured / all).toBeGreaterThan(0.7); expect(of('Nobody', 'Known', 'sedan', 2015).source).toBe('style');
  });
  it('the 36 listed cars change with the model year, the thirteen that stood still too, and have the drag the EPA measured', () => {
    const at = (make: string, model: string, bodyStyle: string, year?: number) => coreModelFor({ make, model, bodyStyle, year }, stock, TUNE_DEF), hp = (m: ReturnType<typeof at>) => m.sheet.horsepower!.value;
    // [make, model, body, a year, its rated power, another year, its power]: off the EPA's lists of the cars it tested
    for (const [make, model, body, a, hpA, b, hpB] of [['Toyota', 'RAV4', 'suv', 2006, 166, 2015, 176], ['Toyota', 'Supra', 'sports', 2020, 335, 2022, 382], ['Ford', 'Ranger', 'truck', 2008, 207, 2021, 270], ['Ford', 'Mustang', 'sports', 2006, 300, 2016, 420], ['Ford', 'Explorer', 'suv', 2008, 210, 2014, 287],
      ['Honda', 'Accord', 'sedan', 2008, 166, 2015, 185], ['Honda', 'Pilot', 'suv', 2010, 250, 2018, 280], ['Chevy', 'Silverado', 'truck', 2006, 295, 2022, 355], ['Chevy', 'Colorado', 'truck', 2008, 245, 2016, 300], ['Chevy', 'Corvette', 'sports', 2006, 400, 2016, 455], ['BMW', 'X5', 'suv', 2008, 260, 2015, 300], ['BMW', 'M4', 'coupe', 2016, 425, 2022, 473]] as const) {
      const x = at(make, model, body, a), y = at(make, model, body, b), name = `${make} ${model}`; expect(x.source, name).toBe('register'); expect([hp(x), hp(y)], name).toEqual([hpA, hpB]);
    }
    const [p, q] = [at('Toyota', 'Prius', 'hatchback', 2006), at('Toyota', 'Prius', 'hatchback', 2024)]; expect(p.sheet.displacementL!.value).toBe(1.5); expect(q.sheet.displacementL!.value).toBe(2); expect(hp(q)).toBeGreaterThan(1.7 * hp(p));
    expect(at('Chevy', 'Corvette', 'sports', 2010).model.chassis.a).toBeLessThan(at('Chevy', 'Corvette', 'sports', 2024).model.chassis.a); // the engine went behind the driver in 2020
    expect(hp(at('BMW', '5 Series', 'sedan', 2024))).toBe(255); // a starter-generator adds nothing to the rating
    const none: string[] = [], off: string[] = [], v = 70 * 0.44704;
    for (const make of ORIGINAL_MAKES) for (const e of CAR_CATALOG[make].slice(0, { Toyota: 8, Ford: 7, Honda: 7, Chevy: 7, BMW: 7 }[make])) for (const year of [undefined, 2006, 2010, 2015, 2019, 2024]) {
      const m = at(make, e.model, e.style, year), a = m.model.aero; if (!m.sheet.roadLoadC) none.push(`${make} ${e.model} ${year}`);
      if (year === undefined) { const held = (0.5 * RHO_AIR * a.dragArea * v * v + a.roadLoadA + a.roadLoadB * v) / 4.4482216, want = heldBack(`${make} ${e.model}`, 70); if (Math.abs(held / want - 1) > 0.05) off.push(`${make} ${e.model}: ${held.toFixed(0)} against ${want.toFixed(0)}`); }
    }
    expect(none).toEqual(['Ford Fusion 2015', 'BMW X5 2006']); // tested with another gearbox alone
    expect(off).toEqual([]);
  });
  it('listedDrag.json is what coastDowns.tsv says', () => { expect(listedDrag).toEqual(middleCoastDown()); });
  it('the year decides: a 1.3 rotary is rated as twice its size, a car of another engine is not the 2024 record, a mid-engined car carries its weight behind', () => {
    const of = (id: string, year?: number) => { const c = cars.find(x => x.row.id === id)!; return coreModelFor({ ...c.car, year }, stock, TUNE_DEF); };
    expect(hpOf(of('mazda-rx-8').model)).toBeGreaterThan(150);
    expect(of('porsche-911').source).toBe('researched'); expect(of('porsche-911', 2005).source).toBe('register');
    const f = of('ferrari-458-italia').model.chassis; expect(f.a).toBeGreaterThan(f.b); expect(engineLocationOf('chevrolet-corvette', 2010)).toBe('front'); expect(engineLocationOf('chevrolet-corvette', 2024)).toBe('mid');
    expect(hpOf(of('ferrari-458-italia').model)).toBeGreaterThan(400);
  });
});
