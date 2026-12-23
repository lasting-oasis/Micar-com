import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { GHOST_DT, GhostRecorder, decodeGhost, ghostAt } from './ghost';
import { TRACKS, routeFor } from './district';
import { readTrackSync, setTrackDir } from './districtNode';
import { paceOf } from './pace';
import { routePoint } from './routes';

beforeAll(() => { setTrackDir(path.resolve(process.cwd(), 'public/strip/tracks')); for (const t of TRACKS) readTrackSync(t.id); });
/** a run along a route at the speed a car with 1.1 g could hold, seen each `dt` seconds */
const run = (id: string, dt: number) => { const r = routeFor(id), v = paceOf(r, { top: 65, acc: 6, brk: 9, lat: 11 }), R = new GhostRecorder(), seen: [number, number, number, number][] = []; let s = 5, t = 0; while (s < r.len - 5) { const p = routePoint(r, s), a = routePoint(r, s - 8), b = routePoint(r, s + 8), h = Math.atan2(b.x - a.x, b.z - a.z) + .1 * Math.sin(t); /* a car's heading: no steps at the points of the line */ R.step(t, p.x, p.z, h); seen.push([t, p.x, p.z, h]); s += v.at(s) * dt; t += dt; } R.close(); return { R, seen }; };

describe('the ghost', () => {
  it('is within .3 m and 2 degrees of the car that drove it, all along the run', () => {
    for (const id of ['mountain_sprint', 'harbour_gp']) { const { R, seen } = run(id, 1 / 60), g = decodeGhost(R.encode())!; for (const [t, x, z, h] of seen) { const p = ghostAt(g, t); expect(Math.hypot(p.x - x, p.z - z)).toBeLessThan(.3); expect(Math.abs(Math.sin(p.h - h))).toBeLessThan(.035); } }
  });
  it('takes about three bytes a sample, and as many samples at any frame rate', () => {
    const a = run('mountain_sprint', 1 / 144).R, b = run('mountain_sprint', 1 / 30).R; expect(Math.abs(a.samples - b.samples)).toBeLessThanOrEqual(1); expect(atob(a.encode()).length / a.samples).toBeLessThan(4);
  });
  it('turns the short way round, and stays at its last place', () => {
    const R = new GhostRecorder(); for (let i = 0; i <= 20; i++) R.step(i * GHOST_DT, i, 0, Math.PI - .1 + i * .01 > Math.PI ? -Math.PI + (i * .01 - .1) : Math.PI - .1 + i * .01);
    const g = decodeGhost(R.encode())!, p = ghostAt(g, 10.5 * GHOST_DT); expect(Math.cos(p.h - Math.PI)).toBeGreaterThan(.99); expect(ghostAt(g, 1e6).x).toBe(ghostAt(g, 20 * GHOST_DT).x);
  });
  it('stops at its most, and anything that is not a trace is no ghost', () => {
    const R = new GhostRecorder(10); for (let i = 0; i < 100; i++) R.step(i * GHOST_DT, i, i, 0); expect(R.samples).toBe(10); R.close(); expect(R.samples).toBe(10);
    const good = R.encode(); for (const bad of ['', 'not base64!', btoa('\x02abc'), btoa('\x01'), good.slice(0, 6)]) expect(decodeGhost(bad)).toBeNull();
  });
});
