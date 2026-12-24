import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { say, promptLine, goalLine, helpLine, eventName } from './words';
import { DEFAULTS, bind, keyLabel, padLabel, type Binds } from './bindings';
import { EV_NAME } from './data';
import { FAIL_TXT } from './strip/events';
import { distStr } from './hud';
import { OUTRUN } from './strip/outrun';
import { t } from '../i18n';

const src = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8');
/** every whole line the engine, the scene and the view say in quotes: banner('…'), onBanner('…'), say('…'), a.fail = '…' */
const literals = (): string[] => {
  const code = ['./strip/events.ts', './strip/outrun.ts', './strip/scene.ts', '../VanillaThreeScene.tsx'].map(src).join('\n'), out = new Set<string>();
  for (const m of code.matchAll(/(?:banner\??\.?\(|onBanner\(|\bsay\(|\.fail = )[^'"`\n;)]*'((?:[^'\\\n]|\\.)+)'(?: : '([^'\n]+)')?/g)) for (const x of [m[1], m[2]]) if (x && /[a-z]{2}/i.test(x)) out.add(x);
  return [...out, ...Object.values(FAIL_TXT), 'Out of time'];
};

describe('the driving layer speaks both languages', () => {
  it('every line said in the code has its own Spanish', () => {
    const L = literals(); expect(L.length).toBeGreaterThan(12); expect(L).toContain('Wrong way');
    for (const x of L) { // (a line with a number in it is below)
      if (/^(Lap|Split|Outrun: get|Rental returned|Back on the road|\+)/.test(x)) continue; expect(say('en', x).toLowerCase(), x).toBe(x.toLowerCase()); expect(say('es', x), x).not.toBe(say('en', x)); }
  });
  it('lines with a number or a name in them', () => {
    expect(say('es', 'First pass 41.0 s · cones down 2 · gates missed 1')).toBe('Primera pasada 41.0 s · conos caídos 2 · puertas falladas 1'); expect(say('es', 'First pass 41.0 s')).toBe('Primera pasada 41.0 s'); for (const x of ['First pass 41.0 s · gates missed 1', 'Second pass 36.2 s · cones down 1 · first 41.0 s']) expect(say('en', x)).toBe(x); expect(say('es', 'Second pass 36.2 s · first 41.0 s')).toBe('Segunda pasada 36.2 s · primera 41.0 s');
    expect(say('es', 'Lap 2/3')).toBe('Vuelta 2/3'); expect(say('en', 'Lap 2/3')).toBe('Lap 2/3'); expect(say('es', 'Rental returned — $1,240 on hand')).toBe('Auto devuelto: tiene $1,240'); expect(say('en', 'Rental returned — $1,240 on hand')).toBe('Rental returned — $1,240 on hand');
    expect(say('es', '+1,234  x3')).toBe('+1,234  x3'); expect(say('es', '3')).toBe('3'); expect(say('es', 'something new')).toBe('something new');
  });
  it("the runner's lines, the splits and the outrun's", () => {
    const es: Record<string, string> = { GO: '¡YA!', Finish: 'Meta', 'Out of time': 'Se acabó el tiempo', 'False start': 'Salida en falso', 'Wrong way': 'Sentido contrario', 'Checkpoint missed': 'Punto de control omitido', 'Engine blown': 'Motor averiado',
      'Split 1 · 41.32 · +0.84': 'Parcial 1 · 41.32 · +0.84', 'Split 2 · 1:41.32': 'Parcial 2 · 1:41.32', '1/8 mile · 9.72': '1/8 de milla · 9.72', '1/4 mile · 14.80': '1/4 de milla · 14.80', 'Perfect shift': 'Cambio perfecto', 'Back on the road · 3': 'De vuelta en la pista · 3',
      'Outrun won': 'Persecución ganada', 'Outrun lost': 'Persecución perdida', 'Outrun lost: off the route': 'Persecución perdida: fuera de la ruta' };
    for (const [en, x] of Object.entries(es)) { expect(say('es', en)).toBe(x); expect(say('en', en)).toBe(en); }
  });
  it("an outrun's goal is told in the driver's unit, as its gauge counts", () => {
    const line = literals().find(x => x.startsWith('Outrun: get'))!; expect(line).toBe(`Outrun: get ${OUTRUN.LEAD} m ahead`); // the line as strip/outrun.ts sends it
    for (const u of ['mph', 'kmh'] as const) for (const l of ['en', 'es'] as const) expect(say(l, line, u)).toContain(' ' + distStr(OUTRUN.LEAD, u) + ' ');
    expect(say('en', line, 'mph')).toBe('Outrun: get 984 ft ahead'); expect(say('en', line, 'kmh')).toBe('Outrun: get 300 m ahead');
    expect(say('es', line, 'mph')).toBe('Persecución: saque 984 ft de ventaja'); expect(say('es', line, 'kmh')).toBe('Persecución: saque 300 m de ventaja');
  });
  it('prompts lose the old key and keep names', () => {
    expect(promptLine('en', '[Enter] THE STRIP')).toBe('The Strip'); expect(promptLine('es', '[Enter] BACK TO TOWN')).toBe('Volver al pueblo'); expect(promptLine('es', 'Enter · Royal Park')).toBe('Parque Real'); expect(promptLine('es', 'Enter · Circuit: Harbour GP')).toBe('Circuito: Harbour GP');
    expect(promptLine('es', 'Enter · Outrun Rico')).toBe('Deje atrás a Rico'); expect(promptLine('en', '')).toBe('');
  });
  it('every event type has a name in both languages', () => { for (const [k, en] of Object.entries(EV_NAME)) if (k !== 'outrun') for (const l of ['en', 'es'] as const) expect(eventName(l, en)).toMatch(/^[A-ZÁÉÍÓÚ][a-záéíóúX ]+$/); });
});

describe('the help line', () => {
  const line = (b: Binds, l: 'en' | 'es', d: 'town' | 'strip' = 'strip') => helpLine('keys', b, c => keyLabel(c, l), l, d), padLine = (l: 'en' | 'es', d: 'town' | 'strip') => helpLine('pad', DEFAULTS.pad, c => padLabel(c, 'xbox', l), l, d);
  it('shows the bound key, in the driver\'s language, with nothing left untranslated', () => {
    expect(line(DEFAULTS.keys, 'en')).toBe('W/↑ S/↓ drive · A/← D/→ steer · Alt nitrous · Space hand brake · Shift shift up · Ctrl shift down · C camera · B look back · G lights · N horn · X drift assist · M map · T races · Enter start, confirm · R back on the road · Esc pause');
    const es = line(DEFAULTS.keys, 'es'); expect(es).toContain('Espacio freno de mano'); expect(es).toContain('Mayús subir marcha'); expect(es).toContain('Intro empezar'); expect(es).not.toMatch(/act\.|help\.|camera|drive/);
  });
  it('over the road of The Strip it says what a first drive needs and no more, so a laptop has room for all of it in one row: the pause card has the rest', () => {
    const top = (l: 'en' | 'es', dev: 'keys' | 'pad') => helpLine(dev, DEFAULTS[dev], c => dev === 'pad' ? padLabel(c, 'xbox', l) : keyLabel(c, l), l, 'strip', true);
    expect(helpLine('keys', DEFAULTS.keys, c => keyLabel(c, 'en'), 'en', 'strip', true, { nos: false, gears: true })).toBe('W/↑ S/↓ drive · A/← D/→ steer · Space hand brake · T races · Enter start, confirm · R back on the road · Esc pause'); // a rental has no bottle
    expect(top('en', 'keys')).toBe('W/↑ S/↓ drive · A/← D/→ steer · Space hand brake · Alt nitrous · T races · Enter start, confirm · R back on the road · Esc pause');
    // a letter of this line is 6.0 to 6.4 px wide on average (measured in Chromium, both languages, in Arial: Barlow is narrower); 32 px are the page's sides, 34 the box's own
    for (const l of ['en', 'es'] as const) for (const dev of ['keys', 'pad'] as const) expect(top(l, dev).length * 6.6 + 66, top(l, dev)).toBeLessThan(1100);
    const layer = src('./DriveLayer.tsx'); expect(layer).toMatch(/helps = helpOn && device !== 'touch' && driving && !paused && !results && !mapOpen\b/); expect(layer).toMatch(/opacity: helps \? 1 : 0 \}\}>\{topTxt\}/); expect(layer).toContain('!(helpAt && (eventLive || page.W >= WIDE && !!(words || prompt || goal || caption)))'); /* (on a phone's screen none of it in an event, nor over what is said there) */ expect(layer).toMatch(/\{!lobby && device !== 'touch' && <p [^>]+>\{helpTxt\}<\/p>\}/);
  });
  it('names what this car has to work and no more: no bottle in one without nitrous, no gears in an electric one', () => {
    const of = (nos: boolean, gears: boolean, d: 'town' | 'strip' = 'strip') => helpLine('keys', DEFAULTS.keys, c => keyLabel(c, 'en'), 'en', d, false, { nos, gears }); expect(of(true, true)).toBe(line(DEFAULTS.keys, 'en'));
    for (const d of ['town', 'strip'] as const) { expect(of(false, true, d)).not.toContain('nitrous'); expect(of(false, true, d)).toContain('Shift shift up · Ctrl shift down'); expect(of(false, false, d)).not.toMatch(/nitrous|shift up|shift down/); expect(of(false, false, d)).toContain('Space hand brake · C camera'); }
  });
  it('and asks of a drag only what the car can do', () => { expect(goalLine('en', 'drag', true)).toBe('Launch on the green, shift in the green band.'); expect(goalLine('en', 'drag', false)).toBe('Launch on the green.'); expect(goalLine('es', 'drag', false)).toBe('Salga con el verde.'); for (const e of ['circuit', 'sprint', 'streetx', 'drift'] as const) expect(goalLine('en', e, false)).toBe(goalLine('en', e, true)); });
  it('and calls the town\'s own keys what this keyboard prints on them: they go by their place while driving (townKey)', () => {
    const dvorak = (c: string) => ({ KeyE: '.', KeyR: 'P' })[c] ?? keyLabel(c, 'en'); expect(helpLine('keys', DEFAULTS.keys, dvorak, 'en', 'town')).toContain('. get out · P park, shop bay, fuel');
  });
  it('in the town it names what works there: E, R and Backspace are its own, and nothing pauses', () => {
    // (right after the steering: nothing else in the town tells of them)
    expect(line(DEFAULTS.keys, 'en', 'town')).toBe('W/↑ S/↓ drive · A/← D/→ steer · E get out · R park, shop bay, fuel · Backspace reset the car · Alt nitrous · Space hand brake · Shift shift up · Ctrl shift down · C camera · B look back · G lights · N horn · T races · Enter start, confirm');
    const es = line(DEFAULTS.keys, 'es', 'town'); expect(es).toContain('girar · E salir del auto · R estacionar, taller, gasolina · Retroceso enderezar el auto · '); expect(es).not.toMatch(/act\.|help\.|town\.|pausa|volver a la pista/);
    // a pad has no button for any of the three
    expect(padLine('en', 'town')).toBe('RT LT drive · L←/✚← L→/✚→ steer · B nitrous · X hand brake · RB shift up · LB shift down · Y camera · R3 look back · L3 horn · ✚↑ races · A start, confirm');
    expect(padLine('en', 'strip')).toMatch(/ · ✚↓ back on the road · Menu pause$/);
  });
  it('and the scene answers each of them there', () => { // (the view reads the keys: what the line promises is read back from its source)
    const scene = src('../VanillaThreeScene.tsx'), town = scene.slice(scene.indexOf('} else if (!garageOpen) {'), scene.indexOf('// ---- physics'));
    expect(town).toMatch(/if \(backspaceTap \|\| tapped === 'reset'\) \{ D\.place\(/); expect(town).not.toMatch(/pauseK|resetK|E\.reset/);
    expect(scene).toMatch(/own = townKey\(e, [^;]+;/); expect(scene).toMatch(/if \(own === 'e' \|\| own === 'r'\) \{ keys\[own\] = true;/);
  });
  it('follows a change, and leaves out an action with no key', () => {
    const b = bind('keys', DEFAULTS.keys, 'handbrake', 0, 'KeyC').binds; // swaps with the camera
    expect(line(b, 'en')).toContain('C hand brake'); expect(line(b, 'en')).toContain('Space camera'); expect(line({ ...b, horn: [] }, 'en')).not.toContain('horn');
  });
  it('every action has a name in both languages', () => { for (const a of Object.keys(DEFAULTS.keys)) for (const l of ['en', 'es'] as const) expect(t(l, 'act.' + a)).not.toBe('act.' + a); });
});
