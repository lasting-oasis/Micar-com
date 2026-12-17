import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StudioFeature } from './StudioFeature';

describe('MiCar World entry', () => {
  for (const lang of ['en', 'es'] as const) {
    it('credits Tripo and defers the viewer until requested in ' + lang, () => {
      const markup = renderToStaticMarkup(createElement(StudioFeature, { lang }));
      expect(markup).toContain(lang === 'en' ? 'Studio sponsor' : 'Patrocinador de Studio');
      expect(markup).toContain('Tripo');
      expect(markup).toContain('href="https://www.tripo3d.ai/"');
      expect(markup).toContain('rel="sponsored noopener noreferrer"');
      expect(markup).toContain(lang === 'en' ? 'Open Studio' : 'Abrir Studio');
      expect(markup).toContain('aria-haspopup="dialog"');
      expect(markup).toContain('/studio/ronin.jpg');
      expect(markup).not.toContain('<iframe');
      expect(markup).not.toContain('.glb');
    });
  }
});
