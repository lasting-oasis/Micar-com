import { describe, expect, it } from 'vitest';
import { conditionGrip } from '@micar/physics';
import { ARCHETYPES, STOCK_CFG, TUNE_DEF } from './data';
import { Hud, type HudState } from './hud';
import { carParams, makeVehicle } from './physics';
import { degrees, discTint, tyreTint, type TyreView } from './tyreView';

const rgb = (c: string) => c.match(/\d+/g)!.map(Number), view = (o: Partial<TyreView> = {}): TyreView => ({ temp: [40, 75, 120, 200], life: [1, .5, 1, 1], brake: [100, 100, 500, 100], best: [75, 80], spread: [45, 40], fade: 400, ...o });
function drawn(o: Partial<HudState>, w = 1280, h = 720) {
  const texts: [string, number, number][] = [], rects: [number, number, number, number][] = [], pen: Record<string, unknown> = { fillText: (t: string, x: number, y: number) => { texts.push([t, x, y]); }, fillRect: (...r: [number, number, number, number]) => { rects.push(r); }, measureText: (t: string) => ({ width: t.length * 6 }), createLinearGradient: () => ({ addColorStop() {} }) };
  const ctx = new Proxy(pen, { get: (q, k: string) => k in q ? q[k] : () => {}, set: (q, k: string, v) => { q[k] = v; return true; } });
  const hud = new Hud({ clientWidth: w, clientHeight: h, width: 0, height: 0, getContext: () => ctx, getBoundingClientRect: () => ({ top: 0 }) } as unknown as HTMLCanvasElement); hud.resize();
  hud.draw({ PV: makeVehicle(carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF)), event: null, standings: [], outrun: null, gps: null, roads: [], markers: [], ais: [], money: 0, units: 'kmh', manual: false, small: false, touch: false, district: 'town', ...o }); return { texts: texts.map(t => t[0]), at: texts, rects };
}

describe('the tyres on the HUD', () => {
  it('are blue cold, green at their best and red too hot, and green only where little grip is lost', () => {
    const [cold, best, hot] = [10, 75, 160].map(T => rgb(tyreTint(T, 75, 45))); expect(cold[2]).toBeGreaterThan(cold[0] + 100); expect(best[1]).toBeGreaterThan(best[0] + 100); expect(hot[0]).toBeGreaterThan(hot[1] + 100);
    const green = tyreTint(75, 75, 45), p = { tempBest: 75, tempSpread: 45 } as Parameters<typeof conditionGrip>[0]; for (let T = 0; T < 250; T++) if (tyreTint(T, 75, 45) === green) expect(conditionGrip(p, T, 1)).toBeGreaterThan(.98);
    for (const T of [-100, 1000]) expect(rgb(tyreTint(T, 75, 45)).every(x => x >= 0 && x <= 255)).toBe(true);
  });
  it('light a brake once it fades', () => { expect(discTint(400, 400)).toBe(discTint(20, 400)); expect(rgb(discTint(420, 400))[0]).toBe(255); expect(rgb(discTint(600, 400))[1]).toBeLessThan(rgb(discTint(420, 400))[1]); });
  it('say their degrees in the driver\'s units on a desk', () => {
    expect(degrees(100, 'mph')).toBe('212°'); expect(drawn({ tyres: view() }).texts).toEqual(expect.arrayContaining(['TYRES', '40°', '75°', '120°', '200°'])); expect(drawn({ tyres: view(), units: 'mph', lang: 'es' }).texts).toEqual(expect.arrayContaining(['NEUMÁTICOS', '104°', '392°']));
  });
  it('are in the dash on a phone, in colour alone and inside the page; and nowhere on the old model', () => {
    const phone = { small: true, touch: true, sticks: true }, a = drawn({ ...phone, tyres: view() }, 844, 390), b = drawn(phone, 844, 390); expect(a.texts).toEqual(b.texts); expect(a.rects.length).toBe(b.rects.length + 12); for (const [x, y, w, h] of a.rects) { expect(x).toBeGreaterThanOrEqual(0); expect(y).toBeGreaterThanOrEqual(0); expect(x + w).toBeLessThanOrEqual(844); expect(y + h).toBeLessThanOrEqual(390); }
    expect(drawn({}).texts).not.toContain('TYRES'); expect(drawn({ tyres: null })).toEqual(drawn({}));
  });
});
