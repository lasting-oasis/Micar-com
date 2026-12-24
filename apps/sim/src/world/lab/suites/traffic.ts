import { HULL_BOX, boxGap } from '../../contact';
import { STYLES } from '../../data';
import { STEP } from '../../driver';
import { seedWorld } from '../../random';
import { HUB } from '../../strip/district';
import { FENCES, SOLIDS, segDist, type Solid } from '../../strip/nav';
import { bodyOf, makeAI, parkAI, type AI } from '../../strip/ai';
import { nearestRoadPoint, roadRoute, routePoint } from '../../strip/routes';
import { Traffic, type Mover } from '../../strip/traffic';
import { Report, type Suite } from '../suite';

const LOOP = roadRoute(HUB.roads.find(r => r.id === HUB.wander)!);
/** `lat` m right of the loop's middle at `s`, facing along it (dir -1: against it), at v m/s */
const onLoopAt = (s: number, lat: number, dir = 1, v = 0): Mover => { const p = routePoint(LOOP, s), tx = p.tx * dir, tz = p.tz * dir; return { x: p.x - tz * lat, z: p.z + tx * lat, h: Math.atan2(tx, tz), vx: tx * v, vz: tz * v }; };
const at = (x: number, z: number, h: number): Mover => ({ x, z, h, vx: 0, vz: 0 });
/** What the player's car does to the traffic: nothing (it is not there), stand somewhere awkward, or go round the loop without looking. */
export const PLACES: Record<string, (t: number) => Mover | null> = {
  'not there': () => null, spawn: () => at(HUB.spawn.x, HUB.spawn.z, HUB.spawn.h),
  'in a lane': () => onLoopAt(300, 3.2, -1), 'in the other lane': () => onLoopAt(1000, 3.2), 'across the road': () => ({ ...onLoopAt(500, 0), h: onLoopAt(500, 0).h + Math.PI / 2 }),
  'in the way in': () => at(3.6, 130, Math.PI), 'in the way out': () => at(-3.6, 132, 0), 'on the junction': () => at(0, 157, Math.PI / 2), 'at its mouth': () => at(-3.2, 148, 0),
  'in an aisle': () => at(27, 40, Math.PI), 'on a portal': () => at(-60, -40, 0),
  'round and round': t => onLoopAt(20 * t, 3.2, 1, 20), 'the other way round': t => onLoopAt(-20 * t, 3.2, -1, 20), 'on the wrong side': t => onLoopAt(15 * t, -3.2, 1, 15),
};
/** 14 cars and 3 rivals, as in the game (their top speeds spread as evenly, and two of each kind of body). */
export const cars = (): AI[] => [...Array.from({ length: 14 }, (_, k) => makeAI({ vmax: 11 + k * 5 / 13, acc: 4, brk: 7, kind: 'traffic', name: 'car ' + k, ...bodyOf(STYLES[k % STYLES.length]) })), ...['Kira', 'Dex', 'Mako'].map((name, k) => makeAI({ vmax: 16, acc: 6, brk: 8, kind: 'rival', name, ...bodyOf(STYLES[k * 2]) }))];
export type Watch = { /** longest a car stood, s; how many stood over 5 and over 15 s; how many stand for good: standing at the end, and not moving in the minute after it */ longest: number; over5: number; over15: number; stuck: number; /** pairs of cars that came to touch; and with the player's */ contacts: number; bumps: number;
  /** journeys begun; ways round something taken; cars that had to start afresh */ trips: number; rounds: number; afresh: number; slips: number; /** least room to the fence and to what stands on the apron, m; furthest from the middle of a road, m; mean speed, m/s */ fence: number; solid: number; off: number; speed: number };
/** The hub's traffic for `seconds`, looked at ten times a second. `together`: so many cars and no more, which all leave their portals in the same second, so that on the apron every way crosses another's. */
export function watch(seed: number, seconds: number, place: keyof typeof PLACES = 'not there', dt = STEP, together = 0): Watch {
  seedWorld(seed); const ais = together ? cars().slice(0, together) : cars(), T = new Traffic(ais), P = PLACES[place], w: Watch = { longest: 0, over5: 0, over15: 0, stuck: 0, contacts: 0, bumps: 0, trips: 0, rounds: 0, afresh: 0, slips: 0, fence: 99, solid: 99, off: 0, speed: 0 };
  if (together) ais.forEach(parkAI); else T.scatter(P(0)); const stood = ais.map(() => 0), trip = ais.map(A => A.trip), every = Math.round(.1 / dt), n = Math.round(seconds / dt); let touching = new Set<string>(), seen = 0;
  for (let i = 0; i < n; i++) {
    const V = P(i * dt); T.step(dt, V); if (i % every) continue; const now = new Set<string>();
    ais.forEach((A, k) => {
      if (A.trip !== trip[k]) { trip[k] = A.trip; if (A.trip) w.trips++; } if (A.parked) { stood[k] = 0; return; }
      seen++; w.speed += A.v; const fx = Math.sin(A.h), fz = Math.cos(A.h), was = stood[k]; stood[k] = A.v < .5 ? was + .1 : 0; w.longest = Math.max(w.longest, stood[k]); if (was <= 5 && stood[k] > 5) w.over5++; if (was <= 15 && stood[k] > 15) w.over15++;
      const hull = (B: Parameters<typeof boxGap>[1]) => Math.abs(A.x - B.x) < 7 && Math.abs(A.z - B.z) < 7 && boxGap(A, B) < 0; // the bodies themselves
      for (let j = k + 1; j < ais.length; j++) if (!ais[j].parked && hull(ais[j])) { const key = k + ':' + j; now.add(key); if (!touching.has(key)) w.contacts++; }
      if (V && hull({ ...V, hull: HULL_BOX })) { const key = 'me:' + k; now.add(key); if (!touching.has(key)) w.bumps++; }
      for (const o of [1.25, -1.25]) { const x = A.x + fx * o, z = A.z + fz * o; if (z > 135) continue; const gap = (l: readonly Solid[]) => Math.min(...l.map(([ax, az, bx, bz, r]) => segDist(x, z, ax, az, bx, bz) - r - .98)); w.fence = Math.min(w.fence, gap(FENCES)); w.solid = Math.min(w.solid, gap(SOLIDS)); }
      if (A.z > 145) { const q = nearestRoadPoint(A.x, A.z, HUB.roads); w.off = Math.max(w.off, Math.hypot(q.x - A.x, q.z - A.z)); }
    });
    touching = now;
  }
  let left = ais.filter((A, k) => !A.parked && stood[k] > 5); for (let i = n; left.length && i < n + Math.round(60 / dt); i++) { T.step(dt, P(i * dt)); left = left.filter(A => !A.parked && A.v < 1); }
  w.stuck = left.length; w.rounds = T.stats.rounds; w.afresh = T.stats.afresh; w.slips = T.stats.slips; w.speed /= Math.max(1, seen); seedWorld(null); return w;
}

export const suite: Suite = {
  id: 'traffic',
  about: 'Does the hub\'s traffic keep moving, whatever stands in its way, and touch nothing?',
  run(full) {
    const R = new Report(), seeds = full ? 50 : 2, seconds = full ? 300 : 60, hard = ['not there', 'in a lane', 'in the way in', 'on the junction'];
    for (const place of full ? Object.keys(PLACES) : hard) {
      const moving = place.includes('round') || place.includes('wrong'), N = full && !hard.includes(place) ? 10 : seeds, all = Array.from({ length: N }, (_, k) => watch(k + 1, seconds, place)), sum = (k: keyof Watch) => all.reduce((s, w) => s + w[k], 0), least = (k: keyof Watch) => Math.min(...all.map(w => w[k])), most = (k: keyof Watch) => Math.max(...all.map(w => w[k]));
      R.row({ 'the player\'s car': place, seeds: N, 'longest stop s': +most('longest').toFixed(1), 'over 5 s': sum('over5'), 'over 15 s': sum('over15'), 'stuck at the end': sum('stuck'), contacts: sum('contacts'), 'with the player': sum('bumps'), journeys: sum('trips'), 'ways round': sum('rounds'), 'started afresh': sum('afresh'), 'slipped past': sum('slips'), 'fence m': +least('fence').toFixed(2), 'apron m': +least('solid').toFixed(2), 'off the middle m': +most('off').toFixed(2), 'mean m/s': +(sum('speed') / N).toFixed(2) });
      R.check(place + ': nobody is stuck', sum('stuck') === 0 && most('longest') < (place === 'not there' ? 15 : 60), most('longest').toFixed(1) + ' s', place === 'not there' ? '<15 s' : '<60 s');
      const touches = sum('contacts') + (moving ? 0 : sum('bumps')), hours = N * seconds * 17 / 3600; R.check(place + ': hardly anything touches', touches / hours < .1, touches + ' in ' + hours.toFixed(0) + ' h of driving', '<1 in 10 h');
      R.check(place + ': clear of the fence and of what stands on the apron', Math.min(least('fence'), least('solid')) > .2, Math.min(least('fence'), least('solid')).toFixed(2) + ' m', '>.2 m'); // (a way round is planned with .32 m to spare)
    }
    { const N = full ? 50 : 3, all = Array.from({ length: N }, (_, k) => watch(k + 1, 30, 'not there', STEP, 8)), touches = all.reduce((s, w) => s + w.contacts, 0), longest = Math.max(...all.map(w => w.longest)); // with nobody giving way something touches in every one of them
      R.row({ 'the player\'s car': 'not there; eight set off at once', seeds: N, 'longest stop s': +longest.toFixed(1), contacts: touches, 'mean m/s': +(all.reduce((s, w) => s + w.speed, 0) / N).toFixed(2) });
      R.check('eight set off at once: each gives way to another, and nothing touches', touches === 0, touches, '0'); R.check('eight set off at once: and nobody waits long for it', longest < 8, longest.toFixed(1) + ' s', '<8 s'); }
    return R;
  },
};
