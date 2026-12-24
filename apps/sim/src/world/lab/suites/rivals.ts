import { EVENTS } from '../../data';
import { envelope, field, grid, H, Meter, STOCK } from '../field';
import { Report, type Suite } from '../suite';

export const suite: Suite = {
  id: 'rivals',
  about: 'Do the computer\'s drivers stay inside what their car can do, on the road, and get quicker with every stage?',
  run(full) {
    const R = new Report(), races = EVENTS.filter(e => (e.loop && e.type !== 'drift') || e.type === 'sprint'), top = envelope(STOCK); let worst = 0, walls = 0, resets = 0, off = 0, secs = 0, wrong = 0;
    for (const e of races) {
      if (!full && !['harbour_gp', 'lagoons_sprint'].includes(e.id)) continue;
      const before = new Map<number, number>();
      for (const stage of full ? [1, 2, 3, 4, 5] : [1, 5]) for (const seed of full ? [1, 2, 3] : [1]) {
        const w = field(e.id, seed * 101, grid(stage)), m = new Meter(w, top), target = w.route.len * (full ? e.laps ?? 1 : 1), ft: number[] = []; let t = 0;
        while (ft.length < w.list.length && t < 1500) { m.see(w.step()); t += H; for (const A of w.list) if (!A.done && A.s >= target - 1) { A.done = true; ft.push(t); } }
        const mean = ft.reduce((a, b) => a + b, 0) / ft.length, was = before.get(seed); if (ft.length < w.list.length || (was !== undefined && mean >= was)) wrong++; before.set(seed, mean);
        const hits = w.cars.reduce((a, M) => a + M.hits, 0), put = w.cars.reduce((a, M) => a + M.resets, 0); worst = Math.max(worst, m.worst); walls += hits; resets += put; off += m.off; secs += t * w.cars.length;
        R.row({ event: e.id, stage, seed, 'first home s': +ft[0].toFixed(1), 'mean s': +mean.toFixed(1), 'hardest second (share of the car\'s)': +m.worst.toFixed(3), touches: m.touches, 'hardest touch m/s': +m.hardest.toFixed(1), 'wall steps': hits, resets: put, 'beyond the road s': +m.off.toFixed(1) });
      }
    }
    R.check('hardest second of cornering, as a share of what the car can do', worst <= 1.05, worst, 'at most 1.05'); R.check('stages not quicker than the one before', wrong === 0, wrong, '0'); R.check('steps against a wall', walls === 0, walls, '0'); R.check('cars put back on the road', resets === 0, resets, '0'); R.check('time beyond the road\'s edge', off / secs < .002, off / secs, 'under 0.002 of the driving');
    return R;
  },
};
