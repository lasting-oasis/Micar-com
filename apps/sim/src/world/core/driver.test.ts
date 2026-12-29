import { describe, expect, it } from 'vitest';
import { CoreDriver, bestLaunch, cannotDrift, pedalThrottle, shiftCue } from './driver';
import { RPM } from './params';
import { Driver, type DriveOpts } from '../driver';
import { specFor, STOCK_CFG, TUNE_DEF, type CarCfg } from '../data';
import { engineTorque, wheelTravel } from '@micar/physics';
import type { SurfaceId } from '../surface';
import { NO_INPUT, resetVehicle, simStats, startVehicle, syncBody, type Input, type PerfCfg, type Tune } from '../physics';

const ronin = { make: 'Ronin', model: 'GT', rental: true };           // RWD, 6-speed automatic (converter)
const camry = { make: 'Toyota', model: 'Camry', bodyStyle: 'sedan' };   // FWD, 8-speed automatic
// RWD, dual-clutch: a clutch car on the car table's figures (the Mustang now drives on its researched record, a
// six-speed manual: model.test.ts)
const camaro = { make: 'Chevy', model: 'Camaro', bodyStyle: 'sports' };
const corolla = { make: 'Toyota', model: 'Corolla', bodyStyle: 'sedan' }; // FWD, automatic, on the car table's figures
const build = (perf: Partial<PerfCfg> = {}, tune: Partial<Tune> = {}) => ({ cfg: { ...STOCK_CFG, perf: { ...STOCK_CFG.perf, ...perf } } as CarCfg, tune: { ...TUNE_DEF, ...tune } });
const opts = (o: Partial<DriveOpts> = {}): DriveOpts => ({ drift: false, fuel: () => 100, burn: () => {}, collide: () => 0, ...o });
const make = (car: typeof ronin | typeof camry | typeof camaro | typeof corolla, at = { x: 0, z: 0, h: 0 }, b = build()) => new CoreDriver(car, specFor(car), b, at);
const run = (d: CoreDriver, I: Input, seconds: number, o: DriveOpts = opts(), each?: () => void) => {
  for (let f = 0; f < Math.round(seconds * 60); f++) { d.stepFrame(1 / 60, I, o); each?.(); }
};

describe('the game and the core agree on where the car is and which way it goes', () => {
  it('sim to core: X = z, Y = x, (hx, hy) = (cos h, sin h)', () => {
    const d = make(ronin, { x: 3, z: 4, h: 0 });
    expect([d.s.x, d.s.y, d.s.hx, d.s.hy]).toEqual([4, 3, 1, 0]);
    d.place(-7, 12, Math.PI / 2);
    expect(d.s.x).toBe(12); expect(d.s.y).toBe(-7);
    expect(d.s.hx).toBeCloseTo(0, 12); expect(d.s.hy).toBeCloseTo(1, 12);
    expect(d.pose()).toEqual({ x: -14, y: 0, z: 24, rotY: Math.PI / 2 + Math.PI });
  });

  it('driven forward at h = 0 the car goes up +Z in the scene; at h = pi/2 it goes along +X', () => {
    const d = make(ronin, { x: 3, z: 4, h: 0 });
    run(d, { ...NO_INPUT, fwd: 1 }, 3);
    expect(d.V.z - 4).toBeGreaterThan(15);                   // 3 s of full throttle: well over 15 m
    expect(Math.abs(d.V.x - 3)).toBeLessThan(0.05);
    expect(d.V.u).toBeGreaterThan(10);
    expect(d.V.vz).toBeCloseTo(d.V.u, 6); expect(d.V.vx).toBeCloseTo(0, 6);
    const e = make(ronin, { x: 0, z: 0, h: Math.PI / 2 });
    run(e, { ...NO_INPUT, fwd: 1 }, 2);
    expect(e.V.x).toBeGreaterThan(8); expect(Math.abs(e.V.z)).toBeLessThan(0.05);
  });

  it('turned left in the core (the game\'s steer -1) the car turns left in the scene: h grows, it heads for +X from +Z', () => {
    const d = make(ronin);
    run(d, { ...NO_INPUT, fwd: 1 }, 2.5);
    const h0 = d.V.h, x0 = d.V.x;
    run(d, { ...NO_INPUT, fwd: 0.3, steer: -1 }, 1.5);
    expect(d.s.r).toBeGreaterThan(0);                          // the core: yaw to the left
    expect(d.V.w).toBe(d.s.r);
    expect(d.V.h - h0).toBeGreaterThan(0.4);
    expect(d.V.x - x0).toBeGreaterThan(2);                     // left of +Z is +X
    expect(d.V.delta).toBeGreaterThan(0);                      // the drawn front wheels point left
    expect(d.V.steer).toBeGreaterThan(0);
    // and the velocity the walls read agrees with u, v and h (world/physics.ts: vx = u sin h + v cos h)
    expect(d.V.vx).toBeCloseTo(d.V.u * Math.sin(d.V.h) + d.V.v * Math.cos(d.V.h), 9);
    expect(d.V.vz).toBeCloseTo(d.V.u * Math.cos(d.V.h) - d.V.v * Math.sin(d.V.h), 9);
    // the mirror image: steer +1 (right) turns it the other way
    const m = make(ronin);
    run(m, { ...NO_INPUT, fwd: 1 }, 2.5);
    run(m, { ...NO_INPUT, fwd: 0.3, steer: 1 }, 1.5);
    expect(m.V.h).toBeCloseTo(-d.V.h, 6);
    expect(m.V.x).toBeCloseTo(-d.V.x, 6);
  });

  it('core to sim after the outside writes: a wall\'s bounce, a push and a respawn reach the core at the next sub-step', () => {
    const d = make(ronin);
    run(d, { ...NO_INPUT, fwd: 1 }, 2);
    // a wall straight ahead: the town collider reverses the closing speed (x 1.3, then x 0.92) and calls syncBody
    const V = d.V, vz = V.vz, zWas = V.z;
    V.z -= 0.3; V.vz = -0.3 * vz * 0.92; syncBody(V);
    const zPushed = V.z;
    d.stepFrame(1 / 120, NO_INPUT, opts());
    expect(d.s.u).toBeLessThan(0);                             // now rolling back off the wall
    expect(d.s.x).toBeLessThan(zWas - 0.25);                   // pushed out 0.3 m, in the core too
    expect(Math.abs(d.s.x - zPushed)).toBeLessThan(0.05);
    // a respawn at speed zero somewhere else (resetVehicle, as the race runner's grid does)
    resetVehicle(V, 40, -25, 1);
    d.stepFrame(1 / 120, NO_INPUT, opts());
    expect(Math.abs(d.s.x - -25)).toBeLessThan(0.01); expect(Math.abs(d.s.y - 40)).toBeLessThan(0.01);
    expect(Math.abs(V.u)).toBeLessThan(0.05); expect(V.gear).toBe(1);
    expect(Array.from(d.s.wheelOmega).every(w => Math.abs(w) < 1)).toBe(true);
  });
});

describe('what the readers get back, in their old units and sense', () => {
  it('rpm in rev/min: idles between 600 and 1000, and in gear turns at road speed times the gearing', () => {
    const d = make(camry);
    d.stepFrame(1 / 60, NO_INPUT, opts());
    expect(d.V.rpm).toBeGreaterThan(600); expect(d.V.rpm).toBeLessThan(1000);
    expect(d.V.P.idle).toBe(750);
    run(d, { ...NO_INPUT, fwd: 1 }, 6);
    run(d, { ...NO_INPUT, fwd: 0.25 }, 3);
    const s = d.s, m = s.model, g = d.V.gear;
    expect(g).toBeGreaterThanOrEqual(3);
    expect(d.V.shift).toBe(0);
    const wheel = 0.5 * (s.wheelOmega[0] + s.wheelOmega[1]);  // the FWD Camry's driven wheels, rad/s
    const expected = wheel * m.driveline.gears[g - 1] * m.driveline.finalDrive / RPM;
    expect(d.V.rpm).toBeGreaterThan(expected * 0.92);         // a converter slips a little before it locks
    expect(d.V.rpm).toBeLessThan(expected * 1.15);
    // P describes the core's car: the Camry's researched 7,400 rpm redline, in rev/min.
    expect(d.V.P.redline).toBe(7400);
  });

  it('gear: -1 in reverse and never 0, through the automatic\'s shifts, a stop, reverse and a manual\'s gear changes', () => {
    const d = make(camaro), seen = new Set<number>(), note = () => seen.add(d.V.gear);
    run(d, { ...NO_INPUT, fwd: 1 }, 7, opts(), note);         // up through the gears
    run(d, { ...NO_INPUT, back: 1 }, 6, opts(), note);        // braked to a stop, then the down pedal held: reverse
    expect(d.V.gear).toBe(-1);
    expect(d.V.u).toBeLessThan(-1);                           // and it drives backward
    run(d, { ...NO_INPUT, fwd: 1 }, 3, opts(), note);         // the up pedal: forward again
    const man: Input = { ...NO_INPUT, manual: true, fwd: 1 };
    for (let k = 0; k < 4; k++) { run(d, man, 1, opts(), note); d.stepFrame(1 / 60, { ...man, shiftUp: true }, opts()); note(); }
    for (let k = 0; k < 8; k++) { run(d, { ...NO_INPUT, manual: true, back: 1 }, 1, opts(), note); d.stepFrame(1 / 60, { ...NO_INPUT, manual: true, shiftDn: true }, opts()); note(); }
    expect(seen.has(0)).toBe(false);
    expect(seen.has(-1)).toBe(true);
    expect(Math.max(...seen)).toBeGreaterThanOrEqual(4);
    expect([...seen].every(g => g === -1 || (g >= 1 && g <= d.V.P.gears.length))).toBe(true);
  });

  it('manual gears in an automatic or a dual-clutch car: when the box changes up by itself at redline the gear asked for follows it, so it never hunts and the next shift-up press goes up a gear', () => {
    // The gear asked for changed only on a press: the box's own change up at redline was asked back down whenever the
    // revs allowed (a dual-clutch 1 2 1 2 3 4 3 4 5 4 5 in 10 s flat out, the HUD's digit and the shift sound with it),
    // and a press only caught up with the gear the box was already in.
    for (const car of [camaro, camry]) {
      const d = make(car), gears: number[] = [];
      const man: Input = { ...NO_INPUT, manual: true, fwd: 1 };
      run(d, man, 10, opts(), () => { if (gears[gears.length - 1] !== d.V.gear) gears.push(d.V.gear); });
      expect(gears.length, `${car.model}: ${gears.join(' ')}`).toBeGreaterThan(2);
      for (let k = 1; k < gears.length; k++) expect(gears[k], `${car.model}: ${gears.join(' ')}`).toBeGreaterThan(gears[k - 1]);
      const before = d.s.gear;
      d.stepFrame(1 / 60, { ...man, shiftUp: true }, opts());
      run(d, man, 1);
      expect(d.s.gear, car.model).toBe(before + 1);
    }
  });

  it('the HUD\'s SHIFT cue is shown only where a shift press changes gear: not for a CVT, not in Casual (its gears are the car\'s), and as ever on the old model', () => {
    // A CVT is counted as six ratios for the old model's straight-line run, so P.gears had six entries while the core
    // kept the gear at 1: in a drag race (always manual) the Civic and the Prius flashed SHIFT near redline for good;
    // in Casual every automatic upshift was announced by a SHIFT the driver could not act on.
    const civic = { make: 'Honda', model: 'Civic', bodyStyle: 'sedan' };
    const cvt = new CoreDriver(civic, specFor(civic), build(), { x: 0, z: 0, h: 0 });
    expect(cvt.s.model.driveline.transmission).toMatch(/cvt/);
    expect(cvt.V.P.gears.length).toBeGreaterThan(1);
    expect(shiftCue(cvt, true)).toBe(false);
    const casual = new CoreDriver(camry, specFor(camry), build(), { x: 0, z: 0, h: 0 }, { preset: 'casual' });
    expect(shiftCue(casual, true)).toBe(false);
    for (const car of [camry, camaro]) {
      expect(shiftCue(make(car), true), car.model).toBe(true);
      expect(shiftCue(make(car), false), car.model).toBe(false);
    }
    const old = new Driver(specFor(civic), build(), { x: 0, z: 0, h: 0 });
    expect(shiftCue(old, true)).toBe(true);
    expect(shiftCue(old, false)).toBe(false);
    expect(shiftCue(null, true)).toBe(true);
    // And the press does nothing in either, as the cue now says: a CVT stays in its one gear, Casual shifts for itself.
    run(cvt, { ...NO_INPUT, manual: true, fwd: 1 }, 3);
    cvt.stepFrame(1 / 60, { ...NO_INPUT, manual: true, fwd: 1, shiftUp: true }, opts());
    run(cvt, { ...NO_INPUT, manual: true, fwd: 1 }, 1);
    expect(cvt.V.gear).toBe(1);
  });

  it('boost 0 to 1: exactly 0 without a turbo; with the turbo kit it builds at full throttle and never passes 1', () => {
    const na = make(camry);
    let most = 0;
    run(na, { ...NO_INPUT, fwd: 1 }, 4, opts(), () => { most = Math.max(most, na.V.boost); });
    expect(most).toBe(0); expect(na.V.P.turbo).toBeNull();
    const t = make(camry, { x: 0, z: 0, h: 0 }, build({ turbo: 1 }));
    expect(t.V.P.turbo).not.toBeNull();
    expect(t.V.P.turbo!.gain).toBeGreaterThan(0.1); expect(t.V.P.turbo!.gain).toBeLessThan(1.5);
    let least = 1; most = 0;
    run(t, { ...NO_INPUT, fwd: 1 }, 6, opts(), () => { most = Math.max(most, t.V.boost); least = Math.min(least, t.V.boost); });
    expect(most).toBeGreaterThan(0.6); expect(most).toBeLessThanOrEqual(1); expect(least).toBeGreaterThanOrEqual(0);
  });

  it('nos in seconds: a full bottle is P.nos.cap seconds of full shot, and a second of full shot takes a second off it', () => {
    // Rolling, past first gear: there a front-drive car's traction control cuts the pedal, and the shot with it.
    const d = make(corolla, { x: 0, z: 0, h: 0 }, build({ nos: 1 }));
    const cap = d.V.P.nos.cap, n = d.s.model.nitrous!;
    expect(cap).toBeCloseTo(n.bottleMass / n.flow, 9);
    expect(d.V.nos).toBeCloseTo(cap, 9);
    run(d, { ...NO_INPUT, fwd: 1 }, 5); expect(d.s.gear).toBeGreaterThan(1);
    let on = false, fastest = 0, last = d.V.nos;
    const before = d.V.nos;
    run(d, { ...NO_INPUT, fwd: 1, nos: true }, 2, opts(), () => { on = on || d.V.nosOn; fastest = Math.max(fastest, last - d.V.nos); last = d.V.nos; });
    expect(on).toBe(true);
    // the core's shot follows the pedal and its window switch (none low in the revs, none in a shift), so the bottle
    // goes down by at most the time on the button, and at full throttle in the window by exactly a frame a frame
    expect(fastest).toBeCloseTo(1 / 60, 4);
    expect(before - d.V.nos).toBeGreaterThan(0.5); expect(before - d.V.nos).toBeLessThanOrEqual(2);
    run(d, { ...NO_INPUT, fwd: 1 }, 0.5);
    expect(d.V.nosOn).toBe(false);
    // off the button it fills again, a second after the last push and slowly: a tenth of a second of shot a second
    const low = d.V.nos;
    expect(low).toBeLessThan(cap - 0.5);
    run(d, { ...NO_INPUT, fwd: 0.2 }, 0.4); expect(d.V.nos).toBe(low);
    run(d, { ...NO_INPUT, fwd: 0.2 }, 5.1);
    expect(d.V.nos - low).toBeGreaterThan(0.45); expect(d.V.nos - low).toBeLessThan(0.55);
    // the race runner's refill at a start (PV.nos = PV.P.nos.cap) reaches the bottle
    d.V.nos = cap; d.stepFrame(1 / 120, NO_INPUT, opts());
    expect(d.s.nitrousLeft).toBeCloseTo(n.bottleMass, 2);
  });

  it('a nitrous kit fitted on the way comes full and pushes; a bigger one too; the dyno\'s slider leaves in the bottle what was in it', () => {
    const d = make(corolla); expect(d.V.nos).toBe(0);
    run(d, { ...NO_INPUT, fwd: 1 }, 5);
    const plain = build({ nos: 1 }); d.rebuild(specFor(corolla), plain);
    expect(d.V.nos).toBeCloseTo(d.V.P.nos.cap, 6); expect(d.s.nitrousLeft).toBeCloseTo(d.s.model.nitrous!.bottleMass, 6);
    let on = false; run(d, { ...NO_INPUT, fwd: 1, nos: true }, 2, opts(), () => { on = on || d.V.nosOn; }); expect(on).toBe(true);
    d.V.nos = 0.5 * d.V.P.nos.cap; d.stepFrame(1 / 120, NO_INPUT, opts());
    const cap = d.V.P.nos.cap; d.rebuild(specFor(corolla), build({ nos: 1 }, { nitrous: 1 }));
    expect(d.V.P.nos.cap).not.toBeCloseTo(cap, 1); expect(d.V.nos / d.V.P.nos.cap).toBeCloseTo(0.5, 2);
    d.rebuild(specFor(corolla), build({ nos: 2 })); expect(d.V.nos).toBeCloseTo(d.V.P.nos.cap, 6);
  });

  it('an emptied bottle stays shut until the button is let go and three seconds of shot are back in it, then pushes again', () => {
    const d = make(corolla, { x: 0, z: 0, h: 0 }, build({ nos: 1 })), hold = { ...NO_INPUT, fwd: 1, nos: true };
    run(d, { ...NO_INPUT, fwd: 1 }, 5); d.V.nos = 0.3; let shots = 0, was = false; const count = (): void => { if (d.V.nosOn && !was) shots++; was = d.V.nosOn; };
    run(d, hold, 40, opts(), count); expect(d.V.nosDry).toBe(true); const first = shots; expect(first).toBeGreaterThan(0);
    run(d, hold, 5, opts(), count); expect(shots).toBe(first);             // full enough by now, but the button never came up
    run(d, { ...NO_INPUT, fwd: 1 }, 0.1); expect(d.V.nosDry).toBe(false);
    run(d, hold, 1, opts(), count); expect(shots).toBeGreaterThan(first);
  });

  it('the other readers\' fields: spin flags 0 to 1, beta in rad, ax smoothed m/s^2, thr and brk 0 to 1, a finite hyd', () => {
    const d = make(camaro);
    let spin = 0, ax = 0;
    run(d, { ...NO_INPUT, fwd: 1, hb: true }, 1.5, opts(), () => { spin = Math.max(spin, d.V.spinR); });
    run(d, { ...NO_INPUT, fwd: 1 }, 3, opts(), () => { ax = Math.max(ax, d.V.ax); });
    expect(ax).toBeGreaterThan(3); expect(ax).toBeLessThan(15);            // a 4-second car pulls about half a g
    expect(spin).toBeGreaterThanOrEqual(0); expect(spin).toBeLessThanOrEqual(1);
    run(d, { ...NO_INPUT, back: 1 }, 0.5);
    expect(d.V.brk).toBe(1); expect(d.V.thr).toBe(0);
    for (const k of ['f', 'r', 'l'] as const) expect(Number.isFinite(d.V.hyd[k])).toBe(true);
    run(d, { ...NO_INPUT, fwd: 0.5, steer: 1 }, 1);
    expect(Math.abs(d.V.beta)).toBeLessThan(Math.PI / 2);
    expect(Number.isFinite(d.V.beta)).toBe(true);
  });

  it('a blown engine (the drag race sets it) gives no drive until the page mends it', () => {
    const d = make(ronin);
    d.V.blown = true;
    run(d, { ...NO_INPUT, fwd: 1 }, 2);
    expect(Math.abs(d.V.u)).toBeLessThan(0.5);
    d.V.blown = false; d.V.overRev = 0;
    run(d, { ...NO_INPUT, fwd: 1 }, 2);
    expect(d.V.u).toBeGreaterThan(5);
  });
});

describe('race starts and pulling away', () => {
  it('held on the line the car does not move and the pedal sets the revs; at the green it launches', () => {
    for (const car of [camaro, ronin]) {
      const d = make(car);
      let held = true;
      const o = opts({ held: () => held });
      run(d, { ...NO_INPUT, fwd: 1 }, 2.5, o);
      const launch = bestLaunch(d.s.model) / RPM;
      expect(Math.hypot(d.V.x, d.V.z)).toBeLessThan(0.05);
      if (car === camaro) { // a clutch car: the pedal holds the revs at the launch speed
        expect(d.V.rpm).toBeGreaterThan(launch * 0.9); expect(d.V.rpm).toBeLessThan(launch * 1.1);
        run(d, { ...NO_INPUT, fwd: 0.5 }, 1, o);
        const half = (d.s.model.engine.idle / RPM + launch) / 2;
        expect(d.V.rpm).toBeGreaterThan(half * 0.9); expect(d.V.rpm).toBeLessThan(half * 1.1);
      } else expect(d.V.rpm).toBeGreaterThan(d.V.P.idle * 1.3); // a converter car revs against its brakes
      run(d, { ...NO_INPUT, fwd: 1 }, 1, o);
      held = false;
      let low = Infinity;
      run(d, { ...NO_INPUT, fwd: 1 }, 1.5, o, () => { low = Math.min(low, d.V.rpm); });
      expect(d.V.u).toBeGreaterThan(car === camaro ? 8 : 7);                       // off the line: 30 km/h in 1.5 s, or 25 through a converter
      expect(low).toBeGreaterThan(d.V.P.idle * 1.2);          // without bogging to idle
    }
  });

  it('a turbo car launches on boost: its launch revs are where its boosted curve reaches 90% of its peak, not 1.5 x idle', () => {
    // Read off the curve without boost, a turbo engine was at 90% of that at once: the GT-RR launched at 1,125 rpm,
    // its turbos asleep, half a second slower to 60 mph from the line than at the revs its boost comes in.
    const gtr = { make: 'Nizzan', model: 'GT-RR', bodyStyle: 'sports' };
    const d = new CoreDriver(gtr, specFor(gtr), build(), { x: 0, z: 0, h: 0 }), e = d.s.model.engine;
    expect(e.kind).toBe('turbo');
    const launch = bestLaunch(d.s.model);
    expect(launch).toBeGreaterThan(2 * e.idle);
    // On the full-boost curve the launch speed is the first point at 90% of the peak.
    let peak = 0;
    for (let i = 0; i < e.n && i * e.dOmega <= e.redline; i++) peak = Math.max(peak, e.wot[i]);
    expect(e.wot[Math.round(launch / e.dOmega)]).toBeGreaterThanOrEqual(0.9 * peak - 1e-9);
    let held = true;
    const o = opts({ held: () => held });
    run(d, { ...NO_INPUT, fwd: 1 }, 3, o);
    held = false;
    let t = 0;
    while (d.V.u < 60 * 0.44704 && t < 10) { d.stepFrame(1 / 60, { ...NO_INPUT, fwd: 1 }, o); t += 1 / 60; }
    expect(t).toBeLessThan(3.5);
  });

  it('a clutch car pulled away in a manual\'s first gear keeps its revs well off idle (the core\'s own bite sits at 1.15 x idle)', () => {
    const d = make(camaro);
    let low = Infinity;
    run(d, { ...NO_INPUT, manual: true, fwd: 1 }, 0.2);
    run(d, { ...NO_INPUT, manual: true, fwd: 1 }, 1.8, opts(), () => { low = Math.min(low, d.V.rpm); });
    expect(low).toBeGreaterThan(d.V.P.idle * 1.3);
    expect(d.V.u).toBeGreaterThan(10);
  });

  it('says so when a drift is asked of a car that cannot drift', () => {
    const said: string[] = [];
    const d = new CoreDriver(camry, specFor(camry), build(), { x: 0, z: 0, h: 0 }, { notice: t => said.push(t) });
    run(d, NO_INPUT, 0.2, opts({ drift: true }));
    expect(said).toEqual(['This car cannot drift: front-wheel drive']);
    expect(cannotDrift(make(camaro).s.model)).toBeNull();
  });
});

describe('the pedals', () => {
  it('a light squeeze of an analog pedal drives the car: 10 s at a tenth or a fifth of the pedal from rest moves an automatic and a clutch car at a walk and more', () => {
    // The core's throttle is the throttle plate, its torque in a straight line from the closed throttle's drag to
    // full: passed through, a tenth of the pedal left every clutch car standing and a fifth gave an automatic only its
    // converter's creep (the Camry 6 km/h). The old model's pedal is the pedal times the torque.
    const speed = (car: typeof camry | typeof camaro, pedal: number) => { const d = make(car); run(d, { ...NO_INPUT, fwd: pedal }, 10); return d.V.u * 3.6; };
    expect(speed(camaro, 0.1)).toBeGreaterThan(10);
    expect(speed(camry, 0.1)).toBeGreaterThan(10);
    expect(speed(camry, 0.2)).toBeGreaterThan(20);
    expect(speed(camry, 0.2)).toBeGreaterThan(speed(camry, 0.1) + 8); // and the pedal sets the pace
  });

  it('the pedal asks for its share of the engine\'s torque; a lifted foot still brakes on the engine', () => {
    const d = make(camry), s = d.s, e = s.model.engine;
    for (const rpm of [1000, 3000, 5000]) {
      s.engineOmega = rpm * RPM;
      const w = s.engineOmega;
      expect(pedalThrottle(s, 0)).toBe(0);
      expect(engineTorque(e, w, pedalThrottle(s, 0), s.boost)).toBeLessThan(0);
      expect(pedalThrottle(s, 1)).toBe(1);
      const full = engineTorque(e, w, 1, s.boost);
      for (const p of [0.1, 0.2, 0.5]) expect(engineTorque(e, w, pedalThrottle(s, p), s.boost), `${rpm} rpm, pedal ${p}`).toBeCloseTo(p * full, 6);
    }
  });

  it('an automatic left with no pedal stands still, as on the old model: from rest, and rolled to a stop from 30 km/h; the throttle still pulls away', () => {
    // A converter's creep moved the Camry and the Ronin GT at 5 km/h for as long as no key was held (12 m in 10 s), and a
    // car let roll from 30 km/h settled at that creep instead of stopping; the brake key held at a standstill selects
    // reverse (the old model's rule), so only the handbrake kept a stopped car still.
    for (const car of [camry, ronin]) {
      const d = make(car), z0 = d.V.z;
      run(d, NO_INPUT, 10);
      expect(Math.abs(d.V.u), `${car.make} from rest`).toBeLessThan(0.05);
      expect(Math.hypot(d.V.x, d.V.z - z0), `${car.make} from rest`).toBeLessThan(0.5);
      run(d, { ...NO_INPUT, fwd: 1 }, 3);
      expect(d.V.u * 3.6, `${car.make} pulls away`).toBeGreaterThan(30);
      run(d, NO_INPUT, 30);
      expect(Math.abs(d.V.u), `${car.make} let roll from speed`).toBeLessThan(0.05);
      const at = d.V.z;
      run(d, NO_INPUT, 5);
      expect(Math.abs(d.V.z - at), `${car.make} stopped`).toBeLessThan(0.1);
      // and a light squeeze still moves it off
      run(d, { ...NO_INPUT, fwd: 0.1 }, 5);
      expect(d.V.u * 3.6, `${car.make} a tenth of the pedal`).toBeGreaterThan(5);
    }
  });
});

describe('the same Vehicle object, whatever happens to the build or the model', () => {
  it('a Garage rebuild keeps the object, the place, the speed and the gear, with the new parts in P', () => {
    const d = make(camry), V = d.V;
    run(d, { ...NO_INPUT, fwd: 1 }, 4);
    const at = [V.x, V.z, V.h, V.u], gear = V.gear;
    d.rebuild(specFor(camry), build({ engine: 2, ecu: 1 }));
    expect(d.V).toBe(V);
    expect([V.x, V.z, V.h]).toEqual(at.slice(0, 3));
    expect(V.u).toBeCloseTo(at[3], 9);
    expect(V.gear).toBe(gear);
    expect(V.P.redline).toBeGreaterThan(6500);                  // the ECU's 150 rpm
  });

  it('its P still runs the old model\'s straight line, which paces the rivals', () => {
    const st = simStats(make(ronin).V.P);
    expect(st.t100).not.toBeNull(); expect(st.top).toBeGreaterThan(150); expect(st.top).toBeLessThan(330);
  });
});

describe('race fuel draws more from the tank (DESIGN.md 11: fuel-1, fuel flow x1.3 for the same power)', () => {
  it('with the ECU at its third tier (race fuel fitted) the throttle draws 1.3 times the fuel for the same throttle; the car\'s running costs the same', () => {
    // Two seconds flat out from rest: what the tank gives up (world/driver.ts: the throttle's draw plus the speed's).
    const draw = (ecu: 2 | 3) => {
      const e = make(camry, { x: 0, z: 0, h: 0 }, build({ ecu, engine: 3, turbo: 0 }));
      let burned = 0, thr = 0;
      for (let f = 0; f < 120; f++) {
        e.stepFrame(1 / 60, { ...NO_INPUT, fwd: 1 }, opts({ burn: (x) => { burned += x; } }));
        thr += e.V.thr;
      }
      return { burned, e, thr };
    };
    const pump = draw(2), race = draw(3);
    expect(pump.e.core.build.parts.some(p => p.id === 'fuel-1')).toBe(false);
    expect(race.e.core.build.parts.some(p => p.id === 'fuel-1')).toBe(true);
    expect(pump.e.fuelFlow).toBe(1);
    expect(race.e.fuelFlow).toBe(1.3);
    // Both on full throttle nearly all the way; the race-fuel car draws 1.2 to 1.3 times as much (the speed term, the
    // same per metre, is a small share of it).
    expect(pump.thr / 120).toBeGreaterThan(0.8);
    expect(race.thr / 120).toBeGreaterThan(0.8);
    expect(race.burned / pump.burned).toBeGreaterThan(1.2);
    expect(race.burned / pump.burned).toBeLessThan(1.32);
  });
});

describe('driven as the game drives any car (world/driver.ts)', () => {
  const inputAt = (t: number): Input => ({ ...NO_INPUT, fwd: t < 6 ? 1 : 0, back: t >= 6 ? 0.7 : 0, steer: t > 3 && t < 5 ? 0.5 : 0 });
  it('the same presses end on the same spot, to the last digit, at 30, 60, 120 and 240 frames a second', () => {
    const end = (fps: number) => { const d = make(camaro); for (let f = 0; f < 8 * fps; f++) d.stepFrame(1 / fps, inputAt(Math.floor(f * 30 / fps) / 30), opts()); return [d.ticks, d.V.x, d.V.z, d.V.h, d.V.u, d.V.rpm, d.V.gear]; };
    const at30 = end(30); expect(at30[0]).toBe(960);
    for (const fps of [60, 120, 240]) expect(end(fps), `${fps} fps`).toEqual(at30);
  });

  it('a gear change, a crash and the nitrous come back as events of the frame, and a press during a change waits its turn', () => {
    const d = make(corolla, { x: 0, z: 0, h: 0 }, build({ nos: 1 })), kinds = new Set<string>();
    let wall = 0;
    for (let f = 0; f < 480; f++) for (const e of d.stepFrame(1 / 60, { ...NO_INPUT, fwd: 1, nos: f > 200 }, opts({ collide: () => (f === 400 ? (wall++, 8) : 0) })).events) kinds.add(e.kind);
    expect(wall).toBeGreaterThan(0);
    for (const k of ['shift', 'crash', 'nos']) expect([...kinds]).toContain(k);
    expect(d.V.nosFires).toBeGreaterThan(0);
  });

  it('a grid place close by, set while it rolls, stands it there with a full bottle', () => {
    const d = make(corolla, { x: 0, z: 0, h: 0 }, build({ nos: 1 })), V = d.V;
    run(d, { ...NO_INPUT, fwd: 1, nos: true }, 3);
    startVehicle(V, V.x + 0.5, V.z, V.h); const at = V.x;
    d.stepFrame(1 / 120, NO_INPUT, opts()); d.stepFrame(1 / 120, NO_INPUT, opts());
    expect(Math.abs(d.s.u)).toBeLessThan(0.05); expect(d.s.y).toBeCloseTo(at, 2); expect(d.s.nitrousLeft).toBeCloseTo(d.s.model.nitrous!.bottleMass, 6);
  });
});

describe('the ground of the game under the core\'s wheels', () => {
  const on = (...ids: [SurfaceId, SurfaceId, SurfaceId, SurfaceId]) => opts({ ground: V => { for (let i = 0; i < 4; i++) V.on[i] = ids[i]; } });
  const all = (id: SurfaceId) => on(id, id, id, id);
  it('braking takes longer on grass than on the road; gravel stops a rolling car, asphalt lets it roll', () => {
    const stop = (id: SurfaceId, back: number) => { const d = make(camry); run(d, { ...NO_INPUT, fwd: 1 }, 6); const z = d.V.z, u = d.V.u; run(d, { ...NO_INPUT, back }, 1, all(id)); return { z: d.V.z - z, lost: u - d.V.u }; };
    expect(stop('grass', 1).lost).toBeLessThan(stop('asphalt', 1).lost * 0.75);
    expect(stop('gravel', 0).lost).toBeGreaterThan(stop('asphalt', 0).lost + 0.8);
  });
  it('each wheel has its own ground: brakes on, the left wheels on grass, the car is pulled to the right, and the mirror of it', () => {
    const yaw = (o: DriveOpts) => { const d = make(camry); run(d, { ...NO_INPUT, fwd: 1 }, 5); run(d, { ...NO_INPUT, back: 1 }, 0.4, o); return d.V.h; };
    const left = yaw(on('grass', 'asphalt', 'grass', 'asphalt')), right = yaw(on('asphalt', 'grass', 'asphalt', 'grass'));
    expect(left).toBeLessThan(-1e-3); expect(right).toBeGreaterThan(1e-3); expect(right).toBeCloseTo(-left, 1);
  });
  it('a kerb works the suspension of the wheels that are on it; the road does not', () => {
    const travel = (o: DriveOpts) => { const d = make(camry); run(d, { ...NO_INPUT, fwd: 1 }, 4); let lo = Infinity, hi = -Infinity, w = wheelTravel(d.s, 1); for (let i = 0; i < 60; i++) { d.stepFrame(1 / 120, { ...NO_INPUT, fwd: 0.3 }, o); w = wheelTravel(d.s, 1); lo = Math.min(lo, w); hi = Math.max(hi, w); } return hi - lo; };
    expect(travel(on('asphalt', 'kerb', 'asphalt', 'kerb'))).toBeGreaterThan(travel(all('asphalt')) + 0.002);
  });
  it('heats and wears its tyres and brakes with every preset, and says so to the HUD', () => {
    for (const preset of ['casual', 'standard', 'pure'] as const) { const d = new CoreDriver(camaro, specFor(camaro), build(), { x: 0, z: 0, h: 0 }, { preset }); run(d, { ...NO_INPUT, fwd: 1 }, 4); run(d, { ...NO_INPUT, back: 1 }, 1); expect(d.s.brakeTemp[0], preset).toBeGreaterThan(30); expect(d.s.tyreLife[0], preset).toBeLessThan(1); const v = d.tyres; expect(v.temp).toBe(d.s.tyreTemp); expect(v.brake).toBe(d.s.brakeTemp); expect(d.tyres).toBe(v); expect(v.fade).toBeGreaterThan(200);
      d.rebuild(specFor(camaro), { ...build(), cfg: { ...build().cfg, perf: { ...build().cfg.perf, tires: 3 } } }); expect(d.tyres.temp).toBe(d.s.tyreTemp); expect(d.tyres.best[0]).toBeGreaterThan(v.best[0]); expect(d.s.tyreLife[0]).toBe(1); }
  });
  it('starts a race on new warm tyres and cold brakes, and keeps them as they are when put back on the road', () => {
    const d = new CoreDriver(camaro, specFor(camaro), build(), { x: 0, z: 0, h: 0 }); run(d, { ...NO_INPUT, fwd: 1 }, 4); run(d, { ...NO_INPUT, back: 1 }, 2); const worn = Array.from(d.s.tyreLife), hot = d.s.brakeTemp[0];
    d.place(5, 5, 0); d.subStep(NO_INPUT, false, false); expect(d.s.tyreLife[0]).toBeCloseTo(worn[0], 5); expect(d.s.brakeTemp[0]).toBeGreaterThan(hot - 2);
    d.subStep(NO_INPUT, false, true); expect(d.s.tyreLife[0]).toBeCloseTo(1, 5); expect(d.s.brakeTemp[0]).toBeLessThan(26); expect(d.s.tyreTemp[0]).toBeCloseTo(d.s.model.tyreFront.tempBest, 0);
  });
});
