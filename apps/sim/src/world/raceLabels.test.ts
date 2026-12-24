import { describe, expect, it } from 'vitest';
import { drawLabels, labelsFor, type LabelCar } from './raceLabels';
import { SLOT_COLORS } from './race';

/** a camera 3 m over the origin that looks along +z, 1000 px to the radian: what stands at z is z metres away */
const W = 1280, H = 720, project = (x: number, y: number, z: number) => z < .5 ? null : { x: W / 2 + x / z * 1000, y: H / 2 - (y - 3) / z * 1000, depth: z };
const car = (o: Partial<LabelCar> = {}): LabelCar => ({ x: 0, z: 20, num: 7, name: 'Ana', color: '#2a9df4', ...o });
const of = (...cars: LabelCar[]) => labelsFor(cars, project, W, H);

describe('the names over the other racers', () => {
  it('no label for a parked car, one behind the camera, one off screen or one beyond 150 m', () => {
    expect(of(car())).toHaveLength(1);
    expect(of(car({ parked: true }), car({ z: -20 }), car({ x: 200 }), car({ x: -200 }), car({ z: 151 }))).toEqual([]);
  });
  it('a label fades from 120 m to 150 m', () => {
    expect(of(car({ z: 100 }))[0].alpha).toBe(1); expect(of(car({ z: 120 }))[0].alpha).toBe(1);
    expect(of(car({ z: 135 }))[0].alpha).toBeCloseTo(.5, 6); expect(of(car({ z: 149 }))[0].alpha).toBeLessThan(.05);
  });
  it('a label shrinks with the distance but stays readable', () => {
    expect(of(car({ z: 8 }))[0].scale).toBe(1); expect(of(car({ z: 30 }))[0].scale).toBe(1);
    expect(of(car({ z: 40 }))[0].scale).toBeCloseTo(.75, 6); expect(of(car({ z: 60 }))[0].scale).toBe(.55); expect(of(car({ z: 140 }))[0].scale).toBe(.55);
  });
  it('the number is the grid place and the name is cut to 12', () => {
    const [a] = of(car({ num: 16, name: 'Maximiliano José de la Vega' })); // 27 characters
    expect(a).toMatchObject({ num: '16', name: 'Maximiliano…', color: '#2a9df4' }); expect([...a.name]).toHaveLength(12);
    expect(of(car({ name: 'Doce letras!' }))[0].name).toBe('Doce letras!');
  });
  it('stands on the roof of its own car', () => { const [a] = of(car({ x: 3, z: 25 })), p = project(3, 1.9, 25)!; expect([a.x, a.y]).toEqual([p.x, p.y]); });
  it('sixteen on the grid stay readable: the nearest in full, one behind another gives up its name, then its place', () => {
    // the grid from the last place: rows of two, 8 m apart, 3 m to each side, the camera 6 m behind and a little above
    const grid = Array.from({ length: 15 }, (_, i) => car({ num: 15 - i, name: 'Racer number ' + (15 - i), x: i % 2 ? 3 : -3, z: 14 + Math.floor(i / 2) * 8 })), got = of(...grid);
    expect(got[0].num).toBe('15'); expect(got[0].name).not.toBe('');                     // nearest first
    const box = (l: typeof got[number]) => { const w = (l.num.length * 10 + 8 + (l.name ? l.name.length * 8 + 8 : 0)) * l.scale; return { l: l.x - w / 2, r: l.x + w / 2, t: l.y - 20 * l.scale, b: l.y }; };
    for (let i = 0; i < got.length; i++) for (let k = i + 1; k < got.length; k++) { const a = box(got[i]), b = box(got[k]); expect(a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b, got[i].num + ' over ' + got[k].num).toBe(false); }
    expect(got.length).toBeGreaterThanOrEqual(6); expect(got.filter(l => l.name).length).toBeGreaterThanOrEqual(4);
  });
  it('two side by side both keep their names', () => { const got = of(car({ x: -6, num: 1 }), car({ x: 6, num: 2 })); expect(got.map(l => l.name)).toEqual(['Ana', 'Ana']); });
});

describe('painting them', () => {
  const paint = (labels: ReturnType<typeof of>, small = false) => {
    const log: [string, unknown[]][] = [], put: Record<string, unknown> = {};
    const hx = new Proxy({}, { get: (_t, k: string) => k === 'measureText' ? (s: string) => ({ width: s.length * 8 }) : (...a: unknown[]) => log.push([k, [...a, put.fillStyle, put.globalAlpha]]), set: (_t, k: string, v) => { put[k] = v; return true; } });
    drawLabels(hx as unknown as CanvasRenderingContext2D, labels, small); return { log, put };
  };
  it('the farthest first, each at its own strength, and the canvas left as it was', () => {
    const { log, put } = paint(of(car({ num: 1, x: -8 }), car({ num: 2, x: 30, z: 135, name: 'Bo' })));
    expect(log.filter(l => l[0] === 'fillText').map(l => l[1][0])).toEqual(['2', 'Bo', '1', 'Ana']);
    expect(log.find(l => l[0] === 'fillText' && l[1][0] === 'Bo')![1].at(-1)).toBeCloseTo(.5, 6); expect(put.globalAlpha).toBe(1);
  });
  it('a number can be read on every colour of the grid', () => {
    const lum = (hex: string) => { const [r, g, b] = [1, 3, 5].map(i => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
    for (const color of SLOT_COLORS) {
      const ink = paint(of(car({ color, num: 5 }))).log.find(l => l[0] === 'fillText' && l[1][0] === '5')![1].at(-2) as string, a = lum(ink), b = lum(color);
      expect((Math.max(a, b) + .05) / (Math.min(a, b) + .05), color + ' ' + ink).toBeGreaterThan(4.5);
    }
  });
  it('nothing to paint paints nothing', () => { expect(paint([]).log).toEqual([]); });
});
