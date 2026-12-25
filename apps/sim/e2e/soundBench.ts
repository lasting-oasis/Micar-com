// What the sound smoke needs of the game in a page of its own, bundled by it (sound.smoke.mjs): the real Audio class, a car to tell it of, `play`,
// which renders the class frame by frame into an OfflineAudioContext, so faster than it sounds and without speakers, and `lap`, a whole drive of it.
import { Audio, type Opponent, type Volumes } from '../src/world/audio';
import { ARCHETYPES, FLEET_SPECS, STOCK_CFG, TUNE_DEF } from '../src/world/data';
import { Driver } from '../src/world/driver';
import { OPTION_DEFAULTS } from '../src/world/options';
import { NO_INPUT, carParams, makeVehicle, type Vehicle } from '../src/world/physics';
import { RENTAL_FLEET, type RentalKey } from '../src/world/rental';
import { axlesOf, standOn } from '../src/world/surface';
import { drivingSoundFacts } from '../src/sound/drivingSoundFacts';
import type { SoundFacts } from '../src/sound/facts';

const FPS = 60;
export type Played = { L: Float32Array; R: Float32Array; nodes: number; bad: number };
/** `secs` of the sound of the car V (and of `cars` round it), `see`: called after every frame with the time to the next one. */
async function play({ facts, V, secs = 2.5, vols = {}, cars = [], only, see, frames }: { facts: SoundFacts; V: Vehicle; secs?: number; vols?: Partial<Volumes>; cars?: Opponent[]; /** the one bed that is let through */ only?: string; see?: (a: Audio, dt: number) => void; /** when the frames after the first are drawn (s): sixty a second */ frames?: number[] }): Promise<Played> {
  let ctx: OfflineAudioContext | null = null, nodes = 0; const was = window.AudioContext, SR = 48000;
  class Out extends OfflineAudioContext { constructor() { super(2, secs * SR, SR); ctx = this; } close() { return Promise.resolve(); } }
  for (const k of Object.getOwnPropertyNames(BaseAudioContext.prototype)) if (/^create(?!Buffer$|PeriodicWave$)/.test(k)) (Out.prototype as unknown as Record<string, unknown>)[k] = function (this: BaseAudioContext, ...a: unknown[]) { nodes++; return (BaseAudioContext.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[k].apply(this, a); };
  (window as unknown as { AudioContext: unknown }).AudioContext = Out; const a = new Audio(false, 'model');
  try {
    a.setCar(facts); a.volumes({ ...OPTION_DEFAULTS, ...vols }); a.resume(); for (let i = 0; i < 1000 && !a.modelActive; i++) await new Promise(r => setTimeout(r, 5)); if (!a.modelActive) throw new Error('the engine model did not start');
    if (only) for (const [k, n] of Object.entries((a as unknown as { A: Record<string, AudioNode> }).A)) if (['ftg', 'rtg', 'wdg', 'gdg', 'scg'].includes(k) && k !== only) n.disconnect();
    const ear = { x: 0, z: 0, h: 0, vx: 0, vz: 0 }, at = [0, ...frames ?? Array.from({ length: Math.ceil(secs * FPS) - 1 }, (_, k) => (k + 1) / FPS)], frame = (k: number) => { a.engine(V, Math.abs(V.u), true, k ? at[k] - at[k - 1] : 1 / FPS); a.rivals(cars, ear); see?.(a, (at[k + 1] ?? secs) - at[k]); }; frame(0);
    for (let k = 1; k < at.length; k++) void ctx!.suspend(at[k]).then(() => { try { frame(k); } finally { void ctx!.resume(); } });
    const o = await ctx!.startRendering(), L = o.getChannelData(0), R = o.getChannelData(1); let bad = 0; for (const d of [L, R]) for (const v of d) if (!(Math.abs(v) <= 1)) bad++;
    return { L, R, nodes: nodes + 1, bad }; // (and the engine model's own node)
  } finally { window.AudioContext = was; a.dispose(); }
}
/** a stock coupe standing on asphalt, and what is different about it */
const car = (o: Partial<Vehicle> & { redline?: number } = {}): Vehicle => { const P = carParams(ARCHETYPES.coupe, STOCK_CFG.perf, TUNE_DEF), V = makeVehicle({ ...P, redline: o.redline ?? P.redline }); return Object.assign(V, { on: ['asphalt', 'asphalt', 'asphalt', 'asphalt'] }, o); };
/** A rival that is `from` metres ahead at `at` (s), moves `by` m/s against one, `side` metres to the left, and is there until `till`. */
type Passing = { at: number; till: number; from: number; by: number; side: number };
const PASSING: Passing[] = [{ at: 2, till: 8, from: -30, by: 8, side: -3.4 }, { at: 4, till: 11, from: 45, by: -9, side: 3.4 }, { at: 8.5, till: 14, from: -20, by: 6, side: 3 }];
/** Fourteen seconds at the wheel of a lent car, as the page plays them: idling, flat out through the gears, a bend, two wheels on the gravel, hard on the brakes, along a wall, away again; one rival goes by, one is caught, a third takes a voice over from them. The frames come unevenly, a few late and one a quarter of a second late, as on a phone. `only`: as in `play`, so 'none' leaves the engine and the rivals. */
async function lap(key: RentalKey, vols: Partial<Volumes> = {}, only?: string): Promise<Played & { shifts: number[] }> {
  const { make, model, bodyStyle } = RENTAL_FLEET.find(f => f.key === key)!, spec = FLEET_SPECS[key], secs = 14, facts = drivingSoundFacts({ make, model, bodyStyle, rental: true }, bodyStyle, spec.redline) as SoundFacts;
  const D = new Driver(spec, { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 }), axles = axlesOf(D.V.P), shifts: number[] = [], cars: Opponent[] = [], frames: number[] = []; let t = 0;
  for (let k = 1, at = 0; ; k++) { at += k === 400 ? .25 : k % 97 === 0 ? .05 : k % 13 === 0 ? 1 / 30 : 1 / FPS; if (at >= secs) break; frames.push(at); }
  const G = { at: (x: number) => t > 9 && t < 10 && x < D.V.x ? 'gravel' as const : 'asphalt' as const, edge: () => 0 }, opts = { drift: false, fuel: () => 100, burn: () => {}, ground: (V: Vehicle) => standOn(V, G, axles), collide: () => 0 };
  const see = (a: Audio, dt: number) => {
    const brake = t > 10.5 && t < 11.8, r = D.stepFrame(dt, { ...NO_INPUT, fwd: t < 1 || brake ? 0 : 1, back: brake ? 1 : 0, steer: t > 7.5 && t < 9 ? .35 : 0 }, opts); t += dt;
    a.steps(r.events); for (const e of r.events) if (e.kind === 'shift') shifts.push(t); a.scrape(t > 12 && t < 12.6 ? 12 : 0);
    cars.length = 0; PASSING.forEach((o, id) => { if (t >= o.at && t < o.till) cars.push({ id: id + 1, x: o.side, z: o.from + o.by * (t - o.at), vx: 0, vz: o.by, engine: null, rpm: 4500 + 1800 * Math.sin(t * 1.3 + id), load: Math.sin(t * .9 + id) > -.4 ? 1 : 0 }); });
  };
  return { ...await play({ facts, V: D.V, vols, only, cars, secs, see, frames }), shifts };
}
Object.assign(window, { BENCH: { play, car, lap } });
