import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { bendCue, bends, nextBend } from './bends';
import { CleanExits, STREETX_RULES } from './cleanExits';
import { newSlip, readSlip, EIGHTH, QUARTER, SIXTY_FT } from './dragSlip';
import { EventRunner, DRAG_LANES, type EventFx } from './events';
import { routeFor, TRACKS } from './district';
import { readTrackSync } from './districtNode';
import { buildRoute, routePoint } from './routes';
import { EVENTS, FLEET_SPECS, STOCK_CFG, TUNE_DEF, type EventDef } from '../data';
import { Driver, STEP } from '../driver';
import { NO_INPUT, type Input } from '../physics';
import maps from './circuitMaps.json';

beforeAll(() => { for (const t of TRACKS) readTrackSync(t.id); });
afterEach(() => vi.restoreAllMocks());
const ev = (id: string) => EVENTS.find(e => e.id === id)!;
type Fx = EventFx & { banners: string[]; sounds: string[] };
const stub = (): Fx => { const banners: string[] = [], sounds: string[] = []; return { banners, sounds, banner: t => { banners.push(t); }, sfx: n => { sounds.push(n); }, spawnRacerMesh: () => ({}), disposeMesh: () => {}, placeCp: () => {}, stage: () => 1, styleRating: () => 0 }; };

/** A drag driven through the real driving loop: full throttle from `press` seconds after the green (below 0: held through the count), shifts at 94 % of the redline (the rule of the reviewer's drag.csv). */
function drag(id: string, car: keyof typeof FLEET_SPECS, lane: number, fps: number, o: { press?: number; falseStart?: boolean; hold?: boolean } = {}) {
  vi.spyOn(Math, 'random').mockReturnValue(lane / 4 + .01);
  const d = new Driver(FLEET_SPECS[car], { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 }), V = d.V, fx = stub(), r = new EventRunner(V, [], fx, () => V.P); r.start(ev(id), { falseStart: o.falseStart }); const a = r.active!; expect(a.drag.lane).toBe(lane);
  let ticks = 0; const press = o.press ?? -1; // the pedal by race ticks: the same trace at every rate
  const opts = { drift: false, fuel: () => 100, burn: () => {}, map: (_: Input, dt: number) => { const t = a.state === 'count' ? -1 : ticks++ * STEP; const I = { ...NO_INPUT, manual: true, fwd: t >= press - 1e-9 ? 1 : 0, shiftUp: !o.hold && V.rpm >= V.P.redline * .94 && V.shift <= 0 }; return r.input(I, dt); }, collide: () => { r.postStep(STEP); return 0; } };
  for (let f = 0; f < 60 * fps && !a.results; f++) { const j = d.stepFrame(1 / fps, { ...NO_INPUT }, opts); r.update(j.steps * STEP); }
  return { a, fx, res: r.results()!, slip: readSlip(a.drag.slip, a.pFt, a.route.len) };
}

describe('a drag: the slip', () => {
  it('has the marks the strip has room for', () => {
    expect(newSlip(routeFor('royal_drag').len).marks.map(m => m.id)).toEqual(['ft60', 'eighth', 'trap']); // the quarter is its finish
    expect(newSlip(routeFor('mountain_drag').len).marks.map(m => m.id)).toEqual(['ft60', 'eighth', 'quarter', 'trap']);
    expect([SIXTY_FT, EIGHTH, QUARTER]).toEqual([60 * .3048, 220 * .9144, 440 * .9144].map(x => expect.closeTo(x, 9)));
  });
  it('reads the same in all four lanes, to the microsecond, for the driver and the computer cars', () => {
    for (const id of ['royal_drag', 'mountain_drag']) {
      const runs = DRAG_LANES.map((_, l) => drag(id, 'ronin', l, 60)), [first] = runs;
      expect(Object.values(first.slip).filter(x => x != null)).toHaveLength(id === 'royal_drag' ? 5 : 6);
      for (const q of runs) expect(q.slip).toEqual(first.slip);
    }
  });
  it('is one path one slip at 20, 30, 60, 120, 144 and 240 frames a second', () => {
    const base = drag('mountain_drag', 'tsubasa', 1, 120, { press: .21 });
    for (const fps of [20, 30, 60, 144, 240]) { const q = drag('mountain_drag', 'tsubasa', 1, fps, { press: .21 });
      for (const k of Object.keys(base.slip) as (keyof typeof base.slip)[]) expect(Math.abs(q.slip[k]! - base.slip[k]!), k + ' at ' + fps).toBeLessThan(1e-4);
      expect(q.a.drag.ai.map(o => [o.ft, o.rt]), 'the computer cars at ' + fps).toEqual(base.a.drag.ai.map(o => [o.ft, o.rt])); }
  });
  it('splits the time from the green into the reaction and the elapsed time', () => {
    const late = drag('royal_drag', 'ronin', 1, 60, { press: .25 }), held = drag('royal_drag', 'ronin', 1, 60);
    expect(late.slip.rt).toBeCloseTo(.25, 2); expect(late.slip.et! + late.slip.rt!).toBeCloseTo(late.a.pFt!, 6);
    expect(held.slip.rt).toBe(0); expect(held.slip.et).toBe(held.a.pFt);
    expect(Math.abs(late.slip.et! - held.slip.et!)).toBeLessThan(.03); // the launch itself is the same car
    expect(late.res.list.every(p => p.rt != null)).toBe(true); expect(late.res.slip).toBe(late.a.drag.slip);
    for (const o of late.a.drag.ai) { expect(o.rt!).toBeGreaterThanOrEqual(.15 - STEP); expect(o.rt!).toBeLessThan(.56); }
  });
  it("reads the reviewer's quarter and half mile, and calls the eighth and the quarter", () => {
    const q = drag('royal_drag', 'ronin', 0, 60), h = drag('mountain_drag', 'ronin', 0, 60);
    expect(q.slip.et).toBeCloseTo(14.788, 2); expect(h.slip.et).toBeCloseTo(23.094, 2);
    expect(q.slip.eighth).toBeCloseTo(9.719, 2); expect(q.slip.ft60).toBeCloseTo(2.586, 2); expect(h.slip.quarter).toBeCloseTo(14.795, 2);
    expect(q.slip.trap! / .44704).toBeCloseTo(96.6, 0); // mph
    expect(h.fx.banners.filter(b => / mile · /.test(b))).toEqual(['1/8 mile · 9.72', '1/4 mile · 14.80']);
  });
});

describe('a drag: false starts', () => {
  it('off (as today): the throttle may be held through the count', () => { const q = drag('royal_drag', 'ronin', 2, 60); expect(q.res.outcome).toBe('finished'); expect(q.a.falseStart).toBe(false); });
  it('on: a throttle down at the green is a false start, with no time, no best and no guesses about the others', () => {
    const q = drag('royal_drag', 'ronin', 2, 60, { falseStart: true });
    expect(q.res).toMatchObject({ outcome: 'failed', why: 'foul', failed: 'False start', time: null });
    expect(q.res.list.map(p => p.ft ?? null)).toEqual([null, null, null, null]);
    expect(q.res.pos).toBe(4); expect(q.res.list[3].me).toBe(true); // not first of four without a time
  });
  it('on: a throttle that goes down on the green or after it is a clean start', () => {
    for (const press of [0, .1]) expect(drag('royal_drag', 'ronin', 2, 60, { falseStart: true, press }).res.outcome, String(press)).toBe('finished');
  });
  it('never applies to a challenge or to another event', () => {
    const V = new Driver(FLEET_SPECS.ronin, { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 }).V, r = new EventRunner(V, [], stub(), () => V.P);
    r.start(ev('royal_drag'), { falseStart: true, net: { slot: 0, others: [], goAt: () => null, now: () => 0 } }); expect(r.active!.falseStart).toBe(false);
    r.start(ev('harbour_gp'), { falseStart: true }); expect(r.active!.falseStart).toBe(false);
  });
  it('an engine that goes in the very step that reaches the line is a blown engine, and no finish', () => {
    const at = (blown: boolean) => { const d = new Driver(FLEET_SPECS.ronin, { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 }), r = new EventRunner(d.V, [], stub(), () => d.V.P); r.start(ev('royal_drag'), { slot: 1 }); const a = r.active!; while (a.state === 'count') { r.postStep(STEP); r.update(STEP); }
      const { fwd, p0 } = a.drag, go = (s: number, over = 0) => { d.V.x = p0!.x + fwd[0] * s + a.drag.right[0] * -2; d.V.z = p0!.z + fwd[1] * s + a.drag.right[1] * -2; d.V.u = 50; d.V.overRev = over; r.postStep(STEP); r.update(STEP); };
      for (let s = 0; s < a.route.len - .2; s += 50 * STEP) go(s); expect(a.state).toBe('race'); go(a.route.len + .2, blown ? 1.6 : 0); return [a.state, a.outcome, a.pFt !== null]; };
    expect(at(false)).toEqual(['done', 'finished', true]); expect(at(true)).toEqual(['done', 'failed', false]);
  });
  it('the line and a blown engine are told apart by the tick, whatever the frame rate', () => {
    const got = [30, 60, 120].map(fps => { const q = drag('royal_drag', 'ronin', 1, fps, { hold: true }); return [q.res.outcome, q.res.why, q.a.pFt]; });
    for (const g of got) expect(g).toEqual(got[0]); expect(got[0].slice(0, 2)).toEqual(['failed', 'engine']);
  });
});

describe('the bends of a route', () => {
  it('are the corners the race menu numbers, on every circuit and every sprint', () => {
    for (const e of EVENTS) { const n = bends(routeFor(e.id)).length; if (e.type === 'drag') expect(n, e.id).toBe(0); else if (e.type !== 'drift') expect(n, e.id).toBe(maps.circuits[e.track as keyof typeof maps.circuits].corners.length); }
  });
  it('turn right when the car has to steer right: + is right', () => {
    const arc = (g: number) => buildRoute([[0, 0], ...Array.from({ length: 21 }, (_, i): [number, number] => [0, 3 * i + 3]), ...Array.from({ length: 30 }, (_, i): [number, number] => { const h = (i + 1) * 3 / 40; return [g * 40 * (1 - Math.cos(h)), 63 + 40 * Math.sin(h)]; })], false);
    expect(bends(arc(1)).map(b => Math.sign(b.turn))).toEqual([-1]); expect(bends(arc(-1)).map(b => Math.sign(b.turn))).toEqual([1]); // +x is the driver's left when they look along +z
    expect(bends(arc(1))[0].r).toBeGreaterThan(35); expect(bends(arc(1))[0].r).toBeLessThan(50);
  });
  it('nextBend counts down to the bend, is 0 in it, turns to the next at its sharpest point, and says nothing past the last one of a sprint', () => {
    const r = routeFor('lagoons_sprint'), l = bends(r), b = l[2];
    expect(nextBend(r, b.a - 40)).toMatchObject({ n: 3, bend: b, d: expect.closeTo(40, 6) }); expect(nextBend(r, (b.a + b.s) / 2)).toMatchObject({ n: 3, d: 0 }); expect(nextBend(r, b.s + .01)).toMatchObject({ n: 4 });
    expect(nextBend(r, l[l.length - 1].s + 1)).toBeNull(); expect(nextBend(routeFor('royal_drag'), 0)).toBeNull();
    const h = routeFor('harbour_x'), H = bends(h); expect(nextBend(h, h.len - 1)).toMatchObject({ n: 1, d: expect.closeTo(H[0].a + 1, 6) }); expect(nextBend(h, 2 * h.len + H[4].a - 10)).toMatchObject({ n: 5, d: expect.closeTo(10, 6) });
  });
  it('the cue has a word for each kind of bend, and every sprint has all three', () => {
    for (const e of EVENTS.filter(x => x.type === 'sprint')) { const r = routeFor(e.id), q = bends(r).map(b => bendCue(r, b.s - .01)!);
      expect(new Set(q.map(x => x.word)).size, e.id).toBe(3); expect(new Set(q.map(x => x.right)).size, e.id).toBe(2);
      bends(r).forEach((b, i) => { expect(q[i].right).toBe(b.turn > 0); expect(q[i].word).toBe(b.r <= 40 ? 'tight' : b.r <= 90 ? 'bend' : 'fast'); }); }
  });
});

describe('Street X: clean exits', () => {
  const B = [{ a: 100, s: 130, b: 160, r: 30, turn: 1 }, { a: 170, s: 200, b: 240, r: 30, turn: -1 }];
  it('an exit runs from the sharpest point to 20 m past the bend, or to the next bend', () => {
    const x = new CleanExits(B, 500, 2, 5); const got: string[] = [];
    for (let s = 0; s <= 1000; s += 1) { const k = x.step(s, 0, 0); if (k != null) got.push(s + ':' + k); }
    expect(got).toEqual(['170:true', '260:true', '670:true', '760:true']); expect([x.clean, x.done, x.of]).toEqual([4, 4, 4]);
  });
  it('a wheel off the tarmac or a touch in the exit costs it; the way in does not', () => {
    const run = (off: (s: number) => number, hit: (s: number) => number) => { const x = new CleanExits(B, 500, 1, 5); for (let s = 0; s <= 500; s += 1) x.step(s, off(s), hit(s)); return x.clean; };
    expect(run(s => s > 100 && s < 129 ? 8 : 0, () => 0)).toBe(2); expect(run(s => s === 150 ? -5.1 : 0, () => 0)).toBe(1); expect(run(() => 0, s => s === 210 ? 1.5 : 0)).toBe(1); expect(run(() => 4.9, () => 1)).toBe(2);
  });
  it('have a number of their own: whoever changes what a clean exit is puts STREETX_RULES one up', () => { // (it is in the record's stamp, as a drift's is: drift.test.ts)
    const run = (off: number, hit: number) => { const x = new CleanExits(B, 500, 1, 5), ends: number[] = []; for (let s = 0; s <= 500; s += .5) if (x.step(s, off, hit) != null) ends.push(s); return { ends, clean: x.clean }; };
    const now = { rules: STREETX_RULES, ends: run(0, 0).ends, off: [4.9, 5, 5.1].map(o => run(-o, 0).clean), touch: [.99, 1, 1.01].map(h => run(0, h).clean) };
    expect(now, 'another exit is clean now: raise STREETX_RULES in cleanExits.ts, then write the new figures here').toEqual({ rules: 2, ends: [170, 260], off: [2, 2, 0], touch: [2, 2, 0] });
  });
  it('one step over a whole bend still counts it, once', () => { const x = new CleanExits(B, 500, 1, 5); x.step(90, 0, 0); expect(x.step(300, 0, 0)).toBe(true); expect(x.step(300, 0, 0)).toBe(true); expect(x.step(400, 0, 0)).toBeNull(); expect(x.done).toBe(2); });
  it('one drive, one count at 20, 30, 60 and 120 frames a second', () => {
    const run = (hz: number) => {
      const d = new Driver(FLEET_SPECS.ronin, { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 }), r = new EventRunner(d.V, [], stub(), () => d.V.P); r.start(ev('harbour_x')); const a = r.active!; for (const R of a.racers) R.done = true;
      while (a.state === 'count') r.update(1 / 60);
      let tick = 0, acc = 0; // weaving 5.3 m either side of the middle: some exits stay on the 10 m of tarmac, some do not
      for (let f = 0; f < 400 * hz && a.state === 'race'; f++) { let n = 0; for (acc += 1 / hz; acc >= STEP - 1e-9 && n < 6; n++) { acc -= STEP; const s = 40 * ++tick * STEP, p = routePoint(a.route, s), o = 5.3 * Math.sin(s / 17); d.V.x = p.x - p.tz * o; d.V.z = p.z + p.tx * o; r.postStep(STEP); } r.update(n * STEP); }
      return [a.state, a.exits!.clean, a.exits!.done];
    };
    const base = run(120); expect(base[0]).toBe('done'); expect(base[2]).toBe(54); expect(base[1]).toBeGreaterThan(5); expect(base[1]).toBeLessThan(49);
    for (const hz of [20, 30, 60]) expect(run(hz)).toEqual(base);
  });
  it('the runner counts them, and the nitrous stays shut', () => {
    const d = new Driver(FLEET_SPECS.ronin, { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 }), r = new EventRunner(d.V, [], stub(), () => d.V.P); r.start(ev('drylagoon_x')); const a = r.active!; for (const R of a.racers) R.done = true;
    while (a.state === 'count') r.update(1 / 60);
    expect(r.input({ ...NO_INPUT, fwd: 1, nos: true }, STEP).nos).toBe(false);
    for (let s = a.pS; s <= a.target + 4 && a.state === 'race'; s += 2) { const p = routePoint(a.route, s); d.V.x = p.x; d.V.z = p.z; d.V.h = Math.atan2(p.tx, p.tz); d.V.u = 0; r.update(1 / 60); }
    expect(a.state).toBe('done'); expect(r.results()!.exits).toEqual({ clean: 20, of: 20 });
    r.start(ev('harbour_gp')); expect(r.active!.exits).toBeNull(); while (r.active!.state === 'count') r.update(1 / 60); expect(r.input({ ...NO_INPUT, nos: true }, STEP).nos).toBe(true);
  });
});

describe('a sprint: splits', () => {
  it('calls each third with the gap to the best rival there, and the card has them', () => {
    const d = new Driver(FLEET_SPECS.ronin, { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 }), fx = stub(), r = new EventRunner(d.V, [], fx, () => d.V.P), e: EventDef = ev('lagoons_sprint'); r.start(e); const a = r.active!, L = a.route.len;
    a.racers.forEach((R, i) => { R.done = true; a.timing!.step(R.key!, 0, 0); if (i === 0) { a.timing!.step(R.key!, L / 3 + 1, 30); a.timing!.step(R.key!, 2 * L / 3 + 1, 80); } });
    while (a.state === 'count') r.update(1 / 60);
    const v = L / 120; for (let t = 0; t < 119; t += 1 / 60) { const p = routePoint(a.route, v * t); d.V.x = p.x; d.V.z = p.z; d.V.h = Math.atan2(p.tx, p.tz); d.V.u = v; r.update(1 / 60); }
    const said = fx.banners.filter(b => b.startsWith('Split')); expect(said).toHaveLength(2);
    expect(said[0]).toMatch(/^Split 1 · 40\.\d\d · \+10\.\d\d$/); expect(said[1]).toMatch(/^Split 2 · 1:20\.\d\d · \+0\.\d\d$/);
    expect(r.results()!.splits!.map(x => Math.round(x!))).toEqual([40, 80]);
  });
});
