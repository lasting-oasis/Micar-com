// The driving layer's words in the driver's language. The event engine (strip/events.ts) speaks English: a line it sends
// ("Wrong way", "Lap 2/3") is an id, turned into words here on its way to the screen, so the engine stays free of
// languages (the server imports it too), and a line with no entry still shows as it came.
import { t, type Lang } from '../i18n';

const SAID: Readonly<Record<string, string>> = {
  GO: 'msg.go', 'Wrong way': 'msg.wrongWay', Finish: 'msg.finish', 'Out of time': 'msg.outOfTime', 'False start': 'msg.falseStart', 'Crash: drift lost': 'msg.driftLost',
  'Outrun won': 'msg.outrunWon', 'Outrun lost': 'msg.outrunLost', 'Outrun lost: off the route': 'msg.outrunOff',
  'Engine blown': 'msg.blown', 'Crashed into traffic': 'msg.crashedTraffic', 'Perfect shift': 'msg.perfect',
};
const PATTERNS: readonly [RegExp, (m: RegExpExecArray, lang: Lang) => string][] = [
  [/^Outrun: get (\d+) m ahead$/, (m, l) => t(l, 'msg.outrun').replace('{n}', m[1])],
  [/^Lap (\d+\/\d+)$/, (m, l) => t(l, 'msg.lap').replace('{n}', m[1])],
  [/^Split (\d) · (.+)$/, (m, l) => t(l, 'res.split').replace('{n}', m[1]) + ' · ' + m[2]],
  [/^1\/(8|4) mile · (.+)$/, (m, l) => t(l, m[1] === '8' ? 'res.eighth' : 'res.quarter') + ' · ' + m[2]],
];

/** A banner or a failure in the driver's language. */
export function say(lang: Lang, txt: string): string {
  const k = SAID[txt]; if (k) return t(lang, k);
  for (const [re, f] of PATTERNS) { const m = re.exec(txt); if (m) return f(m, lang); }
  return txt;
}
