import { describe, expect, it } from 'vitest';
import { DICT, t } from '../../i18n';
import { WORLD_STRING_FILES } from './index';
import { HUD_TXT } from '../raceHud';

describe('the driving game\'s strings', () => {
  const all = Object.entries(WORLD_STRING_FILES).flatMap(([file, d]) => Object.entries(d).map(([key, e]) => ({ file, key, e })));
  it('every string has both languages, neither empty', () => {
    expect(all.filter(({ e }) => !e.en?.trim() || !e.es?.trim()).map(x => x.file + ': ' + x.key)).toEqual([]);
  });
  it('a key is defined once, in one file', () => {
    const seen = new Map<string, string>(), twice: string[] = [];
    for (const { file, key } of all) { if (seen.has(key)) twice.push(`${key} (${seen.get(key)}, ${file})`); seen.set(key, file); }
    expect(twice).toEqual([]);
  });
  it('both languages name the same blanks to fill', () => {
    const blanks = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(' ');
    expect(all.filter(({ e }) => blanks(e.en) !== blanks(e.es)).map(x => x.file + ': ' + x.key)).toEqual([]);
  });
  it('a driver is called usted everywhere, in the older texts too', () => {
    // (the text a player sends to a friend is the player's own, and says tú)
    const driving = Object.entries(DICT).filter(([k]) => /^(strip|races|res|pause|practice|setup)/.test(k) && k !== 'strip.ch.shareText').map(([k, e]) => ({ key: k, e })), hud = Object.entries(HUD_TXT.es).flatMap(([k, es]) => typeof es === 'string' ? [{ key: 'HUD_TXT.' + k, e: { en: '', es } }] : []), said = [...driving, ...hud, ...all];
    expect(driving.length).toBeGreaterThan(150);
    const tu = /(^|[^\p{L}])(tú|tu|tus|ti|te|contigo|tuy[oa]s?|eres|estás|tienes|puedes|quieres|elige|aprende|compra|vende|dirige|muéstrame|empiezas|toca|usa|revisa|entra|corre|crea|toma|prueba|inténtalo|envía|termina|ganaste|terminaste|perdiste)(?=$|[^\p{L}])/iu;
    expect(said.filter(({ e }) => tu.test(e.es)).map(({ key, e }) => key + ': ' + e.es)).toEqual([]);
  });
  it('a drag has one name in Spanish: arrancones', () => {
    const drags = all.filter(({ e }) => /\bdrag\b/i.test(e.en)); expect(drags.length).toBeGreaterThan(4);
    expect(drags.filter(({ e }) => !/arrancones/i.test(e.es)).map(({ key, e }) => key + ': ' + e.es)).toEqual([]);
    expect(Object.entries(DICT).filter(([, e]) => /\b(piques?|picadas?|carreras? de aceleración)\b/i.test(e.es)).map(([k, e]) => k + ': ' + e.es)).toEqual([]);
  });
  it('the dictionary serves them, and does not hide an older string of the same name', () => {
    for (const { key, e } of all) { expect(t('en', key)).toBe(e.en); expect(t('es', key)).toBe(e.es); }
  });
});
