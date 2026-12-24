import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Card, takesFocus } from './Card';

const src = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8');

describe('a card of the driving layer', () => {
  it('is a dialog with a name, that can take the focus and is not a stop of the Tab key', () => {
    const html = renderToStaticMarkup(createElement(Card, { name: 'Paused', className: 'p-4', children: 'Resume' }));
    for (const a of ['data-menu', 'role="dialog"', 'aria-label="Paused"', 'tabindex="-1"', 'class="outline-none p-4"']) expect(html).toContain(a);
    expect(html).not.toContain('aria-modal'); expect(renderToStaticMarkup(createElement(Card, { name: '', modal: true, className: '', children: null }))).toContain('aria-modal="true"');
  });
  it('takes the focus as it comes up, but not from a message being typed nor from a card over it; one opened over another card does', () => {
    const at = (inMenu: boolean) => ({ closest: () => inMenu ? {} : null }) as unknown as Element, root = (has: boolean) => ({ contains: () => has }) as unknown as Element;
    expect([takesFocus(null, root(false), false), takesFocus(at(false), root(false), false), takesFocus(at(true), root(false), false)]).toEqual([true, true, false]);
    expect([takesFocus(null, root(false), true), takesFocus(at(true), root(false), true)]).toEqual([true, true]);
    expect([takesFocus(at(true), root(true), true), takesFocus(at(true), root(true), false)]).toEqual([false, false]); // one of its own buttons has it already
  });
  it('one opened over the pause menu is modal too, and takes the focus: Safari and Chrome on a Mac tell a screen reader of nothing but the modal card that has it', () => {
    const over = (f: string) => [...src(f).matchAll(/<Card over modal ([^>]*)>/g)].map(m => m[1]);
    expect(over('../strip/AccountPanel.tsx')).toEqual([expect.stringContaining("name={t(lang, 'strip.account')}")]);
    expect(over('../strip/ReplacePrompt.tsx')).toEqual([expect.stringMatching(/role="alertdialog" name=\{t\(lang, 'strip\.replaceTitle'\)\}/)]);
    const options = src('./OptionsPanel.tsx'); expect(options).toMatch(/role="dialog" aria-modal="true"/); expect(options).toMatch(/root\.current\?\.focus\(/);
    expect(renderToStaticMarkup(createElement(Card, { name: 'Sure?', over: true, modal: true, role: 'alertdialog', className: '', children: null }))).toMatch(/role="alertdialog" aria-modal="true" aria-label="Sure\?"/);
  });
  it('and every one of them is told to a screen reader so: the pause and the results had neither role nor name', () => {
    const cards: string[] = [];
    for (const f of ['./DriveLayer.tsx', '../strip/Challenge.tsx', '../strip/QuickRace.tsx', '../strip/AccountPanel.tsx', '../strip/ReplacePrompt.tsx', './OptionsPanel.tsx']) for (const m of src(f).matchAll(/<(\w+)((?:[^<>]|=>|<=|>=)*?\bdata-menu\b(?:[^<>]|=>)*)>/g)) if (!/role="(alert)?dialog"/.test(m[2]) || !/aria-label=/.test(m[2])) cards.push(f + ': ' + m[2].trim().slice(0, 60));
    expect(cards).toEqual([]);
    const layer = src('./DriveLayer.tsx'); expect(layer).toMatch(/<Card modal name=\{\[results\.title, results\.sub\]/); expect(layer).toMatch(/<Card modal name=\{t\(lang, 'pause\.title'\)\}/);
  });
});
