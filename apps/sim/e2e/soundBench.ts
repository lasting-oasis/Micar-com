// What the sound smoke needs of the game in a page of its own, bundled by it (sound.smoke.mjs): the real Audio class, a car to tell it of, and `play`,
// which renders the class frame by frame into an OfflineAudioContext, so faster than it sounds and without speakers.
import { Audio, type Opponent, type Volumes } from '../src/world/audio';
import { ARCHETYPES, STOCK_CFG, TUNE_DEF } from '../src/world/data';
import { OPTION_DEFAULTS } from '../src/world/options';
import { carParams, makeVehicle, type Vehicle } from '../src/world/physics';
import type { SoundFacts } from '../src/sound/facts';

const FPS = 60;
export type Played = { L: Float32Array; R: Float32Array; nodes: number; bad: number };
/** `secs` of the sound of the car V (and of `cars` round it), `see`: called after every frame. */
async function play({ facts, V, secs = 2.5, vols = {}, cars = [], only, see }: { facts: SoundFacts; V: Vehicle; secs?: number; vols?: Partial<Volumes>; cars?: Opponent[]; /** the one bed that is let through */ only?: string; see?: (a: Audio) => void }): Promise<Played> {
  let ctx: OfflineAudioContext | null = null, nodes = 0; const was = window.AudioContext, SR = 48000;
  class Out extends OfflineAudioContext { constructor() { super(2, secs * SR, SR); ctx = this; } close() { return Promise.resolve(); } }
  for (const k of Object.getOwnPropertyNames(BaseAudioContext.prototype)) if (/^create(?!Buffer$|PeriodicWave$)/.test(k)) (Out.prototype as unknown as Record<string, unknown>)[k] = function (this: BaseAudioContext, ...a: unknown[]) { nodes++; return (BaseAudioContext.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[k].apply(this, a); };
  (window as unknown as { AudioContext: unknown }).AudioContext = Out; const a = new Audio(false, 'model');
  try {
    a.setCar(facts); a.volumes({ ...OPTION_DEFAULTS, ...vols }); a.resume(); for (let i = 0; i < 1000 && !a.modelActive; i++) await new Promise(r => setTimeout(r, 5)); if (!a.modelActive) throw new Error('the engine model did not start');
    if (only) for (const [k, n] of Object.entries((a as unknown as { A: Record<string, AudioNode> }).A)) if (['ftg', 'rtg', 'wdg', 'gdg', 'scg'].includes(k) && k !== only) n.disconnect();
    const ear = { x: 0, z: 0, h: 0, vx: 0, vz: 0 }, frame = () => { a.engine(V, Math.abs(V.u), true, 1 / FPS); a.rivals(cars, ear); see?.(a); }; frame();
    for (let k = 1; k < secs * FPS; k++) void ctx!.suspend(k / FPS).then(() => { try { frame(); } finally { void ctx!.resume(); } });
    const o = await ctx!.startRendering(), L = o.getChannelData(0), R = o.getChannelData(1); let bad = 0; for (const d of [L, R]) for (const v of d) if (!(Math.abs(v) <= 1)) bad++;
    return { L, R, nodes: nodes + 1, bad }; // (and the engine model's own node)
  } finally { window.AudioContext = was; a.dispose(); }
}
/** a stock coupe standing on asphalt, and what is different about it */
const car = (o: Partial<Vehicle> & { redline?: number } = {}): Vehicle => { const P = carParams(ARCHETYPES.coupe, STOCK_CFG.perf, TUNE_DEF), V = makeVehicle({ ...P, redline: o.redline ?? P.redline }); return Object.assign(V, { on: ['asphalt', 'asphalt', 'asphalt', 'asphalt'] }, o); };
Object.assign(window, { BENCH: { play, car } });
