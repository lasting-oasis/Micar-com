import { describe, expect, it } from 'vitest';
import { HUB } from './district';
import { paceOf } from './pace';
import { buildRoute, roadRoute, routePoint, type Pt } from './routes';

const arc = (r: number): Pt[] => [[-300, 0], ...Array.from({ length: 31 }, (_, i): Pt => [r * Math.sin(i / 30 * Math.PI / 2), r - r * Math.cos(i / 30 * Math.PI / 2)]), [r, r + 300]];
describe('pace', () => {
  it('holds a bend to the grip asked for, brakes for it in time and pulls away after it', () => {
    const p = paceOf(buildRoute(arc(40), false), { top: 60, acc: 5, brk: 8, lat: 8 }); let lo = 1e9; for (let s = 0; s < 660; s += 2) lo = Math.min(lo, p.at(s)); expect(lo).toBeGreaterThan(Math.sqrt(8 * 40) * .95); expect(lo).toBeLessThan(Math.sqrt(8 * 40) * 1.1);
    for (let s = 4; s < 650; s += 4) { const a = (p.at(s + 4) ** 2 - p.at(s) ** 2) / 8; expect(a).toBeGreaterThan(-8.5); expect(a).toBeLessThan(5.5); }
  });
  it('is one speed over the start line of a loop, and asks no more than its grip anywhere on the hub\'s', () => {
    const r = roadRoute(HUB.roads.find(x => x.id === HUB.wander)!), p = paceOf(r, { top: 55, acc: 5, brk: 8, lat: 9 }); expect(p.at(0)).toBeCloseTo(p.at(r.len), 3); expect(p.at(-5)).toBeCloseTo(p.at(r.len - 5), 3);
    const h = (s: number) => { const q = routePoint(r, s); return Math.atan2(q.tx, q.tz); }; for (let s = 0; s < r.len; s += 4) { const d = h(s + 9) - h(s - 9), k = Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) / 18; expect(p.at(s) ** 2 * k).toBeLessThan(9 * 1.25); }
  });
});
