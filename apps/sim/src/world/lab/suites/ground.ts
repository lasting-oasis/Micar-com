import { feelStep, freshFeel, puff, wheelMark } from '../../carFeel';
import { noTouch } from '../../contact';
import { STEP } from '../../driver';
import { NO_INPUT, clamp, makeVehicle, resetVehicle, stepVehicle, type Input, type Params, type Vehicle } from '../../physics';
import { FT, MPH } from '../../predict';
import { collideWalls } from '../../strip/ai';
import { SURFACES, axlesOf, groundSound, standOn, type GroundMap, type SurfaceId } from '../../surface';
import { baselines, stock } from '../cars';
import { steerFor } from '../pilot';
import { Report, type Suite } from '../suite';

const IDS = Object.keys(SURFACES) as SurfaceId[], HARD: Input = { ...NO_INPUT, back: 1 }, FLAT: Input = { ...NO_INPUT, fwd: 1 };
/** a circle 300 ft across, the one cars are tested on */
const BEND = 1 / (150 * FT);
const WALL: [number, number][][] = [[[0, -50], [0, 400]]];
const all = (s: SurfaceId): GroundMap => ({ at: () => s, edge: () => 0 });
const rolling = (P: Params, u: number): Vehicle => { const V = makeVehicle(P); V.u = V.vz = u; V.gear = P.gears.length; return V; };
/** one step of a car on this ground */
const step = (V: Vehicle, G: GroundMap, I: Input): void => { standOn(V, G, axlesOf(V.P)); stepVehicle(V, I, STEP, false); };

/** metres to a stop from 60 mph */
function stop(P: Params, G: GroundMap): number { const V = rolling(P, 60 * MPH); let s = 0; while (V.u > .05 && s < 400) { const u = V.u; step(V, G, HARD); s += (u + Math.max(0, V.u)) / 2 * STEP; } return s; }
/** the fastest it ever goes flat out (m/s) */
function top(P: Params, G: GroundMap): number { const V = makeVehicle(P); let most = 0, at = 0; for (let t = 0; t < 90 && t - at < 4; t += STEP) { step(V, G, FLAT); if (V.u > most + .01) { most = V.u; at = t; } } return most; }
/** the fastest it goes round the circle (m/s) without running wide by a twentieth of it or sliding: a little quicker every second, until it has not held it for three */
function circle(P: Params, G: GroundMap): number {
  const V = rolling(P, 6), I: Input = { ...NO_INPUT }; V.gear = 2; let best = 0, off = 0;
  for (let t = 0; t < 90 && off < 3; t += STEP) {
    const want = 6 + t * .4; I.steer = steerFor(P, V, BEND); I.fwd = clamp((want - V.u) * .8, 0, 1) * clamp(1 - Math.max(V.spinF, V.spinR), .1, 1); I.back = clamp((V.u - want - .5) * .3, 0, 1); step(V, G, I);
    if (Math.abs(V.w) * 1.05 > V.u * BEND && Math.abs(V.beta) < .2) { off = 0; if (t > 2) best = Math.max(best, V.u); } else off += STEP;
  }
  return best;
}
/** how fast it goes after this many seconds flat out, from `u` m/s, steering this much into a wall beside it (0: there is none) */
function lean(P: Params, G: GroundMap, steer: number, u: number, seconds: number): number {
  const V = makeVehicle(P), I = { ...FLAT, steer }, T = noTouch(); resetVehicle(V, P.hull.hw + .02, 0, 0); V.u = V.vz = u; if (u) V.gear = P.gears.length;
  for (let t = 0; t < seconds; t += STEP) { step(V, G, I); if (steer) collideWalls(V, WALL, noTouch(T)); } return Math.hypot(V.vx, V.vz);
}

export const suite: Suite = {
  id: 'ground',
  about: 'What does each surface do to a car, and to what is heard, seen and felt; and what does leaning on a wall cost?',
  run(full) {
    const R = new Report(), cars = baselines().filter(c => full || c.fleet || /Camry|F-150/.test(c.name)), span = (a: number[], d = 0): string => `${Math.min(...a).toFixed(d)} to ${Math.max(...a).toFixed(d)}`;
    const ft = new Map<SurfaceId, number[]>(), mph = new Map<SurfaceId, number[]>(), pad = new Map<SurfaceId, number[]>();
    for (const s of IDS) {
      const G = all(s), a: number[] = [], b: number[] = [], c: number[] = []; ft.set(s, a); mph.set(s, b); pad.set(s, c);
      for (const car of cars) { const P = stock(car.spec); a.push(stop(P, G) / FT); b.push(top(P, G) / MPH); c.push(circle(P, G) / MPH); R.row({ what: s, car: car.name, 'stop from 60 mph ft': +a[a.length - 1].toFixed(1), 'flat out mph': +b[b.length - 1].toFixed(1), 'round a 300 ft circle mph': +c[c.length - 1].toFixed(1) }); }
    }
    const order = (m: Map<SurfaceId, number[]>, ids: SurfaceId[]): boolean => ids.every((s, i) => !i || m.get(s)!.every((v, k) => v < m.get(ids[i - 1])![k]));
    for (const s of IDS) R.check(`${s}: stop from 60 mph (ft), flat out (mph), round a 300 ft circle (mph)`, mph.get(s)!.every(v => v > 30), `${span(ft.get(s)!)}, ${span(mph.get(s)!)}, ${span(pad.get(s)!, 1)}`, 'every car gets over 30 mph flat out');
    R.check('every car stops shortest on asphalt, then on a kerb, in gravel, on grass', order(ft, ['grass', 'gravel', 'kerb', 'asphalt']), order(ft, ['grass', 'gravel', 'kerb', 'asphalt']), 'true');
    R.check('and is fastest on asphalt, then on a kerb, on grass, in gravel, straight on and round the circle', order(mph, IDS) && order(pad, IDS), order(mph, IDS) && order(pad, IDS), 'true');
    // what is heard, seen and felt at 20 m/s, all of it read from what the wheels stand on
    let agree = true; const said: string[] = [];
    for (const s of IDS) {
      const S = SURFACES[s], V = rolling(stock(cars[0].spec), 20), F = freshFeel(); standOn(V, all(s), axlesOf(V.P)); let most = 0; for (let i = 0; i < 240; i++) { feelStep(V, STEP, F); most = Math.max(most, Math.abs(F.shake)); }
      const heard = groundSound(V.on, V.u), marks = [0, 1, 2, 3].map(i => wheelMark(V, i)).filter(m => m), dust = puff(V).dust, tint = marks[0] ? '#' + marks[0].tint.map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('') : null;
      agree &&= heard.hz === S.hz && Math.abs(heard.gain - S.loud) < 1e-9 && marks.length === (S.loose ? 4 : 0) && (dust === 1) === S.loose && most <= S.bump && most >= S.bump * .95 && V.ground.f === S.grip;
      R.row({ what: s + ' at 20 m/s', grip: S.grip, 'drag share of weight': S.drag, 'sound gain': +heard.gain.toFixed(3), 'sound Hz': heard.hz, 'wheels that mark': marks.length, 'mark colour': tint, dust, 'shake mm': +(most * 1000).toFixed(1) });
      said.push(`${s} ${heard.hz ? `${heard.gain.toFixed(2)} at ${heard.hz} Hz` : 'silent'}, ${marks.length ? `${marks.length} tracks ${tint} and dust` : 'no tracks'}, ${(most * 1000).toFixed(0)} mm`);
    }
    R.check('sound, tracks and shake at 20 m/s', agree, said.join('; '), 'what the table of surfaces says');
    // the walls of a circuit stand behind its grass, so a lean on one is on grass; on asphalt it is one in the paddock or in the town
    for (const [s, u, seconds, least] of [['asphalt', 30, 3, 90], ['grass', 30, 3, 90], ['grass', 0, 6, 50]] as const) {
      const G = all(s), from = u ? `from ${u} m/s` : 'from rest', kept: number[] = [], share: number[] = [];
      for (const car of cars) { const P = stock(car.spec), [free, ...v] = [0, .05, .1, .3, 1].map(x => lean(P, G, x, u, seconds)); kept.push(v[0]); share.push(v[0] / free * 100); R.row({ what: `wall, ${s}, ${from}`, car: car.name, 'no wall m/s': +free.toFixed(2), 'lean 5% m/s': +v[0].toFixed(2), 'lean 10% m/s': +v[1].toFixed(2), 'lean 30% m/s': +v[2].toFixed(2), 'lean 100% m/s': +v[3].toFixed(2) }); }
      R.check(`${seconds} s flat out ${from} on ${s} with 5% of the steering into a wall (m/s), and of the speed with no wall there (%)`, share.every(v => v > least), `${span(kept, 1)}, ${span(share, 1)}`, `over ${least}%`);
    }
    return R;
  },
};
