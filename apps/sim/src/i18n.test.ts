import { afterEach, describe, expect, it, vi } from 'vitest';

/** the module as a page loads it, with the language stored on the device (null: none yet) */
const load = async (stored: string | null) => {
  const kept = new Map(stored ? [['cds_lang', stored]] : []), html = { lang: 'en' }, told: string[] = [];
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } });
  vi.stubGlobal('document', { documentElement: html }); vi.stubGlobal('window', { dispatchEvent: (e: Event) => { told.push(e.type + ' ' + html.lang); } });
  vi.resetModules(); return { html, told, i18n: await import('./i18n') };
};

describe('the page says which language it is in (a screen reader picks its voice by it, a browser its offer to translate)', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
  it('from the start, as it was left on this device', async () => {
    expect((await load('es')).html.lang).toBe('es'); expect((await load(null)).html.lang).toBe('en');
  });
  it('and when it is changed, before anything is drawn in the new one', async () => {
    const { html, told, i18n } = await load(null); i18n.setLang('es'); expect(html.lang).toBe('es'); i18n.setLang('en'); expect(html.lang).toBe('en');
    expect(told).toEqual(['micar-langchange es', 'micar-langchange en']);
  });
  it('and where there is no page (the server, a test) nothing breaks', async () => {
    vi.resetModules(); const { getLang, t } = await import('./i18n'); expect(getLang()).toBe('en'); expect(t('es', 'act.pause')).toBe('pausa');
  });
});
