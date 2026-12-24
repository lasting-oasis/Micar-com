import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import { t } from '../i18n';
import { INTO_THE_CAR, INTO_THE_RACE, bannerMs, bannerOver, captionFree, cardOver, rowTaken, stationTip, useDriveUi } from './driveUi';

const src = (f: string): string => readFileSync(fileURLToPath(new URL(f, import.meta.url)), 'utf8'), fresh = useDriveUi.getState(), scene = src('../VanillaThreeScene.tsx'), layer = src('./DriveLayer.tsx');
/** the body of one of the scene's functions, up to the next one at its depth */
const body = (from: string, to: string): string => { const i = scene.indexOf(from), j = scene.indexOf(to, i); expect(i, from).toBeGreaterThan(0); expect(j, to).toBeGreaterThan(i); return scene.slice(i, j); };

describe('getting into a car', () => {
  beforeEach(() => useDriveUi.setState(fresh, true));
  it('takes down every card and message of the lobby: a race of people starts by itself, whatever is open', () => {
    useDriveUi.setState({ lobby: true, counter: true, paused: true, options: true, account: true, returned: 500, results: { title: '', sub: '', pos: 1, failed: null, rows: [] }, banner: { txt: 'You are out of this race', bad: true, hold: true, id: 1 } });
    useDriveUi.setState(INTO_THE_CAR); const u = useDriveUi.getState();
    expect([u.lobby, u.counter, u.paused, u.options, u.account, u.returned, u.results, u.banner]).toEqual([false, false, false, false, false, null, null, null]);
  });
  it('and the scene does it before it says anything of its own', () => {
    const drive = body('const driveRental = ', 'const rentalGone = '); expect(drive).toMatch(/setState\(\{ \.\.\.INTO_THE_CAR, practice: drivingPractice \}\);\s+if \(drivingPractice\) say\(/);
  });
  it('and a race of people that begins does it again: the driver may have paused while its circuit still loaded, and opened a card or the map there, but it starts for everybody', () => {
    useDriveUi.setState({ paused: true, options: true, account: true }); useDriveUi.setState(INTO_THE_RACE); expect(cardOver(useDriveUi.getState())).toBe(false);
    expect(body('onEventStart: ', 'onZone: ')).toMatch(/resultsShown = false; paused = false; strip\?\.toggleMap\(false\); useDriveUi\.setState\(INTO_THE_RACE\);/);
  });
  it('one that the driver chose begins once they are back from a pause made meanwhile (StripScene: held): the card they have open stays as it is. A pause ends where a race is asked for', () => {
    expect(scene).toContain('held: () => paused || !!useGameStore.getState().garageCarId,'); expect(body('const startEventById = ', '// ---- getting in and out')).toMatch(/if \(resultsShown\) closeResults\(\);\s+paused = false;\s+strip!\.startEvent\(/);
  });
});

describe('what is waited for', () => {
  it('is said once it has outlasted the frame it was asked for in: a circuit that is there already comes before the next one, and its line would only flash (the load smoke looks for it)', () => {
    const frame = body('const driveFrame = ', "// A tiny handle"); expect(frame).toContain('waited = inStrip && strip!.loading ? waited + 1 : 0;'); expect(frame).toContain('loading = waited > 1,');
  });
});

describe('on the way to the grid of a race of people', () => {
  it('nothing leads elsewhere: not the rings of the Strip, and not its way out', () => {
    expect(scene).toContain('lent: () => drivingLoan,'); expect(body('const driveFrame = ', '// ---- physics')).toContain('if (free && !visitor() && !drivingLoan && stripExit.isOnExit(V.x, V.z))');
  });
  it('and the room hears that this driver is ready only of its own race', () => { expect(body('onEventStart: ', 'onZone: ')).toMatch(/if \(net\) \{ if \(challenge\) raceEmit\('race_ready', \{ batch: true \}\); \} else if \(!drivingPractice\) enterRun\(ev\.id\);/); });
});

describe('a card over the pause menu', () => {
  it('is the Options or the Account card', () => {
    expect([cardOver({ options: false, account: false }), cardOver({ options: true, account: false }), cardOver({ options: false, account: true })]).toEqual([false, true, true]);
  });
  it('keeps the pause key from ending the pause under it, on the road and in the lobby: the race would run on behind the card. The key still begins one', () => {
    for (const f of [body('const driveFrame = ', '// ---- physics'), body('const lobbyFrame = ', 'const fuelNow = ')]) {
      expect(f).toMatch(/if \(\(pauseK && !cardOver\([^;]+\)\) \|\| tapped === 'resume'\) paused = false;/); expect(f).not.toMatch(/if \(pauseK \|\| tapped === 'resume'\)/);
      expect(/const pauseK = ([^,;]+)/.exec(f)![1]).not.toContain('cardOver'); expect(f).toMatch(/if \(pauseK\) paused = true;/);
    }
  });
});

describe('how long a banner stays', () => {
  it('fades by itself; one that holds waits for whoever said it, for as long as its race is on', () => {
    expect(bannerMs({ hold: false }, true, true)).toBe(1600); expect(bannerMs({ hold: false }, false, true)).toBe(1600); expect(bannerMs({ hold: true }, true, true)).toBeNull();
  });
  it('long enough to be read: what a driver is told on coming back to the race is a whole sentence', () => {
    const ms = (n: number) => bannerMs({ hold: false }, true, true, n)!, away = t('es', 'strip.away.back').replace('{s}', '12');
    expect(ms('Perfect shift'.length)).toBe(1600); expect(ms(away.length)).toBeGreaterThan(4000); expect(ms(400)).toBe(6000); expect(bannerMs({ hold: true }, true, true, 80)).toBeNull();
  });
  it('and once no race is on, nobody is left to take it down: it is read, and goes', () => { const ms = bannerMs({ hold: true }, false, true)!; expect(ms).toBeGreaterThan(4000); expect(ms).toBeLessThan(10_000); });
  it('never goes by on a hidden page: a driver is taken out of a race of people while away, and is told on coming back, however long that takes', () => {
    for (const hold of [true, false]) for (const live of [true, false]) expect(bannerMs({ hold }, live, false)).toBeNull();
    expect(layer).toContain('seen = useSeen() && !paused'); // (a tab that comes back has the pause card up, which lies over it)
    expect(layer).toContain('bannerMs(banner, eventLive || warmup, seen, said.length)'); // (the warm-up too takes down what it holds)
  });
  it('and then the store has none: the scene asks it what is on the screen. One said since is not taken down with it', () => {
    const b = (id: number) => ({ txt: 'GO', bad: false, hold: false, id });
    useDriveUi.setState({ banner: b(7) }); bannerOver(6); expect(useDriveUi.getState().banner?.id).toBe(7); bannerOver(7); expect(useDriveUi.getState().banner).toBeNull();
    expect(layer).toContain('setTimeout(() => bannerOver(banner.id), stays)');
  });
});

describe('the row under the fuel gauge', () => {
  it('is the arrow\'s on The Strip: a low tank is said by the gauge itself, in red and as a figure. In the town, which has a gas station, it says where to go', () => {
    expect([100, 21, 20, 3, 2, 0].map(f => stationTip(f, true))).toEqual([false, false, true, true, false, false]); expect([20, 3, 0].map(f => stationTip(f, false))).toEqual([false, false, false]);
  });
  it('has no arrow on a phone under other words: what is waited for, or an empty tank and its delivery', () => {
    const idle = { loading: false, prompt: '' }, ring = { loading: true, prompt: '[Enter] Back to the paddock' };
    expect([80, 3, 2, 0].map(f => rowTaken(idle, true, f))).toEqual([false, false, true, true]); expect(rowTaken(ring, true, 80)).toBe(true); expect([rowTaken(ring, false, 80), rowTaken(idle, false, 0)]).toEqual([false, false]);
  });
  it('the gauge is not seen while the big map is open, whose upper edge it would cover; it keeps its place, by which the arrow finds its own', () => {
    const app = readFileSync(fileURLToPath(new URL('../App.tsx', import.meta.url)), 'utf8'), box = app.slice(app.lastIndexOf('<div', app.indexOf('data-car-box')), app.indexOf('data-car-panel')); expect(app).toContain('mapOpen = useDriveUi(s => s.mapOpen)'); expect(box).toContain("visibility: mapOpen ? 'hidden' : undefined");
  });
  it('a desktop has room below: the arrow and the controls line go under whatever stands there, for the page measures the gauge with it', () => {
    const app = readFileSync(fileURLToPath(new URL('../App.tsx', import.meta.url)), 'utf8'), box = app.slice(app.indexOf('data-car-box'), app.indexOf('{/* Denied toast */}'));
    expect(app.split('data-car-box')).toHaveLength(2); for (const s of ["t(lang, 'fuel.station')", "t(lang, 'fuel.out')", "t(lang, 'fuel.deliver')", 'data-car-panel']) expect(box, s).toContain(s); expect(layer).toContain("document.querySelector('[data-car-box]')");
  });
});

describe('the place of a caption', () => {
  beforeEach(() => useDriveUi.setState(fresh, true));
  it('is free when nothing else is said or asked there: a slide told under a banner is not seen, and is not told again', () => {
    const free = (p: Parameters<typeof useDriveUi.setState>[0]) => { useDriveUi.setState(fresh, true); useDriveUi.setState(p); return captionFree(useDriveUi.getState()); };
    expect(free({})).toBe(true); expect(free({ banner: { txt: '', bad: false, hold: false, id: 1 } })).toBe(true); // a banner taken down
    expect([free({ banner: { txt: 'GO', bad: false, hold: false, id: 1 } }), free({ banner: { txt: 'Wrong way', bad: true, hold: true, id: 1 } }), free({ caption: { key: 'msg.impact', id: 1 } }),
      free({ prompt: '[Enter] GARAGE' }), free({ loading: true }), free({ goal: 'circuit' }), free({ results: { title: '', sub: '', pos: 1, failed: null, rows: [] } })]).toEqual([false, false, false, false, false, false, false]);
  });
  it('is asked by the page in the same words as by the scene: what the scene tells is on the screen', () => {
    expect(layer).toContain('{caption && captionFree({ caption: null, banner, prompt, loading, goal, results }) && <div role="status" data-caption');
  });
});
