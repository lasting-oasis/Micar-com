import { beforeAll, describe, expect, it } from 'vitest';
import { STOCK_CFG, TUNE_DEF, driveSpecFor } from '../data';
import { Driver } from '../driver';
import { field, grid, H, until, type Seat } from '../lab/field';
import { LabWorld } from '../lab/race';
import { makeVehicle, NO_INPUT, startVehicle } from '../physics';
import { makeAI, type AI } from '../strip/ai';
import { sample, spot } from '../strip/course';
import { TRACKS } from '../strip/district';
import { readTrackSync, setTrackDir } from '../strip/districtNode';
import { CoreDriver } from './driver';
import { loadCore, ridesOf } from './index';
import type { CoreCar } from './model';

beforeAll(() => { setTrackDir('public/strip/tracks'); for (const t of TRACKS) readTrackSync(t.id); });
const camry = { make: 'Toyota', model: 'Camry', bodyStyle: 'sedan' }, ronin = { make: 'Ronin', model: 'GT', rental: true }, truck = { make: 'Ford', model: 'F-150', bodyStyle: 'truck' }, tesla = { make: 'Tezla', model: 'Modell S', bodyStyle: 'sedan' };
const carOf = (car: CoreCar, perf = STOCK_CFG.perf) => new CoreDriver(car, driveSpecFor(car), { cfg: { ...STOCK_CFG, perf }, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 });
const on = (car: CoreCar, id: string, seed: number, who: Seat[]) => field(id, seed, who, undefined, carOf(car).rides);

describe('the rivals on the physics core', () => {
  it('are given one only when the player\'s car is on it', async () => {
    await loadCore(); const d = carOf(camry); expect(ridesOf(d)).toBe(d.rides); expect(ridesOf(null)).toBeNull();
    expect(ridesOf(new Driver(driveSpecFor(ronin), { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 }))).toBeNull();
  });
  it('drive the player\'s car and build, on its own tyres and brakes, with the stage\'s power and nobody\'s bottle', () => {
    const me = carOf(ronin, { ...STOCK_CFG.perf, engine: 2, tires: 3, nos: 2 }), stock = carOf(ronin), R = me.rides.rival(1.1).V.P; expect(R.mu).toBeCloseTo(stock.V.P.mu, 6); expect(me.V.P.mu).toBeGreaterThan(R.mu + .05);
    expect(R.peakT / me.V.P.peakT).toBeCloseTo(1.1, 1); expect(R.nos.cap).toBe(0); expect(me.V.P.nos.cap).toBeGreaterThan(0); expect(me.rides.drag(1).V.P.nos.cap).toBeCloseTo(me.V.P.nos.cap, 6); expect(me.rides.drag(1).V.P.mu).toBeCloseTo(me.V.P.mu, 6);
  });
  for (const [name, car] of Object.entries({ camry, truck, tesla })) it(`stay on the road and off the walls, and are quicker the higher the stage: ${name}`, () => {
    for (const id of ['harbour_gp', 'drylagoon_x']) { const mean = [1, 3, 5].map(stage => {
      const w = on(car, id, 3, grid(stage)); let off = 0; const at = until(w, w.route.len, 300, M => { if (Math.abs(M.o) > w.c.half) off += H; });
      expect(at.every(x => x > 0), id).toBe(true); expect(off, `${id} ${stage}`).toBeLessThan(1); for (const M of w.cars) { expect(M.resets, id).toBe(0); expect(M.hits, id).toBeLessThan(10); } return at.reduce((a, b) => a + b) / 3; });
    expect(mean[1], id).toBeLessThan(mean[0] - 3); expect(mean[2], id).toBeLessThan(mean[1] - 3); }
  }, 60_000);
  it('race the same race for the same seed, to the last bit', () => {
    const run = (seed: number) => { const w = on(camry, 'harbour_gp', seed, grid(3)); for (let i = 0; i < 120 * 30; i++) w.step(); return w.cars.flatMap(M => [M.V.x, M.V.z, M.V.u, M.V.w]); };
    expect(run(5)).toEqual(run(5)); expect(run(6)).not.toEqual(run(5));
  }, 30_000);
  // (Measured with sixteen seeds, 160 races: 111 got by. It was 101 when stability control braked against the steering aid; one seed alone then had all ten by, others four.)
  it('get by a slower car within two laps, more often than not', () => {
    const stuck: string[] = []; let n = 0;
    for (const id of ['drylagoon_x', 'royal_gp', 'lagoons_gp', 'eifel_gp', 'ardennes_gp']) for (const stage of [3, 5]) for (const seed of [31, 32, 33]) { const w = on(camry, id, seed, [{ stage, s0: 0, o: 0 }, { stage: stage - 1, s0: 15, o: 0 }]), [A, B] = w.list; let led = 0;
      while (led < 3 && Math.max(A.s, B.s) < w.route.len * 2) { w.step(); led = A.s > B.s + 6 ? led + H : 0; } n++; if (led < 3) stuck.push(`${id} ${stage} (${seed})`); }
    expect(n).toBe(30); expect(stuck.length, stuck.join(', ')).toBeLessThan(15);
  }, 90_000);
  it('go round a car that has stopped on the road, and drive on when one is knocked', () => {
    const w = on(truck, 'royal_gp', 7, grid(3)), V = makeVehicle(carOf(truck).V.P), at = { x: 0, z: 0 }, near = [9, 9, 9]; spot(w.pack.c, 400, 0, at); startVehicle(V, at.x, at.z, Math.atan2(sample(w.c, w.c.tx, 400), sample(w.c, w.c.tz, 400))); let t = 0;
    for (; t < 60 && !w.list.every(A => A.s > 460); t += H) { w.step({ V, s: 400 }); w.list.forEach((A, i) => { near[i] = Math.min(near[i], Math.hypot(A.x - at.x, A.z - at.z)); }); } expect(t).toBeLessThan(60); expect(Math.min(...near)).toBeGreaterThan(1.9);
    const A = w.list[0], s = A.s; A.sx = 3; A.v *= .7; for (let i = 0; i < 600; i++) w.step(); expect(A.s).toBeGreaterThan(s + 60);
  }, 30_000);
  it('tow the car behind them, and it them; with the race over nobody is towed', () => {
    const me = carOf(camry), a = me.rides.rival(1), b = me.rides.rival(1); const V = [me.V, a.V, b.V]; V.forEach((v, i) => { startVehicle(v, i === 2 ? 5 : 0, i * 12, 0); });
    for (const d of [a, b]) d.step(d.V, NO_INPUT, H); me.subStep(NO_INPUT, false, false); for (const v of V) { v.u = 40; v.vz = 40; } for (const d of [a, b]) d.step(d.V, NO_INPUT, H); me.subStep(NO_INPUT, false, false);
    me.rides.tow(); expect(me.s.draft).toBeGreaterThan(.5); expect((a as unknown as { d: CoreDriver }).d.s.draft).toBe(0); me.rides.start(); expect(me.s.draft).toBe(0);
  });
  it('the player is towed by whoever is ahead: a person online, the traffic, an outrun\'s rival; not by a parked car, one coming the other way, or a rival counted twice', () => {
    const me = carOf(camry); startVehicle(me.V, 0, 0, 0); me.subStep(NO_INPUT, false, false); me.V.u = me.V.vz = 40; me.subStep(NO_INPUT, false, false);
    const tow = (o: Partial<AI> & { remote?: boolean }): number => { me.rides.wake([makeAI({ z: 9, v: 38, ...o })]); return me.s.draft; };
    for (const kind of ['traffic', 'rival'] as const) expect(tow({ kind }), kind).toBeGreaterThan(.5);
    expect(tow({ kind: 'racer', remote: true })).toBeGreaterThan(.5); expect(tow({ kind: 'racer' })).toBe(0);
    expect(tow({ parked: true })).toBe(0); expect(tow({ h: Math.PI })).toBe(0); expect(tow({ x: 6 })).toBe(0); expect(tow({ z: -9 })).toBe(0); expect(tow({ v: 0 })).toBe(0);
    tow({}); me.rides.wake([]); expect(me.s.draft).toBe(0); // it has turned off: the tow goes with it
  });
  it('the Strip passes them on in every step', () => {
    const w = new LabWorld({ event: 'royal_gp', seed: 7, stage: 3, core: camry }), seen: number[] = [], D = (w as unknown as { D: CoreDriver }).D, was = D.rides.wake.bind(D.rides); D.rides.wake = all => { seen.push(all.length); was(all); };
    w.S.tick(H); expect(seen).toHaveLength(1); expect(seen[0]).toBeGreaterThan(0);
  });
});

describe('whole races against them', () => {
  const race = (car: CoreCar, event: string, frame: number, stage = 3) => { const w = new LabWorld({ event, seed: 7, stage, core: car }); w.pilot(); return w.finish(400, frame); };
  const told = (w: LabWorld) => JSON.stringify([w.doneAt, w.results.map(r => [r.pos, r.failed, r.time, r.list.map(p => [p.name, p.ft])])]);
  it('a race and a drag end on the same digit at 30 and at 144 frames a second', () => { for (const e of ['lagoons_sprint', 'royal_drag']) { const a = race(camry, e, 1 / 30); expect(a.results, e).toHaveLength(1); expect(told(race(camry, e, 1 / 144)), e).toBe(told(a)); } }, 60_000);
  it('a drag is a race of equals: the three of them home within a few tenths of what the car itself does, after a reaction of their own', () => {
    for (const car of [camry, ronin, tesla]) { const w = new LabWorld({ event: 'royal_drag', seed: 7, stage: 3, core: car }); w.hands = () => ({ ...NO_INPUT, fwd: 1 }); w.finish(60, 1 / 60); const r = w.results[0], ai = w.S.runner.active!.drag.ai; expect(r.failed, car.model).toBeNull(); expect(ai).toHaveLength(3);
      for (const o of ai) { expect(o.ride, car.model).toBeTruthy(); expect(o.rt!).toBeGreaterThan(.14); expect(o.rt!).toBeLessThan(.56); expect(Math.abs((o.ft! - o.rt!) - (r.time! - (r.list.find(p => p.name === 'You')!.rt ?? 0))) / r.time!, `${car.model} ${o.ft} ${r.time}`).toBeLessThan(.08); } }
  }, 60_000);
});
