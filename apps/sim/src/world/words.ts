// The driving layer's words in the driver's language. The event engine (strip/events.ts), the scene and the 3D view
// speak English: a line they send ("Wrong way", "Lap 2/3", "Enter · Royal Park") is an id, turned into words here on
// its way to the screen, so they stay free of languages, and a line with no entry still shows as it came. Keys are
// never part of a line: promptLine drops them, and the screen adds the one that is bound (bindings.ts).
import { t, type Lang } from '../i18n';
import { TRACK_NAMES, type EventType } from './data';
import type { Kit } from './vehicle';
import { actLabel, type Act, type Binds, type Device } from './bindings';
import { distStr } from './hud';

const SAID: Readonly<Record<string, string>> = {
  GO: 'msg.go', 'Wrong way': 'msg.wrongWay', 'Checkpoint missed': 'msg.missedCp', Finish: 'msg.finish', 'Crash: drift lost': 'msg.driftLost', 'Engine blown': 'msg.blown', Crashed: 'msg.crashed', 'Crashed into traffic': 'msg.crashedTraffic',
  'False start': 'msg.falseStart', 'Perfect shift': 'msg.perfect', 'Outrun won': 'msg.outrunWon', 'Outrun lost': 'msg.outrunLost', 'Outrun lost: off the route': 'msg.outrunOff', 'Could not load the circuit': 'msg.noCircuit', 'The scenery did not load. You can race without it.': 'msg.noScenery', 'The scenery is still on its way. You can race without it.': 'msg.lateScenery',
  'Drift assist on': 'msg.driftOn', 'Drift assist off': 'msg.driftOff', 'Drive onto the gate ring to leave the Strip': 'msg.leaveStrip',
  'Warm-up': 'warm.name', 'First lap': 'warm.lap', 'Warm-up · free': 'warm.enter', 'Second pass, beside your first line': 'warm.again', 'Warm-up ended': 'warm.ended', 'First lap done: the races are on the map': 'warm.lapDone',
  'Full throttle to the white line': 'warm.launch', 'Brake: stop inside the box': 'warm.brake', 'Too far: back up into the box': 'warm.over', 'Off again: between the cones': 'warm.slalom', 'Back to the ring': 'warm.home',
  'Back to the paddock': 'msg.paddock', 'BACK TO TOWN': 'msg.town', 'THE STRIP': 'msg.strip', GARAGE: 'msg.garage', 'Clear GPS': 'msg.clearGps', 'Out of time': 'msg.outOfTime',
};
type Units = 'mph' | 'kmh';
const PATTERNS: readonly [RegExp, (m: RegExpExecArray, lang: Lang, units: Units) => string][] = [
  [/^Back on the road · (\d)$/, (m, l) => t(l, 'msg.backOn') + ' · ' + m[1]],
  [/^Lap (\d+\/\d+)$/, (m, l) => t(l, 'msg.lap').replace('{n}', m[1])],
  [/^Split (\d) · (.+)$/, (m, l) => t(l, 'res.split').replace('{n}', m[1]) + ' · ' + m[2]],
  [/^1\/(8|4) mile · (.+)$/, (m, l) => t(l, m[1] === '8' ? 'res.eighth' : 'res.quarter') + ' · ' + m[2]],
  [/^Outrun: get (\d+) m ahead$/, (m, l, u) => t(l, 'msg.outrunGo').replace('{n}', distStr(+m[1], u))], // in feet or metres, as its gauge counts
  [/^Rental returned — (\$[\d,]+) on hand$/, (m, l) => t(l, 'res.returned').replace('{money}', m[1])],
  [/^(.+) · races from stage (\d)$/, (m, l) => t(l, 'route.closed').replace('{place}', say(l, m[1])).replace('{n}', m[2])],
  [/^First pass ([\d.]+) s(?: · cones down (\d+))?(?: · gates missed (\d+))?$/, (m, l) => t(l, 'warm.first').replace('{t}', m[1]) + extra(l, m[2], m[3])],
  [/^Second pass ([\d.]+) s(?: · cones down (\d+))?(?: · gates missed (\d+))? · first ([\d.]+) s$/, (m, l) => t(l, 'warm.second').replace('{t}', m[1]) + extra(l, m[2], m[3]) + ' · ' + t(l, 'warm.before').replace('{t}', m[4])],
  [/^Outrun (.+)$/, (m, l) => t(l, 'msg.outrun').replace('{name}', m[1])],
  [/^(Sprint|Circuit|Street X|Drag|Drift): (.+)$/i, (m, l) => eventName(l, m[1]) + ': ' + m[2]],
];
/** the warm-up's cones knocked over and gates missed, when there are any */
const extra = (l: Lang, cones?: string, missed?: string): string => (cones ? ' · ' + t(l, 'warm.cones').replace('{n}', cones) : '') + (missed ? ' · ' + t(l, 'warm.missed').replace('{n}', missed) : '');
const TRACKS = new Map(Object.values(TRACK_NAMES).map(n => [n.en, n]));
/** An event type's name from its English one ("Drag"). */
export const eventName = (lang: Lang, en: string): string => t(lang, 'ev.' + en.toLowerCase().replace(' ', ''));

/** A banner, a failure or a menu line in the driver's language (and, where it tells a distance, in the driver's units). */
export function say(lang: Lang, txt: string, units: Units = 'mph'): string {
  const k = SAID[txt]; if (k) return t(lang, k);
  for (const [re, f] of PATTERNS) { const m = re.exec(txt); if (m) return f(m, lang, units); }
  return TRACKS.get(txt)?.[lang] ?? txt;
}
/** What Enter would do here, without the key ("[Enter] THE STRIP" and "Enter · Royal Park" are the two old forms). */
export const promptLine = (lang: Lang, txt: string): string => say(lang, txt.replace(/^\[Enter\] |^Enter · /, ''));

/** What a kind of race asks for, on its grid and in its menu; a car with one gear has nothing to shift. */
export const goalLine = (lang: Lang, type: EventType, gears = true): string => t(lang, 'races.goal.' + (type === 'drag' && !gears ? 'dragMotor' : type));

/** The help line: every action that has a key, in the order it matters. The Strip ends with the way back onto the road and
 *  the pause. The town has neither: E and R are its own there whatever is bound (they get out of the car, and park it, open
 *  a shop bay and fill up), and Backspace puts the car upright where it stands; no pad button does any of the three. They
 *  come right after the steering: nothing else in the town tells of them. `brief`: over the road of The Strip, one row above the
 *  start lights, only what a first drive needs; the pause card says all of it. `kit`: what the car has none of is not in it. */
export function helpLine(dev: Device, b: Binds, name: (code: string) => string, lang: Lang, district: 'town' | 'strip', brief = false, kit: Kit = { nos: true, gears: true }): string {
  const k = (a: Act) => actLabel(b, a, name, lang), row = (keys: string, word: string) => keys ? keys + ' ' + t(lang, word) : '', strip = district === 'strip';
  const list: Act[] = brief ? ['handbrake', 'nos', 'races', 'enter'] : ['nos', 'handbrake', 'shiftUp', 'shiftDn', 'camera', 'lookBack', 'lights', 'horn', ...(strip ? ['drift', 'map'] as const : []), 'races', 'enter'];
  const own = strip || dev === 'pad' ? [] : [row(name('KeyE'), 'town.exit'), row(name('KeyR'), 'town.use'), row(name('Backspace'), 'town.reset')], last = strip ? [row(k('reset'), 'act.reset'), row(name(dev === 'pad' ? 'b9' : 'Escape'), 'act.pause')] : [];
  return [row([k('gas'), k('brake')].filter(Boolean).join(' '), 'help.drive'), row([k('left'), k('right')].filter(Boolean).join(' '), 'act.steer'), ...own, ...list.filter(a => a === 'nos' ? kit.nos : a !== 'shiftUp' && a !== 'shiftDn' || kit.gears).map(a => row(k(a), 'act.' + a)), ...last].filter(Boolean).join(' · ');
}
