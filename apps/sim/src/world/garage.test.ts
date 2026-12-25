import { describe, expect, it } from 'vitest';
import { GarageModel, MENU, lenOf } from './garage';
import { ARCHETYPES, CATS, EVENTS, FLEET_SPECS, STOCK_CFG, TUNES, TUNE_DEF, specFor, visualRating, withV, okey, type CarCfg, type PartValue } from './data';
import { awardFor } from './prizes';
import { CAR_CATALOG } from '../carCatalog';
import { carParams, type Params, type Tune, type VehicleSpec } from './physics';
import { MPH, Predictor, predict, predicted } from './predict';

// Array#at is ES2022 (the app targets ES2020); Node runs it, the brief's tests use it.
declare global { interface Array<T> { at(index: number): T | undefined } }

const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o)) as T;

/** A GarageModel over an in-memory car, recording what it buys, tunes and toasts. */
function model({ money = 5000, stage = 1, spec = ARCHETYPES.sedan, driverKg, opts = {}, lang = 'en', color = '#b3202c' }: { money?: number; stage?: number; spec?: VehicleSpec; driverKg?: number; opts?: Record<string, unknown>; lang?: 'en' | 'es'; color?: string }) {
  let cash = money;
  const state = { cfg: clone(STOCK_CFG) as CarCfg, tune: clone(TUNE_DEF) as Tune, owned: [] as string[] };
  const bought: [string, unknown, number][] = [], tuned: Tune[] = [], toasts: { text: string; bad: boolean }[] = [];
  const car = () => ({ id: 'c1', spec, driverKg, state, color });
  const g = new GarageModel({
    money: () => cash, stage: () => stage, car,
    cars: () => [{ id: 'c1', name: 'Test car' }],
    buy: (key, v, price) => { bought.push([key, v, price]); cash -= price; state.owned.push(okey(key, v as PartValue)); state.cfg = withV(state.cfg, key, v as PartValue); },
    equip: (key, v) => { state.cfg = withV(state.cfg, key, v as PartValue); },
    tune: (t) => { tuned.push(clone(t)); state.tune = clone(t); },
    toast: (text, bad) => { toasts.push({ text, bad: !!bad }); },
    sfx: () => {}, getOpt: (k) => opts[k], lang: () => lang,
  });
  /** Walk the menus by id: a row whose `to` or `cat` is the id, from the current menu. */
  const enterPath = (ids: string[]) => {
    for (const id of ids) {
      const i = g.rowIds().indexOf(id);
      if (i < 0) throw new Error('no row ' + id + ' in ' + g.title());
      g.select(i); g.activate();
    }
  };
  return Object.assign(g, { car, bought, tuned, toasts, enterPath });
}

describe('GarageModel', () => {
  it('buying a part you cannot afford refuses and changes nothing', () => { const g = model({ money: 100 }); g.enterPath(['visual', 'g_body', 'spoiler']); g.select(4); const before = JSON.stringify(g.car()); g.activate(); expect(g.toasts.at(-1)!.bad).toBe(true); expect(JSON.stringify(g.car())).toBe(before); expect(g.bought).toEqual([]); });
  it('buying a part you can afford calls buy with its price and equips it', () => { const g = model({ money: 10000 }); g.enterPath(['visual', 'g_body', 'spoiler']); g.select(1); g.activate(); expect(g.bought).toEqual([['spoiler', 1, 900]]); });
  it('a stage-locked performance tier refuses', () => { const g = model({ money: 1e6, stage: 1 }); g.enterPath(['perf', 'perf.turbo']); g.select(3); g.activate(); expect(g.bought).toEqual([]); expect(g.toasts.at(-1)!.text).toMatch(/stage 3/i); });
  it('the words at each end of a slider are what the physics does there', () => { // (the final drive had its two the wrong way round)
    const more: Record<string, (P: Params) => number> = { 'Low end': P => -P.turbo!.spool, 'High end': P => P.turbo!.gain, Duration: P => P.nos.cap, Power: P => P.nos.pow, 'Top speed': P => -P.cdA, Downforce: P => P.downK, Rear: P => -P.bias, Front: P => P.bias, High: P => P.h, Low: P => -P.h, Soft: P => P.yawDamp, Stiff: P => P.B, Slow: P => -P.steerMul, Quick: P => P.steerMul, 'Long gears': P => 1 / P.fin, 'Short gears': P => P.fin };
    for (const { k, lo, hi } of TUNES) { const [a, b] = [-1, 1].map(v => carParams(FLEET_SPECS.ronin, { ...STOCK_CFG.perf, turbo: 2, nos: 2 }, { ...TUNE_DEF, [k]: v })); expect(more[lo](a), `${k}: ${lo}`).toBeGreaterThan(more[lo](b)); expect(more[hi](b), `${k}: ${hi}`).toBeGreaterThan(more[hi](a)); }
  });
  it('dyno adjust moves a slider by 0.1 within -1..1 and saves on back', () => { const g = model({}); g.enterPath(['perf', 'dyno']); g.select(2); for (let i = 0; i < 30; i++) g.adjust(1); expect(g.previewTune().aero).toBe(1); g.back(); expect(g.tuned.at(-1)!.aero).toBe(1); });
  it('stat rows have five bars between 0 and 1', () => { const g = model({}); const rows = g.statRows(g.currentParams()); expect(rows.length).toBe(5); for (const r of rows) { expect(r.v).toBeGreaterThanOrEqual(0); expect(r.v).toBeLessThanOrEqual(1); } });
});

describe('event lengths before the circuit loads', () => {
  it('come from the index per event (a quarter-mile drag reads 402 m, not the lap)', () => {
    const ev = (id: string) => EVENTS.find(e => e.id === id)!;
    expect(Math.round(lenOf(ev('royal_drag')))).toBe(402);
    expect(Math.round(lenOf(ev('harbour_drift')))).toBe(899);
  });
});

describe('the Garage camera', () => {
  it('stands back further for a car longer than 4.9 m (a 6.1 m Tundra: 1.24x), as set for shorter ones', async () => {
    const { camFit } = await import('./GarageScene');
    expect(camFit(9.4)).toBe(1); expect(camFit(0)).toBe(1);
    expect(camFit(6.085 * 2)).toBeCloseTo(1.24, 2);
  });
});

describe('the Garage camera between cars', () => {
  it("keeps the player's zoom: scaled by the change in camFit when a longer car comes, unchanged for the same length", async () => {
    const { camFit, refitCam } = await import('./GarageScene');
    const tundra = 6.085 * 2, sedan = 9.4, zoomed = 11; // a player zoomed in on a sedan (camFit 1)
    const a = refitCam(zoomed, 1, tundra);
    expect(a.fitK).toBeCloseTo(camFit(tundra)); expect(a.r).toBeCloseTo(zoomed * camFit(tundra));
    expect(refitCam(a.r, a.fitK, tundra)).toEqual(a); // the same car rebuilt (a colour previewed): no change
    const b = refitCam(a.r, a.fitK, sedan); // back to the sedan: the player's own zoom again
    expect(b.r).toBeCloseTo(zoomed); expect(b.fitK).toBe(1);
  });
});

describe('the Options menu', () => {
  it('has a Car models row: Detailed by default, Simple after one press, which it hands to the options storage', () => {
    const set: [string, unknown][] = [];
    const g = model({});
    (g as unknown as { ctx: { setOpt: (k: string, v: unknown) => void } }).ctx.setOpt = (k, v) => { set.push([k, v]); };
    g.enterPath(['options']);
    const i = g.rowIds().indexOf('models');
    expect(i).toBeGreaterThanOrEqual(0);
    expect(g.rows()[i].status).toEqual({ text: 'Detailed', tone: 'muted' });
    g.select(i); expect(g.desc()).toMatch(/built-in body/i);
    g.activate();
    expect(set).toEqual([['models', false]]);
    expect(g.rows()[i].status!.text).toBe('Simple');
  });
});


describe('the quick races', () => {
  it('show what a win pays at this stage in this car, its style included', () => {
    const g = model({ stage: 2 }); g.car().state.cfg = withV(withV(STOCK_CFG, 'spoiler', 3), 'neon', '#22e5ff');
    const style = visualRating(g.car().state.cfg); expect(style).toBeGreaterThan(0);
    g.enterPath(['quick']);
    const ids = g.rowIds(), rows = g.rows();
    for (const e of EVENTS.filter(x => x.stage <= 2)) expect(JSON.stringify(rows[ids.indexOf(e.id)]), e.id).toContain('$' + awardFor(e, 1, 2, style).cash.toLocaleString('en-US') + '"');
  });
});

describe('what the Garage says a car does', () => {
  const mustang = specFor({ make: 'Ford', model: 'Mustang', bodyStyle: 'sports', year: 2024 }), bar = (g: ReturnType<typeof model>, n: string) => g.stats().bars.find(b => b.n === n)!;
  /** Works the times out as the page does, a slice at a time, on a clock that counts the looks at it. */
  const paced = (g: ReturnType<typeof model>) => { const P = g.predictor = new Predictor(); let clock = 0; const now = (): number => clock++; return { P, now, finish: (): void => { let n = 0; while (g.busy() && n++ < 500) P.pump(2, now); expect(g.busy()).toBe(false); } }; };
  it('lights a top speed and a stop for every car on sale, and still has room for the best', () => {
    const lit = (spec: VehicleSpec, perf = {}) => { const g = model({ spec, stage: 5 }); const r = g.statRows(carParams(spec, { ...STOCK_CFG.perf, ...perf }, TUNE_DEF)); return [r[0], r[3]]; };
    const sold = Object.entries(CAR_CATALOG).flatMap(([make, ms]) => ms.map(m => [make + ' ' + m.model, specFor({ make, model: m.model, bodyStyle: m.style, year: 2024 })] as const)); expect(sold.length).toBeGreaterThan(300);
    for (const [id, spec] of [...Object.entries({ ...ARCHETYPES, ...FLEET_SPECS }), ...sold]) for (const r of lit(spec)) { expect(Math.round(r.v! * 12), id + ' ' + r.txt).toBeGreaterThan(0); expect(r.v!, id).toBeLessThan(1); }
    for (const r of lit(mustang, { brakes: 3, tires: 3, weight: 3, susp: 3 })) expect(r.v!, r.txt).toBeLessThan(1);
  });
  it('is what the road does, and the time names its speed in the chosen units', () => {
    const opts: Record<string, unknown> = { units: 'mph' }, g = model({ spec: mustang, opts }), p = predict(g.currentParams());
    expect(bar(g, 'Acceleration').txt).toBe(p.t60!.toFixed(1) + ' s 0–60 mph'); expect(bar(g, 'Top speed').txt).toBe(Math.round(p.topMs / MPH) + ' mph'); expect(g.stats()).toMatchObject({ hp: Math.round(p.hp), drive: 'RWD', mass: Math.round(mustang.mass) }); expect(g.stats().hpRpm % 100).toBe(0);
    const mph = bar(g, 'Acceleration').segs; opts.units = 'kmh'; expect(bar(g, 'Acceleration').txt).toBe(p.t100!.toFixed(1) + ' s 0–100 km/h'); expect(bar(g, 'Top speed').txt).toBe(Math.round(p.topMs * 3.6) + ' km/h'); expect(bar(g, 'Acceleration').segs).toEqual(mph);
    expect(g.stats().bars.map(b => b.n)).toEqual(['Top speed', 'Acceleration', 'Handling', 'Braking', 'Nitrous']);
  });
  it('has the stop itself for its braking, so that a car that stops shorter shows more of it, and a better set of brakes no more than it does', () => {
    const opts: Record<string, unknown> = { units: 'mph' }, at = (spec: VehicleSpec, brakes: 0 | 1 | 2 | 3 = 0) => { const g = model({ spec, opts }), r = g.statRows(carParams(spec, { ...STOCK_CFG.perf, brakes }, TUNE_DEF))[3]; return { v: r.v!, txt: r.txt, ft: predict(carParams(spec, { ...STOCK_CFG.perf, brakes }, TUNE_DEF)).stop60Ft }; };
    const truck = specFor({ make: 'Dodje', model: 'Rham 1550 Pickup', bodyStyle: 'truck', year: 2024 }), a = at(mustang), b = at(truck); expect(a.ft).toBeLessThan(b.ft - 20); expect(a.v).toBeGreaterThan(b.v + .2); expect(a.txt).toBe(Math.round(a.ft) + ' ft 60–0 mph');
    for (const spec of [mustang, truck]) for (const tier of [1, 2, 3] as const) { const was = at(spec, (tier - 1) as 0 | 1 | 2), now = at(spec, tier); expect(now.v).toBeGreaterThan(was.v); expect((now.v - was.v) * 57, 'feet').toBeCloseTo(was.ft - now.ft, 5); }
    opts.units = 'kmh'; expect(at(mustang).txt).toBe(Math.round(predict(carParams(mustang, STOCK_CFG.perf, TUNE_DEF)).stop100M) + ' m 100–0 km/h');
  });
  it('weighs the car and not the driver the road puts in it', () => { expect(model({ spec: mustang, driverKg: 75 }).stats().mass).toBe(Math.round(3866 * .45359237)); expect(model({ spec: mustang }).stats().mass).toBe(Math.round(mustang.mass)); });
  it('says it in Spanish too', () => {
    const g = model({ spec: { ...mustang }, stage: 3, lang: 'es' }); expect(g.stats().title).toBe('Rendimiento'); expect(g.stats().bars.map(b => b.n)).toEqual(['Vel. máxima', 'Aceleración', 'Manejo', 'Frenado', 'Nitro']); expect(bar(g, 'Nitro').txt).toBe('no tiene');
    g.enterPath(['perf', 'dyno']); expect(g.stats().title).toBe('Dinamómetro');
  });
  it('says so when a car never gets to that speed', () => { const g = model({ spec: { ...mustang, vmax: 20 } }); expect(bar(g, 'Acceleration').txt).toBe('-- s 0–60 mph'); expect(g.slipRows().find(r => r.k === 'slip.quarter')!.now).toMatch(/s$/); expect(g.slipRows().find(r => r.k === 'slip.z60')!.now).toBeNull();
    const slow = model({ spec: { ...mustang, vmax: 5 }, stage: 3 }); slow.enterPath(['perf', 'perf.ecu']); slow.select(1); for (const r of slow.slipRows().filter(x => !x.k.includes('stop'))) expect(r, r.k).toMatchObject({ now: null, better: 1 }); // (the ECU lifts the limiter)
  });
  it('shows a slip for the car as it is and one with the part being looked at', () => {
    const g = model({ spec: mustang, stage: 3 }); g.enterPath(['perf', 'perf.turbo']); expect(g.slip()).toMatchObject({ next: null, changed: false }); g.select(3); const s = g.slip(); expect(s.changed).toBe(true);
    expect(s.now).toEqual(predict(g.currentParams())); expect(s.next!.slip!.card.quarter).toBeLessThan(s.now!.slip!.card.quarter - .2); expect(s.next!.slip!.trapMph).toBeGreaterThan(s.now!.slip!.trapMph + 3);
    const rows = g.slipRows(), row = (k: string) => rows.find(r => r.k === k)!; expect(rows.map(r => r.k)).toEqual(['slip.z60', 'slip.sixty', 'slip.eighth', 'slip.quarter', 'slip.trap', 'slip.roll5070', 'slip.stop60']); expect(rows.filter(r => r.main).map(r => r.k)).toEqual(['slip.z60', 'slip.quarter', 'slip.stop60']);
    expect(row('slip.quarter')).toMatchObject({ now: s.now!.slip!.card.quarter.toFixed(2) + ' s', next: s.next!.slip!.card.quarter.toFixed(2) + ' s', better: 1 }); expect(row('slip.trap')).toMatchObject({ now: Math.round(s.now!.slip!.trapMph) + ' mph', better: 1 }); expect(row('slip.stop60')).toMatchObject({ now: Math.round(s.now!.stop60Ft) + ' ft', better: 0 });
    g.back(); expect(g.slip()).toMatchObject({ next: null, changed: false }); expect(g.slipRows().every(r => r.next === undefined && r.better === 0)).toBe(true);
  });
  it('promises shorter stops with every tier of the brakes, in the slip as in the part\'s own text and its bar', () => {
    for (const car of [{ make: 'BMW', model: '3 Series', bodyStyle: 'sedan' }, { make: 'Tezla', model: 'Modell 3', bodyStyle: 'sedan', year: 2024 }, { make: 'Ford', model: 'F-150', bodyStyle: 'truck' }]) {
      const g = model({ spec: specFor(car), stage: 5 }); g.enterPath(['perf', 'perf.brakes']); expect(g.slipRows().every(r => r.better === 0)).toBe(true);
      for (const tier of [1, 2, 3]) { g.select(tier); const s = g.slipRows().find(r => r.k === 'slip.stop60')!; expect(g.desc()).toBe('Shorter stops.'); expect(s.better, `${car.model} ${tier}: ${s.now} to ${s.next}`).toBe(1); }
    }
  });
  it('says that the slip counts no nitrous wherever a bottle is looked at: on the kits\' own page, and beside the dyno\'s slider for it', () => {
    const g = model({ stage: 5 }); g.enterPath(['perf', 'perf.nos']); expect(g.onBottle()).toBe(true); g.back(); expect(g.onBottle()).toBe(false);
    g.enterPath(['dyno']); const at = g.rowIds().indexOf('nitrous'); expect(at).toBeGreaterThan(0); g.select(at); g.adjust(1); expect(g.onBottle()).toBe(true); expect(g.slipRows().every(r => r.better === 0)).toBe(true); g.select(at + 1); expect(g.onBottle()).toBe(false);
  });
  it('calls the first paint the car\'s own, shows it in that colour, and sells silver like the others', () => {
    const g = model({ money: 1e6 }), row = (v: string) => g.rows()[g.rowIds().indexOf(v)];
    g.enterPath(['visual', 'g_paint', 'color']); expect(row(STOCK_CFG.color)).toMatchObject({ label: 'Original color', swatch: '#b3202c', status: { text: 'Equipped' } }); expect(g.rows().find(r => r.label === 'Silver')!.status!.text).toBe('$400'); expect(g.rows().filter(r => r.label === 'Silver')).toHaveLength(1);
    g.back(); g.back(); g.enterPath(['g_rims', 'rimColor']); expect(row('body').swatch).toBe('#b3202c');
    g.back(); g.back(); g.enterPath(['g_paint', 'color']); g.select(4); g.activate(); expect(row('#3b1f6b')).toMatchObject({ label: 'Midnight Purple', status: { text: 'Equipped' } }); g.back(); g.back(); g.enterPath(['g_rims', 'rimColor']); expect(row('body').swatch).toBe('#3b1f6b');
  });
  it('gives the slip in km/h and metres to those who drive in them', () => {
    const g = model({ spec: mustang, opts: { units: 'kmh' } }), p = predict(g.currentParams()), rows = g.slipRows(); expect(rows.map(r => r.k)).toEqual(['slip.z100', 'slip.sixty', 'slip.eighth', 'slip.quarter', 'slip.trap', 'slip.roll80120', 'slip.stop100']);
    expect(rows.map(r => r.now)).toEqual([p.t100!.toFixed(2) + ' s', p.slip!.card.sixty.toFixed(2) + ' s', p.slip!.card.eighth.toFixed(2) + ' s', p.slip!.card.quarter.toFixed(2) + ' s', Math.round(p.slip!.trapMph * MPH * 3.6) + ' km/h', p.roll80120!.toFixed(2) + ' s', Math.round(p.stop100M) + ' m']);
  });
  it('is worked out a little at a time, and an older answer is never shown for a newer question', () => {
    const g = model({ spec: { ...mustang }, stage: 3 }), { P, now, finish } = paced(g);
    expect(bar(g, 'Acceleration').txt).toBe('… s 0–60 mph'); expect(bar(g, 'Top speed').txt).toMatch(/^\d+ mph$/); expect(g.stats().hp).toBe(480); expect(g.busy()).toBe(true); expect(g.slipRows().every(r => r.now === '…' && r.next === undefined)).toBe(true); expect(P.pump(2, now)).toBe(true); finish();
    const own = predict(g.currentParams()); expect(bar(g, 'Acceleration').txt).toBe(own.t60!.toFixed(1) + ' s 0–60 mph'); const lit = bar(g, 'Acceleration').segs;
    g.enterPath(['perf', 'perf.engine']); g.select(3); g.stats(); g.slip(); finish(); const one = g.slip().next!; expect(one).toEqual(predict(g.previewParams()));
    g.select(2); expect(predicted(g.previewParams())).toBeNull(); expect(g.slip()).toMatchObject({ changed: true, next: null }); expect(g.slip().now).toEqual(own); expect(bar(g, 'Acceleration').txt).toBe('… s 0–60 mph'); expect(bar(g, 'Acceleration').segs).toEqual(lit); // the car as it is, and nothing of the part before
    for (const r of g.slipRows()) { expect(r.next, r.k).toBe('…'); expect(r.now, r.k).toBeTruthy(); expect(r.better, r.k).toBe(0); }
    g.select(1); g.stats(); g.slip(); g.select(2); g.stats(); g.slip(); finish(); expect(g.slip().next).toEqual(predict(g.previewParams())); expect(g.slip().next).not.toEqual(one);
  });
  it('keeps the times of the car as it is, however many settings are tried on it', () => {
    const g = model({ spec: { ...mustang }, stage: 3 }), { finish } = paced(g); g.stats(); g.slip(); finish(); const own = g.slipRows().map(r => r.now), lit = bar(g, 'Acceleration').segs;
    g.enterPath(['perf', 'dyno']); g.select(g.rowIds().indexOf('steer'));
    for (let n = 1; n <= 30; n++) { g.adjust(n % 20 < 10 ? 1 : -1); expect(g.slipRows().map(r => r.now), 'setting ' + n).toEqual(own); expect(bar(g, 'Acceleration').segs, 'setting ' + n).toEqual(lit); finish(); }
  });
  it('shows no gain and no loss before it knows both sides', () => {
    const g = model({ spec: { ...mustang }, stage: 3 }), { P, now, finish } = paced(g); g.enterPath(['perf', 'perf.tires']); g.select(3); g.stats(); g.slip();
    let n = 0; while (!predicted(g.previewParams()) && n++ < 500) P.pump(2, now); expect(predicted(g.currentParams()), 'the part being looked at is worked out first').toBeNull();
    const early = bar(g, 'Acceleration').segs; expect(early).toContain('on'); expect(early).not.toContain('up'); expect(early).not.toContain('down');
    finish(); const both = bar(g, 'Acceleration').segs; expect(both).toContain('up'); expect(both.filter(x => x).length).toBe(early.filter(x => x).length);
  });
});

describe('the Garage and an electric car', () => {
  const ev = specFor({ make: 'Tezla', model: 'Modell 3', bodyStyle: 'sedan', year: 2024 });
  it('says which parts do not fit it, and sells none of them', () => {
    const g = model({ spec: ev, money: 1e6, stage: 5 });
    for (const part of ['turbo', 'trans', 'nos']) {
      g.enterPath(['perf', 'perf.' + part]); expect(g.rows().map(r => r.status!.text)).toEqual(['Equipped', ...Array(3).fill('Does not fit an electric car')]); expect(g.rows()[1].status!.tone).toBe('lock');
      for (const tier of [1, 2, 3]) { g.select(tier); expect(g.stats().changed, 'nothing to preview').toBe(false); expect(g.slip().changed).toBe(false); g.activate(); expect(g.toasts.at(-1)).toEqual({ text: 'Does not fit an electric car', bad: true }); } g.back(); g.back();
    }
    expect(g.bought).toEqual([]); g.enterPath(['perf', 'perf.tires']); g.select(2); g.activate(); expect(g.bought).toHaveLength(1);
  });
  it('names no part it cannot take', () => { for (const [lang, said] of [['en', 'Motor, tires and handling parts, plus dyno tuning.'], ['es', 'Piezas de motor, llantas y manejo, y el ajuste en el dinamómetro.']] as const) { const g = model({ spec: ev, lang }), i = g.rowIds().indexOf('perf'); g.select(i); expect(g.desc()).toBe(said); } const petrol = model({}); petrol.select(petrol.rowIds().indexOf('perf')); expect(petrol.desc()).toContain('turbo, nitrous'); });
  it('says so in Spanish too', () => { const g = model({ spec: ev, lang: 'es' }); g.enterPath(['perf', 'perf.turbo']); expect(g.rows()[2].status!.text).toBe('No es compatible con un auto eléctrico'); });
  it('calls its engine a motor and its ECU software, and does not offer the tuning that turns nothing', () => {
    const g = model({ spec: ev, stage: 3 }), petrol = model({ stage: 3 }); g.enterPath(['perf']); petrol.enterPath(['perf']);
    const label = (m: typeof g, id: string) => m.rows()[m.rowIds().indexOf(id)]; expect(label(g, 'perf.engine').label).toBe('Motor and inverter'); expect(label(g, 'perf.ecu').label).toBe('Power software'); expect(label(petrol, 'perf.engine').label).toBe('Engine'); expect(label(g, 'perf.nos').status!.text).toBe('Does not fit an electric car'); expect(label(petrol, 'perf.nos').status!.text).toBe('Stock');
    g.enterPath(['perf.ecu']); expect(g.title()).toBe('Power software'); g.select(1); expect(g.desc()).toBe('More torque from the same motor, and no speed limiter.'); g.back();
    g.enterPath(['dyno']); petrol.enterPath(['dyno']); expect(g.rowIds()).toEqual(['aero', 'bias', 'ride', 'stiff', 'steer']); expect(petrol.rowIds()).toHaveLength(8);
    g.select(1); expect(g.desc()).toMatch(/Rear bias/); g.adjust(1); g.adjust(1); expect(g.previewTune()).toMatchObject({ bias: .2, turbo: 0, nitrous: 0, aero: 0 }); g.move(-1); g.move(-1); expect(g.rowIds()[g.sel()]).toBe('steer');
  });
  it('makes it quicker with a better motor', () => { const g = model({ spec: ev, stage: 3 }); g.enterPath(['perf', 'perf.engine']); g.select(3); const s = g.slip(); expect(s.next!.t60!).toBeLessThan(s.now!.t60!); expect(g.stats().hp).toBeGreaterThan(430); });
});

describe('the Garage in the driver\'s language', () => {
  /** Every text of its lists: each menu and each list of parts, every row picked in turn. */
  const texts = (lang: 'en' | 'es'): [where: string, text: string][] => {
    const g = model({ lang, money: 3000, stage: 2 }), out: [string, string][] = [];
    const list = (at: { id?: string; cat?: string }) => {
      const w = at.id ?? at.cat!; g.state.stack = [{ id: 'root', sel: 0 }, { ...at, sel: 0 }]; out.push([w, g.title()]);
      g.rows().forEach((r, i) => { g.state.stack[1].sel = i; out.push([w + i, r.label], [w + i + '·', r.status?.text ?? ''], [w + i + ':', g.desc()]); });
    };
    for (const id of Object.keys(MENU)) list({ id }); for (const cat of Object.keys(CATS)) list({ cat }); return out;
  };
  /** Names, letters and units that are the same in both. */
  const SAME = /^(Garage|Turbo|ECU|Pro|Rosso|Rally 5|Turbofan|Canards|Candy|Magenta|Normal|Test car|mph|km\/h)$| · Sprint: /;
  it('leaves nothing in English for a driver who reads Spanish', () => {
    const en = texts('en'), es = texts('es'); expect(es.map(x => x[0])).toEqual(en.map(x => x[0])); expect(en.length).toBeGreaterThan(500);
    expect(en.filter(([, txt], i) => /[a-z]{2}/i.test(txt) && es[i][1] === txt && !SAME.test(txt))).toEqual([]);
  });
  it('and answers in Spanish', () => {
    const g = model({ lang: 'es', money: 1000, stage: 1 }), said = () => g.toasts.at(-1)!.text; g.enterPath(['visual', 'g_body', 'spoiler']); expect(g.crumb()).toBe('Garage  ›  Apariencia  ›  Carrocería');
    g.select(1); g.activate(); expect(said()).toBe('Instalado: Cola de pato'); g.activate(); expect(said()).toBe('Ya está instalado');
    g.select(4); g.activate(); expect(said()).toBe('Le faltan $3,100. Gane carreras o persecuciones.'); g.exit();
    g.enterPath(['perf', 'perf.turbo']); g.select(3); g.activate(); expect(said()).toBe('Se desbloquea en la etapa 3. Gane carreras para ganar REP.');
  });
  it('tells what fires the bottle by the key it is on', () => {
    const of = (lang: 'en' | 'es', keys = {}) => { const g = model({ lang, opts: { keys } }); g.enterPath(['perf', 'perf.nos']); g.select(1); return g.desc(); };
    expect(of('en')).toBe('Bottle and flow. Refills slowly. Alt fires it.'); expect(of('es')).toBe('Botella y flujo. Se recarga despacio. Se dispara con Alt.');
    expect(of('en', { nos: ['KeyN'] })).toBe('Bottle and flow. Refills slowly. N fires it.'); expect(of('en', { nos: [] })).toBe('Bottle and flow. Refills slowly.');
  });
});
