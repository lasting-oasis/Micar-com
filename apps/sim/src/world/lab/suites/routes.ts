import { EVENTS, FLEET_SPECS } from '../../data';
import { LabWorld } from '../race';
import { Report, type Suite } from '../suite';

export const suite: Suite = {
  id: 'routes',
  about: 'Can every event be driven to its finish on its own route, clear of the walls?',
  run(full) {
    const R = new Report(), races = EVENTS.filter(e => e.type !== 'drag' && e.type !== 'drift'), short = ['mountain_sprint', 'drylagoon_x', 'royal_gp']; let bad = 0, hits = 0, wide = 0;
    for (const [car, spec] of Object.entries(FLEET_SPECS)) {
      if (!full && car !== 'ronin') continue;
      for (const e of races) {
        if (!full && !short.includes(e.id)) continue;
        const w = new LabWorld({ event: e.id, car: spec, rivals: false }), p = w.pilot({ effort: .75 }), hands = w.hands; let hit = 0, off = 0;
        w.hands = x => { const a = x.S.runner.active!; if (a.state === 'race' && a.pFt == null) { hit = Math.max(hit, x.D.V.hit); if (p.s > 60) off = Math.max(off, p.d); } return hands(x); };
        w.finish(2000); const r = w.results[0], a = w.S.runner.active!; if (!r || r.failed || r.time == null) bad++; if (hit > 0) hits++; wide = Math.max(wide, off);
        R.row({ event: e.id, type: e.type, car, time: r?.time == null ? null : +r.time.toFixed(2), 'route m': Math.round(a.target), 'hardest hit m/s': +hit.toFixed(2), 'furthest from the line m': +off.toFixed(2) });
      }
    }
    R.check('events not driven to the finish', bad === 0, bad, '0'); R.check('runs that touched a wall', hits === 0, hits, '0'); R.check('furthest from the line (m)', wide < 7, wide, 'under 7');
    return R;
  },
};
