import { EVENTS } from '../../data';
import { STEP } from '../../driver';
import { NO_INPUT } from '../../physics';
import { applyPayout } from '../../payout';
import { raceCapS } from '../../raceResult';
import { FAIL_TXT } from '../../strip/events';
import { guestPlayer } from '../../stripFlow';
import { LabWorld } from '../race';
import { Report, type Suite } from '../suite';

/** What the server makes of an ending: the money it pays, and whether it saves a time or a win. */
function kept(w: LabWorld): { paid: number; saved: boolean } {
  const r = w.results[0], p = guestPlayer('lab', 'Lab', 0), had = p.money; if (!r) return { paid: 0, saved: false };
  applyPayout(p, r.ev, r.pos, r.outcome !== 'finished', { time: r.time, run: r.run ? { r: 'lab', t: r.time ?? undefined, sec: r.run.sec } : null });
  return { paid: p.money - had, saved: !!p.strip && (Object.keys(p.strip.best).length > 0 || Object.keys(p.strip.bests ?? {}).length > 0 || Object.keys(p.strip.wins).length > 0) };
}

export const suite: Suite = {
  id: 'endings',
  about: 'Does a race that was not finished say why, show no time, and pay and save nothing?',
  run(full) {
    const R = new Report(); let wrong = 0, runs = 0;
    const row = (event: string, how: string, fps: number, w: LabWorld, want: string, why?: string) => {
      const r = w.results[0], k = kept(w), ok = !!r && r.outcome === want && r.time === null && r.run === null && !!r.failed && (!why || r.failed === why) && k.paid === 0 && !k.saved; runs++; if (!ok) wrong++;
      R.row({ event, how, fps, ended: r?.outcome ?? 'no result', why: r?.failed ?? null, time: r?.time ?? null, paid: k.paid, saved: k.saved, ok });
    };
    // a car that never moves, its last half second before the limit
    for (const ev of EVENTS) for (const fps of full ? [15, 30, 60, 144] : [30]) {
      const w = new LabWorld({ event: ev.id, seed: 5 }), a = w.S.runner.active!; w.play(12, STEP, x => x.S.runner.active!.state === 'race');
      a.time = raceCapS(a.target) - .5; w.finish(6, 1 / fps); row(ev.id, 'idle to the limit', fps, w, 'timedOut');
    }
    // once with nothing skipped: ten minutes of it
    if (full) { const w = new LabWorld({ event: 'mountain_sprint', seed: 5 }), a = w.S.runner.active!; w.finish(raceCapS(a.target) + 30, 1 / 30); row('mountain_sprint', 'idle all the way', 30, w, 'timedOut'); R.check('the full wait ends at the limit', Math.abs(a.time - raceCapS(a.target)) < 2, a.time, String(raceCapS(a.target))); }
    // an engine revved to pieces, and a throttle down at the green
    { const w = new LabWorld({ event: 'royal_drag', seed: 5 }); w.play(12, STEP, x => x.S.runner.active!.state === 'race'); w.D.V.overRev = 2; w.finish(6); row('royal_drag', 'engine blown', 120, w, 'failed', FAIL_TXT.engine); }
    { const w = new LabWorld({ event: 'royal_drag', seed: 5, falseStart: true }); w.hands = () => ({ ...NO_INPUT, fwd: 1, manual: true }); w.finish(30); row('royal_drag', 'throttle at the green', 120, w, 'failed', FAIL_TXT.foul); }
    R.check('unfinished races with a time, a prize or a record', wrong === 0, `${wrong} of ${runs}`, '0');
    // and the opposite: a finish has a time and is saved
    const w = new LabWorld({ event: 'royal_drag', seed: 5 }); w.pilot(); w.finish(120); const r = w.results[0], k = kept(w);
    R.row({ event: 'royal_drag', how: 'driven home', fps: 120, ended: r?.outcome ?? 'no result', why: null, time: r?.time ?? null, paid: k.paid, saved: k.saved, ok: r?.outcome === 'finished' });
    R.check('a finish has its time and is saved', r?.outcome === 'finished' && r.time !== null && k.saved, r?.time ?? 'none', 'a time');
    return R;
  },
};
