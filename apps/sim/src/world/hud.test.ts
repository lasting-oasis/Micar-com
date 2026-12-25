import { describe, expect, it } from 'vitest';
import { Hud, REFUSED_MS, gpsReached, fmtT, nearPolyline, nosColour, mapFoot, type HudState } from './hud';
import { carParams, makeVehicle, resetVehicle } from './physics';
import { ARCHETYPES, EVENTS, STOCK_CFG, TUNE_DEF, specFor } from './data';
import { makeAI } from './strip/ai';
import { buildRoute } from './strip/routes';
import { Splits, cutsOf } from './strip/splits';
import { backIn, type Outrun } from './strip/outrun';
import { RaceTiming } from './strip/timing';
import { bends } from './strip/bends';
import { newSlip } from './strip/dragSlip';
import { routeFor, TRACKS } from './strip/district';
import { readTrackSync } from './strip/districtNode';
import type { ActiveEvent } from './strip/events';
import { t } from '../i18n';

/** `log`, when given, records every call (name and arguments) and every property set ('set:' + name, value), in order */
function stubCanvas(w = 1280, h = 720, top = 0, log?: unknown[][]) {
  const texts: string[] = [], xs: number[] = [], ys: number[] = [], moves: [number, number][] = []; // (xs: each text's left edge, at 6 px a letter)
  const pen: Record<string, unknown> = { fillText: (t: string, x = 0, y = 0) => { texts.push(t); xs.push(x - t.length * 6 * (pen.textAlign === 'right' ? 1 : pen.textAlign === 'center' ? .5 : 0)); ys.push(y); }, translate: (x: number, y: number) => { moves.push([x, y]); log?.push(['translate', x, y]); }, createLinearGradient: () => ({ addColorStop() {} }), measureText: (t: string) => ({ width: t.length * 6 }) };
  const ctx = new Proxy(pen, {
    get: (o, k: string) => k in o ? o[k] : (...a: unknown[]) => { log?.push([k, ...a]); }, set: (o, k: string, v) => { o[k] = v; log?.push(['set:' + k, v]); return true; },
  });
  const canvas = { clientWidth: w, clientHeight: h, width: 0, height: 0, getContext: () => ctx, getBoundingClientRect: () => ({ top }) } as unknown as HTMLCanvasElement;
  return { canvas, texts, xs, ys, moves };
}
const state = (o: Partial<HudState> = {}): HudState => {
  const PV = makeVehicle(carParams(ARCHETYPES.sports, STOCK_CFG.perf, TUNE_DEF)); resetVehicle(PV, 100, 100, 0); PV.u = 100 / 3.6;
  return { PV, event: null, standings: [], outrun: null, gps: null, roads: [], markers: [], ais: [], money: 12345, units: 'kmh', manual: true, small: false, touch: false, district: 'strip', ...o };
};

/** The race map's marks from a canvas log: the dots (arcs, in their fill) and the player's marker, the filled
 *  yellow polygon (its points, centre and tip, and whether it is the last thing filled). */
function marks(map: unknown[][]) {
  const dots: { x: number; y: number; fill: unknown }[] = []; let fill: unknown = '', path: [number, number][] = [], me: { pts: [number, number][]; cx: number; cy: number; tip: [number, number]; last: boolean } | null = null;
  for (const c of map) {
    if (c[0] === 'set:fillStyle') fill = c[1];
    else if (c[0] === 'beginPath') path = [];
    else if (c[0] === 'moveTo' || c[0] === 'lineTo') path.push([c[1] as number, c[2] as number]);
    else if (c[0] === 'arc') dots.push({ x: c[1] as number, y: c[2] as number, fill });
    else if (c[0] === 'fill') {
      if (me) me.last = false;
      if (fill === '#ffd23f' && path.length >= 3) me = { pts: path, cx: path.reduce((a, p) => a + p[0], 0) / path.length, cy: path.reduce((a, p) => a + p[1], 0) / path.length, tip: path[0], last: true };
    }
  }
  return { dots, me };
}

describe('Hud', () => {
  it('draws the speed, unit and gear, plus cash and the GPS label in the Strip', () => {
    const { canvas, texts } = stubCanvas(), hud = new Hud(canvas);
    const ev = EVENTS[0];
    hud.draw(state({ gps: { label: 'SPRINT: TEST', target: [300, 300], path: [[100, 100], [300, 300]] }, markers: [{ ev, x: 0, z: 0 }], ais: [makeAI({ x: 120, z: 100 })] }));
    expect(texts).toContain('100'); expect(texts).toContain('KM/H'); expect(texts).toContain('1'); expect(texts).toContain('$12,345');
    expect(texts.some(t => t.startsWith('SPRINT: TEST · '))).toBe(true);
    expect(canvas.width).toBeGreaterThan(0);
  });

  it('what stands before the open world with no panel behind it is edged in the dark, to be read before a pale sky and a beam of light: the money, the guide\'s line and its arrow', () => {
    for (const [w, h] of [[1280, 720], [390, 844]] as const) {
      const log: unknown[][] = [], { canvas, texts } = stubCanvas(w, h, 0, log); new Hud(canvas).draw(state({ touch: w < 500, gps: { label: 'SPRINT: TEST', target: [300, 300], path: [[100, 100], [300, 300]] } }));
      const line = texts.find(t => t.startsWith('SPRINT: TEST')), edged = log.filter(c => c[0] === 'strokeText').map(c => c[1]); expect(edged, `${w} px`).toEqual(expect.arrayContaining(['$12,345', line])); expect(new Set(log.filter(c => c[0] === 'set:strokeStyle').map(c => c[1]))).toContain('rgba(5,7,10,.85)');
    }
  });

  it("the other racers' names go on first, under every panel, and only in the Strip", () => {
    const { canvas, texts } = stubCanvas(), hud = new Hud(canvas), labels = [{ x: 640, y: 200, scale: 1, alpha: 1, num: '7', name: 'Ana', color: '#2a9df4' }];
    hud.draw(state({ labels })); expect(texts.slice(0, 2)).toEqual(['7', 'Ana']);
    texts.length = 0; hud.draw(state({ labels, district: 'town' as HudState['district'] })); expect(texts).not.toContain('Ana');
    expect(new Hud(stubCanvas(844, 326, 64).canvas).view).toEqual({ w: 844, h: 326, top: 64 }); // what the scene needs to put a name over its car
  });
  /** the fill colour each text was drawn in, and every colour used */
  const inks = (o: Partial<HudState>) => {
    const log: unknown[][] = [], colours: unknown[] = [], text = new Map<string, unknown>(); let fill: unknown = '';
    const { canvas, texts } = stubCanvas(1280, 720, 0, log); let seen = 0;
    const hud = new Hud(canvas); const push = log.push.bind(log);
    log.push = (...a: unknown[][]) => { for (const c of a) { while (seen < texts.length) text.set(texts[seen++], fill); if (c[0] === 'set:fillStyle') { fill = c[1]; colours.push(c[1]); } if (c[0] === 'set:strokeStyle') colours.push(c[1]); } return push(...a); };
    hud.draw(state(o)); while (seen < texts.length) text.set(texts[seen++], fill);
    return { text, colours };
  };
  const lapRace = () => { const r = buildRoute([[0, 0], [0, 400], [300, 400], [300, 0]], true); return { type: 'circuit', state: 'race', route: r, racers: [], laps: 3, pLap: 1, pCp: 1, time: 50, pS: r.len * 1.5, pFt: null, lit: 0, timing: new RaceTiming(r.len, true) } as unknown as ActiveEvent; };
  const dragRace = () => ({ type: 'drag', state: 'race', route: buildRoute([[0, 0], [0, 400]], false), racers: [], laps: 1, pLap: 0, pCp: 1, time: 5, pS: 100, pFt: null, lit: null, timing: null, drag: { ai: [], trafficA: [], slip: newSlip(400) } } as unknown as ActiveEvent);
  it('the gear turns red for a moment after a press the car could not take, on all three gauges', () => {
    for (const event of [null, lapRace(), dragRace()]) {
      const gear = (now: number, refusedAt?: number) => { const PV = state().PV; PV.gear = 4; PV.u = 0; return inks({ PV, event, now, refusedAt }).text.get('4'); };
      const usual = gear(5000); expect(usual).toBeDefined(); expect(usual).not.toBe('#ff5a6a');
      expect(gear(5000, 4900)).toBe('#ff5a6a'); expect(gear(5000, 5000 - REFUSED_MS)).toBe(usual); expect(gear(5000, 6000)).toBe(usual);
    }
  });
  it('the nitrous bar is dim from running out until the bottle can fire again', () => {
    for (const event of [null, lapRace(), dragRace()]) {
      const bar = (dry: boolean) => { const PV = makeVehicle(carParams(ARCHETYPES.sports, { ...STOCK_CFG.perf, nos: 2 }, TUNE_DEF)); PV.nos = 1; PV.nosDry = dry; expect(nosColour(PV)).toBe(dry ? '#8e9bb0' : '#ffd23f'); return inks({ PV, event }).colours.filter(c => c === '#ffd23f').length; };
      expect(bar(true)).toBeLessThan(bar(false));
    }
  });

  describe('an electric car, which has one gear', () => {
    const spec = specFor({ make: 'Tezla', model: 'Modell 3', bodyStyle: 'sedan', year: 2024 }), motor = () => { const V = makeVehicle(carParams(spec, STOCK_CFG.perf, TUNE_DEF)); V.u = 0; V.rpm = V.P.redline * .95; return V; }, GREEN = 'rgba(140,255,90,.35)';
    it('says D on all three gauges, and R going backwards', () => {
      for (const event of [null, lapRace(), dragRace()]) { const V = motor(), said = (gear: number) => { V.gear = gear; return [...inks({ PV: V, event }).text.keys()]; }; expect(said(1)).toContain('D'); expect(said(1)).not.toContain('R'); expect(said(-1)).toContain('R'); expect(said(-1)).not.toContain('D'); }
    });
    it('is never told to shift; on a drag strip it is still told how to change lane, in the visitor\'s language', () => {
      for (const event of [null, lapRace(), dragRace()]) expect([...inks({ PV: motor(), event }).text.keys()].filter(t => /shift/i.test(t))).toEqual([]);
      const says = (PV: HudState['PV'], lang: 'en' | 'es') => { const s = inks({ PV, event: dragRace(), lang }); return { line: [...s.text.keys()].find(t => t.includes('← →')), green: s.colours.includes(GREEN) }; }, engine = state().PV;
      expect(says(motor(), 'en')).toEqual({ line: '← → CHANGE LANE', green: false }); expect(says(motor(), 'es')).toEqual({ line: '← → OTRO CARRIL', green: false });
      expect(says(engine, 'en')).toEqual({ line: 'SHIFT IN THE GREEN · ← → CHANGE LANE', green: true }); expect(says(engine, 'es')).toEqual({ line: 'CAMBIE EN LO VERDE · ← → OTRO CARRIL', green: true });
    });
    it('its gauges have room for the numbers of a motor that turns three times as fast', () => {
      for (const event of [null, dragRace()]) {
        const numbers = (PV: HudState['PV']) => { PV.u = 200; return [...inks({ PV, event }).text.keys()].filter(t => /^\d{1,2}$/.test(t) && +t !== PV.gear).map(Number); }, ev = numbers(motor()); // (the speed has three digits here)
        expect(Math.max(...ev)).toBeGreaterThanOrEqual(18); expect(ev.length).toBeLessThanOrEqual(11); expect(numbers(state().PV)).toEqual(expect.arrayContaining([0, 2, 3, 4, 5, 6, 7]));
      }
    });
  });
  it('a lap race draws the tower and timer, not the cash', () => {
    const { canvas, texts } = stubCanvas(), hud = new Hud(canvas);
    const r = buildRoute([[0, 0], [0, 400], [300, 400], [300, 0]], true);
    const a = { type: 'circuit', state: 'race', route: r, racers: [], laps: 3, pLap: 1, pCp: 1, time: 50, pS: r.len * 1.5, pFt: null, lit: 0, timing: new RaceTiming(r.len, true) } as unknown as ActiveEvent;
    hud.draw(state({ event: a, standings: [{ name: 'Rico', key: 'r0', color: '#f00', s: 2000 }, { name: 'You', me: true, key: 'me', s: 1900, gap: 1.8 }] }));
    expect(texts).toContain('LEADER');
    expect(texts).toContain('LAP 2/3');
    expect(texts).not.toContain('$12,345');
  });

  it('on a landscape phone a lap race keeps the timer and the checkpoint label above the car and the dash, and the map above the NOS button', () => {
    // 844x390: the HUD canvas starts 64 px down the page; the car panel ends 100 px down the page (topInset 92)
    const { canvas, texts, ys, moves } = stubCanvas(844, 326, 64), hud = new Hud(canvas);
    const r = buildRoute([[0, 0], [0, 400], [300, 400], [300, 0]], true);
    const timing = new RaceTiming(r.len, true); timing.step('me', 0, 0); timing.step('me', r.len, 40); // one lap done: LAST and BEST show
    const a = { type: 'circuit', state: 'race', route: r, racers: [], laps: 3, pLap: 1, pCp: 1, time: 50, pS: r.len * 1.5, pFt: null, lit: 0, timing } as unknown as ActiveEvent;
    hud.draw(state({ small: true, touch: true, sticks: true, topInset: 92, event: a, standings: [{ name: 'Rico', key: 'r0', color: '#f00', s: 2000 }, { name: 'You', me: true, key: 'me', s: 1900, gap: 1.8 }] }));
    const y = (re: RegExp) => ys[texts.findIndex(t => re.test(t))], cue = /^(CHECKPOINT|FINISH LINE) · /;
    expect(y(/^LAST$/)).toBeLessThan(326 * .4); // the chase camera puts the car's roof about 38% down the canvas
    // the arrow's distance rides in the timer's first row (no CHECKPOINT label over the car)
    expect(y(/^\d[\d,.]* (ft|mi|m|km)$/)).toBeLessThan(326 * .3);
    expect(texts.some(t => cue.test(t))).toBe(false);
    expect(moves.some(([x, my]) => x > 844 - 100 && my < 60)).toBe(true); // the map, clear of NOS / DRIFT (94 px down)
  });

  it('before the first lap is done the lap timer has no LAST or BEST row and no blank time, on a phone or a desktop', () => {
    const r = buildRoute([[0, 0], [0, 400], [300, 400], [300, 0]], true);
    for (const [w, h, top, o] of [[844, 326, 64, { small: true, touch: true, sticks: true }], [390, 780, 64, { small: true, touch: true, sticks: true }], [1280, 656, 64, {}]] as const) for (const lang of ['en', 'es'] as const) {
      const timing = new RaceTiming(r.len, true), draw = () => { const { canvas, texts } = stubCanvas(w, h, top); new Hud(canvas).draw(state({ ...o, lang, event: { type: 'circuit', state: 'race', route: r, racers: [], laps: 3, pLap: 1, pCp: 1, time: 50, pS: r.len * .5, pFt: null, lit: 0, timing } as unknown as ActiveEvent, standings: [{ name: 'You', me: true, key: 'me', s: 1900 }] })); return texts; };
      timing.step('me', 0, 0);
      expect(draw().some(t => /^(LAST|BEST|ÚLTIMA|ÚLT\.|MEJOR|--)$/.test(t)), `${w}x${h} ${lang}`).toBe(false);
      timing.step('me', r.len, 40);
      const after = draw(); expect(after).toContain(lang === 'es' ? 'MEJOR' : 'BEST'); expect(after).not.toContain('--');
    }
  });

  it('a lap race draws its whole route north up in the map box: the start line, each racer in its colour, the player in yellow on top', () => {
    const log: unknown[][] = [];
    const { canvas } = stubCanvas(1280, 720, 0, log), hud = new Hud(canvas);
    const r = buildRoute([[0, 0], [0, 400], [300, 400], [300, 0]], true);
    const rico = Object.assign(makeAI({ kind: 'racer', x: 0, z: 200 }), { color: '#ff0000' }), gone = Object.assign(makeAI({ kind: 'racer', parked: true, x: -1e4, z: -1e4 }), { color: '#00ff00' });
    // a challenge's first slot races in the player's own yellow: the player's marker must not be a dot like it
    const slot0 = Object.assign(makeAI({ kind: 'racer', x: 300, z: 300 }), { color: '#ffd23f', remote: true });
    const a = { type: 'circuit', state: 'race', route: r, racers: [rico, gone, slot0], laps: 3, pLap: 1, pCp: 1, time: 50, pS: 600, pFt: null, lit: 0, timing: new RaceTiming(r.len, true) } as unknown as ActiveEvent;
    hud.draw(state({ event: a, ais: [rico, gone, slot0], standings: [{ name: 'Rico', key: 'r0', color: '#ff0000', s: 700 }, { name: 'You', me: true, key: 'me', s: 600, gap: 1.8 }] }));   // the player at (100, 100), heading 0 (+z)
    const at = log.findIndex(c => c[0] === 'translate' && c[1] === 118 && c[2] === 602);   // the desktop map's place (raceLayout)
    expect(at).toBeGreaterThan(-1);
    const map = log.slice(at);
    expect(map.some(c => c[0] === 'rotate')).toBe(false);                                // north up: it does not turn with the car
    const pts = map.filter(c => c[0] === 'moveTo' || c[0] === 'lineTo').map(c => [c[1], c[2]] as [number, number]);
    expect(pts.length).toBeGreaterThanOrEqual(5);
    for (const [x, y] of pts) { expect(Math.abs(x)).toBeLessThanOrEqual(84); expect(Math.abs(y)).toBeLessThanOrEqual(84); }
    expect(map.filter(c => c[0] === 'stroke').length).toBeGreaterThanOrEqual(3);          // the dark edge, the white line, the start line
    const { dots, me } = marks(map);
    expect(dots.map(d => d.fill)).not.toContain('#00ff00');                                // a parked racer is not drawn
    expect(dots.map(d => d.fill)).toContain('#ffd23f');                                    // the yellow rival is a dot
    const ri = dots.find(d => d.fill === '#ff0000')!;
    expect(ri).toBeDefined(); expect(me).not.toBeNull();
    expect(me!.last).toBe(true);                                                           // the player's arrow is drawn on top
    expect(me!.cx).toBeGreaterThan(ri.x); expect(me!.cy).toBeLessThan(ri.y);              // (100, 100) is east of and north of (0, 200)
    expect(me!.tip[1]).toBeGreaterThan(me!.cy);                                            // heading 0 faces +z: down the map
  });

  it('keeps a car off the route on the map, at its edge', () => {
    const log: unknown[][] = [];
    const { canvas } = stubCanvas(1280, 720, 0, log), hud = new Hud(canvas);
    const r = buildRoute([[0, 0], [0, 400], [300, 400], [300, 0]], true);
    const a = { type: 'sprint', state: 'race', route: buildRoute([[0, 0], [0, 400], [300, 400]], false), racers: [], laps: 1, pLap: 0, pCp: 1, time: 5, pS: 50, pFt: null, lit: 0, timing: new RaceTiming(r.len, false) } as unknown as ActiveEvent;
    const s = state({ event: a, standings: [{ name: 'You', me: true, key: 'me', s: 50 }] }); s.PV.x = 5000; s.PV.z = -3000;
    hud.draw(s);
    const map = log.slice(log.findIndex(c => c[0] === 'translate' && c[1] === 118 && c[2] === 602));
    const { me } = marks(map);
    expect(me).not.toBeNull();                                                             // the player's yellow arrow
    for (const [x, y] of me!.pts) { expect(Math.abs(x)).toBeLessThanOrEqual(84); expect(Math.abs(y)).toBeLessThanOrEqual(84); }
    expect(me!.cx).toBeGreaterThan(60); expect(me!.cy).toBeLessThan(-60);                 // far east and north: the top right edge
  });

  it("a sprint's arrow reads the next bend, in it only which way, and after the last one the flag", () => {
    for (const t of TRACKS) readTrackSync(t.id);
    const r = routeFor('lagoons_sprint'), B = bends(r), i = B.findIndex((b, k) => k > 0 && b.r <= 40 && b.turn > 0 && b.a - B[k - 1].s > 60), j = B.findIndex((b, k) => k > 0 && b.r > 90 && b.turn < 0 && b.a - B[k - 1].s > 60);
    const shot = (pS: number, o: Partial<HudState> = {}, w = 1280, h = 720, wrongShown = false) => {
      const log: unknown[][] = [], { canvas, texts } = stubCanvas(w, h, 0, log);
      const a = { type: 'sprint', state: 'race', route: r, racers: [], laps: 1, pLap: 0, pCp: r.cps.length - 1, time: 5, pS, pFt: null, lit: 0, exits: null, cutAt: 4, splits: { at: [20.31] }, wrongShown, timing: new RaceTiming(r.len, false) } as unknown as ActiveEvent;
      new Hud(canvas).draw(state({ event: a, standings: [{ name: 'You', me: true, key: 'me', s: pS }], ...o })); return { texts, turn: log.find(c => c[0] === 'rotate')![1] as number };
    };
    const tight = shot(B[i].a - 50); expect(tight.texts).toContain('TIGHT RIGHT · 50 m'); expect(tight.turn).toBeGreaterThan(1); // clockwise on the canvas: to the right
    const fast = shot(B[j].a - 50, { lang: 'es', units: 'mph' }); expect(fast.texts).toContain('IZQUIERDA RÁPIDA · 164 ft'); expect(fast.turn).toBeLessThan(0); expect(fast.turn).toBeGreaterThan(-1);
    expect(shot((B[i].a + B[i].s) / 2).texts).toContain('TIGHT RIGHT');
    expect(shot(r.len - 20).texts.some(t => t.startsWith('FINISH LINE · '))).toBe(true); expect(shot(B[i].a - 50, {}, 1280, 720, true).texts.some(t => t.startsWith('FINISH LINE · '))).toBe(true); // gone wrong: to the gate it needs
    // a second past a cut, with a best to compare with: the difference joins the bend, and on a phone takes the distance's place
    expect(shot(B[i].a - 50, { best: [20.5] }).texts).toContain('TIGHT RIGHT · 50 m · −0.19'); expect(shot((B[i].a + B[i].s) / 2, { best: [20.5] }).texts).toContain('TIGHT RIGHT · −0.19');
    expect(shot(B[i].a - 50, { best: [20.5], small: true, touch: true, sticks: true, topInset: 92 }, 844, 326).texts).toContain('−0.19');
    const phone = shot(B[i].a - 50, { small: true, touch: true, sticks: true, topInset: 92 }, 844, 326); expect(phone.texts).toContain('50 m'); expect(phone.texts.some(t => t.includes('RIGHT'))).toBe(false); expect(phone.turn).toBeCloseTo(tight.turn, 9);
  });

  it('a drag shows the reaction apart from the elapsed time, and its start tree', () => {
    for (const t of TRACKS) readTrackSync(t.id);
    const r = routeFor('royal_drag'), draw = (o: object, h: Partial<HudState> = {}) => { const { canvas, texts } = stubCanvas(), slip = newSlip(r.len); new Hud(canvas).draw(state({ event: { type: 'drag', state: 'race', route: r, racers: [], laps: 1, pLap: 0, pCp: 1, time: 4.537, pS: 90, pFt: null, why: null, exits: null, drag: { lane: 1, ai: [], slip: Object.assign(slip, { rt: .217 }) }, ...o } as unknown as ActiveEvent, standings: [{ name: 'You', me: true, s: 90 }], ...h })); return texts; };
    expect(draw({})).toContain('REACTION 0.217 · ELAPSED 4.32'); expect(draw({}, { lang: 'es' })).toContain('REACCIÓN 0.217 · EN PISTA 4.32');
    expect(draw({ state: 'done', pFt: 14.988, time: 15.2 })).toContain('REACTION 0.217 · ELAPSED 14.77'); // the clock stops at the line
    expect(draw({ drag: { lane: 1, ai: [], slip: newSlip(r.len) } })).toContain('4.54'); // still on the line: only the race clock
    // a phone has no room for both beside the place: the rev strip says the reaction for its first 3 s, and shows the tree until the car leaves
    const phone = { small: true, touch: true, sticks: true, gears: true }, early = draw({ time: 2.9 }, phone), later = draw({ time: 3.4 }, phone), line = draw({ time: 1, drag: { lane: 1, ai: [], slip: newSlip(r.len) } }, phone);
    expect(early).toContain('REACTION 0.217'); expect(early).toContain('2.68'); expect(later.some(x => x.includes('REACTION'))).toBe(false); expect(later).toContain('3.18');
    expect(line).toContain('1.00'); expect(line.some(x => x.includes('REACTION') || x.includes('GREEN'))).toBe(false);
  });

  // what a browser's own bars leave of a phone (hudLayout.ts): the places the canvas gives its parts there, against the page
  const onPhone = (W: number, H: number, event: object, o: Partial<HudState> = {}) => {
    const log: unknown[][] = [], { canvas, texts, xs, ys } = stubCanvas(W, H - 64, 64, log); new Hud(canvas).draw(state({ small: true, touch: true, sticks: true, gears: true, standings: [{ name: 'You', me: true, key: 'me', s: 90 }], event: { racers: [], laps: 1, pLap: 0, pCp: 1, time: 9, pS: 90, pFt: null, why: null, exits: null, state: 'race', ...event } as unknown as ActiveEvent, ...o }));
    const boxes = log.filter(c => c[0] === 'fillRect').map(c => ({ x: c[1] as number, y: 64 + (c[2] as number), w: c[3] as number, h: c[4] as number })), at = (s: string | RegExp) => { const i = texts.findIndex(x => typeof s === 'string' ? x === s : s.test(x)); expect(i, String(s)).toBeGreaterThanOrEqual(0); return { x: xs[i], r: xs[i] + texts[i].length * 6, y: 64 + ys[i] }; };
    return { texts, boxes, at, road: { top: .408 * H, end: .516 * H } };
  };
  it('a drag on a low page: the rev strip is beside the place and the time in either hand, and over the road ahead; its numbers go where they have no height', () => {
    for (const t of TRACKS) readTrackSync(t.id); const r = routeFor('royal_drag');
    for (const [W, H, numbers] of [[667, 331, true], [812, 331, true], [740, 304, false]] as const) for (const leftHanded of [false, true]) {
      const d = onPhone(W, H, { type: 'drag', route: r, drag: { lane: 1, ai: [], slip: Object.assign(newSlip(r.len), { rt: .2 }) } }, { leftHanded }), strip = d.boxes.find(b => b.w > 200)!, place = d.at('1/1'), what = `${W}x${H} ${leftHanded ? 'left' : 'right'}`;
      expect(strip.y + strip.h, what).toBeLessThanOrEqual(d.road.top); expect(strip.y, what).toBeGreaterThanOrEqual(64);
      if (leftHanded) { expect(place.r, what).toBeLessThanOrEqual(W - 142); expect(place.r - 50, what).toBeGreaterThanOrEqual(strip.x + strip.w); } // (beside the gear taps, which end 142 px in; "4/4" is 50 px wide in the game's font)
      else { expect(place.x, what).toBeGreaterThanOrEqual(142); expect(place.x + 50, what).toBeLessThanOrEqual(strip.x); }
      expect(d.texts.filter(x => /^[2-9]$/.test(x)).length > 0, what).toBe(numbers); expect(d.at('SHIFT IN THE GREEN').r, what).toBeLessThanOrEqual(d.at('100').r - 40); // the hint stops short of the speed
    }
  });
  it('a drift beside the gear taps: the points of the slide that is running are clear of the score, in either hand', () => {
    const r = buildRoute([[0, 0], [0, 400], [300, 400], [300, 0]], true);
    for (const leftHanded of [false, true]) { const d = onPhone(667, 331, { type: 'drift', route: r, drift: { score: 12840, cur: 1240, mult: 3 } }, { leftHanded }), score = d.at(/^DRIFT SCORE/), run = d.at('1,240  x3'), mid = (run.x + run.r) / 2; // (168 px: the longest score line in the game's font; 50 is half of the points)
      if (leftHanded) expect(mid + 50).toBeLessThanOrEqual(score.r - 168); else expect(mid - 50).toBeGreaterThanOrEqual(score.x + 168); }
  });
  it('a low page upright with the gear taps: the dash is under the road ahead, on the lowest as one row, and all of it is inside its panel', () => {
    for (const [W, H] of [[375, 553], [360, 604]]) { const d = onPhone(W, H, { ...lapRace(), type: 'circuit' }), at = [d.at('1'), d.at('100'), d.at('KM/H')], dash = d.boxes.filter(b => b.w > 160).at(-1)!, what = `${W}x${H}`;
      expect(dash.y, what).toBeGreaterThanOrEqual(d.road.end); expect(dash.y + dash.h, what).toBeLessThanOrEqual(H - 24 - 140 - 12 - 48); // (the gear taps over the stick)
      for (const t of at.slice(1)) { expect(t.y, what).toBeGreaterThan(dash.y + 14); expect(t.y, what).toBeLessThanOrEqual(dash.y + dash.h); expect(t.r, what).toBeLessThanOrEqual(dash.x + dash.w); }
      expect(at[1].y === at[2].y, what).toBe(H === 553); if (H === 553) expect(at[1].r, what).toBeLessThanOrEqual(at[2].x + 1); }
  });
  it('a Street X counts its clean exits and has no nitrous bar', () => {
    const r = buildRoute([[0, 0], [0, 400], [300, 400], [300, 0]], true), draw = (type: string, exits: object | null, lang: 'en' | 'es' = 'en') => { const { canvas, texts } = stubCanvas(), s = state({ lang, event: { type, state: 'race', route: r, racers: [], laps: 3, pLap: 0, pCp: 1, time: 50, pS: 90, pFt: null, lit: 0, exits, timing: new RaceTiming(r.len, true) } as unknown as ActiveEvent, standings: [{ name: 'You', me: true, key: 'me', s: 90 }] }); s.PV.P.nos.cap = 2; new Hud(canvas).draw(s); return texts; };
    expect(draw('circuit', null)).toContain('NITROUS'); expect(draw('circuit', null).some(t => t.startsWith('EXITS'))).toBe(false);
    expect(draw('streetx', { clean: 3, done: 4, of: 20 })).toContain('EXITS 3/4'); expect(draw('streetx', { clean: 3, done: 4, of: 20 })).not.toContain('NITROUS'); expect(draw('streetx', { clean: 3, done: 4, of: 20 }, 'es')).toContain('SALIDAS 3/4');
  });

  it('drag, drift and free roam keep the radar, which turns with the car', () => {
    const turns = (o: Partial<HudState>) => { const log: unknown[][] = []; const { canvas } = stubCanvas(1280, 720, 0, log); new Hud(canvas).draw(state(o)); return log.some(c => c[0] === 'rotate'); };
    expect(turns({})).toBe(true);
    const r = buildRoute([[0, 0], [0, 400], [300, 400], [300, 0]], true);
    const drift = { type: 'drift', state: 'race', route: r, racers: [], laps: 2, pLap: 0, pCp: 1, time: 5, pS: 50, pFt: null, drift: { score: 0, cur: 0, mult: 1 } } as unknown as ActiveEvent;
    expect(turns({ event: drift, standings: [{ name: 'You', me: true, key: 'me', score: 0 }] })).toBe(true);
  });

  it('drops the GPS arrow label by topInset to clear the car panel', () => {
    const yOf = (topInset: number) => { const { canvas, texts, ys } = stubCanvas(); new Hud(canvas).draw(state({ small: true, touch: true, topInset, gps: { label: 'GAS', target: [300, 300], path: [] } })); return ys[texts.findIndex(t => t.startsWith('GAS · '))]; };
    expect(yOf(80) - yOf(0)).toBeGreaterThanOrEqual(80);
  });

  it('on a phone there is no arrow while its row says what is waited for; the way stays on the radar', () => {
    const shot = (waits: boolean) => { const log: unknown[][] = [], { canvas, texts } = stubCanvas(844, 326, 64, log); new Hud(canvas).draw(state({ small: true, touch: true, sticks: true, topInset: 93, waits, gps: { label: 'GAS', target: [300, 300], path: [[100, 100], [300, 300]] } })); return { arrow: texts.some(t => t.startsWith('GAS · ')), way: log.some(c => c[0] === 'lineTo' && c[1] === 300 && c[2] === 300) }; };
    expect(shot(false)).toEqual({ arrow: true, way: true }); expect(shot(true)).toEqual({ arrow: false, way: true });
  });

  it('in the town draws the cluster only (no cash, no GPS), in mph when asked', () => {
    const { canvas, texts } = stubCanvas(), hud = new Hud(canvas);
    hud.draw(state({ district: 'town', units: 'mph', gps: { label: 'X', target: [300, 300], path: [] } }));
    expect(texts).toContain('62'); expect(texts).toContain('MPH');
    expect(texts.some(t => t.startsWith('$') || t.startsWith('X ·'))).toBe(false);
  });

  it('strokes each road on the minimap, closing loops', () => {
    const calls: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, { get: (o, k: string) => k in o ? o[k] : (k === 'closePath' || k === 'stroke' ? () => { calls.push(k); } : () => {}), set: (o, k: string, v) => { o[k] = v; return true; } });
    const canvas = { clientWidth: 1280, clientHeight: 720, width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement;
    new Hud(canvas).draw(state({ roads: [{ pts: [[0, 0], [100, 0], [100, 100]], loop: true, width: 12 }, { pts: [[0, 0], [50, 50]], loop: false, width: 12 }] }));
    expect(calls.filter(c => c === 'closePath').length).toBeGreaterThanOrEqual(1);
    expect(calls.filter(c => c === 'stroke').length).toBeGreaterThanOrEqual(2);
  });

  it('gpsReached and fmtT', () => {
    const s = state(); s.PV.x = 305; s.PV.z = 300;
    expect(gpsReached(s.PV, { label: '', target: [300, 300], path: [] })).toBe(true);
    expect(gpsReached(s.PV, { label: '', target: [400, 300], path: [] })).toBe(false);
    expect(fmtT(65.5)).toBe('1:05.50'); expect(fmtT(119.996)).toBe('2:00.00'); expect(fmtT(59.996)).toBe('1:00.00'); expect(fmtT(59.994)).toBe('59.99'); expect(fmtT(null)).toBe('--');
  });
  it('the GPS arrow points at the next piece of the way and gives the metres left along it', () => {
    const log: unknown[][] = [], { canvas, texts } = stubCanvas(1280, 720, 0, log), target: [number, number] = [100, 500];
    const turn = (gps: HudState['gps']) => { log.length = 0; new Hud(canvas).draw(state({ gps })); return log.filter(c => c[0] === 'rotate').map(c => c[1] as number); };
    expect(turn({ label: 'TEST', target, path: [[100, 100], target], aim: [200, 100], left: 640 })).toContainEqual(expect.closeTo(-Math.PI / 2, 6)); // the car looks along +z: +x is on its left
    expect(texts).toContain('TEST · 640 m'); expect(turn({ label: 'TEST', target, path: [[100, 100], target] })).toContainEqual(expect.closeTo(0, 6)); expect(texts).toContain('TEST · 400 m');
  });
});

describe('the minimap roads', () => {
  const rec = () => { const ops: string[] = []; const g = { moveTo: (x: number) => ops.push('M' + x), lineTo: (x: number) => ops.push('L' + x), closePath: () => ops.push('Z') } as unknown as CanvasRenderingContext2D; return { g, ops }; };
  const line: [number, number][] = [0, 100, 200, 2000, 3000, 3100].map(x => [x, 0]);
  it('skips segments with both ends far away and starts a new sub-path after the gap', () => {
    const { g, ops } = rec(); nearPolyline(g, line, false, 0, 0, 600);
    expect(ops).toEqual(['M0', 'L100', 'L200', 'L2000']);
    const b = rec(); nearPolyline(b.g, line, false, 3050, 0, 600);
    expect(b.ops).toEqual(['M2000', 'L3000', 'L3100']);
  });
  it('closes a loop that is all in range', () => {
    const { g, ops } = rec(); nearPolyline(g, [[0, 0], [10, 0], [10, 10]], true, 0, 0, 600);
    expect(ops).toEqual(['M0', 'L10', 'L10', 'Z']);
  });

  it('says nothing in English to a Spanish-speaking driver: free roam, a sprint, a drift, a drag, a chase, on a phone and a desktop', () => {
    const EN = /\b(BOOST|NITROUS|SHIFT|GREEN|LANE|SCORE|LAP|FINISH|CHECKPOINT|OUTRUN|PERFECT|LEADER|LAST|BEST|YOU|2nd|to|REACTION|ELAPSED|EXITS|TIGHT|LEFT|RIGHT|FAST|BACK|ROUTE)\b/i, sq: [number, number][] = [[0, 0], [0, 400], [300, 400], [300, 0]];
    const P = makeVehicle(carParams(ARCHETYPES.sports, { ...STOCK_CFG.perf, nos: 2, turbo: 2 }, TUNE_DEF)); resetVehicle(P, 100, 100, 0); P.rpm = P.P.redline * .97; P.nos = 1;
    for (const touch of [true, false]) for (const type of ['', 'sprint', 'drift', 'drag', 'chase']) for (const st of ['count', 'race'] as const) {
      const { canvas, texts } = stubCanvas(touch ? 844 : 1280, touch ? 326 : 720, touch ? 64 : 0), hud = new Hud(canvas), e = type && type !== 'chase' ? type : null, r = buildRoute(sq, type !== 'sprint' && type !== 'drag');
      const a = e ? { ev: EVENTS.find(x => x.type === e)!, type: e, route: r, state: st, time: 3, laps: 1, pS: 0, pLap: 0, pCp: 1, lit: 0, pFt: null, racers: [], drift: { score: 900, cur: 40, mult: 2 }, drag: { ai: [], slip: newSlip(r.len) }, exits: null, results: null, timing: type === 'sprint' ? new RaceTiming(r.len, false) : undefined } as unknown as ActiveEvent : null;
      hud.draw(state({ PV: P, lang: 'es', small: touch, touch, sticks: touch, event: a, standings: [{ me: true, name: 'Yo', s: 10 }, { me: false, name: 'Tam', s: 40 }] as never, outrun: type === 'chase' ? { A: { name: 'Vince' }, gap: 40 } as never : null }));
      const bad = texts.filter(x => EN.test(x)); expect(bad, `${type || 'free roam'} ${st} ${touch ? 'phone' : 'desktop'}`).toEqual([]);
    }
  });
});

describe('the best run and the outrun on the HUD', () => {
  const r = buildRoute([[0, 0], [0, 900]], false, [0, 450, 900]);
  it('shows the difference from the best run for a moment after a cut, green or red, and nothing without a best', () => {
    const S = new Splits(cutsOf(r)); S.step(299, 9.99); S.step(301, 10.01); const a = { type: 'sprint', state: 'race', route: r, racers: [], laps: 1, pLap: 0, pCp: 1, time: 11, cutAt: 10, pS: 330, pFt: null, lit: 0, net: null, drift: {}, splits: S, timing: new RaceTiming(r.len, false) } as unknown as ActiveEvent;
    const draw = (best: number[] | null, time = 11, lang?: 'en' | 'es') => { const log: unknown[][] = [], { canvas, texts } = stubCanvas(1280, 720, 0, log); new Hud(canvas).draw(state({ event: { ...a, time } as ActiveEvent, best, lang })); return { texts, green: log.some(c => c[0] === 'set:fillStyle' && c[1] === '#8cff5a'), red: log.some(c => c[0] === 'set:fillStyle' && c[1] === '#ff4d5e') }; };
    expect(draw([10.5, 15, 20, 30]).texts).toContain('−0.50'); expect(draw([9.7, 15, 20, 30]).texts).toContain('+0.30'); expect(draw([10.5, 15, 20, 30], 12.6).texts.some(x => /^[−+]\d+\.\d\d$/.test(x))).toBe(false); expect(draw(null).texts.some(x => /^[−+]\d+\.\d\d$/.test(x))).toBe(false);
  });
  it('an outrun: the metres to its finish, and off the road the seconds left to get back, in the page\'s language', () => {
    const o = { A: makeAI({ name: 'Kira', x: 0, z: 100 }), t: 5, state: 'run', t2: 0, route: r, finish: 800, at: 300, cut: 0, off: 0, drove: 0, gap: 25 } as unknown as Outrun, draw = (off: number, lang: 'en' | 'es') => { const { canvas, texts } = stubCanvas(); new Hud(canvas).draw(state({ outrun: { ...o, off } as Outrun, lang })); return texts; };
    expect(draw(0, 'en')).toContain('FINISH · 500 m'); expect(draw(0, 'es')).toContain('META · 500 m'); expect(backIn({ ...o, off: 3 } as Outrun)).toBe(5); expect(draw(3, 'en').some(x => x.startsWith('BACK TO THE ROUTE: 5 · '))).toBe(true); expect(draw(3, 'es').some(x => x.startsWith('VUELVA A LA RUTA: 5 · '))).toBe(true); expect(draw(0, 'en').some(x => x.startsWith('OUTRUN KIRA'))).toBe(true);
  });
  it('the minimap shows what is left of its road, not the way to the goal the GPS had: that comes back afterwards', () => {
    const o = { A: makeAI({ name: 'Kira', x: 0, z: 100 }), t: 5, state: 'run', t2: 0, route: r, finish: 800, at: 300, cut: 0, off: 0, drove: 0, gap: 25 } as unknown as Outrun, gps = { label: 'WARM-UP', target: [-95, 12] as [number, number], path: [[-200, -157], [-95, 12]] as [number, number][] };
    /** the line in the GPS's colour on the radar */
    const line = (outrun: Outrun | null, phone = false) => { const log: unknown[][] = [], { canvas } = stubCanvas(phone ? 844 : 1280, phone ? 326 : 720, phone ? 64 : 0, log); new Hud(canvas).draw(state({ outrun, gps, small: phone, touch: phone, sticks: phone })); const at = log.findIndex((c, i) => c[0] === 'set:lineWidth' && c[1] === 7 && log[i - 1][1] === '#ffd23f'), out: unknown[][] = []; if (at >= 0) for (let i = at + 1; log[i][0] !== 'stroke'; i++) if (/To$/.test(String(log[i][0]))) out.push(log[i].slice(1)); return out; };
    for (const phone of [false, true]) { const q = line(o, phone); expect(q[0]).toEqual([0, 300]); expect(q[q.length - 1]).toEqual([0, 800]); expect(q.every(([x, z]) => x === 0 && (z as number) >= 300 && (z as number) <= 800)).toBe(true); expect(line(null, phone)).toEqual(gps.path); }
    expect(line({ ...o, at: null, A: { ...o.A, s: 100 } } as Outrun)[0]).toEqual([0, 100]); // before the player is on it: from the rival's place
    expect(line({ ...o, state: 'done' } as Outrun)).toEqual([]); // decided: neither, for its last two seconds
  });
  it('the lead is under the car panel; on a phone the way is in the same panel and nothing of it lies over the road', () => {
    // the canvas starts 64 px down the page, the car panel ends 100 px down it (topInset 92): 36 px down the canvas
    const o = { A: makeAI({ name: 'Kira', x: 0, z: 100 }), t: 5, state: 'run', t2: 0, route: r, finish: 800, at: 300, cut: 0, off: 0, drove: 0, gap: -25 } as unknown as Outrun;
    const draw = (w: number, h: number, phone: boolean, off: number, lang: 'en' | 'es' = 'en', name = 'Kira', leftHanded = false) => { const log: unknown[][] = [], { canvas, texts, xs, ys, moves } = stubCanvas(w, h, 64, log); new Hud(canvas).draw(state({ small: phone, touch: phone, sticks: phone, leftHanded, topInset: 92, outrun: { ...o, off, A: { ...o.A, name } } as Outrun, lang })); return { x: (s: string) => xs[texts.findIndex(x => x.startsWith(s))], y: (s: string) => ys[texts.findIndex(x => x.startsWith(s))], at: (s: string) => texts.findIndex(x => x.startsWith(s)), texts, moves }; };
    const wide = draw(1280, 656, false, 0); expect(wide.y('OUTRUN KIRA')).toBeGreaterThanOrEqual(44); expect(wide.y('OUTRUN KIRA') + 32).toBeLessThan(wide.y('FINISH · ') - 36);
    const long = draw(844, 326, true, 0, 'en', 'Bartholomew III'); expect(long.texts).toContain('BARTHOLOMEW III  -25 m'); expect(long.texts).toContain('500 m'); expect(long.at('FINISH')).toBe(-1); // both do not fit: the metres stay, the word goes
    for (const [w, h] of [[844, 326], [844, 276], [667, 311], [390, 780], [360, 576]]) {
      const on = draw(w, h, true, 0), off = draw(w, h, true, 3, 'es'), top = 40, bottom = Math.min(40 + 30, .408 * (h + 64) - 64); // the road ahead starts .408 down the page
      for (const s of ['KIRA  -25 m', 'FINISH  500 m']) { expect(on.at(s), s).toBeGreaterThanOrEqual(0); expect(on.y(s)).toBeGreaterThanOrEqual(top); expect(on.y(s) + 14).toBeLessThanOrEqual(bottom); }
      expect(off.at('VUELVA A LA RUTA: 5')).toBeGreaterThanOrEqual(0); expect(off.at('KIRA')).toBe(-1); expect(off.y('VUELVA')).toBe(on.y('KIRA'));
      for (const q of [on, off]) expect(q.moves.some(([x, y]) => y > top && y < bottom && x > w / 2 - 121 && x < w / 2 - 87)).toBe(true); // the arrow, left of the bar
      // the panel is in the middle for either hand, so nothing in it moves with the hand (the money is written the other way round in its corner)
      for (const [q, i, l, s] of [[on, 0, 'en', 'KIRA  -25 m'], [on, 0, 'en', 'FINISH  500 m'], [off, 3, 'es', 'VUELVA A LA RUTA: 5']] as const) expect(draw(w, h, true, i, l, 'Kira', true).x(s), s).toBe(q.x(s));
      expect(on.x('KIRA')).toBeGreaterThan(w / 2 - 88); // right of the arrow
    }
  });
});

describe('the foot of the big map', () => {
  const foot = (w: number, name: string, help: string) => { const log: unknown[][] = [], C = stubCanvas(w, 667, 0, log); mapFoot(C.canvas.getContext('2d')!, w, 667, name, help); return C.texts.map((s, i) => ({ s, x: C.xs[i], y: C.ys[i], to: C.xs[i] + s.length * 6 })); };
  it('has the choice and what the keys do in one line where there is room, else in two, each whole on the screen and under the map', () => {
    for (const l of ['en', 'es'] as const) {
      const help = t(l, 'map.help').replace('{move}', '↑↓').replace('{ok}', 'Enter').replace('{shut}', 'Esc'), name = l === 'es' ? 'Carrera por vueltas: Gran Premio del Puerto' : 'Lap race: Harbour Grand Prix';
      expect(foot(1280, name, help).map(x => x.s)).toEqual([name + '   ·   ' + help]);
      for (const w of [320, 360, 375, 414]) { const two = foot(w, name, help); expect(two.map(x => x.s), `${w}`).toEqual([name, help]); expect(two[1].y - two[0].y).toBeGreaterThanOrEqual(14); for (const x of two) { expect(x.x).toBeGreaterThanOrEqual(8); expect(x.to).toBeLessThanOrEqual(w - 8); expect(x.y).toBeGreaterThan(667 - 40 + 12); expect(x.y).toBeLessThan(667 - 4); } }
    }
    expect(foot(375, 'Warm-up', '').map(x => x.s)).toEqual(['Warm-up']); // a finger: nothing to press for it
  });
});
