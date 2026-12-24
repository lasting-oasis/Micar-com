import { describe, expect, it } from 'vitest';
import { makeAI, stepAI, type AI } from './ai';
import { Traffic } from './traffic';
import { HUB } from './district';
import { OUTRUN, backIn, openRoad, outrunRoute, rivalReach, startOutrun, updateOutrun } from './outrun';
import { nearRival } from './events';
import { nearestRoadPoint, roadRoute, routePoint } from './routes';

const LOOP = roadRoute(HUB.roads.find(r => r.id === HUB.wander)!), DT = 1 / 60;
/** a rival in its lane, `s` metres round the hub's loop, one way or the other */
const rival = (s: number, dir = 1): AI => { const p = routePoint(LOOP, s), h = Math.atan2(p.tx * dir, p.tz * dir), A = makeAI({ kind: 'rival', lane: 3, name: 'Kira', vmax: 16, acc: 6, brk: 8 }); A.x = p.x - Math.cos(h) * 3; A.z = p.z + Math.sin(h) * 3; A.h = h; A.v = 14; return A; };
const EVERY = Array.from({ length: Math.floor(LOOP.len / 100) }, (_, i) => i * 100).flatMap(s => [[s, 1], [s, -1]] as const);
/** both cars at a steady speed along the agreed road */
const chase = (A: AI, vp: number, vr: number, side = 0) => {
  const o = startOutrun(A, 60, 5, 1), V = { x: 0, z: 0, vx: 0, vz: 0 }; let mine = A.s - 3, theirs = A.s, t = 0, r = 'run', first = true;
  while (r === 'run' && t < 200) { t += DT; mine += vp * DT; theirs += vr * DT; const p = routePoint(o.route, mine), q = routePoint(o.route, theirs), x = p.x + p.tz * side, z = p.z - p.tx * side; if (!first) { V.vx = (x - V.x) / DT; V.vz = (z - V.z) / DT; } first = false; V.x = x; V.z = z; A.x = q.x; A.z = q.z; A.s = theirs; r = updateOutrun(o, V, DT); }
  return { r, o, t, lead: mine - theirs };
};

describe('an outrun', () => {
  it('has a road from anywhere on the loop, either way: at least the length of the outrun', () => { for (const [s, d] of EVERY) { const A = rival(s, d), r = outrunRoute(A); expect(openRoad(A, r)).toBe(true); expect(r.len).toBeGreaterThan(OUTRUN.LEN + OUTRUN.BACK); } });
  it('is offered with a rival going the player\'s way, not with one coming the other way', () => {
    const A = rival(300), me = (turn: number) => nearRival({ x: A.x + 10, z: A.z, h: A.h + turn }, [A]); expect(me(0)).toBe(A); expect(me(1.4)).toBe(A); expect(me(-1.4)).toBe(A); expect(me(1.7)).toBeNull(); expect(me(Math.PI)).toBeNull(); expect(me(2 * Math.PI)).toBe(A);
  });
  it('the review\'s case: 301 m to the side of the rival is no lead', () => {
    for (const side of [301, -301]) { const A = rival(300), o = startOutrun(A, 60, 5, 1), V = { x: A.x + Math.cos(A.h) * side, z: A.z - Math.sin(A.h) * side, vx: 0, vz: 0 }; for (let i = 0; i < 60; i++) expect(updateOutrun(o, V, DT)).toBe('run'); expect(o.gap).toBeLessThan(1); }
  });
  it('driving off sideways never wins: contact is lost after the seconds allowed', () => {
    for (const [s, d] of EVERY.filter((_, i) => i % 5 === 0)) for (const sg of [1, -1]) {
      const A = rival(s, d), o = startOutrun(A, 60, 5, 1), V = { x: A.x, z: A.z, vx: Math.cos(A.h) * sg * 40, vz: -Math.sin(A.h) * sg * 40 }; let th = A.s, r = 'run', t = 0;
      while (r === 'run' && t < 40) { t += DT; th += 25 * DT; const q = routePoint(o.route, th); A.x = q.x; A.z = q.z; A.s = th; V.x += V.vx * DT; V.z += V.vz * DT; r = updateOutrun(o, V, DT); } expect([r, o.why]).toEqual(['lost', 'route']); expect(t).toBeLessThan(20);
    }
  });
  it('goes to the one who leads by 300 m along the road, or is first over the finish', () => {
    for (const [s, d] of EVERY.filter((_, i) => i % 3 === 0)) {
      const far = chase(rival(s, d), 45, 32); expect([far.r, far.o.why]).toEqual(['won', 'lead']); expect(Math.abs(far.lead - OUTRUN.LEAD)).toBeLessThan(2);
      expect([chase(rival(s, d), 36, 34)].map(q => [q.r, q.o.why])).toEqual([['won', 'finish']]); expect([chase(rival(s, d), 34, 36)].map(q => [q.r, q.o.why])).toEqual([['lost', 'finish']]); expect(chase(rival(s, d), 32, 45).r).toBe('lost');
    }
  });
  it('both over the finish in the same step: the one ahead has it', () => {
    for (const [ahead, how] of [[.2, 'won'], [-.2, 'lost']] as const) {
      const A = rival(300), o = startOutrun(A, 60, 5, 1), V = { x: 0, z: 0, vx: 0, vz: 0 }, at = (mine: number, theirs: number) => { const p = routePoint(o.route, mine), q = routePoint(o.route, theirs); V.vx = (p.x - V.x) / DT; V.vz = (p.z - V.z) / DT; V.x = p.x; V.z = p.z; A.x = q.x; A.z = q.z; A.s = theirs; return updateOutrun(o, V, DT); };
      V.x = A.x; V.z = A.z; for (let s = A.s; s < o.finish - .5; s += .5) at(s, s); expect(at(o.finish + .2 + Math.max(0, ahead), o.finish + .2 + Math.max(0, -ahead)), String(ahead)).toBe(how); expect(o.why).toBe('finish');
    }
  });
  it('is not won by a short cut: what it saved is taken off the lead', () => {
    const A = rival(0), o = startOutrun(A, 60, 5, 1), v = 40, V = { x: 0, z: 0, vx: 0, vz: 0 }, at = (s: number) => routePoint(o.route, s); let theirs = A.s, mine = A.s, r = 'run';
    const go = (x: number, z: number) => { V.vx = (x - V.x) / DT; V.vz = (z - V.z) / DT; V.x = x; V.z = z; theirs += v * DT; const q = at(theirs); A.x = q.x; A.z = q.z; A.s = theirs; r = updateOutrun(o, V, DT); };
    // both at one speed: along the road to a corner, straight across 200 m of it (158 m as the crow flies), and on along the road
    let c = 60; while (Math.hypot(at(c + 200).x - at(c).x, at(c + 200).z - at(c).z) > 162) c++;
    V.x = at(mine).x; V.z = at(mine).z; for (; mine < c && r === 'run'; mine += v * DT) go(at(mine).x, at(mine).z);
    const a = at(c), b = at(c + 200), L = Math.hypot(b.x - a.x, b.z - a.z); for (let d = 0; d < L && r === 'run'; d += v * DT) go(a.x + (b.x - a.x) * d / L, a.z + (b.z - a.z) * d / L);
    let saved = 0; for (mine = c + 200; r === 'run' && mine < c + 260; mine += v * DT) { go(at(mine).x, at(mine).z); saved = mine - theirs; }
    expect(r).toBe('run'); expect(saved).toBeGreaterThan(200 - L - 3); expect(o.cut).toBeGreaterThan(200 - L - OUTRUN.SLACK - 5); expect(o.gap).toBeLessThan(OUTRUN.SLACK + 5); // 40 m nearer the finish, and no more than 15 of them count
  });
  it('counts down the way back, and a moment off the road is let go', () => {
    const A = rival(500), o = startOutrun(A, 60, 5, 1), V = { x: 0, z: 0, vx: 0, vz: 0 }; let s = A.s; const go = (side: number) => { s += 40 * DT; const p = routePoint(o.route, s), x = p.x + p.tz * side, z = p.z - p.tx * side; V.vx = (x - V.x) / DT; V.vz = (z - V.z) / DT; V.x = x; V.z = z; A.s += 40 * DT; return updateOutrun(o, V, DT); };
    for (let i = 0; i < 30; i++) go(0); expect(backIn(o)).toBeNull(); for (let i = 0; i < 190; i++) expect(go(25)).toBe('run'); expect(backIn(o)).toBe(5); for (let i = 0; i < 30; i++) go(0); expect(backIn(o)).toBeNull(); expect(o.gap).toBeGreaterThan(-15);
  });
  it('sets the rival a pace a car could hold, faster by the stage, and lets it go on afterwards from where it is', () => {
    let was = 0; for (let st = 1; st <= 5; st++) { const q = rivalReach(60, 5, 1.05, st); expect(q.lat / 9.81).toBeLessThan(1.05); expect(q.lat).toBeGreaterThan(was); was = q.lat; }
    const A = rival(200), o = startOutrun(A, 60, 5, 5, undefined, { v: 40 }); expect(A.v).toBeGreaterThan(14); for (let i = 0; i < 300; i++) stepAI(A, DT, null, 5); expect(A.s).toBeGreaterThan(100); expect(o.state).toBe('run');
    const { x, z, h } = A; const T = new Traffic([A]); A.vmax = 16; T.onward(A); expect([A.x, A.z, A.h]).toEqual([x, z, h]); T.step(DT, null); expect(Math.hypot(A.x - x, A.z - z)).toBeLessThan(A.v * DT * 1.5 + .05); for (let i = 0; i < 1200; i++) T.step(DT, null); const n = nearestRoadPoint(A.x, A.z, HUB.roads); expect(Math.hypot(n.x - A.x, n.z - A.z)).toBeLessThan(8);
  });
  it('banners say how it ended', () => {
    const say: string[] = [], fx = { banner: (t: string) => { say.push(t); }, sfx: () => {} }, A = rival(0), o = startOutrun(A, 60, 5, 1, fx), V = { x: A.x + 200, z: A.z + 200, vx: 0, vz: 0 }; while (updateOutrun(o, V, DT, fx) === 'run') { /* standing off the road */ } expect(say).toEqual(['Outrun: get 300 m ahead', 'Outrun lost: off the route']); let r = 'run'; for (let i = 0; i < 140 && r !== 'done'; i++) r = updateOutrun(o, V, DT, fx); expect(r).toBe('done');
  });
});
