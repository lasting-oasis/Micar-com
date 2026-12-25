import { EVENTS } from '../../data';
import { STEP } from '../../driver';
import { NO_INPUT } from '../../physics';
import { COUNTDOWN_S, applyPayout, raceFloor, validateFinish } from '../../payout';
import { raceCapS } from '../../raceResult';
import { FAIL_TXT } from '../../strip/events';
import { guestPlayer } from '../../stripFlow';
import { everyCar, quickestDrag, quickestLap } from '../quickest';
import { LabWorld } from '../race';
import { Report, type Suite } from '../suite';

/** What the server makes of an ending: whether it takes the run for real, the money it pays, and whether it saves a time or a win. */
function kept(w: LabWorld): { paid: number; saved: boolean; refused?: string } {
  const r = w.results[0], p = guestPlayer('lab', 'Lab', 0), had = p.money; if (!r) return { paid: 0, saved: false };
  const said = validateFinish({ eventId: r.ev.id, startedAt: 0 }, { eventId: r.ev.id, pos: r.pos, time: r.time, score: r.score, failed: r.outcome !== 'finished' }, (COUNTDOWN_S + (r.time ?? 0)) * 1000);
  if (!said.ok) return { paid: 0, saved: false, refused: said.reason };
  applyPayout(p, r.ev, r.pos, r.outcome !== 'finished', { time: r.time, run: r.run ? { r: 'lab', t: r.time ?? undefined, sec: r.run.sec } : null });
  return { paid: p.money - had, saved: !!p.strip && (Object.keys(p.strip.best).length > 0 || Object.keys(p.strip.bests ?? {}).length > 0 || Object.keys(p.strip.wins).length > 0) };
}

export const suite: Suite = {
  id: 'endings',
  about: 'Does a race that was not finished say why, show no time, and pay and save nothing, and is the quickest honest finish still believed?',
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
    // the quickest honest runs, with every part the shop has: a win nobody would believe is a win nobody is paid for
    const cars = everyCar(), quick = ['Chevy Corvette', 'Chevy Camaro', 'BMW M4', 'Toyota Supra'], refused: string[] = []; let least = Infinity, home = 0, tried = 0;
    const honest = (car: string, w: LabWorld) => {
      const r = w.results[0], k = kept(w), over = r?.time ? r.time / raceFloor(r.ev) - 1 : NaN; tried++; if (r?.time) { home++; least = Math.min(least, over); } if (k.refused) refused.push(`${car} ${r.ev.name} ${r.time!.toFixed(2)} s`);
      R.row({ event: r?.ev.id ?? null, how: car + ', every part', fps: 120, ended: r?.outcome ?? 'no result', why: k.refused ?? r?.failed ?? null, time: r?.time ?? null, paid: k.paid, saved: k.saved, ok: !!r?.time && !k.refused, 'over the floor %': +(over * 100).toFixed(1) });
    };
    for (const ev of EVENTS) if (ev.type === 'drag') for (const c of cars) { if (full || quick.includes(c.name)) honest(c.name, quickestDrag(ev.id, c.spec)); } else if (full) for (const c of cars) if (c.name === quick[0]) honest(c.name, quickestLap(ev.id, c.spec));
    R.check('the quickest honest finishes there are, that the server takes for impossible', !refused.length && home === tried, home < tried ? `${tried - home} not home` : `${refused.length} of ${tried}${refused.length ? ': ' + refused.slice(0, 6).join(', ') : ''}`, '0'); R.check('the nearest of them to the server\'s floor (% over it)', least > .05 && least < .1, least * 100, '5 to 10');
    return R;
  },
};
