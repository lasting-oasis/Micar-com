// The warm-up and the first lap: driven here with the game's own cars, by a driver who only looks where it is going.
import { describe, expect, it } from 'vitest';
import { FLEET_SPECS, STOCK_CFG, TUNE_DEF } from '../data';
import { STEP } from '../driver';
import { carParams, makeVehicle, NO_INPUT, resetVehicle, stepVehicle, type Vehicle } from '../physics';
import { HUB, RENTAL, SPAWN, TRACKS, type Pt } from './district';
import { FENCES, GATE, NEAR_M, onApron, planRoute, segDist, SOLIDS, startNav, stepNav } from './nav';
import { nearestRoadPoint } from './routes';
import { tripLine } from './traffic';
import { CONES, LAP, leftWarmup, resultOf, startWarmup, stepWarmup, WARM, wayOn, type Warmup, type WarmNote } from './warmup';

const far = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]), { START, BOX, GATES } = WARM;
const make = (id: keyof typeof FLEET_SPECS) => { const V = makeVehicle(carParams(FLEET_SPECS[id], STOCK_CFG.perf, TUNE_DEF)); resetVehicle(V, START.x, START.z, START.h); return V; };
/** the way after the box: round to the first gate, between the cones, home */
const WAY: Pt[] = [[-95, 106], [-101, 115], [-110, 118], [-118, 113], [-122, 105], ...GATES.map((g): Pt => [g[0], g[1]]), [-118, 16], [-108, 10], [START.x, START.z]];
function drive(V: Vehicle, calm: { gas: number; brake: number; v: number; wait: number }, o: { late?: number; wide?: boolean; led?: boolean } = {}): { w: Warmup; notes: WarmNote[]; gear: number; top: number; strays: number } {
  const w = startWarmup(), notes: WarmNote[] = [], home: Pt = [START.x, START.z]; let k = 0, gear = 1, top = 0, still = 0, strays = 0, nav: ReturnType<typeof startNav> | null = null;
  for (let i = 0; i < 120 / STEP && w.stage !== 'done'; i++) {
    let to: Pt = [BOX.x, 200], fwd = 0, back = 0;
    if (w.stage === 'launch') fwd = calm.gas;
    else if (w.stage === 'brake') { const stop = BOX.z + (o.late ?? 0) - V.z; if (w.over) { back = V.u > .1 ? 1 : .5; to = [BOX.x, V.z + 50]; } else if (V.u * V.u / (2 * calm.brake) > stop - 1) back = .9; else if (V.u < 4) fwd = .4; }
    else { still += STEP; if (still > calm.wait) { const by = (q: Pt) => (q[0] - V.x) * Math.sin(V.h) + (q[1] - V.z) * Math.cos(V.h) < 0; while (k < WAY.length - 1 && (far([V.x, V.z], WAY[k]) < 5 || (k > 3 && by(WAY[k])))) k++; to = o.wide && k > 5 && k < 9 ? [WAY[k][0] - 9, WAY[k][1]] : WAY[k]; if (o.led) { nav ??= startNav(V.x, V.z, home, wayOn(w, V)); const r = stepNav(nav, V.x, V.z, V.u, STEP); if (r === 'new') { strays++; nav = startNav(V.x, V.z, home, wayOn(w, V)); } to = r === 'there' ? home : nav.aim; } if (V.u < calm.v) fwd = .5; else if (V.u > calm.v + 1.5) back = .5; } }
    const t = Math.atan2(to[0] - V.x, to[1] - V.z) - V.h, e = Math.atan2(Math.sin(t), Math.cos(t)), rev = V.u < -.1 ? -1 : 1;
    stepVehicle(V, { ...NO_INPUT, steer: Math.max(-1, Math.min(1, -e * 2 * rev)), fwd, back }, STEP, false); gear = Math.max(gear, V.gear); top = Math.max(top, V.u);
    const n = stepWarmup(w, V, STEP); if (n && n !== 'cone') notes.push(n);
  }
  return { w, notes, gear, top, strays };
}
const CARS = Object.keys(FLEET_SPECS) as (keyof typeof FLEET_SPECS)[], NEW = { gas: .6, brake: 4, v: 5, wait: 2 }, QUICK = { gas: 1, brake: 8, v: 10, wait: .3 };

describe('the warm-up', () => {
  it('stands on empty ground: clear of the fence, of all that stands there, of the portals\' rings, the rental bay and the traffic\'s aisles', () => {
    const lines = TRACKS.flatMap(a => TRACKS.filter(b => b !== a).map(b => tripLine(a.id, b.id, 1, 1).line.pts.filter(p => onApron(p[0], p[1])))).flat();
    for (const p of [...CONES, ...WAY, [START.x, START.z] as Pt]) {
      expect(Math.min(...[...FENCES, ...SOLIDS].map(([ax, az, bx, bz, r]) => segDist(p[0], p[1], ax, az, bx, bz) - r)), String(p)).toBeGreaterThan(5);
      for (const q of Object.values(HUB.portals)) expect(far(p, q)).toBeGreaterThan(NEAR_M + 25); expect(far(p, [RENTAL.bay.x, RENTAL.bay.z])).toBeGreaterThan(8);
      expect(Math.min(...lines.map(q => far(p, q))), String(p)).toBeGreaterThan(20); expect(leftWarmup({ x: p[0], z: p[1] })).toBe(false);
    }
    for (const from of [[RENTAL.bay.x, RENTAL.bay.z], [SPAWN.x, SPAWN.z]] as Pt[]) expect(planRoute(from, [START.x, START.z]).length).toBeGreaterThan(1);
    expect(leftWarmup({ x: 0, z: 30 })).toBe(true);
  });
  it.each(CARS)('every rental does all of it: %s, the careful way of a new driver in 40 to 60 s, briskly in about half a minute, with a shift up and a stop in the box', id => {
    const a = drive(make(id), NEW), b = drive(make(id), QUICK);
    for (const r of [a, b]) { expect(r.notes).toEqual(['brake', 'slalom', 'home', 'done']); expect(r.gear).toBeGreaterThanOrEqual(2); expect(r.w.down.size).toBe(0); expect(r.w.missed).toBe(0); expect(r.w.line.length).toBeCloseTo(r.w.t / WARM.STEP_S, -1); }
    expect(a.w.t).toBeGreaterThan(40); expect(a.w.t).toBeLessThan(60); expect(b.w.t).toBeLessThan(35); expect(b.w.t).toBeGreaterThan(20);
  });
  it('past the box: told once, and it counts after backing up into it; a stop beside it does not', () => {
    const r = drive(make('ronin'), NEW, { late: 14 }); expect(r.notes).toEqual(['brake', 'over', 'slalom', 'home', 'done']);
    const w = startWarmup(); stepWarmup(w, { x: -95, z: 70, h: 0, u: 10 }, STEP); expect(stepWarmup(w, { x: -95 + BOX.w / 2 + 2, z: BOX.z, h: 0, u: 0 }, STEP)).toBeNull(); expect(stepWarmup(w, { x: -95, z: BOX.z, h: 0, u: 2 }, STEP)).toBeNull(); expect(stepWarmup(w, { x: -95, z: BOX.z, h: 0, u: 0 }, STEP)).toBe('slalom');
  });
  it('after the box the arrow alone brings a driver round, through every gate and home; whoever strays is led to the next one left', () => {
    for (const v of [4, 7]) for (const id of CARS) { const r = drive(make(id), { ...NEW, v }, { led: true }); expect(r.notes, id).toEqual(['brake', 'slalom', 'home', 'done']); expect([r.w.missed, r.w.down.size, r.strays], id + ' at ' + v).toEqual([0, 0, 0]); expect(r.w.t).toBeLessThan(60); }
    const way = wayOn({ gate: 0 }, { x: -95, z: 96 }); for (const g of GATES) expect(Math.min(...way.slice(1).map((q, i) => segDist(g[0], g[1], way[i][0], way[i][1], q[0], q[1])))).toBeLessThan(.01); for (const c of CONES) expect(Math.min(...way.slice(1).map((q, i) => segDist(c[0], c[1], way[i][0], way[i][1], q[0], q[1])))).toBeGreaterThan(1.9);
    expect(wayOn({ gate: 3 }, { x: -100, z: 60 }).slice(0, 2)).toEqual([[-100, 60], [GATES[3][0], GATES[3][1] + 3]]); expect(wayOn({ gate: 0 }, { x: -112, z: 116 })[1]).toEqual([-110, 118]); // not back to where the turn began
  });
  it('a missed gate is counted and does not hold anyone up; a cone falls once', () => {
    const r = drive(make('ronin'), NEW, { wide: true }); expect(r.notes[r.notes.length - 1]).toBe('done'); expect(r.w.missed).toBeGreaterThan(1);
    const w = startWarmup(), c = CONES[0], V = { x: c[0], z: c[1], h: 0, u: 5 }; expect(stepWarmup(w, V, STEP)).toBe('cone'); expect(stepWarmup(w, V, STEP)).toBeNull(); expect(resultOf(w).cones).toBe(1);
  });
  it('the clock starts with the car, not with the driver\'s reading', () => { const w = startWarmup(), V = { x: START.x, z: START.z, h: 0, u: 0 }; for (let i = 0; i < 600; i++) stepWarmup(w, V, STEP); expect(w.t).toBe(0); V.z += 1; stepWarmup(w, V, STEP); expect(w.t).toBeGreaterThan(0); });
});
describe('the first lap', () => {
  it('leads out of the gate, once round the loop and back in: every leg the way on, never back', () => {
    let at: Pt = [START.x, START.z], len = 0; const turned: number[] = [];
    for (const to of LAP) { const n = startNav(at[0], at[1], to); len += n.left; expect(stepNav(n, at[0], at[1], 0, 1 / 60)).toBe('on'); for (const p of n.path) turned.push(Math.atan2(p[0], p[1])); at = to; }
    expect(len).toBeGreaterThan(2000); expect(len).toBeLessThan(2300);
    let round = 0; for (let i = 1; i < turned.length; i++) round += Math.atan2(Math.sin(turned[i] - turned[i - 1]), Math.cos(turned[i] - turned[i - 1])); // once round the middle of the city
    expect(Math.abs(Math.abs(round) - 2 * Math.PI)).toBeLessThan(1.5); for (const p of LAP.slice(0, -1)) expect(nearestRoadPoint(p[0], p[1], HUB.roads)).toMatchObject({}); expect(GATE.z).toBe(130);
  });
});
