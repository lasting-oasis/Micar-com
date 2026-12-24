import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import { t } from '../i18n';
import { INTO_THE_CAR, INTO_THE_RACE, bannerMs, bannerOver, captionFree, cardOver, useDriveUi } from './driveUi';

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
  it('and a race that begins does it again: the driver may have paused while its circuit still loaded, and opened a card or the map there', () => {
    useDriveUi.setState({ paused: true, options: true, account: true }); useDriveUi.setState(INTO_THE_RACE); expect(cardOver(useDriveUi.getState())).toBe(false);
    expect(body('onEventStart: ', 'onZone: ')).toMatch(/resultsShown = false; paused = false; strip\?\.toggleMap\(false\); useDriveUi\.setState\(INTO_THE_RACE\);/);
  });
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
    expect(layer).toMatch(/seen = useSeen\(\)/); expect(layer).toContain('bannerMs(banner, eventLive, seen, said.length)');
  });
  it('and then the store has none: the scene asks it what is on the screen. One said since is not taken down with it', () => {
    const b = (id: number) => ({ txt: 'GO', bad: false, hold: false, id });
    useDriveUi.setState({ banner: b(7) }); bannerOver(6); expect(useDriveUi.getState().banner?.id).toBe(7); bannerOver(7); expect(useDriveUi.getState().banner).toBeNull();
    expect(layer).toContain('setTimeout(() => bannerOver(banner.id), stays)');
  });
});

describe('the place of a caption', () => {
  beforeEach(() => useDriveUi.setState(fresh, true));
  it('is free when nothing else is said or asked there: a slide told under a banner is not seen, and is not told again', () => {
    const free = (p: Parameters<typeof useDriveUi.setState>[0]) => { useDriveUi.setState(fresh, true); useDriveUi.setState(p); return captionFree(useDriveUi.getState()); };
    expect(free({})).toBe(true); expect(free({ banner: { txt: '', bad: false, hold: false, id: 1 } })).toBe(true); // a banner taken down
    expect([free({ banner: { txt: 'GO', bad: false, hold: false, id: 1 } }), free({ banner: { txt: 'Wrong way', bad: true, hold: true, id: 1 } }), free({ caption: { key: 'msg.impact', id: 1 } }),
      free({ prompt: '[Enter] GARAGE' }), free({ goal: 'circuit' }), free({ results: { title: '', sub: '', pos: 1, failed: null, rows: [] } })]).toEqual([false, false, false, false, false, false]);
  });
  it('is asked by the page in the same words as by the scene: what the scene tells is on the screen', () => {
    expect(layer).toContain('{caption && captionFree({ caption: null, banner, prompt, goal, results }) && <div role="status" data-caption');
  });
});
