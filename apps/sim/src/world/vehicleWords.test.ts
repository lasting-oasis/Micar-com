import { describe, expect, it } from 'vitest';
import { t } from '../i18n';
import { STYLES } from './data';
import { panelSpecOf, resolveVehicle } from './vehicle';
import { RECORDS, checkable, type VehicleRecord } from './vehicleRecords';
import { panelLine, panelNote, sourceLine } from './vehicleWords';

const sedan = { make: 'Zork', model: 'Blat', bodyStyle: 'sedan' };
/** With ordinary spaces where the page must not break a line. */
const plain = (s: string): string => s.replace(/\u00a0/g, ' ');

describe('what a panel says of a car, in words', () => {
  it('for a car without figures: a typical one of its body style, with the unit named', () => {
    expect(panelLine(panelSpecOf(sedan), 'en')).toBe('Typical sedan · about 264 hp · 0–60 mph 5.8 s'); expect(panelLine(panelSpecOf(sedan), 'es')).toBe('Tipo sedán · unos 264 hp · 0–60 mph 5.8 s');
    expect(panelNote(panelSpecOf(sedan), 'en')).toBe('We have no figures for this model yet, so it drives as a typical sedan.'); expect(panelNote(panelSpecOf(sedan), 'es')).toContain('un vehículo tipo sedán');
    expect(sourceLine(resolveVehicle(sedan), 'en')).toBe('');
    for (const lang of ['en', 'es'] as const) for (const bodyStyle of STYLES) for (const make of ['Zork', 'Tezla']) expect(panelLine(panelSpecOf({ ...sedan, make, bodyStyle }), lang)).not.toMatch(/style\.|spec\.|\{/);
  });
  it('for an electric one: a typical electric one', () => { const car = { make: 'Audy', model: 'e-trom GT', year: 2024, bodyStyle: 'sedan' }; expect(panelSpecOf(car)).toMatchObject({ kind: 'style', power: 'electric' }); expect(panelLine(panelSpecOf(car), 'en')).toBe('Typical electric sedan · about 262 hp · 0–60 mph 6.6 s'); expect(panelLine(panelSpecOf(car), 'es')).toBe('Tipo sedán eléctrico · unos 262 hp · 0–60 mph 6.6 s'); });
  it('for a car with figures, and for a rental: its own, and nothing to explain', () => {
    const civic = panelSpecOf({ make: 'Honda', model: 'Civic', bodyStyle: 'sedan' }); expect(panelLine(civic, 'en')).toMatch(/^2\.0L I4 · 158 hp · 0–60 mph \d\.\d s$/); expect(panelNote(civic, 'en')).toBe('');
    const ronin = panelSpecOf({ make: 'Ronin', model: 'GT', rental: true }); expect(panelLine(ronin, 'es')).toBe('3.0L V6 · 221 hp · 0–60 mph 6.1 s'); expect(panelNote(ronin, 'es')).toBe('');
  });
  it('for a researched car: its own, worked out from figures of which some have been looked up at their source', () => {
    const gt = { make: 'Ford', model: 'Mustang', year: 2024, bodyStyle: 'sports' }, m = panelSpecOf(gt).figures, n = RECORDS.find(r => r.id === 'ford-mustang-gt-2024')!.read.length; expect(panelLine(panelSpecOf(gt), 'en')).toBe('5.0L V8 · 480 hp · 0–60 mph 4.8 s');
    expect(panelNote(panelSpecOf(gt), 'en')).toBe(`Worked out from published figures, ${n} of ${m} checked at the source so far`); expect(panelNote(panelSpecOf(gt), 'es')).toBe(`Calculado a partir de datos publicados; ${n} de ${m} verificados en la fuente hasta ahora`);
    const ev = panelSpecOf({ make: 'Tezla', model: 'Modell 3', year: 2024, bodyStyle: 'sedan' }); expect(panelLine(ev, 'en')).toMatch(/^Electric · 416 hp/); expect(panelLine(ev, 'es')).toMatch(/^Eléctrico · 416 hp/);
  });
  it('prints the published figures themselves under what each may be called, and never what the car does here in their place', () => {
    const of = (r: VehicleRecord) => resolveVehicle({ make: r.make, model: r.model, year: 2024, bodyStyle: r.style }), line = (id: string, lang: 'en' | 'es' = 'en') => plain(sourceLine(of(RECORDS.find(r => r.id === id)!), lang));
    expect(line('ford-mustang-gt-2024')).toBe('With its stock parts. Manufacturer: Power 480 hp · Gears 6 · Tires 255/40R19, 275/40R19. Measured: Weight 1754 kg · 0–60 mph 4.8 s · 1/4 mile 12.7 s. Road tests usually leave the first foot out of a quarter mile.');
    expect(line('ford-mustang-gt-2024', 'es')).toBe('Con sus piezas de fábrica. Del fabricante: Potencia 480 hp · Marchas 6 · Llantas 255/40R19, 275/40R19. Medido: Peso 1754 kg · 0–60 mph 4.8 s · 1/4 de milla 12.7 s. Las pruebas suelen dejar el primer pie fuera del cuarto de milla.');
    expect(line('tesla-model-3-long-range-2024')).toBe('With its stock parts. Estimated: Power 394 hp. Manufacturer: Weight 1828 kg · Gears 1 · Tires 235/45R18. Measured: 0–60 mph 4.2 s · 1/4 mile 12.3 s. Road tests usually leave the first foot out of a quarter mile.'); // its filing with the agency is the maker's own paper
    const taco = RECORDS.find(r => r.id === 'toyota-tacoma-trd-off-road-2024')!; expect(of(taco).panel.hp, 'what it takes to meet its test').toBe(282); expect(line(taco.id)).toContain('Manufacturer: Power 278 hp'); expect(line(taco.id)).not.toContain('282');
    // the test of a car that was not quite this one says so: 8.3 s would look like a miss beside the 7.9 of the lighter one
    const rav = RECORDS.find(r => r.figures.testLb)!; expect(RECORDS.filter(r => r.figures.testLb)).toHaveLength(1); expect(line(rav.id)).toContain('. The car tested was a heavier version: 1694 kg. Road tests'); expect(line(rav.id, 'es')).toContain('. El auto probado era una versión más pesada: 1694 kg. Las pruebas');
    for (const r of RECORDS) for (const lang of ['en', 'es'] as const) {
      const v = of(r), f = r.figures, w = (k: string) => t(lang, k), under = Object.fromEntries(plain(sourceLine(v, lang)).split('. ').slice(1).filter(g => g.includes(': ') && !g.includes(w('spec.testedAt').split(':')[0])).map(g => { const [mark, all] = g.split(': '); return [mark, all.split(' · ')]; })), kg = Math.round(f.curbLb[0] * .45359237);
      expect(Object.values(under).flat(), r.id).toHaveLength(6); expect(sourceLine(v, lang), 'a figure stays on one line with its unit').not.toMatch(/\d (hp|kg|s)\b/); expect(v.marks.tyreRear, 'one mark for all four').toBe(v.marks.tyreFront);
      for (const [k, said] of [[r.power === 'electric' ? 'motorKw' : 'hp', `${w('spec.power')} ${r.power === 'electric' ? Math.round(r.figures.motorKw[0] / .7457) : r.figures.hp[0]} hp`], ['curbLb', `${w('spec.weight')} ${kg} kg`], ['gears', `${w('spec.gears')} ${f.gears[0].length}`], ['sixty', `0–60 mph ${f.sixty[0]} s`], ['quarter', `${w('slip.quarter')} ${f.quarter[0]} s`]] as const) expect(under[w('mark.' + v.marks[k])], `${r.id} ${k} ${lang}`).toContain(said);
      expect(under[w('mark.' + v.marks.tyreFront)].some(x => x.startsWith(`${w('spec.tyres')} ${f.tyreFront[0]}`) && x.endsWith(f.tyreRear[0])), r.id).toBe(true);
    }
  });
  it('for a researched car of another year: whose figures they are, and that they are an estimate', () => {
    const p = panelSpecOf({ make: 'Folkswagen', model: 'Golph GTI', year: 2016, bodyStyle: 'hatchback' }); expect(panelNote(p, 'en')).toBe('We only have figures for the 2024 model. Yours drives like that one, so take them as an estimate.');
    expect(panelNote(panelSpecOf({ make: 'Tezla', model: 'Modell 3', year: 2019, bodyStyle: 'sedan' }), 'es')).toContain('modelo 2024–2026'); expect(plain(sourceLine(resolveVehicle({ make: 'Folkswagen', model: 'Golph GTI', year: 2016, bodyStyle: 'hatchback' }), 'en'))).toBe('With its stock parts. Estimated: Power 241 hp · Weight 1423 kg · Gears 6 · Tires 235/35R19 · 0–60 mph 6.1 s · 1/4 mile 14.4 s. Road tests usually leave the first foot out of a quarter mile.');
  });
  it('says they are checked only when every one of them is', () => { const p = panelSpecOf({ make: 'Ford', model: 'Mustang', year: 2024, bodyStyle: 'sports' }); expect(panelNote({ ...p, unread: 1 }, 'en')).toContain(`${p.figures - 1} of ${p.figures} checked`); expect(panelNote({ ...p, unread: 0 }, 'en')).toBe('Worked out from figures checked at the source'); expect(RECORDS.every((r: VehicleRecord) => r.read.length < checkable(r).length)).toBe(true); });
});
