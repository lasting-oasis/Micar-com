/* What a panel says of a car, in the visitor's language: its line of figures, and what they are worth. A car without figures of its own is
   called a typical one of its body style and never by the engine its real namesake has; a researched one says that what it does here is
   worked out from print, how many of those figures somebody has looked up, and what the print said. The page only: the server answers in codes. */
import { sixtyText, specLine } from '../carSpecs';
import { t, type Lang } from '../i18n';
import type { CoreSource } from './core/model';
import type { PanelSpec, ResolvedVehicle } from './vehicle';
import { RECORDS, type FieldKey, type Mark, type VehicleRecord } from './vehicleRecords';

const styleWord = (p: Pick<PanelSpec, 'style' | 'power'>, lang: Lang): string => t(lang, `style.${p.power === 'electric' ? 'electric.' : ''}${p.style}`);
/** "5.0L V8 · 480 hp · 0–60 mph 4.8 s", or "Typical sedan · about 264 hp · 0–60 mph 5.8 s". */
export const panelLine = (p: PanelSpec, lang: Lang): string => p.kind === 'style' ? `${t(lang, 'spec.typical').replace('{style}', styleWord(p, lang))} · ${t(lang, 'spec.about').replace('{n}', String(p.hp))} · ${sixtyText(p)}`
  : specLine(p.power === 'electric' ? { ...p, engine: t(lang, 'engine.electric') } : p);
/** What the figures are worth, for a car they need saying of; '' for the others. */
export function panelNote(p: PanelSpec, lang: Lang): string {
  if (p.kind === 'style') return t(lang, 'spec.typicalNote').replace('{style}', styleWord(p, lang));
  if (p.kind !== 'record') return '';
  if (p.ofYears) return t(lang, 'spec.otherYear').replace('{years}', p.ofYears);
  return p.unread ? t(lang, 'spec.recorded').replace('{n}', String(p.figures - p.unread)).replace('{m}', String(p.figures)) : t(lang, 'spec.verified');
}
/** The same for a car on the new physics, whose figures come from elsewhere (core/model.ts); '' for a rental. */
export function coreNote(source: CoreSource, p: PanelSpec, lang: Lang): string {
  if (source === 'style') return t(lang, 'spec.typicalNote').replace('{style}', styleWord(p, lang));
  return source === 'rental' ? '' : t(lang, source === 'register' ? 'spec.register' : 'spec.published');
}
/** The figures a player reads most, as they were published, each on one line with its unit. The power of an electric car is printed in kilowatts, and said here in the panel's unit. */
const published = (rec: VehicleRecord): [word: string, field: FieldKey, figure: string][] => {
  const f = rec.figures, of = (n: number, unit: string) => `${n}\u00a0${unit}`;
  return [rec.power === 'electric' ? ['spec.power', 'motorKw', of(Math.round(rec.figures.motorKw[0] / .7457), 'hp')] : ['spec.power', 'hp', of(rec.figures.hp[0], 'hp')], ['spec.weight', 'curbLb', of(Math.round(f.curbLb[0] * .45359237), 'kg')],
    ['spec.gears', 'gears', String(f.gears[0].length)], ['spec.tyres', 'tyreFront', [...new Set([f.tyreFront[0], f.tyreRear[0]])].join(', ')], ['slip.z60', 'sixty', of(f.sixty[0], 's')], ['slip.quarter', 'quarter', of(f.quarter[0], 's')]];
};
/** Those figures under what each may be called (and what a reader who holds them against the ones above has to know of the test: which car it was, and where its clock starts): the maker's, measured, worked out or an estimate. They stand in the line themselves, because the numbers above it are what this car does here, with whatever is fitted to it. '' for a car that has no record. */
export function sourceLine(v: ResolvedVehicle, lang: Lang): string {
  const rec = RECORDS.find(r => r.id === v.recordId), under = new Map<Mark, string[]>(); if (!rec) return '';
  for (const [word, field, figure] of published(rec)) { const mark = v.marks[field] ?? 'estimated'; under.set(mark, [...under.get(mark) ?? [], `${t(lang, word)} ${figure}`]); }
  const lb = rec.figures.testLb?.[0];
  return [t(lang, 'spec.stock'), ...[...under].map(([mark, all]) => `${t(lang, 'mark.' + mark)}: ${all.join(' · ')}`), ...(lb ? [t(lang, 'spec.testedAt').replace('{n} ', Math.round(lb * .45359237) + '\u00a0')] : []), t(lang, 'spec.firstFoot')].join('. ');
}
