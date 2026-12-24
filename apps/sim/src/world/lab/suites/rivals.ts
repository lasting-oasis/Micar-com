import { EVENTS } from '../../data';
import { routeFor } from '../../strip/district';
import { baselines, stock } from '../cars';
import { envelope, field, grid, H, Meter, STOCK, until } from '../field';
import { brush, delay, meet, places, setOff, type Meet } from '../meet';
import { Report, type Suite } from '../suite';

const LOOPS = EVENTS.filter(e => e.type === 'circuit').map(e => e.id);
/** The player's car in their way, by what it does there. A stopped car is not only one that stands along the road: most have spun. */
function ways(full: boolean): [string, Meet[]][] {
  const on = (ids: string[], what: Parameters<typeof places>[1], n: number) => (full ? LOOPS : ids).flatMap(event => places(event, what, n).map((at, i) => ({ event, at, seed: i + 1 })));
  return [
    ['stands on a straight', on(['lagoons_gp', 'royal_gp'], 'straights', 2).flatMap((p, i) => [0, 20, 45, 90].map(turn => ({ ...p, turn, lane: [0, 2, -2][i % 3] })))],
    ['stands in a tight bend', on(['harbour_gp', 'eifel_gp', 'mountain_gp'], 'bends', 2).flatMap(p => [-2, 0, 2].flatMap(lane => [0, 90].map(turn => ({ ...p, turn, lane }))))],
    // (from the bend on, so that they meet before it, and from 100 m past it, so that they would meet in it)
    ['comes towards them', on(['harbour_gp', 'lagoons_gp', 'mountain_gp'], 'bends', full ? 3 : 1).flatMap(p => [0, 100].flatMap(past => [10, 20].flatMap(v => [-1.8, 1.8].map(lane => ({ ...p, at: p.at + past, turn: 180, v, lane })))))],
    ['comes round a fast bend', on(['harbour_gp', 'figure8_gp'], 'fast', full ? 3 : 2).flatMap(p => [70, 100].flatMap(past => [24, 31].flatMap(v => [-1, 1].map(lane => ({ ...p, at: p.at + past, turn: 180, v, lane, stage: 5 })))))],
    ['changes sides in front of them', (['straights', 'bends'] as const).flatMap(what => on(['harbour_gp'], what, full ? 3 : 1)).flatMap(p => [10, 20].flatMap(v => [-1.8, 1.8].map(lane => ({ ...p, turn: 180, v, lane, over: 80 }))))],
    // (figure8_gp crosses itself; a sprint ends where it began)
    ['stands where the road comes by twice', [{ event: 'figure8_gp', at: 858, there: 3243 }, { event: 'figure8_gp', at: 3243, there: 858 }, ...EVENTS.filter(e => e.type === 'sprint').slice(0, full ? 9 : 2).flatMap(e => [-30, 60].map(at => ({ event: e.id, at, there: routeFor(e.id).len + at })))].flatMap(p => (full ? [-2, 0, 2] : [0]).flatMap(lane => [0, 90].map(turn => ({ ...p, lane, turn }))))],
    ['has gone round a gate', ['harbour_gp', 'lagoons_gp', 'mountain_gp'].flatMap(event => (full ? [1, 2, 3, 4, 5] : [2, 4]).flatMap(gate => [0, 12].map(v => ({ event, at: routeFor(event).cps[gate] + 260, missed: 260, seed: gate, v }))))],
  ];
}

export const suite: Suite = {
  id: 'rivals',
  about: 'Do the computer\'s drivers stay inside what their car can do, on the road, and get quicker with every stage?',
  run(full) {
    const R = new Report(), races = EVENTS.filter(e => (e.loop && e.type !== 'drift') || e.type === 'sprint'), top = envelope(STOCK); let worst = 0, stops = 0, walls = 0, resets = 0, off = 0, secs = 0, wrong = 0, run = 0, touched = 0;
    for (const e of races) {
      if (!full && !['harbour_gp', 'lagoons_sprint'].includes(e.id)) continue;
      const before = new Map<number, number>();
      for (const stage of full ? [1, 2, 3, 4, 5] : [1, 5]) for (const seed of full ? [1, 2, 3] : [1]) {
        const w = field(e.id, seed * 101, grid(stage)), m = new Meter(w, top), target = w.route.len * (full ? e.laps ?? 1 : 1), ft: number[] = []; let t = 0;
        while (ft.length < w.list.length && t < 1500) { m.see(w.step()); t += H; for (const A of w.list) if (!A.done && A.s >= target - 1) { A.done = true; ft.push(t); } }
        const mean = ft.reduce((a, b) => a + b, 0) / ft.length, was = before.get(seed); if (ft.length < w.list.length || (was !== undefined && mean >= was)) wrong++; before.set(seed, mean);
        const hits = w.cars.reduce((a, M) => a + M.hits, 0), put = w.cars.reduce((a, M) => a + M.resets, 0); worst = Math.max(worst, m.worst); run++; if (m.touches) touched++; stops += m.stops; walls += hits; resets += put; off += m.off; secs += t * w.cars.length;
        R.row({ event: e.id, stage, seed, 'first home s': +ft[0].toFixed(1), 'mean s': +mean.toFixed(1), 'hardest second (share of the car\'s)': +m.worst.toFixed(3), touches: m.touches, 'stopped by one': m.stops, 'hardest touch m/s': +m.hardest.toFixed(1), 'wall steps': hits, resets: put, 'beyond the road s': +m.off.toFixed(1) });
      }
    }
    // they drive the player's own car, so every car of the game has to be driven inside what it can do: a lap of every loop at stage 5 (in short the lightest and the heaviest, a lap of one)
    const all = baselines().map(c => ({ name: c.name, P: stock(c.spec) })).sort((a, b) => a.P.mass - b.P.mass), rounds = EVENTS.filter(e => e.loop && e.type !== 'drift').map(e => e.id); let hardest = 0, spoilt = 0;
    for (const { name, P } of full ? all : [all[0], all[all.length - 1]]) {
      const has = envelope(P); let most = 0, where = '', bad = 0, laps = 0;
      for (const id of full ? rounds : ['harbour_gp']) {
        const w = field(id, 101, grid(5).map(s => ({ ...s, P }))), m = new Meter(w, has), home = until(w, w.route.len - 1, 900, (_, i, hit) => { if (!i) m.see(hit); });
        if (m.worst > most) { most = m.worst; where = id; } laps += home.filter(t => t > 0).length; bad += w.cars.reduce((a, M) => a + M.hits + M.resets, 0) + home.filter(t => !t).length;
      }
      hardest = Math.max(hardest, most); spoilt += bad; R.row({ 'their car': name, laps, 'hardest second (share of the car\'s)': +most.toFixed(3), event: where, 'went wrong': bad });
    }
    R.check('every car of the game as theirs: the hardest second, as a share of what that car can do', hardest <= 1.05, hardest, 'at most 1.05'); R.check('every car of the game as theirs: steps against a wall, cars put back or not home', spoilt === 0, spoilt, '0');
    // the player's car in the way: they may be slower for it, and touch it no harder than at a walk
    for (const [what, list] of ways(full)) {
      const all = list.map(meet), most = Math.max(...all.map(m => m.hit)), hard = all.filter(m => m.hit >= 3).length, some = full && /towards them|changes sides/.test(what), left = all.reduce((n, m, i) => n + (list[i].v && list[i].turn !== 180 ? 0 : 3 - m.by), 0); // (one that drives on they may not catch in the time)
      R.row({ 'the player': what, meetings: all.length, 'touches over 3 m/s': hard, 'hardest touch m/s': +most.toFixed(1), 'not by': left, resets: all.reduce((n, m) => n + m.resets, 0) }); R.check(`the player ${what}: meetings in which they run into the car at over 3 m/s`, hard <= (some ? all.length * .05 : 0), hard, some ? 'at most 1 in 20 (a car that comes through a hairpin does not keep to its lane, and nobody can answer one that swings over at the last moment)' : '0'); R.check(`the player ${what}: rivals not by in 40 s`, left <= (full ? all.length * .03 : 0), left, full ? 'at most 1 in 100' : '0');
    }
    // beside the road it is in nobody's way: 3 m over the edge is as far as one gets, for the walls stand 4 m from it
    for (const [does, u] of [['stands there', 0], ['drives back along it', 3]] as const) {
      const late = (full ? LOOPS : ['airfield_gp', 'royal_gp']).flatMap(event => places(event, 'bends', full ? 3 : 1).flatMap(at => [1, 5].flatMap(stage => [1.5, 3].map(off => delay(event, at, off, stage, u))))), mean = late.reduce((a, b) => a + b, 0) / late.length, what = `has run off the road in a bend and ${does}`;
      R.row({ 'the player': what, meetings: late.length, 'later by s': +mean.toFixed(2), 'latest s': +Math.max(...late).toFixed(2) }); R.check(`the player ${what}: what it costs a rival (s)`, mean < .25, mean, 'under 0.25'); R.check(`the player ${what}: the most a rival gains by it (s)`, Math.min(...late) > -.02, Math.max(0, -Math.min(...late)), 'under 0.02');
    }
    for (const kind of ['sprint', 'circuit']) { // the front row, foot off the pedal; without the rule that they pass through such a car, which would hide what they do
      const all = EVENTS.filter(e => e.type === kind).slice(0, full ? 99 : 2).flatMap(e => [0, 1].map(place => setOff(e.id, place, Infinity, 10, true))), most = Math.max(...all.map(m => m.hit)), far = Math.max(...all.map(m => m.moved));
      R.row({ 'the player': `is still on the grid (${kind})`, meetings: all.length, 'hardest touch m/s': +most.toFixed(1), 'pushed m': +far.toFixed(1) }); R.check(`the player is still on the grid (${kind}): how hard they run into the car (m/s)`, most < 3, most, 'under 3'); R.check(`the player is still on the grid (${kind}): how far they push the car (m)`, far < 1, far, 'under 1');
    }
    // two level with each other towards a tight bend: no room in it for both
    const pairs = (full ? LOOPS : ['airfield_gp', 'harbour_gp']).flatMap(event => places(event, 'bends', full ? 3 : 2).flatMap(at => (full ? [1, 3, 5] : [1, 5]).map(stage => { const w = field(event, 7 * stage, [-2, 2].map(o => ({ stage, s0: at - 120, o }))), m = new Meter(w, top); until(w, at + 40, 40, (_, i, hit) => { if (!i) m.see(hit); }); return m; }))), rubbed = pairs.filter(m => m.touches).length;
    R.row({ 'two side by side': 'towards a tight bend', meetings: pairs.length, touches: rubbed, 'hardest touch m/s': +Math.max(...pairs.map(m => m.hardest)).toFixed(1) }); R.check('two side by side towards a tight bend: pairs that touch', rubbed <= (full ? pairs.length * .05 : 0), rubbed, full ? 'at most 1 in 20' : '0'); R.check('races in which two of them touch', touched <= run * .05, touched, 'at most 1 in 20');
    const kept = Math.min(...[[40, 39], [21, 18]].flatMap(([a, b]) => [-1.2, .2, 1.2].map(d => Math.min(...brush(a, b, d)) / b))); R.check('two that brush flanks: what the slower keeps of its speed', kept > .95, kept, 'over 0.95');
    R.check('hardest second of cornering, as a share of what the car can do', worst <= 1.05, worst, 'at most 1.05'); R.check('stages not quicker than the one before', wrong === 0, wrong, '0'); R.check('steps against a wall', walls === 0, walls, '0'); R.check('cars put back on the road', resets === 0, resets, '0'); R.check('cars that a touch stopped dead', stops === 0, stops, '0'); R.check('time beyond the road\'s edge', off / secs < .002, off / secs, 'under 0.002 of the driving');
    return R;
  },
};
