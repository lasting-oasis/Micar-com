import { EVENTS } from '../../data';
import { STEP } from '../../driver';
import { routePoint } from '../../strip/routes';
import { LabWorld } from '../race';
import { Report, type Suite } from '../suite';

/** The runner of an event past its count, with the car moved by hand, a physics step at a time: `s` along the route, `lat` to its right. */
function onRails(event: string) {
  const w = new LabWorld({ event, seed: 3, rivals: false }), r = w.S.runner, a = r.active!; w.play(12, STEP, x => x.S.runner.active!.state === 'race');
  const to = (s: number, lat = 0) => { const p = routePoint(a.route, s), over = a.route.loop ? 0 : Math.max(0, s - a.route.len); w.D.V.x = p.x + p.tx * over - p.tz * lat; w.D.V.z = p.z + p.tz * over + p.tx * lat; r.postStep(STEP); r.update(STEP); };
  return { a, to, start: a.pS };
}

export const suite: Suite = {
  id: 'gates',
  about: 'Does a lap count only when every gate was driven through, in order, the right way?',
  run(full) {
    const R = new Report(), events = EVENTS.filter(e => e.type !== 'drag'), ids = full ? events.map(e => e.id) : ['harbour_gp', 'mountain_sprint', 'figure8_gp']; let bad = 0;
    for (const id of ids) {
      const step = 60 * STEP; // 60 m/s
      const row = (how: string, laps: number, gates: number, wantLaps: number, wantGates: number) => { const ok = laps === wantLaps && gates === wantGates; if (!ok) bad++; R.row({ event: id, how, laps, 'next gate': gates, ok }); };
      { const { a, to, start } = onRails(id); let s = start; for (; s < a.route.len * .5; s += step) to(s); const n = a.route.cps.filter(c => c > 0 && c <= s - step).length; row('half a lap', a.pLap, a.pCp, 0, 1 + n); }
      { const { a, to, start } = onRails(id); if (a.route.loop) { for (let s = start; s > start - a.route.len - 60; s -= step) to(s); row('a whole lap backwards', a.pLap, a.pCp, 0, 1); } }
      { const { a, to } = onRails(id); if (a.route.loop) { for (let k = 0; k < 6; k++) { for (let s = -12; s < 12; s += step) to(s); for (let s = 12; s > -12; s -= step) to(s); } row('to and fro over the line', a.pLap, a.pCp, 0, 1); } }
      { const { a, to, start } = onRails(id), c = a.route.cps[1]; for (let s = start; s < c - 120; s += step) to(s); for (let s = Math.max(start, c - 120); s < c + 60; s += step) to(s, 30); row('30 m beside the first gate', a.pLap, a.pCp, 0, 1);
        for (let s = c + 60; s > c - 20; s -= step) to(s); row('and back through it', a.pLap, a.pCp, 0, 1); for (let s = c - 20; s < c + 20; s += step) to(s); row('and through it the right way', a.pLap, a.pCp, 0, 2); }
      { const { a, to } = onRails(id), L = a.route.len; to(L - 40); for (let s = L - 40; s < L + 20; s += step) to(s); row('straight to the finish', a.pLap, a.pCp, 0, 1); if (a.state !== 'race') { bad++; R.check(`${id}: finished without its gates`, false, a.state, 'race'); } }
    }
    R.check('ways round the gates that counted', bad === 0, bad, '0');
    return R;
  },
};
