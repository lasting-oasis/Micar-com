import path from 'node:path';
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { CRASH_MS, Driver, LEAN_STEPS, MAX_FRAME, MAX_FRAME_NET, STEP, refuelled, startFuel, townCollider, type DriveEvent, type DriveOpts } from './driver';
import { ARCHETYPES, FLEET_SPECS, STOCK_CFG, TUNE_DEF, specFor } from './data';
import { hashWalls, hitWalls, type Hull } from './contact';
import { hullFor } from './hull';
import { NO_INPUT, syncBody, type Input, type PerfCfg } from './physics';
import { readTrackSync, setTrackDir } from './strip/districtNode';
import { roadRoute, routePoint } from './strip/routes';
import { zoneGround, zoneRoads, zoneWalls } from './strip/zone';
import { axlesOf, standOn } from './surface';

setTrackDir(path.resolve(process.cwd(), 'public/strip/tracks'));

describe('Driver', () => {
  it('burns fuel at full throttle and coasts when empty', () => { const d = new Driver(ARCHETYPES.sedan, { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 }); let f = 100; for (let i = 0; i < 60 * 60; i++) d.stepFrame(1/60, { ...NO_INPUT, fwd: 1 }, { drift: false, fuel: () => f, burn: (b) => { f -= b; }, collide: () => 0 }); expect(f).toBeLessThan(100); expect(f).toBeGreaterThan(90); f = 0; const u0 = d.V.u; for (let i = 0; i < 60 * 5; i++) d.stepFrame(1/60, { ...NO_INPUT, fwd: 1 }, { drift: false, fuel: () => f, burn: () => {}, collide: () => 0 }); expect(d.V.u).toBeLessThan(u0); });
  it('a town box collider stops a 20 m/s car without launching it', () => { const col = townCollider([new THREE.Box3(new THREE.Vector3(-10, 0, 20), new THREE.Vector3(10, 10, 40))]); const d = new Driver(ARCHETYPES.sedan, { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 }); d.V.u = 20; d.V.vz = 20; for (let i = 0; i < 120; i++) d.stepFrame(1/60, NO_INPUT, { drift: false, fuel: () => 50, burn: () => {}, collide: col }); expect(Math.abs(d.V.u)).toBeLessThan(6); expect(d.V.z * 2).toBeLessThan(20.5); });
  it('pose converts to world units facing -Z', () => { const d = new Driver(ARCHETYPES.sedan, { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 3, z: 4, h: 0 }); expect(d.pose()).toEqual({ x: 6, y: 0, z: 8, rotY: Math.PI }); });

  // beyond the brief
  it('runs 120 Hz sub-steps and carries the remainder to the next frame', () => {
    const d = new Driver(ARCHETYPES.sedan, { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 });
    const o = { drift: false, fuel: () => 50, burn: () => {}, collide: () => 0 };
    let n = 0; for (let i = 0; i < 60; i++) n += d.stepFrame(1 / 60, NO_INPUT, o).steps;
    expect(n).toBeGreaterThanOrEqual(119); expect(n).toBeLessThanOrEqual(120);
  });
  it('passes a gear edge to one sub-step only', () => {
    const d = new Driver(ARCHETYPES.sedan, { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 });
    const seen: boolean[] = [];
    d.stepFrame(0.05, { ...NO_INPUT, manual: true, shiftUp: true }, { drift: false, fuel: () => 50, burn: () => {}, collide: () => 0, map: (I) => { seen.push(I.shiftUp); return I; } });
    expect(seen.filter(Boolean).length).toBe(1);
  });
  it('a race starts on a full tank in a rented, lent or test car, and on what is in it in your own', () => {
    expect(startFuel(37, true)).toBe(100); expect(startFuel(37, false)).toBe(37); expect(startFuel(0, false)).toBe(0);
  });
  it('fuel bought on the way is in the tank after a restart too: the run is taken back, the money is not', () => {
    expect(refuelled(6, 0, 100)).toBe(100); expect(refuelled(40, 10, 30)).toBe(60); expect(refuelled(100, 98, 100)).toBe(100); expect(refuelled(50, 60, 55)).toBe(50);
  });
  it('rebuild keeps the car where it is', () => {
    const d = new Driver(ARCHETYPES.sedan, { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 3, z: 4, h: 1 });
    const P0 = d.V.P; const perf = { ...STOCK_CFG.perf, engine: 3 as const };
    d.rebuild(ARCHETYPES.sedan, { cfg: { ...STOCK_CFG, perf }, tune: TUNE_DEF });
    expect(d.V.P).not.toBe(P0); expect(d.V.P.tqMul).toBeGreaterThan(P0.tqMul); expect([d.V.x, d.V.z, d.V.h]).toEqual([3, 4, 1]);
  });
  it('a frame says how fast the car slid along what it touched: the fastest of its steps, the last of them for .3 s after it has come off, and then nothing', () => {
    const d = new Driver(ARCHETYPES.sedan, { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 }), slid = [3, 9, 4]; let n = 0;
    const o: DriveOpts = { drift: false, fuel: () => 50, burn: () => {}, collide: (_V, T) => { T!.slide = Math.max(T!.slide, slid[n++] ?? 0); return 0; } }, next = (steps: number) => d.stepFrame(steps * STEP, NO_INPUT, o);
    expect(next(3)).toMatchObject({ steps: 3, scrape: 9, impact: 0 }); expect(next(3)).toMatchObject({ steps: 3, scrape: 4 }); expect(next(12).scrape).toBe(4); expect(next(12).scrape).toBe(4); expect(next(8).scrape).toBe(4); expect(next(3)).toMatchObject({ steps: 3, scrape: 0 });
    n = 1; expect(next(1).scrape).toBe(9); n = 3; d.place(0, 0, 0); expect(next(1).scrape).toBe(0); // put somewhere else: that wall is not here
    const wall = townCollider([new THREE.Box3(new THREE.Vector3(4, 0, -400), new THREE.Vector3(10, 10, 400))]), lean = (x: number) => { d.place(x, 0, 0); d.V.u = d.V.vz = 20; d.V.v = d.V.vx = .3; return { ...d.stepFrame(STEP, NO_INPUT, { ...o, collide: wall }) }; };
    const on = lean(2 - d.V.P.hull.hw), off = lean(0); expect(on.scrape).toBeGreaterThan(19); expect(on.impact).toBeLessThan(.4); expect(off).toMatchObject({ scrape: 0, impact: 0 }); // along a wall of the town: a scrape, and no crash
  });
  // a circuit's wall is pieces of three metres with a degree or two between them: the car is on it in half of its steps, and the sound broke off and came back up to six times a second
  it('leaning on the wall of a circuit is one scrape from the first touch to the last, and its joints are no crashes', () => {
    for (const [id, side, s0, steady] of [['monza', 1, 1984, true], ['monza', 1, 3427, true], ['monaco', -1, 2529, true], ['monaco', -1, 883, false], ['monaco', 1, 2255, false]] as const) for (const u of [18, 30]) for (const steer of [.05, .12]) {
      const zone = { kind: 'track', track: readTrackSync(id) } as const, R = zoneRoads(zone)[0], p = routePoint(roadRoute(R), s0), off = side * (R.width / 2 + 2), W = hashWalls(zoneWalls(zone)), G = zoneGround(zone), name = `${id}, ${side < 0 ? 'left' : 'right'} at ${s0} m, ${u} m/s, wheel ${steer}`;
      const d = new Driver(FLEET_SPECS.ronin, { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: p.x - p.tz * off, z: p.z + p.tx * off, h: Math.atan2(p.tx, p.tz) }), V = d.V, frames: { on: boolean; scrape: number; crash: number }[] = []; V.u = u; V.vx = p.tx * u; V.vz = p.tz * u; V.gear = 2;
      for (let i = 0; i < 60 * 4; i++) { let on = false; const r = d.stepFrame(1 / 60, { ...NO_INPUT, fwd: V.u < u ? 1 : .3, steer: side * steer }, { drift: false, fuel: () => 50, burn: () => {}, ground: Q => standOn(Q, G, axlesOf(Q.P)), collide: (Q, T) => { const h = hitWalls(Q, Q.P.hull, W, T); if (h > 0) { syncBody(Q); on = true; } return h; } }); frames.push({ on, scrape: r.scrape, crash: r.events.filter(e => e.kind === 'crash').length }); }
      const first = frames.findIndex(f => f.on), lean = frames.slice(first, frames.map(f => f.on).lastIndexOf(true) + 1), touches = lean.filter(f => f.on).length; expect(touches, name).toBeGreaterThan(20); expect(touches, name).toBeLessThan(lean.length); // on it and off it
      if (steady) expect(lean.filter(f => !(f.scrape > 5)).length, `${name}: frames without a sound in ${lean.length} of leaning`).toBe(0); expect(lean.slice(9).reduce((n, f) => n + f.crash, 0), `${name}: crashes after the first touch`).toBe(0);
    }
  });
  // the nose touches, and the tail comes round and hits: 4 or 5 m/s of it was neither heard nor felt, because it came within .3 s of the touch
  it('a knock is a crash whatever was touched just before it: only at a wall that has been leaned on for .3 s it takes 6 m/s', () => {
    const drive = (hits: Record<number, number>) => { const d = new Driver(ARCHETYPES.sedan, { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 }), told: number[] = []; for (let i = 0; i < 200; i++) if (d.stepFrame(STEP, NO_INPUT, { drift: false, fuel: () => 50, burn: () => {}, collide: (_, T) => { const v = hits[i] ?? 0; if (v > 0) T.slide = 10; return v; } }).events.some(e => e.kind === 'crash')) told.push(i); return told; };
    const lean = (from: number, to: number) => Object.fromEntries(Array.from({ length: Math.ceil((to - from) / 9) }, (_, k) => [from + 9 * k, .5]));
    expect(drive({ 20: .5, 32: 4 })).toEqual([32]); expect(drive({ 20: .5, 21: 5, 40: 4 })).toEqual([21, 40]); expect(drive({ ...lean(20, 50), 52: 4 })).toEqual([52]); expect(drive({ 20: .5, [20 + LEAN_STEPS]: 5 })).toEqual([20 + LEAN_STEPS]); // a touch, and the knock after it
    expect(drive({ ...lean(20, 90), 91: 5, 120: 3.5 })).toEqual([]); expect(drive({ ...lean(20, 90), 91: 6.5 })).toEqual([91]); expect(drive({ ...lean(20, 90), [84 + LEAN_STEPS]: 4 })).toEqual([84 + LEAN_STEPS]); // on it; and off it again
    // a car that slides along a straight wall with its tail out: the hardest it hits it in the first .3 s is told
    const W = hashWalls([[[0, -400], [0, 400]]]), deg = Math.PI / 180; let slaps = 0;
    for (const u of [20, 30, 42]) for (const at of [2, 4, 6]) for (const out of [10, 20, 30]) for (const steer of [-1, 0, 1]) {
      const h = -(at + out) * deg, d = new Driver(FLEET_SPECS.civet, { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 0, z: 0, h }), V = d.V, H = V.P.hull, hits: number[] = []; let told = 0;
      d.place(H.hl * Math.sin(-h) + H.hw * Math.cos(h) + .05, 0, h); V.vx = -Math.sin(at * deg) * u; V.vz = Math.cos(at * deg) * u; V.gear = 3; syncBody(V);
      for (let i = 0, first = Infinity; i < 120 && i < first + LEAN_STEPS; i++) { const r = d.stepFrame(STEP, { ...NO_INPUT, steer, fwd: 1 }, { drift: false, fuel: () => 50, burn: () => {}, collide: (Q, T) => { const v = hitWalls(Q, Q.P.hull, W, T); if (v > 0) syncBody(Q); return v; } }); if (r.impact > 0) { first = Math.min(first, i); hits.push(r.impact); } if (r.events.some(e => e.kind === 'crash')) told++; }
      if (!hits.length) continue; const most = Math.max(...hits); if (hits[0] < CRASH_MS && most > CRASH_MS) slaps++; expect(told > 0, `${u} m/s at ${at} degrees, tail ${out} out, wheel ${steer}: ${hits[0].toFixed(1)}, then up to ${most.toFixed(1)} m/s`).toBe(most > CRASH_MS);
    }
    expect(slaps).toBeGreaterThan(3);
  });
  it('the walls of the town stop each car at its own size', () => {
    const near = [new THREE.Box3(new THREE.Vector3(1.8, 0, -20), new THREE.Vector3(6, 10, 20)), new THREE.Box3(new THREE.Vector3(-20, 0, 4.2), new THREE.Vector3(20, 10, 8))].map(b => townCollider([b])); // 0.9 m beside it, 2.1 m ahead
    const met = (hull: Hull) => near.map((col, i) => { const d = new Driver({ ...ARCHETYPES.sedan, hull }, { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 }); d.V.vx = i ? 0 : 5; d.V.vz = i ? 5 : 0; return col(d.V) > 0; });
    expect(met(hullFor({ meshId: 'smart-fortwo' }))).toEqual([false, false]); expect(met(hullFor({ bodyStyle: 'truck' }))).toEqual([true, true]);
  });
  it('ignores empty and overhead boxes in the town', () => {
    const empty = new THREE.Box3(); const sign = new THREE.Box3(new THREE.Vector3(-10, 5, 0), new THREE.Vector3(10, 8, 40));
    const col = townCollider([empty, sign]);
    const d = new Driver(ARCHETYPES.sedan, { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 0, z: 5, h: 0 });
    expect(col(d.V)).toBe(0);
  });
  it('drives a car unknown to carSpecs (the body-style fallback)', () => {
    const d = new Driver(specFor({ make: 'Zz', model: 'Qq', bodyStyle: 'weird' }), { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 });
    for (let i = 0; i < 60; i++) d.stepFrame(1 / 60, { ...NO_INPUT, fwd: 1 }, { drift: false, fuel: () => 50, burn: () => {}, collide: () => 0 });
    expect(d.V.u).toBeGreaterThan(0);
  });
});

describe('time', () => {
  const OPTS: DriveOpts = { drift: false, fuel: () => 100, burn: () => {}, collide: () => 0 };
  const ronin = (perf: Partial<PerfCfg> = {}) => new Driver(FLEET_SPECS.ronin, { cfg: { ...STOCK_CFG, perf: { ...STOCK_CFG.perf, ...perf } }, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 });
  const RATES = [30, 60, 90, 120, 144, 165, 240];

  // the review: 15 frames a second drove 7.5 s in 10 s of real time
  it('keeps real time from 10 frames a second up', () => {
    for (const hz of [10, 12, 15, 20, 24, 30, 48, 60, 75, 120, 144, 165, 240, 360]) {
      const d = ronin(); let n = 0; for (let i = 0; i < hz * 10; i++) n += d.stepFrame(1 / hz, NO_INPUT, OPTS).steps;
      expect(Math.abs(n * STEP - 10), hz + ' Hz').toBeLessThanOrEqual(STEP + 1e-9); expect(d.lost, hz + ' Hz').toBe(0); expect(d.ticks).toBe(n);
    }
  });
  it('drives a tenth of a second of a longer frame, and counts the rest as lost', () => {
    const d = ronin(); const r = d.stepFrame(2, { ...NO_INPUT, fwd: 1 }, OPTS);
    expect(r.steps * STEP).toBeCloseTo(MAX_FRAME, 9); expect(r.lost).toBeCloseTo(2 - MAX_FRAME, 9); expect(d.lost).toBeCloseTo(2 - MAX_FRAME, 9);
    const n = d.stepFrame(1 / 60, NO_INPUT, OPTS); expect(n.steps).toBe(2); expect(n.lost).toBe(0); // and the next frame is an ordinary one
  });
  it('a race of people catches up on a longer stall, up to a quarter of a second', () => {
    const d = ronin(); const r = d.stepFrame(.24, NO_INPUT, { ...OPTS, maxFrame: MAX_FRAME_NET }); expect(r.steps * STEP + STEP).toBeGreaterThan(.24); expect(r.lost).toBe(0);
    const q = d.stepFrame(5, NO_INPUT, { ...OPTS, maxFrame: MAX_FRAME_NET }); expect(q.steps * STEP).toBeLessThanOrEqual(MAX_FRAME_NET + STEP); expect(q.lost).toBeCloseTo(5 - MAX_FRAME_NET, 9);
  });
  it('a clock that runs backwards or not at all drives nothing', () => { const d = ronin(); expect(d.stepFrame(-1, NO_INPUT, OPTS).steps).toBe(0); expect(d.stepFrame(0, NO_INPUT, OPTS).steps).toBe(0); expect(d.lost).toBe(0); });

  /** the same controls, by the driven clock, over any frames; every event with the step it belongs to, and when 400 m were done */
  const session = (d: Driver, frame: (i: number) => number, seconds = 24) => {
    const events: string[] = []; let tick = 0, home = 0, real = 0; const from = d.ticks;
    const map = (I: Input): Input => { const t = tick * STEP; I.fwd = t < 3.1 || (t >= 3.7 && t < 7.35) || t >= 8 ? 1 : 0; I.steer = Math.sin(t * 1.7) * .02; I.nos = t > 9 && t < 14; tick++; return I; };
    for (let i = 0; tick < seconds / STEP; i++) {
      const before = d.ticks, dt = frame(i); real += dt;
      const r = d.stepFrame(dt, NO_INPUT, { ...OPTS, map, after: V => { if (!home && Math.hypot(V.x, V.z) >= 400) home = d.ticks + 1; } });
      for (const e of r.events as DriveEvent[]) events.push(e.kind + '@' + (before - from + Math.round(e.at / STEP) + 1));
    }
    return { events: events.filter(e => +e.split('@')[1] <= seconds / STEP), home: home - from, real };
  };
  it('the same controls finish on the same step, with the same events, at every frame rate and through stalls that lose nothing', () => {
    const want = session(ronin({ turbo: 3, nos: 1 }), () => STEP);
    expect(want.home).toBeGreaterThan(0); expect(want.events.filter(e => e.startsWith('bov')).length).toBeGreaterThan(1); expect(want.events.filter(e => e.startsWith('nos')).length).toBe(1);
    for (const hz of RATES) {
      const a = session(ronin({ turbo: 3, nos: 1 }), () => 1 / hz); expect(a.events, hz + ' Hz').toEqual(want.events); expect(Math.abs(a.home - want.home)).toBeLessThanOrEqual(1);
      const b = session(ronin({ turbo: 3, nos: 1 }), i => (i % 37 === 20 ? .095 : 1 / hz)); expect(b.events, hz + ' Hz, stalls').toEqual(want.events); expect(Math.abs(b.home - want.home)).toBeLessThanOrEqual(1);
    }
  });
  // the review: at 30 frames a second the scene, looking once a frame for a timer above 0.38 s, saw 5 of 22 blow-offs
  it('every blow-off, gear change and nitrous shot is one event, whatever the frame rate', () => {
    for (const hz of RATES) {
      const d = ronin({ turbo: 3 }); let edges = 0, prior = 0, heard = 0;
      for (let i = 0; i < hz * 12; i++) {
        const r = d.stepFrame(1 / hz, NO_INPUT, { ...OPTS, map: I => { const t = d.ticks * STEP; I.fwd = t < 3.1 || (t >= 3.7 && t < 7.35) || (t >= 8 && t < 11.3) ? 1 : 0; return I; }, collide: V => { if (V.bov > prior) edges++; prior = V.bov; return 0; } });
        heard += r.events.filter(e => e.kind === 'bov').length;
      }
      expect(edges).toBeGreaterThan(2); expect(heard, hz + ' Hz').toBe(edges);
    }
  });
  it('tells a crash from a touch, with its speed and its place in the frame', () => {
    const d = ronin(); let n = 0; const r = d.stepFrame(.05, NO_INPUT, { ...OPTS, collide: () => (++n === 3 ? 9 : n === 5 ? 1 : 0) });
    expect(r.events).toEqual([{ kind: 'crash', at: 2 * STEP, v: 9 }]); expect(r.impact).toBe(9); expect(d.V.hit).toBe(9);
  });
  it('a crash is one event at every frame rate: a scrape does not repeat it, and another hit later is another', () => {
    for (const hz of RATES) {
      const d = ronin(); let crashes = 0;
      for (let i = 0; i < hz * 2; i++) crashes += d.stepFrame(1 / hz, NO_INPUT, { ...OPTS, collide: () => { const t = d.ticks; return (t >= 40 && t < 90) || t === 170 ? 6 : 0; } }).events.filter(e => e.kind === 'crash').length;
      expect(crashes, hz + ' Hz').toBe(2);
    }
  });
  it('the rules run after every step, told how far behind the frame\'s own moment it was', () => {
    const d = ronin(), behind: number[] = []; d.stepFrame(4 * STEP + .002, NO_INPUT, { ...OPTS, after: (_V, dt, b) => { expect(dt).toBe(STEP); behind.push(b); } });
    expect(behind.length).toBe(4); behind.forEach((b, i) => expect(b).toBeCloseTo(.002 + (3 - i) * STEP, 9));
  });
  it('a car put somewhere by the rules drives no more of that frame', () => {
    const d = ronin(); d.actions.shift(1); const r = d.stepFrame(.05, { ...NO_INPUT, manual: true }, { ...OPTS, after: V => { if (d.ticks === 2) { V.placed++; } } });
    expect(r.steps).toBe(2); expect(d.stepFrame(1 / 60, NO_INPUT, OPTS).steps).toBe(2);
  });
});

