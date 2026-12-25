import { Driver, STEP, type DriveOpts } from '../../driver';
import { FLEET_SPECS, STOCK_CFG, TUNE_DEF } from '../../data';
import { NO_INPUT, type Input } from '../../physics';
import { RATES, Report, type Suite } from '../suite';

const AT = { x: 0, z: 0, h: 0 }, STATE = { cfg: STOCK_CFG, tune: TUNE_DEF };
const road = (o: Partial<DriveOpts> = {}): DriveOpts => ({ drift: false, fuel: () => 100, burn: () => {}, collide: () => 0, ...o });

export const suite: Suite = {
  id: 'controls',
  about: 'Does every press of the gears count once, and does a step do the same whatever the screen?',
  run() {
    const R = new Report(); let missed = 0, twice = 0, late = 0, trials = 0;
    // one press in every frame of a second, at every rate: none may be lost (a screen faster than 120 has frames with no step in them) and none may count twice
    for (const hz of RATES) {
      let m = 0, d = 0, worst = 0;
      for (let press = 0; press < hz; press++) {
        const D = new Driver(FLEET_SPECS.ronin, STATE, AT); let taken = 0, at = 0;
        const opts = road({ map: (I: Input) => { if (I.shiftUp) { taken++; at = D.ticks; } return I; } }); let asked = 0;
        for (let i = 0; i <= hz + 1; i++) { if (i === press) { D.actions.shift(1); asked = D.ticks; } D.stepFrame(1 / hz, { ...NO_INPUT, manual: true }, opts); }
        trials++; if (!taken) m++; if (taken > 1 || D.V.gear !== 2) d++; if (taken) worst = Math.max(worst, at - asked);
      }
      missed += m; twice += d; late = Math.max(late, worst); R.row({ what: 'one press', hz, trials: hz, missed: m, 'counted twice': d, 'most steps waited': worst });
    }
    R.check('presses missed', missed === 0, `${missed} of ${trials}`, '0'); R.check('presses counted twice', twice === 0, twice, '0'); R.check('steps a press waits', late <= 1, late, 'at most 1');
    // a second press while the first change is still under way waits for its end: two quick presses are two gears
    let lost = 0, pairs = 0;
    for (const hz of RATES) {
      let m = 0, n = 0;
      for (let gap = 0; gap <= hz * .15; gap++) {
        const D = new Driver(FLEET_SPECS.ronin, STATE, AT); for (let i = 0; i < hz * 1.5; i++) { if (i === 2) D.actions.shift(1); if (i === 2 + gap) D.actions.shift(1); D.stepFrame(1 / hz, { ...NO_INPUT, manual: true }, road()); }
        n++; if (D.V.gear !== 3) m++;
      }
      lost += m; pairs += n; R.row({ what: 'two quick presses', hz, trials: n, missed: m });
    }
    R.check('second presses lost while the first change was under way', lost === 0, `${lost} of ${pairs}`, '0');
    // twelve seconds of full throttle with two lifts, in a car with a big turbo: the same events on the same steps, at every rate
    let differ = 0, runs = 0, events = 0;
    for (const [car, spec] of Object.entries(FLEET_SPECS)) {
      let want = '';
      for (const hz of [120, ...RATES.filter(h => h !== 120)]) {
        const D = new Driver(spec, { cfg: { ...STOCK_CFG, perf: { ...STOCK_CFG.perf, turbo: 3 } }, tune: TUNE_DEF }, AT), got: string[] = []; let base = 0;
        const opts = road({ map: (I: Input) => { const t = D.ticks * STEP; I.fwd = t < 3.1 || (t >= 3.7 && t < 7.35) || (t >= 8 && t < 11.3) ? 1 : 0; return I; } });
        for (let i = 0; i < hz * 12; i++) { base = D.ticks; for (const e of D.stepFrame(1 / hz, NO_INPUT, opts).events) got.push(`${e.kind}${e.v > 0 ? '' : '-'}@${base + Math.round(e.at / STEP) + 1}`); }
        const s = got.join(' ') + ` | ${D.ticks} ${D.V.z}`; want ||= s; runs++; if (s !== want) differ++; if (hz === 120) events += got.length;
        R.row({ what: 'events', car, hz, steps: D.ticks, shifts: got.filter(g => g.startsWith('shift')).length, 'blow-offs': got.filter(g => g.startsWith('bov')).length, same: s === want });
      }
    }
    R.check('runs that differ from the one at 120 Hz', differ === 0, `${differ} of ${runs}`, '0'); R.check('events in them', events > 20, events, 'more than 20');
    return R;
  },
};
