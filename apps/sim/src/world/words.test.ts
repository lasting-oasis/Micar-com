import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { say, promptLine, helpLine, eventName } from './words';
import { DEFAULTS, bind, keyLabel, type Binds } from './bindings';
import { EV_NAME } from './data';
import { FAIL_TXT } from './strip/events';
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
      'Outrun: get 300 m ahead': 'Persecución: saque 300 m de ventaja', 'Outrun won': 'Persecución ganada', 'Outrun lost': 'Persecución perdida', 'Outrun lost: off the route': 'Persecución perdida: fuera de la ruta' };
    for (const [en, x] of Object.entries(es)) { expect(say('es', en)).toBe(x); expect(say('en', en)).toBe(en); }
  });
  it('prompts lose the old key and keep names', () => {
    expect(promptLine('en', '[Enter] THE STRIP')).toBe('The Strip'); expect(promptLine('es', '[Enter] BACK TO TOWN')).toBe('Volver al pueblo'); expect(promptLine('es', 'Enter · Royal Park')).toBe('Parque Real'); expect(promptLine('es', 'Enter · Circuit: Harbour GP')).toBe('Circuito: Harbour GP');
    expect(promptLine('es', 'Enter · Outrun Rico')).toBe('Deje atrás a Rico'); expect(promptLine('en', '')).toBe('');
  });
  it('every event type has a name in both languages', () => { for (const [k, en] of Object.entries(EV_NAME)) if (k !== 'outrun') for (const l of ['en', 'es'] as const) expect(eventName(l, en)).toMatch(/^[A-ZÁÉÍÓÚ][a-záéíóúX ]+$/); });
});

describe('the help line', () => {
  const line = (b: Binds, l: 'en' | 'es', d: 'town' | 'strip' = 'strip') => helpLine(b, c => keyLabel(c, l), l, d);
  it('shows the bound key, in the driver\'s language, with nothing left untranslated', () => {
    expect(line(DEFAULTS.keys, 'en')).toBe('W/↑ S/↓ drive · A/← D/→ steer · Alt nitrous · Space hand brake · Shift shift up · Ctrl shift down · C camera · B look back · G lights · N horn · X drift mode · M map · T races · Enter start, confirm · R back on the road · Esc pause');
    const es = line(DEFAULTS.keys, 'es'); expect(es).toContain('Espacio freno de mano'); expect(es).toContain('Mayús subir marcha'); expect(es).toContain('Intro empezar'); expect(es).not.toMatch(/act\.|help\.|camera|drive/);
  });
  it('follows a change, and leaves out an action with no key', () => {
    const b = bind('keys', DEFAULTS.keys, 'handbrake', 0, 'KeyC').binds; // swaps with the camera
    expect(line(b, 'en')).toContain('C hand brake'); expect(line(b, 'en')).toContain('Space camera'); expect(line({ ...b, horn: [] }, 'en')).not.toContain('horn');
  });
  it('every action has a name in both languages', () => { for (const a of Object.keys(DEFAULTS.keys)) for (const l of ['en', 'es'] as const) expect(t(l, 'act.' + a)).not.toBe('act.' + a); });
});
