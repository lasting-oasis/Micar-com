import { HULL_BOX, boxGap, type Hull } from '../../contact';
import { ARCHETYPES, STOCK_CFG, STYLES, TUNE_DEF } from '../../data';
import { STEP } from '../../driver';
import { hullFor } from '../../hull';
import { carParams, makeVehicle, resetVehicle } from '../../physics';
import { seedWorld } from '../../random';
import { HUB } from '../../strip/district';
import { FENCES, SOLIDS, segDist, type Solid } from '../../strip/nav';
import { bodyOf, makeAI, parkAI, type AI } from '../../strip/ai';
import { startOutrun } from '../../strip/outrun';
import { nearestRoadPoint, roadRoute, routePoint } from '../../strip/routes';
import { StripSim } from '../../strip/sim';
import { onLoop, Traffic, type Mover } from '../../strip/traffic';
import { zoneRoads } from '../../strip/zone';
import { Report, type Suite } from '../suite';

const LOOP = roadRoute(HUB.roads.find(r => r.id === HUB.wander)!);
/** `lat` m right of the loop's middle at `s`, facing along it (dir -1: against it), at v m/s */
const onLoopAt = (s: number, lat: number, dir = 1, v = 0): Mover => { const p = routePoint(LOOP, s), tx = p.tx * dir, tz = p.tz * dir; return { x: p.x - tz * lat, z: p.z + tx * lat, h: Math.atan2(tx, tz), vx: tx * v, vz: tz * v }; };
const at = (x: number, z: number, h: number): Mover => ({ x, z, h, vx: 0, vz: 0 });
/** bodies that are not the usual 4.5 m by 2: a pickup of 6.1 m, a truck of 5.4 m, a city car of 2.7 m */
export const HULLS = { pickup: hullFor({ meshId: 'toyota-tundra' }), truck: hullFor({ bodyStyle: 'truck' }), small: hullFor({ meshId: 'smart-fortwo' }) };
/** left standing on the loop, turned by so many degrees */
const left = (s: number, lat: number, turn: number, hull: Hull): Mover => { const q = onLoopAt(s, lat); return { ...q, h: q.h + turn * Math.PI / 180, hull }; };
/** the least air a body has to these pieces of fence, wall and post, corners and all, m (99: none stands near) */
export const airTo = (A: AI, them: readonly Solid[]): number => them.reduce((least, [ax, az, bx, bz, r]) => (segDist(A.x, A.z, ax, az, bx, bz) < r + 5 ? Math.min(least, boxGap(A, { x: (ax + bx) / 2, z: (az + bz) / 2, h: Math.atan2(bx - ax, bz - az), hull: { hl: Math.hypot(bx - ax, bz - az) / 2 + r, hw: r } })) : least), 99);
/** What the player's car does to the traffic: nothing (it is not there), stand somewhere awkward, or go round the loop without looking. */
export const PLACES: Record<string, (t: number) => Mover | null> = {
  'not there': () => null, spawn: () => at(HUB.spawn.x, HUB.spawn.z, HUB.spawn.h),
  'in a lane': () => onLoopAt(300, 3.2, -1), 'in the other lane': () => onLoopAt(1000, 3.2), 'across the road': () => ({ ...onLoopAt(500, 0), h: onLoopAt(500, 0).h + Math.PI / 2 }),
  'in the way in': () => at(3.6, 130, Math.PI), 'in the way out': () => at(-3.6, 132, 0), 'on the junction': () => at(0, 157, Math.PI / 2), 'at its mouth': () => at(-3.2, 148, 0),
  'across the gate': () => at(-1.5, 134, 135 * Math.PI / 180), 'aslant before the gate': () => at(-4, 136, 120 * Math.PI / 180),
  'in an aisle': () => at(27, 40, Math.PI), 'on a portal': () => at(-60, -40, 0),
  'a pickup turned in the road': () => left(278, -.4, 56, HULLS.pickup), 'a truck across the road': () => left(1484, .4, 271, HULLS.truck), 'a pickup on the junction': () => ({ ...at(2, 156, 1.2), hull: HULLS.pickup }), 'a small car in a lane': () => left(700, 3.2, 20, HULLS.small), 'a truck askew on the junction': () => ({ ...at(-2.4, 156.7, 246 * Math.PI / 180), hull: HULLS.truck }),
  'a pickup in the turn': () => ({ ...at(4.2, 161.1, 188 * Math.PI / 180), hull: HULLS.pickup }), 'a pickup before the way in': () => ({ ...at(8.3, 159.8, 25 * Math.PI / 180), hull: HULLS.pickup }), 'a pickup askew between the gate and the junction': () => ({ ...at(-.2, 138.6, 300 * Math.PI / 180), hull: HULLS.pickup }),
  'round and round': t => onLoopAt(20 * t, 3.2, 1, 20), 'the other way round': t => onLoopAt(-20 * t, 3.2, -1, 20), 'on the wrong side': t => onLoopAt(15 * t, -3.2, 1, 15),
};
/** 14 cars and 3 rivals, as in the game (their top speeds spread as evenly, and two of each kind of body). */
export const cars = (): AI[] => [...Array.from({ length: 14 }, (_, k) => makeAI({ vmax: 11 + k * 5 / 13, acc: 4, brk: 7, kind: 'traffic', name: 'car ' + k, ...bodyOf(STYLES[k % STYLES.length]) })), ...['Kira', 'Dex', 'Mako'].map((name, k) => makeAI({ vmax: 16, acc: 6, brk: 8, kind: 'rival', name, ...bodyOf(STYLES[k * 2]) }))];
export type Watch = { /** longest a car stood, s; how many stood over 5 and over 15 s; how many stand for good: standing at the end, and not moving in the minute after it */ longest: number; over5: number; over15: number; stuck: number; /** pairs of cars that came to touch; and with the player's */ contacts: number; bumps: number; /** least room to the player's car, m */ air: number;
  /** journeys begun; ways round something taken; cars that had to start afresh */ trips: number; rounds: number; afresh: number; slips: number; /** least room to the fence and to what stands on the apron, m; furthest from the middle of a road, m; mean speed, m/s */ fence: number; solid: number; off: number; speed: number };
/** The hub's traffic for `seconds`, looked at ten times a second. `together`: so many cars and no more, which all leave their portals in the same second, so that on the apron every way crosses another's. */
export function watch(seed: number, seconds: number, place: keyof typeof PLACES = 'not there', dt = STEP, together = 0): Watch {
  seedWorld(seed); const ais = together ? cars().slice(0, together) : cars(), T = new Traffic(ais), P = PLACES[place], w: Watch = { longest: 0, over5: 0, over15: 0, stuck: 0, contacts: 0, bumps: 0, air: 99, trips: 0, rounds: 0, afresh: 0, slips: 0, fence: 99, solid: 99, off: 0, speed: 0 };
  if (together) ais.forEach(parkAI); else T.scatter(P(0)); const stood = ais.map(() => 0), trip = ais.map(A => A.trip), every = Math.round(.1 / dt), n = Math.round(seconds / dt); let touching = new Set<string>(), seen = 0;
  for (let i = 0; i < n; i++) {
    const V = P(i * dt); T.step(dt, V); if (i % every) continue; const now = new Set<string>();
    ais.forEach((A, k) => {
      if (A.trip !== trip[k]) { trip[k] = A.trip; if (A.trip) w.trips++; } if (A.parked) { stood[k] = 0; return; }
      seen++; w.speed += A.v; const was = stood[k]; stood[k] = A.v < .5 ? was + .1 : 0; w.longest = Math.max(w.longest, stood[k]); if (was <= 5 && stood[k] > 5) w.over5++; if (was <= 15 && stood[k] > 15) w.over15++;
      const gap = (B: Parameters<typeof boxGap>[1]) => (Math.abs(A.x - B.x) < 7 && Math.abs(A.z - B.z) < 7 ? boxGap(A, B) : 99), hull = (B: Parameters<typeof boxGap>[1]) => gap(B) < 0; // the bodies themselves
      for (let j = k + 1; j < ais.length; j++) if (!ais[j].parked && hull(ais[j])) { const key = k + ':' + j; now.add(key); if (!touching.has(key)) w.contacts++; }
      const air = V ? gap({ ...V, hull: V.hull ?? HULL_BOX }) : 99; w.air = Math.min(w.air, air); if (air < 0) { const key = 'me:' + k; now.add(key); if (!touching.has(key)) w.bumps++; }
      if (A.z < 140) { w.fence = Math.min(w.fence, airTo(A, FENCES)); w.solid = Math.min(w.solid, airTo(A, SOLIDS)); }
      if (A.z > 145) { const q = nearestRoadPoint(A.x, A.z, HUB.roads); w.off = Math.max(w.off, Math.hypot(q.x - A.x, q.z - A.z)); }
    });
    touching = now;
  }
  let left = ais.filter((A, k) => !A.parked && stood[k] > 5); for (let i = n; left.length && i < n + Math.round(60 / dt); i++) { T.step(dt, P(i * dt)); left = left.filter(A => !A.parked && A.v < 1); }
  w.stuck = left.length; w.rounds = T.stats.rounds; w.afresh = T.stats.afresh; w.slips = T.stats.slips; w.speed /= Math.max(1, seen); seedWorld(null); return w;
}

/** What the player's car does in an outrun, moved by hand: it begins `far` m before the rival, then goes along the agreed road at this share of the rival's own `pace`, `lat` m right of its middle; with none it stands there, turned by `turn`. Behind the rival (`far` below 0) it keeps that distance; and it drives into nobody's back. `stays`: it drives in the middle until it is decided, then brakes to a stand at `lat`, and stays there. */
export type Ahead = { far: number; pace: number; lat?: (t: number) => number; turn?: number; hull?: Hull; stays?: boolean };
export const AHEAD: Record<string, Ahead> = {
  'a slower pickup in the middle': { far: 14, pace: .8, hull: HULLS.pickup }, 'one that weaves': { far: 14, pace: .8, lat: t => 2 * Math.sin(t * Math.PI / 2) }, 'one that crawls and weaves all over the road': { far: 14, pace: .4, lat: t => 4 * Math.sin(t * .9) }, 'one that brakes hard': { far: 14, pace: .95, lat: t => (t % 9 > 7 ? NaN : 0) },
  'one that stands': { far: 150, pace: 0 }, 'a pickup across the road': { far: 150, pace: 0, turn: Math.PI / 2, hull: HULLS.pickup }, 'a truck half in a lane': { far: 150, pace: 0, lat: () => 1.6, turn: .3, hull: HULLS.truck },
  'one that has won and stops': { far: 14, pace: 1, lat: () => 1.5, stays: true },
};
/** nobody in the rival's way: the player keeps behind it, as fast as it is */
export const ROAD_FREE: Ahead = { far: -30, pace: 1 };
export type Chase = { /** how often the rival touched the player's car, and one of the traffic, and the deepest of it, m */ me: number; cars: number; deep: number; /** cars it came by; s from behind the player to past them (Infinity: never); the longest it stood, s; how it ended, and after how long, s */ by: number; past: number; stood: number; end: string; time: number; /** and for how long it then still kept the player from the map, the races and Enter, s */ kept: number };
/** An outrun by the game's own step, and the half minute after it. `alone`: with no other traffic on the road (and nothing after it). */
export function chase(seed: number, stage: number, P: Ahead, alone = false): Chase {
  seedWorld(seed); const V = makeVehicle(carParams(ARCHETYPES.sedan, STOCK_CFG.perf, TUNE_DEF)); if (P.hull) V.P.hull = P.hull; resetVehicle(V, HUB.spawn.x, HUB.spawn.z, HUB.spawn.h); let end = '';
  const S = new StripSim(V, { fx: { banner() {}, sfx() {}, spawnRacerMesh: () => ({}), disposeMesh() {}, placeCp() {}, stage: () => stage, styleRating: () => 0 }, params: () => V.P, roads: () => zoneRoads({ kind: 'hub' }), hub: () => true, entered: () => true, onOutrun: won => { end = won ? 'won' : 'lost'; } });
  S.ais.push(...(alone ? cars().slice(-1) : cars())); S.traffic.scatter(V); const free = (A: AI) => A.kind === 'rival' && onLoop(A) && A.s > A.trip!.join + 40 && A.s < A.trip!.leave - 900; while (!S.ais.some(free)) S.tick(STEP);
  const r = S.ais.find(free)!, o = S.outrun = startOutrun(r, 60, 5, stage, undefined, { v: 25 }), w: Chase = { me: 0, cars: 0, deep: 0, by: 0, past: Infinity, stood: 0, end: '', time: 0, kept: 0 }, on = new Set<unknown>(), by = new Set<AI>();
  let s = Math.max(1, r.s + P.far), v = P.pace ? r.v : 0, lat = (!P.stays && P.lat?.(0)) || 0, stood = 0, near = -1, rest = 0; if (P.far > 0) o.at = s;
  const meet = (who: unknown, g: number): number => { if (g >= -.02) { if (g > .3) on.delete(who); return 0; } w.deep = Math.max(w.deep, -g); if (on.has(who)) return 0; on.add(who); return 1; };
  for (let t = 0; rest < (alone && !P.stays ? STEP : 30) && t < 200; t += STEP) {
    if (r.pace || P.stays) { // 6 m/s² up, 10 down, over by 2.5 m/s at most
      const want = P.lat && (end || !P.stays) ? P.lat(t) : 0; let own = end && P.stays ? 0 : P.far < 0 ? Math.max(0, r.v + r.s + P.far - s) : P.pace && !Number.isNaN(want) ? P.pace * r.pace!.at(Math.min(s, o.route.len - 1)) : 0; const on = r.s - s, q = routePoint(o.route, r.s), its = (r.z - q.z) * q.tx - (r.x - q.x) * q.tz;
      if (on > 0 && on < 7 + v * .3 + Math.max(0, v * v - r.v * r.v) / 14 && Math.abs(its - lat) < 2.6) own = Math.min(own, Math.max(0, r.v - 1)); v = Math.max(v - 10 * STEP, Math.min(v + 6 * STEP, own)); const go = Number.isNaN(want) ? 0 : Math.max(-2.5, Math.min(2.5, (want - lat) * 3)) * Math.min(1, v / 8); lat += go * STEP; s = Math.min(s + v * STEP, o.route.len - 1);
      const p = routePoint(o.route, s); Object.assign(V, { x: p.x - p.tz * lat, z: p.z + p.tx * lat, h: Math.atan2(p.tx, p.tz) + (P.turn ?? 0) - (v > 1 ? Math.atan2(go, v) : 0), u: v, vx: p.tx * v - p.tz * go, vz: p.tz * v + p.tx * go });
      const ahead = r.pace ? r.s - s : (r.x - p.x) * p.tx + (r.z - p.z) * p.tz; if ((!P.stays || end) && near < 0 && ahead < 0 && ahead > -25) near = t; if (near >= 0 && w.past === Infinity && ahead > 8) w.past = t - near; if (S.outrun) w.time = t;
    } else if (!rest) resetVehicle(V, HUB.spawn.x, HUB.spawn.z, HUB.spawn.h); // decided: the player drives off
    S.tick(STEP); if (!r.pace) rest += STEP; if (S.outrun && end) w.kept += STEP; if (r.parked) break; // (it has its own pace until it is one of the traffic again)
    if (r.pace || P.stays) { stood = Math.abs(r.v) < .6 ? stood + STEP : 0; w.stood = Math.max(w.stood, stood); if (Math.abs(r.x - V.x) < 9 && Math.abs(r.z - V.z) < 9) w.me += meet(V, boxGap(r, { x: V.x, z: V.z, h: V.h, hull: V.P.hull })); }
    for (const B of S.ais) if (B !== r && !B.parked && Math.abs(B.x - r.x) < 8 && Math.abs(B.z - r.z) < 8) { by.add(B); w.cars += meet(B, boxGap(r, B)); }
  }
  w.by = by.size; w.end = end; seedWorld(null); return w;
}

export const suite: Suite = {
  id: 'traffic',
  about: 'Does the hub\'s traffic keep moving, whatever stands in its way, and touch nothing? And a rival in an outrun, with the player\'s car in front of it?',
  run(full) {
    const R = new Report(), seeds = full ? 50 : 2, seconds = full ? 300 : 60, hard = ['not there', 'in a lane', 'in the way in', 'on the junction', ...(full ? [] : ['a pickup turned in the road', 'a pickup in the turn'])];
    for (const place of full ? Object.keys(PLACES) : hard) {
      const moving = place.includes('round') || place.includes('wrong'), N = full && !hard.includes(place) ? 10 : seeds, all = Array.from({ length: N }, (_, k) => watch(k + 1, seconds, place)), sum = (k: keyof Watch) => all.reduce((s, w) => s + w[k], 0), least = (k: keyof Watch) => Math.min(...all.map(w => w[k])), most = (k: keyof Watch) => Math.max(...all.map(w => w[k]));
      R.row({ 'the player\'s car': place, seeds: N, 'longest stop s': +most('longest').toFixed(1), 'over 5 s': sum('over5'), 'over 15 s': sum('over15'), 'stuck at the end': sum('stuck'), contacts: sum('contacts'), 'with the player': sum('bumps'), journeys: sum('trips'), 'ways round': sum('rounds'), 'started afresh': sum('afresh'), 'slipped past': sum('slips'), 'fence m': +least('fence').toFixed(2), 'apron m': +least('solid').toFixed(2), 'off the middle m': +most('off').toFixed(2), 'mean m/s': +(sum('speed') / N).toFixed(2) });
      R.check(place + ': nobody is stuck', sum('stuck') === 0 && most('longest') < (place === 'not there' ? 15 : 60), most('longest').toFixed(1) + ' s', place === 'not there' ? '<15 s' : '<60 s');
      const touches = sum('contacts') + (moving ? 0 : sum('bumps')), hours = N * seconds * 17 / 3600; R.check(place + ': hardly anything touches', touches / hours < .1, touches + ' in ' + hours.toFixed(0) + ' h of driving', '<1 in 10 h');
      R.check(place + ': clear of the fence and of what stands on the apron', Math.min(least('fence'), least('solid')) > .2, Math.min(least('fence'), least('solid')).toFixed(2) + ' m', '>.2 m'); // (a way round is planned with .3 m to spare)
    }
    { const N = full ? 50 : 3, all = Array.from({ length: N }, (_, k) => watch(k + 1, 30, 'not there', STEP, 8)), touches = all.reduce((s, w) => s + w.contacts, 0), longest = Math.max(...all.map(w => w.longest)); // with nobody giving way something touches in every one of them
      R.row({ 'the player\'s car': 'not there; eight set off at once', seeds: N, 'longest stop s': +longest.toFixed(1), contacts: touches, 'mean m/s': +(all.reduce((s, w) => s + w.speed, 0) / N).toFixed(2) });
      R.check('eight set off at once: each gives way to another, and nothing touches', touches === 0, touches, '0'); R.check('eight set off at once: and nobody waits long for it', longest < 8, longest.toFixed(1) + ' s', '<8 s'); }
    Object.entries<Ahead>({ 'the player behind it': ROAD_FREE, ...AHEAD }).forEach(([name, P], k) => { // (in short: one that comes by a car just before the junction when it is over; then each kind once, two of them with the traffic on the road)
      const all = full ? Array.from({ length: 50 }, (_, i) => chase(1 + i, 1 + (1 + i) % 5, P)) : [k ? chase(k, 1 + (k - 1) % 5, P, (k - 1) % 4 > 0) : chase(16, 2, P)], sum = (f: (w: Chase) => number) => all.reduce((s, w) => s + f(w), 0), most = (f: (w: Chase) => number) => Math.max(...all.map(f)), touches = sum(w => w.me + w.cars), stands = !P.pace || !!P.stays;
      R.row({ 'an outrun, the player\'s car': name, seeds: all.length, 'cars passed': sum(w => w.by), 'with the player': sum(w => w.me), 'with the traffic': sum(w => w.cars), 'deepest m': +most(w => w.deep).toFixed(2), 'got by': sum(w => +(w.past < Infinity)), 'slowest s': +most(w => (w.past < Infinity ? w.past : 0)).toFixed(1), 'longest stop s': +most(w => w.stood).toFixed(1), 'won by the player': sum(w => +(w.end === 'won')) });
      R.check(`outrun, ${name}: the rival touches nobody`, touches === 0, `${touches} in ${all.length}, by ${sum(w => w.by)} cars`, '0');
      R.check(`outrun, ${name}: over for the player soon after it is decided`, most(w => w.kept) < 2.3, most(w => w.kept).toFixed(1) + ' s', '<2.3 s');
      if (stands) R.check(`outrun, ${name}: the rival gets by`, most(w => w.past) < 45, most(w => w.past).toFixed(1) + ' s', '<45 s'); // (traffic comes the other way, and has its own way round to go)
      else if (P.lat) R.check(`outrun, ${name}: the player seldom wins by that`, sum(w => +(w.end === 'won')) <= all.length / 4, `${sum(w => +(w.end === 'won'))} in ${all.length}`, 'at most 1 in 4');
    });
    const slow = (full ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] : [1, 2]).map(k => [ROAD_FREE, AHEAD['a slower pickup in the middle']].map(P => chase(k, 1 + (k - 1) * 2 % 5, P, true).time)), gain = Math.max(...slow.map(([free, held]) => free - held));
    R.check('an outrun past a slower car takes the rival no less time than an empty road', gain < .1, gain.toFixed(2) + ' s gained', '<.1 s');
    return R;
  },
};
