import { describe, expect, it } from 'vitest';
import { Actions } from './actions';
import { Driver, STEP } from './driver';
import { STOCK_CFG, TUNE_DEF, specFor } from './data';
import { NO_INPUT, type Input } from './physics';

const RONIN = specFor({ make: 'Ronin', model: 'Coupe', bodyStyle: 'coupe' });
const drive = () => new Driver(RONIN, { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 });
const OPTS = { drift: false, fuel: () => 100, burn: () => {}, collide: () => 0 };
const manual: Input = { ...NO_INPUT, manual: true };
const blank = (): Input => ({ ...NO_INPUT, manual: true });

/** Drive `seconds` of frames `hz` a second, pressing each `presses[i]` (s) in the frame it falls in; counts the gear changes. */
function run(hz: number, seconds: number, presses: { t: number; dir: 1 | -1 }[], stall?: (frame: number) => number) {
  const d = drive(); let t = 0, i = 0, ups = 0, dns = 0, zero = 0;
  for (let f = 0; t < seconds; f++) {
    const dt = 1 / hz + (stall ? stall(f) : 0); t += dt;
    while (i < presses.length && presses[i].t <= t) d.actions.shift(presses[i++].dir);
    const r = d.stepFrame(dt, manual, OPTS);
    if (r.steps === 0) zero++;
    for (const e of r.events) if (e.kind === 'shift') { if (e.v > 0) ups++; else dns++; }
  }
  return { ups, dns, zero, gear: d.V.gear, refused: d.actions.refused };
}

describe('the presses the car has not taken yet', () => {
  // the review's measurement: one upshift asked for in each of `hz` frames in turn, every time from a standstill
  for (const hz of [30, 60, 90, 120, 144, 165, 240]) {
    it(`one upshift press is one gear in whichever of ${hz} frames it falls`, () => {
      let missed = 0, doubled = 0;
      for (let at = 0; at < hz; at++) {
        const d = drive(); let n = 0;
        for (let f = 0; f <= at + hz; f++) {
          if (f === at) d.actions.shift(1);
          for (const e of d.stepFrame(1 / hz, manual, OPTS).events) if (e.kind === 'shift') n++;
        }
        if (n < 1) missed++; if (n > 1) doubled++;
        expect(d.V.gear).toBe(2);
      }
      expect({ missed, doubled }).toEqual({ missed: 0, doubled: 0 });
    });
  }

  it('a frame that runs no step keeps the press for the next one', () => {
    const d = drive();
    d.actions.shift(1);
    expect(d.stepFrame(STEP / 4, manual, OPTS)).toMatchObject({ steps: 0, events: [] });
    expect(d.V.gear).toBe(1);
    expect(d.stepFrame(STEP, manual, OPTS).events.map(e => e.kind)).toEqual(['shift']);
    expect(d.V.gear).toBe(2);
  });

  it('the same presses change the same gears at every frame rate, with stalls in between', () => {
    const presses = [{ t: .5, dir: 1 as const }, { t: 1.2, dir: 1 as const }, { t: 1.9, dir: 1 as const }, { t: 2.6, dir: -1 as const }, { t: 3.4, dir: 1 as const }];
    const want = { ups: 4, dns: 1, gear: 4, refused: 0 };
    for (const hz of [30, 60, 90, 120, 144, 165, 240]) {
      expect(run(hz, 5, presses), hz + ' Hz').toMatchObject(want);
      // a 90 ms hitch every 40th frame, and a 30 ms one every 7th
      expect(run(hz, 6, presses, f => (f % 40 === 11 ? .09 : f % 7 === 3 ? .03 : 0)), hz + ' Hz with stalls').toMatchObject(want);
    }
    expect(run(240, 5, presses).zero).toBeGreaterThan(400); // most of those frames ran no step
  });

  it('two taps between two frames are two gears', () => {
    const d = drive(); d.actions.shift(1); d.actions.shift(1);
    for (let i = 0; i < 60; i++) d.stepFrame(1 / 15, manual, OPTS);
    expect(d.V.gear).toBe(3); expect(d.actions.refused).toBe(0);
  });

  it('a press during a change waits for it to end, and is taken once', () => {
    const d = drive(); d.actions.shift(1); d.stepFrame(1 / 60, manual, OPTS);
    expect(d.V.gear).toBe(2); expect(d.V.shift).toBeGreaterThan(0);
    d.actions.shift(1); d.stepFrame(1 / 60, manual, OPTS);
    expect(d.V.gear).toBe(2); expect(d.actions.waiting).toBe(1);
    let changes = 0; for (let i = 0; i < 120; i++) changes += d.stepFrame(1 / 60, manual, OPTS).events.filter(e => e.kind === 'shift').length;
    expect(changes).toBe(1); expect(d.V.gear).toBe(3); expect(d.actions.waiting).toBe(0);
  });

  it('two taps at the best revs are two gears and one perfect shift: the second is judged by the revs of the gear it leaves, not by those the engine was held at', () => {
    const d = drive(), I = { ...manual, fwd: 1 }; for (let i = 0; i < 4000 && d.V.rpm < d.V.P.redline * .95; i++) d.stepFrame(STEP, I, OPTS);
    d.actions.shift(1); d.actions.shift(1);
    for (let i = 0; i < 120 && d.V.gear < 3; i++) d.stepFrame(STEP, I, OPTS);
    expect(d.V.gear).toBe(3); expect(d.V.perfectN).toBe(1);
  });
  it('only one press waits: a second the same way is refused and counted', () => {
    const d = drive(); for (let i = 0; i < 3; i++) d.actions.shift(1);
    const kinds: string[] = []; for (let i = 0; i < 120; i++) for (const e of d.stepFrame(1 / 60, manual, OPTS).events) kinds.push(e.kind);
    expect(d.V.gear).toBe(3); expect(d.actions.refused).toBe(1);
    expect(kinds).toEqual(['shift', 'refused', 'shift']);
  });

  it('a press the other way takes the waiting one\'s place', () => {
    const d = drive(); d.actions.shift(1); d.stepFrame(1 / 60, manual, OPTS);
    d.actions.shift(1); d.actions.shift(-1);
    for (let i = 0; i < 120; i++) d.stepFrame(1 / 60, manual, OPTS);
    expect(d.V.gear).toBe(1); expect(d.actions.refused).toBe(0);
  });

  it('a press the car cannot take is refused, not kept: no gear above the top one, no reverse at speed', () => {
    const d = drive(), top = d.V.P.gears.length;
    for (let g = 1; g < top; g++) { d.actions.shift(1); for (let i = 0; i < 60; i++) d.stepFrame(1 / 60, manual, OPTS); }
    expect(d.V.gear).toBe(top); expect(d.actions.refused).toBe(0);
    d.actions.shift(1); expect(d.stepFrame(1 / 60, manual, OPTS).events.map(e => e.kind)).toEqual(['refused']);
    expect(d.actions.refused).toBe(1); expect(d.actions.waiting).toBe(0);
    d.V.gear = 1; d.V.u = d.V.vz = 12;
    d.actions.shift(-1); d.stepFrame(1 / 60, manual, OPTS);
    expect(d.V.gear).toBe(1); expect(d.actions.refused).toBe(2);
  });

  it('an automatic box drops a gear press instead of keeping it for later', () => {
    const d = drive(); d.actions.shift(1); d.stepFrame(1 / 60, NO_INPUT, OPTS);
    for (let i = 0; i < 30; i++) d.stepFrame(1 / 60, manual, OPTS);
    expect(d.V.gear).toBe(1);
  });

  it('nothing waiting survives the car being placed, or clear() (a pause, the window losing focus)', () => {
    const d = drive(); d.actions.shift(1); d.actions.hop(); d.actions.pull(36);
    d.place(5, 5, 1);
    expect(d.stepFrame(1 / 60, manual, OPTS).events).toEqual([]);
    expect([d.V.gear, d.V.hyd.vf, d.V.hand]).toEqual([1, 0, false]);
    d.actions.shift(1); d.actions.clear(); d.stepFrame(1 / 60, manual, OPTS);
    expect(d.V.gear).toBe(1);
  });

  it('takes presses in the order they were made', () => {
    const q = new Actions(), I = blank();
    q.shift(1); q.shift(-1);
    q.take(I, false); expect([I.shiftUp, I.shiftDn]).toEqual([true, false]);
    q.take(I, true); expect([I.shiftUp, I.shiftDn]).toEqual([false, false]);
    q.take(I, false); expect([I.shiftUp, I.shiftDn]).toEqual([false, true]);
    q.take(I, false); expect([I.shiftUp, I.shiftDn]).toEqual([false, false]);
  });

  it('a hop is one hop, and needs a step to happen in', () => {
    const d = drive(); d.actions.hop(); d.stepFrame(STEP / 5, manual, OPTS);
    expect(d.V.hyd.vf).toBe(0);
    d.stepFrame(STEP, manual, OPTS); expect(d.V.hyd.hop).toBeGreaterThan(0);
    const I = blank(), q = new Actions(); q.hop(); q.take(I, false); expect(I.hop).toBe(true); q.take(I, false); expect(I.hop).toBe(false);
  });

  it('the phone\'s pull on the hand brake lasts the same 0.3 s at every frame rate', () => {
    for (const hz of [30, 60, 90, 120, 144, 240]) {
      const d = drive(); d.actions.pull(36); let on = 0;
      const o = { ...OPTS, collide: (V: { hand: boolean }) => { if (V.hand) on++; return 0; } };
      for (let i = 0; i < hz; i++) d.stepFrame(1 / hz, manual, o);
      expect(on, hz + ' Hz').toBe(36);
    }
  });
});
