import { EVENTS } from '../../data';
import { STEP } from '../../driver';
import { LabWorld } from '../race';
import { Report, type Suite } from '../suite';

/** A whole event with the test driver at the wheel, as one line of text: every result, when it came, what was said and played, and where every car ended up. */
export function told(event: string, seed: number, frame: number | ((i: number) => number)): { text: string; w: LabWorld } {
  const w = new LabWorld({ event, seed }); w.pilot(); w.finish(2000, frame);
  const at = w.doneAt; // the frame that ended it may be longer than the step that did: what comes after is not the race
  return { w, text: JSON.stringify([at, w.results.map(r => [r.pos, r.failed, r.time, r.score, r.list.map(p => [p.name, p.ft, p.score])]), w.notes.filter(n => n.tick <= at)]) };
}

export const suite: Suite = {
  id: 'races',
  about: 'Is a race the same race on every screen: the same steps, the same rivals, the same result?',
  run(full) {
    const R = new Report(), ids = full ? EVENTS.filter(e => e.type !== 'drift').map(e => e.id) : ['royal_drag', 'mountain_sprint']; let differ = 0, runs = 0, unfinished = 0;
    for (const id of ids) {
      const want = told(id, 7, STEP);
      for (const [name, frame] of [['30', 1 / 30], ['60', 1 / 60], ['144', 1 / 144], ['stalls', (i: number) => i % 50 === 9 ? .09 : 1 / 60]] as const) {
        if (!full && id !== 'royal_drag' && name === '60') continue;
        const got = told(id, 7, frame), r = got.w.results[0], same = got.text === want.text; runs++; if (!same) differ++; if (!r) unfinished++;
        R.row({ event: id, screen: name, place: r?.pos ?? null, time: r?.time ?? null, 'last step': got.w.doneAt, same });
      }
    }
    R.check('races that differ from the one at 120 Hz', differ === 0, `${differ} of ${runs}`, '0'); R.check('races with no result', unfinished === 0, unfinished, '0');
    const other = told('royal_drag', 8, STEP).text !== told('royal_drag', 7, STEP).text; R.check('another seed is another race', other, other, 'true');
    return R;
  },
};
