import { Driver, MAX_FRAME, MAX_FRAME_NET, type DriveOpts } from '../../driver';
import { FLEET_SPECS, STOCK_CFG, TUNE_DEF } from '../../data';
import { NO_INPUT } from '../../physics';
import { Report, type Suite } from '../suite';

export const suite: Suite = {
  id: 'clock',
  about: 'How much of real time does the game drive on a slow screen, alone and against people?',
  run() {
    const R = new Report(), opts: DriveOpts = { drift: false, fuel: () => 100, burn: () => {}, collide: () => 0 };
    for (const people of [false, true]) for (const fps of [3, 4, 5, 8, 10, 12, 15, 20, 30, 60, 144]) {
      const D = new Driver(FLEET_SPECS.ronin, { cfg: STOCK_CFG, tune: TUNE_DEF }, { x: 0, z: 0, h: 0 }), max = people ? MAX_FRAME_NET : MAX_FRAME; let real = 0;
      for (let i = 0; i < fps * 20; i++) { D.stepFrame(1 / fps, { ...NO_INPUT, fwd: 1 }, { ...opts, maxFrame: max }); real += 1 / fps; }
      const share = D.ticks / 120 / real; R.row({ people, fps, 'real s': +real.toFixed(2), 'driven s': +(D.ticks / 120).toFixed(2), 'lost s': +D.lost.toFixed(2), 'share of real time': +share.toFixed(3) });
      const want = Math.min(1, max * fps); if (Math.abs(share - want) > .01) R.check(`${fps} fps${people ? ' against people' : ''}`, false, share, String(want));
      if (Math.abs(D.ticks / 120 + D.lost - real) > .02) R.check(`${fps} fps: every second is driven or counted as lost`, false, D.ticks / 120 + D.lost, String(real));
    }
    const share = (fps: number, people: boolean) => R.rows.find(r => r.fps === fps && r.people === people)!['share of real time'] as number;
    R.check('real time kept at 10 fps', share(10, false) > .99, share(10, false), '1'); R.check('real time kept at 4 fps against people', share(4, true) > .99, share(4, true), '1');
    return R;
  },
};
