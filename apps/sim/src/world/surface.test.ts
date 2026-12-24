import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { feelStep, freshFeel, puff, skidLevel, wheelMark } from './carFeel';
import { EVENTS } from './data';
import { STEP } from './driver';
import hulls from './hulls.json';
import { baselines, stock } from './lab/cars';
import { NO_INPUT, makeVehicle, stepVehicle, type Input, type Params, type Vehicle } from './physics';
import { TRACKS, routeFor, trackOfEvent, type TrackData } from './strip/district';
import { readTrackSync, setTrackDir } from './strip/districtNode';
import { routePoint } from './strip/routes';
import { INSIDE, SURFACES, axlesOf, groundOf, groundSound, looseShare, standOn, type GroundMap, type SurfaceId, type Wheels } from './surface';

const IDS = Object.keys(SURFACES) as SurfaceId[], FLAT: Input = { ...NO_INPUT, fwd: 1 };
const tracks = new Map<string, TrackData>(), grounds = new Map<string, GroundMap>();
beforeAll(() => { setTrackDir(path.resolve(process.cwd(), 'public/strip/tracks')); for (const t of TRACKS) { const d = readTrackSync(t.id); tracks.set(t.id, d); grounds.set(t.id, groundOf(d)); } });
/** a circuit that is a straight and a way back 300 m to its right, 12 m wide, with nothing told about its ground but what `ground` says */
const loop = (ground?: TrackData['ground']): TrackData => ({ offset: [1000, -2000], centre: { pts: [[0, 0], [0, 200], [0, 400], [-300, 400], [-300, 0]], width: 12, loop: true }, ground } as unknown as TrackData);
const everywhere = (s: SurfaceId): GroundMap => ({ at: () => s, edge: () => 0 });

describe('the ground of a circuit', () => {
  it('is the ground that was drawn: kerbs, gravel, grass and road, point by point', () => {
    // read from the drawn polygons themselves (tools/tracks/ground_samples.py), 1,200 points a circuit
    const drawn = JSON.parse(readFileSync(path.resolve(process.cwd(), 'src/world/surface.samples.json'), 'utf8')) as Record<string, Partial<Record<SurfaceId, number[]>>>;
    let bad = 0, all = 0; const miss: Record<string, number> = {}, seen: Record<string, number> = {};
    for (const t of TRACKS) {
      const G = grounds.get(t.id)!, [ox, oz] = tracks.get(t.id)!.offset; let b = 0, n = 0;
      for (const [kind, p] of Object.entries(drawn[t.id])) for (let i = 0; i < p!.length; i += 2) { n++; seen[kind] = (seen[kind] ?? 0) + 1; if (G.at(p![i] + ox, p![i + 1] + oz) !== kind) { b++; miss[kind] = (miss[kind] ?? 0) + 1; } }
      expect(n, t.id).toBe(1200); expect(b / n, t.id).toBeLessThanOrEqual(.015); bad += b; all += n;
    }
    expect(bad / all).toBeLessThanOrEqual(.005);
    for (const s of IDS) { expect(seen[s], s).toBeGreaterThan(200); expect((miss[s] ?? 0) / seen[s], s).toBeLessThan(.03); }
  });
  it('an event is driven on asphalt: along its line and 3 m either side of it, over its whole length; and every lobby stands on it', () => {
    let n = 0;
    for (const ev of EVENTS) {
      const r = routeFor(ev.id), G = grounds.get(trackOfEvent(ev.id))!, off: string[] = [];
      for (let s = 0; s < r.len; s += 2) { const p = routePoint(r, s); for (const lane of [0, 3, -3]) { n++; const at = G.at(p.x - p.tz * lane, p.z + p.tx * lane); if (at !== 'asphalt') off.push(`${ev.id} ${s} ${lane} ${at}`); } }
      expect(off).toEqual([]);
    }
    expect(n).toBeGreaterThan(100_000);
    for (const [id, t] of tracks) expect(grounds.get(id)!.edge(t.lobby.x + t.offset[0], t.lobby.z + t.offset[1]), id).toBeGreaterThan(INSIDE);
  });
  it('without any in its file a road is asphalt, and everything beside it grass', () => {
    const G = groundOf(loop());
    for (const [x, at] of [[0, 'asphalt'], [5.9, 'asphalt'], [-5.9, 'asphalt'], [6.2, 'grass'], [-6.2, 'grass'], [40, 'grass'], [400, 'grass']] as const) expect(G.at(1000 + x, -2000 + 150), String(x)).toBe(at);
    expect(G.edge(1000 + 2, -2000 + 150)).toBeCloseTo(4, 9); expect(G.edge(1000 - 8, -2000 + 150)).toBeCloseTo(-2, 9); expect(G.edge(1000 + 400, -2000 + 150)).toBeLessThan(-2);
  });
  it('kerbs and gravel lie where their ranges say, left of travel first, also where one runs over the start line', () => {
    const G = groundOf(loop({ kerb: [[[1350, 40]], []], gravel: [[], [[100, 180]]] })); // the way round is 1,400 m; heading +z, left is +x
    const at = (x: number, z: number) => G.at(1000 + x, -2000 + z);
    expect([at(6.3, 20), at(6.3, 60), at(-6.3, 20), at(5.96, 20), at(5.9, 20), at(6.95, 20)]).toEqual(['kerb', 'grass', 'grass', 'kerb', 'asphalt', 'grass']);
    expect(at(-40, -6.3)).toBe('kerb'); expect(at(-60, -6.3)).toBe('grass'); // before the line the road runs from -300 to 0 along z = 0, and its left is -z
    expect([at(-7, 140), at(-7, 90), at(7, 140)]).toEqual(['gravel', 'grass', 'grass']);
  });
});

describe('what the wheels stand on', () => {
  const P = stock(baselines()[0].spec), put = (x: number, z: number, h: number): Vehicle => { const V = makeVehicle(P); V.x = 1000 + x; V.z = -2000 + z; V.h = h; return V; };
  it('is asked wheel by wheel, and each axle grips by its own two', () => {
    const G = groundOf(loop({ kerb: [[], []], gravel: [[[100, 180]], []] })), S = SURFACES;
    let V = put(6, 60, 0); standOn(V, G, axlesOf(P)); expect(V.on).toEqual(['grass', 'asphalt', 'grass', 'asphalt']);           // the left wheels are off the road
    expect(V.ground).toEqual({ f: (S.grass.grip + 1) / 2, r: (S.grass.grip + 1) / 2, drag: S.grass.drag / 2 });
    V = put(6, 100, 0); standOn(V, G, axlesOf(P)); expect(V.on).toEqual(['gravel', 'asphalt', 'grass', 'asphalt']);             // and the front one in the gravel
    expect(V.ground.f).toBeCloseTo((S.gravel.grip + 1) / 2, 12); expect(V.ground.r).toBeCloseTo((S.grass.grip + 1) / 2, 12); expect(V.ground.drag).toBeCloseTo((S.gravel.drag + S.grass.drag) / 4, 12);
    V = put(6.6, 60, Math.PI / 2); standOn(V, G, axlesOf(P)); expect(V.on).toEqual(['grass', 'grass', 'asphalt', 'asphalt']);   // facing off the road
    standOn(V, null, axlesOf(P)); expect(V.on).toEqual(['asphalt', 'asphalt', 'asphalt', 'asphalt']); expect(V.ground).toEqual({ f: 1, r: 1, drag: 0 }); // the town, the hub, a drag strip
  });
  it('each wheel is asked for where the body shows it: at its drawn axle, as wide apart as that car is', () => {
    const asked: number[][] = [], G: GroundMap = { edge: () => 0, at: (x, z) => { asked.push([x, z]); return 'asphalt'; } }; let apart = 0;
    for (const c of baselines()) {
      const Q = stock(c.spec), V = makeVehicle(Q), H = Q.hull, w = H.hw - .11; asked.length = 0; standOn(V, G, axlesOf(Q)); expect(H.f, c.name).toBeGreaterThan(.8); expect(H.r, c.name).toBeGreaterThan(.8);
      [[w, H.f!], [-w, H.f!], [w, -H.r!], [-w, -H.r!]].forEach(([x, z], i) => { expect(asked[i][0], c.name).toBeCloseTo(x, 9); expect(asked[i][1], c.name).toBeCloseTo(z, 9); }); if (Math.abs(H.f! - Q.a) > .1) apart++;
    }
    expect(apart).toBeGreaterThan(5); expect(new Set(baselines().map(c => stock(c.spec).hull.hw)).size).toBeGreaterThan(8); // where the axles are drawn is not where the weight says, and cars are not all as wide
  });
  it('the short way, well inside the road, says what asking for every wheel would', () => {
    const reach = Math.max(...Object.values(hulls as unknown as Record<string, number[]>).map(([, w, f, r]) => Math.hypot(Math.max(f, r), w) / 100)); expect(reach).toBeLessThan(INSIDE - .05); // no wheel of any car is further from its middle
    const G = grounds.get('monaco')!, t = tracks.get('monaco')!, slow: GroundMap = { at: G.at, edge: () => 0 }; let short = 0;
    for (let i = 0; i < 4000; i++) {
      const p = t.centre.pts[(i * 37) % t.centre.pts.length], V = makeVehicle(P); V.x = p[0] + t.offset[0] + Math.sin(i * 1.7) * 9; V.z = p[1] + t.offset[1] + Math.cos(i * 2.3) * 9; V.h = i;
      const W = { ...V, on: [...V.on] as Wheels, ground: { ...V.ground } }; standOn(V, G, axlesOf(P)); standOn(W, slow, axlesOf(P)); expect(V.on).toEqual(W.on); expect(V.ground).toEqual(W.ground); if (G.edge(V.x, V.z) > INSIDE) short++;
    }
    expect(short).toBeGreaterThan(300); expect(short).toBeLessThan(3700);
  });
  /** a car on one ground all the way */
  const drive = (Q: Params, s: SurfaceId, I: Input, seconds: number, each: (V: Vehicle, t: number) => boolean | void): Vehicle => { const V = makeVehicle(Q), G = everywhere(s), a = axlesOf(Q); for (let i = 1; i <= seconds / STEP; i++) { standOn(V, G, a); stepVehicle(V, I, STEP, false); if (each(V, i * STEP)) break; } return V; };
  it('no car is trapped: every one drives out of the gravel, and backs out of it', () => {
    for (const c of baselines()) for (const I of [FLAT, { ...NO_INPUT, back: 1 }]) { let at = Infinity; drive(stock(c.spec), 'gravel', I, 12, (V, t) => { if (Math.abs(V.u) > (I.fwd ? 5 : 1.5)) { at = t; return true; } }); expect(at, `${c.name} ${I.fwd ? 'forward' : 'backward'}`).toBeLessThan(12); }
  });
  it('flat out, every car is slower on a kerb than on the road, slower on grass and slowest in gravel', () => {
    for (const c of baselines()) { const top = IDS.map(s => { let most = 0; drive(stock(c.spec), s, FLAT, 60, V => { most = Math.max(most, V.u); }); return most; }); for (let i = 1; i < 4; i++) expect(top[i], `${c.name} on ${IDS[i]}`).toBeLessThan(top[i - 1]); }
  });
});

describe('grip, sound, marks, dust and the body', () => {
  it('all follow the four wheels, by one table', () => {
    const P = stock(baselines()[0].spec);
    for (const s of IDS) {
      const S = SURFACES[s], V = makeVehicle(P); V.u = 20; standOn(V, everywhere(s), axlesOf(P));
      expect(V.on).toEqual([s, s, s, s]); expect(V.ground).toEqual({ f: S.grip, r: S.grip, drag: S.drag });
      const heard = groundSound(V.on, V.u); expect(heard.gain).toBeCloseTo(S.loud, 12); expect(heard.hz).toBe(S.hz); expect(looseShare(V.on)).toBe(S.loose ? 1 : 0);
      const marks = [0, 1, 2, 3].map(i => wheelMark(V, i)); expect(marks).toEqual(S.mark ? marks.map(() => ({ tint: S.mark, alpha: .35 })) : [null, null, null, null]);
      expect(puff(V)).toEqual(S.loose ? { level: 1, dust: 1 } : { level: 0, dust: 0 });
      let most = 0; const F = freshFeel(); for (let i = 0; i < 240; i++) { feelStep(V, 1 / 60, F); most = Math.max(most, Math.abs(F.shake)); } expect(most, s).toBeLessThanOrEqual(S.bump); expect(most, s).toBeGreaterThanOrEqual(S.bump * .9);
    }
    // what is loose is heard, seen and felt; a kerb is heard and felt, and takes rubber like the road
    for (const s of IDS) { const S = SURFACES[s]; expect(!!S.mark).toBe(S.loose); expect(S.loud > 0).toBe(s !== 'asphalt'); expect(S.bump > 0).toBe(s !== 'asphalt'); }
  });
  it('a slide leaves rubber and squeals on hard ground only, and earth where a wheel is off it', () => {
    const V = makeVehicle(stock(baselines()[0].spec)); V.u = 15; V.hand = true; expect(skidLevel(V)).toBe(1);
    expect([0, 1, 2, 3].map(i => wheelMark(V, i)?.alpha ?? 0)).toEqual([0, 0, .55, .55]);
    V.on = ['grass', 'kerb', 'gravel', 'kerb']; expect([0, 1, 2, 3].map(i => wheelMark(V, i)?.tint)).toEqual([SURFACES.grass.mark, undefined, SURFACES.gravel.mark, wheelMark(V, 3)!.tint]); expect(wheelMark(V, 3)!.alpha).toBe(.55);
    expect(puff(V)).toEqual({ level: .5, dust: .5 }); V.u = .5; V.hand = false; expect([0, 1, 2, 3].map(i => wheelMark(V, i))).toEqual([null, null, null, null]); // a wheel that hardly turns leaves nothing
  });
  it('the loudest ground under the car is the one that is heard, more of it with speed', () => {
    expect(groundSound(['kerb', 'asphalt', 'kerb', 'asphalt'], 30)).toEqual({ gain: SURFACES.kerb.loud / 2, hz: SURFACES.kerb.hz });
    expect(groundSound(['grass', 'gravel', 'grass', 'gravel'], 30).hz).toBe(SURFACES.gravel.hz); expect(groundSound(['gravel', 'asphalt', 'asphalt', 'asphalt'], 6).gain).toBeCloseTo(SURFACES.gravel.loud / 8, 12); expect(groundSound(['grass', 'grass', 'grass', 'grass'], 0).gain).toBe(0);
  });
});
