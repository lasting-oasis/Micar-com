// The game driven on the physics core (packages/physics DESIGN.md section 13). CoreDriver has the old Driver's surface
// (world/driver.ts): one Vehicle object that everything else reads and writes (walls, the race runner, the HUD, the
// sound, the camera), stepped at the same fixed 1/120 s from the render loop with the same fuel burn and collisions.
// Each sub-step:
//   1. reads from the Vehicle what the outside may have changed since the last one (a wall's push and bounce, the
//      race runner's pins and grid places, a respawn, a refill, a blown engine), sim to core: X = z, Y = x,
//      (hx, hy) = (cos h, sin h), u, v and r = w unchanged;
//   2. sorts the pedals as the old model does (the down pedal held at a standstill selects reverse; with neither
//      pedal down at a walk or slower the car is held on its brakes, so it stands still as the old model's does) and
//      turns the Input into the core's Controls through the assist layer (assists.ts), steer = -Input.steer;
//   3. steps the core once (its own step is 1/120 s, in four substeps);
//   4. writes back every field a reader uses, in its old unit and sense, into the same Vehicle object.
// Race starts: while the race runner holds the car on the line, the brakes and the clutch are held and the throttle
// pedal sets the launch revs; at the green they are let go, and the clutch bites at those revs.
import { AUTO_GEAR, SLIDE_FROM, SURFACE, createTelemetry, createVehicle, defaultControls, dsin, engineTorque, peakSlipRatio, placeVehicle, rearSlip, setRolling, setSurface, setWear, step, telemetry } from '@micar/physics';
import type { Controls, SurfaceName, SurfaceSample, Telemetry, VehicleModel, VehicleState, WorldQuery } from '@micar/physics';
import type { Actions } from '../actions';
import { NOS_REST, type Input, type Params, type Vehicle, type VehicleSpec } from '../physics';
import { Driver, STEP, type DriveOpts, type DriveState } from '../driver';
import { STOCK_CFG, TUNE_DEF } from '../data';
import type { SurfaceId } from '../surface';
import { ASSISTS, DEFAULT_PRESET, applyAssists, assistMemory, type AssistMemory, type AssistPreset, type DriverWish, type SystemsChoice } from './assists';
import { coreModelFor, type CoreCar, type CoreCarModel } from './model';
import { RPM, paramsFor, stepped } from './params';
import { CoreRides } from './rivals';
import type { Rides } from '../strip/racer';
import type { TyreView } from '../tyreView';

/** Fuel drawn for the same power on race fuel or E85 (the fuel-1 part), as a multiple of pump fuel's (DESIGN.md 11). */
export const FUEL_1_FLOW = 1.3;

/** What the game's ground is to the core. The town, the hub's roads and a drag strip are asphalt. */
export const GROUND: Readonly<Record<SurfaceId, SurfaceName>> = { asphalt: 'asphalt', kerb: 'kerb', grass: 'grass', gravel: 'gravel-trap' };
/** A kerb's ribs and the lumps of a verge: this far apart along each axis, radians a metre (1.2 m and 1.6 m), so no wheel meets the same height as the next. */
const RIB_X = 2 * Math.PI / 1.2, RIB_Y = 2 * Math.PI / 1.6;

/**
 * The game's ground under the core's wheels: the material the game found under each wheel (Vehicle.on, written before
 * the step) and its roughness as a height, which works the suspension and unloads the tyres. The ground is not sloped:
 * the game's roads are flat, and a rib takes as much on the way up as it gives on the way down.
 */
class GameGround implements WorldQuery {
  private on: readonly SurfaceId[] = ['asphalt', 'asphalt', 'asphalt', 'asphalt'];
  private x = 0; private y = 0; private hx = 1; private hy = 0;
  aim(V: Vehicle, s: VehicleState): void { this.on = V.on; this.x = s.x; this.y = s.y; this.hx = s.hx; this.hy = s.hy; }
  surfaceAt(x: number, y: number, out: SurfaceSample): void {
    // which wheel is asking: the core and the game both count front left, front right, rear left, rear right
    const dx = x - this.x, dy = y - this.y, ahead = dx * this.hx + dy * this.hy, left = dy * this.hx - dx * this.hy;
    const name = GROUND[this.on[(ahead >= 0 ? 0 : 2) + (left >= 0 ? 0 : 1)]];
    setSurface(out, name);
    const bump = SURFACE[name].bump;
    if (bump > 0) out.height = 0.5 * bump * (dsin(RIB_X * x) + dsin(RIB_Y * y));
  }
}

// The old model's drive rules the readers were drawn for (world/physics.ts): the perfect-shift window
// (0.9 redline to redline + 150 rpm), the over-rev count (above redline + 100 rpm with the throttle down, the drag
// race blows the engine at 1.5 s), the blow-off valve's 0.4 s, the spin flags' 8/s and the accelerometer's 10/s.
const PERFECT_LO = 0.9, PERFECT_HI_RPM = 150, OVERREV_RPM = 100, OVERREV_MAX = 3, OVERREV_LAST = 1, PERFECT_T = 1.2, BOV_T = 0.4;
// The nitrous bottle left alone fills again slowly (params.ts nitrousOf: P.nos.regen), NOS_REST after the last push, and
// an emptied one opens again with this many seconds of shot in it.
const NOS_OPEN = 3;
/** The nitrous kit in the car, as the shop names it. */
const kitIn = (c: CoreCarModel): string | undefined => c.build.parts.find(p => p.id.startsWith('nitrous-'))?.id;
const SPIN_RATE = 8, AX_RATE = 10;
/** The handbrake throws a car into a slide from this speed on (m/s; below it, it is a parking brake), and the slide is over once the rear has gripped for so long (s). */
const THROW_FROM = 6, GRIPPED_T = 0.35;
/** A driven wheel counts as spinning (or locked) past this many times its tyre's peak slip ratio: the readers' spin flag. */
export const SPIN_PAST_PEAK = 1.5;
/** ... and its tread slides over the road at more than this, m/s (a walk). */
export const SPIN_SLIDE = 1.5;
/** The auto clutch bites at this share over idle when pulling away gently (the core's own bite is 1.15 x idle). */
const GENTLE_BITE = 1.15;
// Holding a converter car on the brake at the line: wheel speed (rad/s) that counts as creeping, and how fast the foot comes back.
const CREEP = 0.5, BACK_OFF = 0.97;

/** The share of the pedal's travel over which the engine's closed-throttle drag fades out (pedalThrottle). */
export const PEDAL_DRAG = 0.05;

/**
 * With neither pedal down the car is held on its brakes below this road speed, m/s (a walk): the old model's car
 * stands still with no key held, and a converter's creep (1 to 2 m/s) would otherwise move an automatic on for as
 * long as nothing is pressed, the brake key at a standstill selecting reverse (the hold of a modern automatic's
 * brake-hold button, always on). The hold comes on in a straight line from nothing there to STAND_BRAKE at rest.
 */
export const STAND_SPEED = 2.5;
export const STAND_BRAKE = 0.3;

/**
 * The throttle for a pedal (0 to 1) as a drive-by-wire car maps it: past the first PEDAL_DRAG of its travel the pedal
 * asks for that share of the engine's full torque at its present speed and boost (the old model's pedal times torque),
 * and over that first part the closed-throttle drag (friction and pumping, or an electric car's regeneration) fades
 * out, so a lifted foot brakes on the engine as ever. The core's throttle is the throttle plate, whose torque runs in a
 * straight line from that drag to full: passed through, the bottom fifth of a trigger's travel or two fifths of a touch
 * stick's made no drive (at 1,000 rpm a Camry's engine made -14 N m at 10% and 4% of its torque at 20%). Above
 * redline the pedal is passed through (the limiter is cutting the torque).
 */
export function pedalThrottle(s: VehicleState, pedal: number): number {
  const p = pedal > 0 ? (pedal < 1 ? pedal : 1) : 0;
  const e = s.model.engine, w = s.engineOmega;
  if (p === 0 || p === 1 || !(w <= e.redline)) return p;
  const t0 = engineTorque(e, w, 0, s.boost), t1 = engineTorque(e, w, 1, s.boost);
  if (!(t1 > t0) || !(t0 < 0)) return p;
  const want = p * (t1 > 0 ? t1 : 0) + (p < PEDAL_DRAG ? (1 - p / PEDAL_DRAG) * t0 : 0);
  const th = (want - t0) / (t1 - t0);
  return th > p ? (th < 1 ? th : 1) : p;
}

/**
 * The engine speed (rad/s) a hard launch is made at: where the full-throttle curve, with its boost built, first reaches
 * 90% of its peak, held between 1.5 x idle and 0.6 x redline. 0 for an electric car. (Read off the curve without boost,
 * a turbo engine reached 90% of that at once, so it launched at 1.5 x idle, off boost: the GT-RR at 1,125 rpm, half a
 * second slower to 60 than at its 3,000.)
 */
export function bestLaunch(m: VehicleModel): number {
  const e = m.engine;
  if (e.kind === 'electric' || m.driveline.launch === 'direct') return 0;
  const table = e.wot;
  const top = Math.min(e.n - 1, Math.floor(e.redline / e.dOmega));
  let peak = 0;
  for (let i = 0; i <= top; i++) if (table[i] > peak) peak = table[i];
  let at = e.redline;
  for (let i = 0; i <= top; i++) if (table[i] >= 0.9 * peak) { at = i * e.dOmega; break; }
  return Math.max(1.5 * e.idle, Math.min(0.6 * e.redline, at));
}

/** Why a car cannot hold a power slide, or null when it can: front-wheel drive, or an engine that cannot spin the rear tyres in second gear. */
export function cannotDrift(m: VehicleModel): string | null {
  const d = m.driveline, ch = m.chassis;
  if (d.layout === 'FWD') return 'front-wheel drive';
  const rear = d.layout === 'RWD' ? 1 : d.centre.kind === 'fixed' ? 1 - d.centre.frontShare : 0.5;
  let peak = 0;
  for (let i = 0; i < m.engine.n; i++) if (m.engine.wot[i] > peak) peak = m.engine.wot[i];
  const g = d.gears.length > 1 ? d.gears[1] : d.gears.length > 0 ? d.gears[0] : 0;
  const push = peak * g * d.finalDrive * d.efficiency * rear / m.tyreRear.radius;
  const load = ch.mass * 9.80665 * ch.a / ch.wheelbase, grip = m.tyreRear.muY0 * m.tyreRear.muXRatio * load;
  return push > grip ? null : 'the engine cannot spin the rear tyres';
}

/**
 * Whether the HUD's SHIFT cue (hud.ts, raceHud.ts: manual, near redline, not in top gear) belongs on screen: the gears
 * are the driver's (`manual`), and on the core a shift press changes gear in this car with these assists (a stepped
 * box of more than one gear, the gears not Casual's). A CVT counts six ratios in its old-model Params for the
 * straight-line run, so the cue read off P.gears alone flashed on it for good in a drag race.
 */
export function shiftCue(driver: Driver | null, manual: boolean): boolean {
  return manual && !(driver instanceof CoreDriver && !driver.takesShifts());
}

/** The core's model of the car, its state, and the game's Vehicle it fills: the adapter between the two. */
const KEPT = ['s', 'c', 'tel', 'mem', 'systems', 'lplaced', 'lx', 'lz', 'lh', 'lu', 'lv', 'lw', 'lgear', 'lrpm', 'lboost', 'lnos',
  'reverse', 'revHold', 'want', 'wasManual', 'holding', 'backOff', 'lastThrottle', 'lastDrift', 'thrown', 'gripped'] as const;
/** Data as JSON keeps it to the last digit: typed arrays as lists, what is no number by its name; the car's make (`model`) left out. */
function plain(x: unknown): unknown {
  if (typeof x === 'number') return Number.isFinite(x) ? x : String(x);
  if (ArrayBuffer.isView(x)) return Array.from(x as unknown as ArrayLike<number>, plain);
  if (Array.isArray(x)) return x.map(plain);
  if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).filter(([k]) => k !== 'model').map(([k, v]) => [k, plain(v)]));
  return x;
}
/** The same data back in what holds it now: objects and arrays stay the ones they are. */
function refill(now: unknown, was: unknown): unknown {
  if (now && typeof now === 'object' && was && typeof was === 'object') {
    for (const k of Object.keys(was)) (now as Record<string, unknown>)[k] = refill((now as Record<string, unknown>)[k], (was as Record<string, unknown>)[k]);
    return now;
  }
  return was === 'NaN' || was === 'Infinity' || was === '-Infinity' ? Number(was) : was;
}

export class CoreDriver extends Driver {
  /** This driver drives on the core (world/driver.ts's Driver drives on the old model). */
  readonly kind = 'core' as const;
  /** The core's model of the car and its build, and the car's state. */
  core: CoreCarModel;
  s: VehicleState;
  /** The assist preset (DESIGN.md 13), and the systems as a Pure driver has them switched. */
  preset: AssistPreset = DEFAULT_PRESET;
  systems: SystemsChoice = { abs: true, tcs: true, esc: true };
  /** Told when a drift is asked of a car that cannot drift (the scene puts it on the banner). */
  notice: ((txt: string) => void) | null;

  readonly car: CoreCar;
  /** The build it is on. */
  state: DriveState;
  /** The cars its rivals drive (rivals.ts). */
  readonly rides: Rides = new CoreRides(this);
  private steerMul = 1;
  private readonly c: Controls = defaultControls();
  private readonly tel: Telemetry = createTelemetry();
  private readonly mem: AssistMemory = assistMemory();
  private readonly wish: DriverWish = { steer: 0, steerMul: 1, throttle: 0, brake: 0, handbrake: 0, gear: AUTO_GEAR, nitrous: false, drift: false };
  private readonly ground = new GameGround();
  private lplaced = -1;
  // What this driver last wrote into the Vehicle: a field that differs at the next sub-step was changed outside.
  private lx = 0; private lz = 0; private lh = 0; private lu = 0; private lv = 0; private lw = 0;
  private lgear = 1; private lrpm = 0; private lboost = 0; private lnos = 0;
  // The pedals and the gear lever: reverse selected, the old model's 0.25 s hold that selects it, a manual's gear.
  private reverse = false; private revHold = 0; private want = 1; private wasManual = false;
  // The race start: held on the line, the foot coming back off a creeping converter car, the launch revs set.
  private holding = false; private backOff = 1; private launch = 0;
  private lastThrottle = 0; private lastDrift = false;
  // The handbrake pulled at speed throws the car into a slide, which is a drift asked for (slideAsked); how long the rear has gripped since.
  private thrown = false; private gripped = 0;

  constructor(car: CoreCar, spec: VehicleSpec, state: DriveState, start: { x: number; z: number; h: number },
    extras: { actions?: Actions; notice?: (txt: string) => void; preset?: AssistPreset; /** its model, when it is not the car and build's own (a rival's power) */ core?: CoreCarModel } = {}) {
    super(spec, state, start, extras.actions);
    this.car = car; this.state = state;
    this.notice = extras.notice ?? null;
    if (extras.preset) this.preset = extras.preset;
    this.core = extras.core ?? coreModelFor(car, state.cfg.perf, state.tune);
    this.s = createVehicle(this.core.model);
    this.launch = bestLaunch(this.core.model);
    this.steerMul = steerMulOf(state);
    this.V.P = paramsFor(this.core.model, spec, state.cfg.perf, state.tune, this.stock());
    this.V.nos = this.V.P.nos.cap;
    this.warm();
    this.putDown();
  }

  /**
   * The fuel the throttle draws, as a multiple of the old model's (FUEL_PER_THR): race fuel or E85 (the fuel-1 part, an
   * ECU at its third tier) takes 1.3 times the fuel for the same power (DESIGN.md 11: its energy per kilogram is lower),
   * so the tank empties that much faster under power. The speed term (the car's own running) is unchanged.
   */
  protected override get thirst(): number { return this.fuelFlow; }
  get fuelFlow(): number {
    if (this.flowOf !== this.core) { this.flowOf = this.core; this.flow = this.core.build.parts.some(p => p.id === 'fuel-1') ? FUEL_1_FLOW : 1; }
    return this.flow;
  }
  private flowOf: CoreCarModel | null = null; private flow = 1;

  /** New parts or tune: the car keeps its place, speed and gear (DESIGN.md 13; world/driver.ts rebuild). */
  override rebuild(spec: VehicleSpec, state: DriveState): void {
    const next = coreModelFor(this.car, state.cfg.perf, state.tune), V = this.V;
    this.steerMul = steerMulOf(state); this.state = state;
    if (next === this.core) return;
    const old = this.s, was = this.core, bottle = was.model.nitrous;
    this.core = next;
    this.s = createVehicle(next.model);
    this.launch = bestLaunch(next.model);
    this.s.time = old.time; this.s.distance = old.distance; this.s.energyUsed = old.energyUsed;
    placeVehicle(this.s, old.x, old.y, old.hx, old.hy);
    const P = paramsFor(next.model, spec, state.cfg.perf, state.tune, this.stock());
    V.P = P;
    // A kit just fitted comes full. The same one keeps what is in its bottle, whatever the dyno makes of the shot.
    V.nos = P.nos.cap * (bottle !== null && kitIn(was) === kitIn(next) ? old.nitrousLeft / bottle.bottleMass : 1);
    this.carryMotion(old.u, old.v, old.r, old.gear !== 0 ? old.gear : old.gearNext);
    this.s.nitrousLeft = this.nosMass(V.nos);
    this.warm();
    this.writeBack(0);
  }

  /** Whether a manual's shift press changes gear here: a stepped box of more than one gear, and gears that are not the assists' (Casual shifts for the driver). */
  takesShifts(): boolean {
    const m = this.s.model;
    return stepped(m) && m.driveline.gears.length > 1 && !ASSISTS[this.preset].autoGears;
  }

  /** Put the car at (x, z) metres facing h, stopped, in first gear, the engine idling (world/driver.ts place). */
  override place(x: number, z: number, h: number): void { super.place(x, z, h); this.putDown(); }

  // The core's car where the game's has been put (resetVehicle, startVehicle: V.placed counts them), standing, idling.
  private putDown(): void {
    const s = this.s, V = this.V;
    s.gear = 1; s.gearNext = 1; s.shiftTimer = 0;
    placeVehicle(s, V.z, V.x, Math.cos(V.h), Math.sin(V.h));
    if (stepped(s.model) && s.model.driveline.gears.length > 0) s.ratio = s.model.driveline.gears[0];
    s.nitrousLeft = this.nosMass(V.nos);
    this.resetPedals();
    this.writeBack(0);
    this.lplaced = V.placed;
  }

  /** What its next step reads besides the game's Vehicle, as plain data: a recording starts a car from here again (lab/trace.ts). The car itself, its build and its aids are not in it. */
  kept(): unknown { return plain(KEPT.map(k => this[k as keyof this])); }
  /** A car as kept() told of it. The Vehicle it goes with is put back first, by whoever does this. */
  keep(from: unknown): void { const now = KEPT.map(k => this[k as keyof this] as unknown), next = refill(now, from) as unknown[]; KEPT.forEach((k, i) => { (this as Record<string, unknown>)[k] = next[i]; }); }

  private stock(): VehicleModel { return coreModelFor(this.car, STOCK_CFG.perf, TUNE_DEF).model; }

  // New tyres at their best temperature, and cold brakes: what a car is got into with, and starts a race on. They heat,
  // fade and wear with every preset, the rivals' too, and the HUD shows it (tyreView.ts).
  private warm(): void { setWear(this.s, 1); }
  /** Its tyres and brakes for the HUD, read where they are. */
  get tyres(): TyreView {
    if (this.shown?.temp !== this.s.tyreTemp) { const s = this.s, { tyreFront: f, tyreRear: r, brakes } = s.model; this.shown = { temp: s.tyreTemp, life: s.tyreLife, brake: s.brakeTemp, best: [f.tempBest, r.tempBest], spread: [f.tempSpread, r.tempSpread], fade: brakes.fadeTemp }; }
    return this.shown!;
  }
  private shown: TyreView | null = null;

  protected override advance(J: Input, opts: DriveOpts): void { this.subStep(J, opts.drift, opts.held ? opts.held() : false); }

  /** One sub-step of 1/120 s with the input as the race runner and the fuel tank left it. */
  subStep(J: Input, drift: boolean, held: boolean): void {
    const s = this.s, c = this.c, m = s.model, V = this.V, dt = STEP;
    this.syncIn();
    const cfg = ASSISTS[this.preset];

    // The pedals, as the old model has them: the up pedal drives and the down pedal brakes; the down pedal held alone
    // for 0.25 s near a standstill selects reverse and then drives backward; the up pedal near a standstill selects drive.
    let thr: number, brk: number;
    if (this.reverse) {
      thr = J.back; brk = J.fwd;
      if (s.u > -0.8 && J.fwd > 0 && !J.back) { this.reverse = false; this.want = 1; thr = J.fwd; brk = 0; }
    } else {
      thr = J.fwd; brk = J.back;
      if (s.u < 0.8 && J.back > 0 && !J.fwd) {
        this.revHold += dt;
        if (this.revHold > 0.25) { this.reverse = true; thr = J.back; brk = 0; }
      } else this.revHold = 0;
    }
    // Nothing pressed at a walk or slower: held on the brakes, so a stopped car stays stopped (STAND_SPEED).
    if (!(thr > 0) && !(brk > 0) && !held) {
      const u = Math.abs(s.u);
      if (u < STAND_SPEED) brk = STAND_BRAKE * (1 - u / STAND_SPEED);
    }

    // The gear lever: a manual's shift edges (first from reverse, reverse from first at a walk), else the car's own.
    const n = stepped(m) ? m.driveline.gears.length : 1, manual = J.manual && !cfg.autoGears;
    V.perfect = false;
    if (manual) {
      if (!this.wasManual) this.want = s.gear >= 1 ? s.gear : 1;
      // A box that is not a manual changes up by itself rather than let the output turn the engine past redline
      // (systems.ts autoShift): the gear asked for follows it up, never asks it back down (asked for the lower gear,
      // it went 2-1-2 and 4-3-4 as the revs fell, and the next shift-up press only caught up with it).
      const inBox = s.shiftTimer > 0 ? s.gearNext : s.gear;
      if (n > 1 && m.driveline.transmission !== 'manual' && !this.reverse && inBox > this.want && inBox <= n) this.want = inBox;
      if (J.shiftUp) {
        if (this.reverse) { this.reverse = false; this.want = 1; }
        else if (this.want < n && s.shiftTimer <= 0) {
          const rpm = this.tel.rpm, red = V.P.redline;
          if (rpm > red * PERFECT_LO && rpm <= red + PERFECT_HI_RPM) { V.perfectT = PERFECT_T; V.perfect = true; V.perfectN = (V.perfectN || 0) + 1; }
          this.want++; V.shiftFlash = 0.25;
        }
      }
      if (J.shiftDn && s.shiftTimer <= 0) {
        if (this.want > 1) this.want--;
        else if (!this.reverse && Math.abs(s.u) < 1.5) this.reverse = true;
      }
    } else this.want = s.gear >= 1 ? s.gear : 1;
    this.wasManual = manual;

    const w = this.wish;
    w.steer = -J.steer; w.steerMul = this.steerMul;
    w.throttle = pedalThrottle(s, thr); w.brake = brk; w.handbrake = J.hb ? 1 : 0; w.nitrous = J.nos && !V.nosDry; w.thrown = this.slideAsked(J.hb && !held, thr); w.drift = drift || w.thrown;
    w.gear = this.reverse ? -1 : manual ? this.want : AUTO_GEAR;
    applyAssists(cfg, w, s, this.tel, this.mem, this.systems, c, dt);
    c.autoClutch = true; c.clutch = 0;
    // Pulling away: the auto clutch bites at revs the pedal sets, from a gentle 1.15 x idle to a hard launch's (an
    // auto clutch left at the core's own bite would bog a manual car at idle).
    const bite = GENTLE_BITE * m.engine.idle;
    c.launchOmega = this.launch > bite ? bite + Math.max(0, Math.min(1, thr)) * (this.launch - bite) : 0;

    if (held) this.holdAtLine(J.fwd);
    else if (this.holding) this.holding = false;
    // The race runner blew the engine: no drive (not even an automatic's creep) until the page mends it.
    if (V.blown) { c.throttle = 0; c.gear = 0; }
    if (drift && !this.lastDrift && this.notice) {
      const why = cannotDrift(m);
      if (why) this.notice(`This car cannot drift: ${why}`);
    }
    this.lastDrift = drift;

    const left = s.nitrousLeft, dist = s.distance;
    this.ground.aim(V, s);
    step(s, c, this.ground);
    telemetry(s, this.tel);
    this.afterStep(dt, left, dist, thr, J);
  }

  // Whether the handbrake asks for a slide: from a pull at speed for as long as the lever is up, and after it for as long as
  // the pedal keeps the rear sliding. A foot off the pedal, or a rear that has gripped again, gives the car its stability control
  // and its steering limit back. (Without this both held a handbrake turn to 7 to 15 degrees: nothing a driver would call a slide.)
  private slideAsked(lever: boolean, thr: number): boolean {
    const s = this.s;
    if (lever && s.u > THROW_FROM) { this.thrown = true; this.gripped = 0; }
    else if (this.thrown) {
      this.gripped = Math.abs(rearSlip(s)) < SLIDE_FROM ? this.gripped + STEP : 0;
      if (s.u < THROW_FROM / 2 || (!lever && (!(thr > 0) || this.gripped > GRIPPED_T))) this.thrown = false;
    }
    return this.thrown;
  }

  // The runner holds the car on the line: both brakes on, a clutch car's clutch pedal down, and the throttle pedal
  // setting the revs from idle to a hard launch's, which the right foot holds. A converter car is held on the brake
  // alone (its foot comes back if the driven wheels creep); an electric car simply waits.
  private holdAtLine(pedal: number): void {
    const s = this.s, c = this.c, m = s.model, e = m.engine, d = m.driveline;
    if (!this.holding) { this.holding = true; this.backOff = 1; this.warm(); } // a race starts on new tyres, warm, and cold brakes, whatever was driven before it: every run of an event compares
    this.reverse = false; this.revHold = 0;
    c.gear = c.gear === -1 ? AUTO_GEAR : c.gear;
    c.brake = 1; c.handbrake = 1; c.nitrous = false;
    if (this.launch <= 0) { c.throttle = 0; return; }
    const p = Math.max(0, Math.min(1, pedal)), target = e.idle + p * (this.launch - e.idle);
    if (d.launch === 'clutch') { c.autoClutch = false; c.clutch = 1; }
    c.launchOmega = target;
    if (p <= 0) { c.throttle = 0; return; }
    // The throttle at which the engine, unloaded, makes no torque at the target (it settles there), and a correction
    // for the speed it is off by.
    const t0 = engineTorque(e, target, 0, s.boost), t1 = engineTorque(e, target, 1, s.boost);
    const hold = t1 > t0 ? -t0 / (t1 - t0) : 0;
    let th = hold + 4 * (target - s.engineOmega) / target;
    if (d.launch === 'converter') {
      let creeping = false;
      for (let i = 0; i < 4; i++) if (Math.abs(s.wheelOmega[i]) > CREEP) creeping = true;
      if (creeping) this.backOff *= BACK_OFF;
      th = th * this.backOff;
    }
    c.throttle = Math.max(0, Math.min(1, th));
  }

  // Everything the outside may have written since this driver's last sub-step, into the core's state.
  private syncIn(): void {
    const V = this.V, s = this.s;
    if (V.placed !== this.lplaced) { this.putDown(); return; } // a grid place, a respawn, back on the road
    const stopped = V.u === 0 && V.v === 0 && V.w === 0;
    const dx = V.x - this.lx, dz = V.z - this.lz;
    {
      if (dx !== 0 || dz !== 0) { s.x = V.z; s.y = V.x; }
      if (V.h !== this.lh) { s.hx = Math.cos(V.h); s.hy = Math.sin(V.h); }
      if (V.u !== this.lu || V.v !== this.lv || V.w !== this.lw) {
        // A wall's bounce, a car's push, the runner's pins: the body's speeds change at once; the wheels keep turning
        // and their tyres take it up as slip, unless the car was stopped dead (held on the line, put somewhere).
        s.u = V.u; s.v = V.v; s.r = V.w;
        if (stopped) this.stopWheels();
      }
    }
    if (V.gear !== this.lgear) {
      if (V.gear === -1) this.reverse = true;
      else {
        const n = stepped(s.model) ? s.model.driveline.gears.length : 1, g = Math.max(1, Math.min(n, Math.round(V.gear) || 1));
        this.reverse = false; this.want = g; s.gear = g; s.gearNext = g; s.shiftTimer = 0;
      }
    }
    if (V.rpm !== this.lrpm && V.rpm > 0) s.engineOmega = V.rpm * RPM;
    if (V.boost !== this.lboost) s.boost = Math.max(0, Math.min(1, V.boost));
    if (V.nos !== this.lnos) s.nitrousLeft = this.nosMass(V.nos);
  }

  // Every field a reader uses, in its old unit and sense.
  private afterStep(dt: number, nitrousBefore: number, distBefore: number, pedal: number, J: Input): void {
    const V = this.V, s = this.s, c = this.c, m = s.model, P = V.P;
    // Nitrous flowed this sub-step if the bottle went down. The race runner fills it at every start; left alone it fills
    // again by itself, slowly, in a race too, and once emptied it stays shut until there is a push in it again.
    V.nosOn = s.nitrousLeft < nitrousBefore; V.nosFree = !J.nos;
    if (V.nosOn) { if (V.nosRest >= NOS_REST) V.nosFires++; V.nosRest = 0; } else V.nosRest = Math.min(NOS_REST, V.nosRest + dt);
    const kit = m.nitrous;
    if (kit !== null && V.nosRest >= NOS_REST && s.nitrousLeft < kit.bottleMass) s.nitrousLeft = Math.min(kit.bottleMass, s.nitrousLeft + P.nos.regen * kit.flow * dt);
    if (P.nos.cap > 0 && s.nitrousLeft <= 0) V.nosDry = true;
    else if (V.nosDry && V.nosFree && this.nosSeconds(s.nitrousLeft) >= Math.min(NOS_OPEN, P.nos.cap)) V.nosDry = false;
    // Blow-off: the throttle shut on a boosted turbo.
    if (m.engine.kind === 'turbo' && this.lastThrottle > 0.3 && c.throttle < 0.1 && s.boost > 0.5 && V.bov <= 0) V.bov = BOV_T;
    if (V.bov > 0) V.bov -= dt;
    this.lastThrottle = c.throttle;
    V.thr = V.blown ? pedal : c.throttle;
    V.brk = c.brake;
    V.hand = c.handbrake > 0;
    V.steer = c.steer;
    V.revHold = this.revHold;
    if (V.perfectT > 0) V.perfectT -= dt;
    if (V.shiftFlash > 0) V.shiftFlash -= dt;
    // Spin flags: an axle whose wheel spins or locks well past its tyre's peak slip, and visibly so (its tread moving
    // over the road at a walk or more: a car braked to a stop is not skidding), followed at 8/s.
    let f = 0, r = 0;
    for (let i = 0; i < 4; i++) {
      const p = i < 2 ? m.tyreFront : m.tyreRear, pk = peakSlipRatio(p, s.wheelLoad[i] > 0 ? s.wheelLoad[i] : 0, 1);
      const slide = Math.abs(s.wheelOmega[i] * p.radius - s.u);
      if (pk > 0 && slide > SPIN_SLIDE && Math.abs(this.tel.wheelSlipRatio[i]) > SPIN_PAST_PEAK * pk) { if (i < 2) f = 1; else r = 1; }
    }
    const k = Math.min(1, dt * SPIN_RATE);
    V.spinF += (f - V.spinF) * k; V.spinR += (r - V.spinR) * k;
    // The old model's over-rev count, on the core's revs and the runner's 1.5 s: a shift left too late. With no gear left
    // to take (the last one, reverse, a box without steps) the count stops short of a blown engine, and the limiter is
    // still heard (audio.ts).
    const rpm = this.tel.rpm, most = stepped(m) && s.gear > 0 && s.gear < m.driveline.gears.length ? OVERREV_MAX : OVERREV_LAST;
    V.overRev = Math.max(0, Math.min(most, V.overRev + ((rpm > P.redline + OVERREV_RPM && c.throttle > 0 && s.shiftTimer <= 0) ? dt : -dt * 2)));
    let fx = 0;
    for (let i = 0; i < 4; i++) fx += s.wheelFx[i];
    V.Fdrive = fx;
    // An electric car's motor load with its sign: what the pedals ask, less what the ground gives back lifting off.
    V.mot = P.motor ? (c.throttle > 0 ? c.throttle : s.u > 1 && fx < 0 ? -Math.min(1, -fx / (P.mass * 9.81 * 0.3)) : 0) : 0;
    V.odo += Math.abs(s.distance - distBefore);
    hydStep(V, J, dt);
    this.writeBack(dt);
    V.top = Math.max(V.top, Math.abs(V.u));
  }

  // The state's place, speeds, engine and gear into the Vehicle (the fields the outside may write), and a note of them.
  private writeBack(dt: number): void {
    const V = this.V, s = this.s, m = s.model;
    // Heading: the core turns a unit vector; the game's h is an angle that is never wrapped, so it takes the turn.
    const h0 = Number.isFinite(V.h) ? V.h : 0, ch = Math.cos(h0), sh = Math.sin(h0);
    V.h = h0 + Math.atan2(ch * s.hy - sh * s.hx, ch * s.hx + sh * s.hy);
    V.x = s.y; V.z = s.x;
    V.u = s.u; V.v = s.v; V.w = s.r;
    V.vz = s.u * s.hx - s.v * s.hy; V.vx = s.u * s.hy + s.v * s.hx;
    V.ax += (s.ax - V.ax) * Math.min(1, dt * AX_RATE);
    V.beta = Math.atan2(s.v, Math.max(Math.abs(s.u), 1.2));
    V.delta = 0.5 * (s.wheelSteer[0] + s.wheelSteer[1]);
    V.rpm = Math.max(0, s.engineOmega / RPM);
    // -1 reverse, a forward gear; never 0 (the old model has no neutral and the HUD would print it): mid-shift into
    // neutral reads as the gear it is going to, or the last one.
    let g = s.gear;
    if (g === 0) g = s.gearNext !== 0 ? s.gearNext : this.lgear !== 0 ? this.lgear : 1;
    V.gear = g;
    V.shift = s.shiftTimer > 0 ? s.shiftTimer : 0;
    V.boost = m.engine.kind === 'turbo' || m.engine.kind === 'supercharged' ? Math.max(0, Math.min(1, s.boost)) : 0;
    V.nos = this.nosSeconds(s.nitrousLeft);
    this.lx = V.x; this.lz = V.z; this.lh = V.h; this.lu = V.u; this.lv = V.v; this.lw = V.w;
    this.lgear = V.gear; this.lrpm = V.rpm; this.lboost = V.boost; this.lnos = V.nos;
  }

  // The body set moving at the speeds given, the wheels and the engine with it, in the gear it was in (reverse, or a
  // forward gear the new box has: its top if it has fewer).
  private carryMotion(u: number, v: number, r: number, gear: number): void {
    const s = this.s, m = s.model, d = m.driveline;
    if (u !== 0 || r !== 0) setRolling(s, u, r);
    s.v = v;
    this.resetPedals();
    if (gear === -1) { this.reverse = true; s.gear = -1; s.gearNext = -1; }
    else if (gear >= 1 && stepped(m) && d.gears.length > 0) {
      const g = Math.min(Math.round(gear), d.gears.length);
      s.gear = g; s.gearNext = g; s.shiftTimer = 0; s.ratio = d.gears[g - 1];
      const l = d.layout, first = l === 'RWD' ? 2 : 0, last = l === 'FWD' ? 1 : 3;
      let wd = 0;
      for (let i = first; i <= last; i++) wd += s.wheelOmega[i];
      wd /= last - first + 1;
      const geared = s.ratio * d.finalDrive * wd;
      s.engineOmega = geared > m.engine.idle ? geared : m.engine.idle;
    }
    this.want = s.gear >= 1 ? s.gear : 1;
  }

  private stopWheels(): void {
    const s = this.s;
    for (let i = 0; i < 4; i++) { s.wheelOmega[i] = 0; s.wheelDefX[i] = 0; s.wheelDefY[i] = 0; s.wheelSlipRatio[i] = 0; s.wheelSlipTan[i] = 0; }
  }

  private resetPedals(): void {
    this.reverse = false; this.revHold = 0; this.want = 1; this.holding = false; this.backOff = 1;
    this.mem.steer = 0; this.mem.ease = 1;
  }

  // Nitrous between the core's kilograms and the game's seconds of shot.
  private nosSeconds(kg: number): number { const n = this.s.model.nitrous; return n !== null && n.flow > 0 ? kg / n.flow : 0; }
  private nosMass(seconds: number): number {
    const n = this.s.model.nitrous;
    return n !== null && n.flow > 0 ? Math.max(0, Math.min(n.bottleMass, seconds * n.flow)) : 0;
  }
}

/** The Garage's steering slider as lock per input (world/physics.ts carParams steerMul): 0.8 slow to 1.2 quick. */
function steerMulOf(state: DriveState): number {
  const t = state.tune?.steer;
  return 1 + 0.2 * (typeof t === 'number' && Number.isFinite(t) ? Math.max(-1, Math.min(1, t)) : 0);
}

/** The hydraulics kit's springs (world/physics.ts hydStep, unchanged): looks only, the car's physics never sees them. */
function hydStep(V: Vehicle, I: Input, dt: number): void {
  const H = V.hyd, k = 70, c = 9;
  const tf = I.hyd && I.hydF ? 1 : 0, tr = I.hyd && I.hydR ? 1 : 0, tl = I.hyd ? (I.hydL ? 1 : I.hydRt ? -1 : 0) : 0;
  if (I.hop && H.hop <= 0) { H.vf += 4.5; H.vr += 4.5; H.hop = 0.6; }
  if (H.hop > 0) H.hop -= dt;
  H.vf += (k * (tf * 0.3 - H.f) - c * H.vf) * dt; H.f += H.vf * dt;
  H.vr += (k * (tr * 0.3 - H.r) - c * H.vr) * dt; H.r += H.vr * dt;
  H.vl += (k * (tl * 0.25 - H.l) - c * H.vl) * dt; H.l += H.vl * dt;
}

/** Whether a driver drives on the core. */
export const isCoreDriver = (d: Driver | null | undefined): d is CoreDriver => d instanceof CoreDriver;

/** The P the driver keeps on its Vehicle (tests). */
export const paramsOf = (d: Driver): Params => d.V.P;
