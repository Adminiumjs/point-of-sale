/**
 * THE "GUEST PAGES" SCREEN'S PACKAGE BANNER (N14): nothing when no package is worn; the café's own package with
 * Studio's Skins for whoever may open it; the server's admin's choice for every café.
 *
 * Rendered to static markup (this suite runs in node).
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { I18nProvider } from '../i18n';
import type { SkinPackage } from '../data/skinPackage';
import { PackageBanner } from './GuestLook';

const banner = (pkg: SkinPackage | null, studio: boolean) =>
  renderToStaticMarkup(
    <I18nProvider>
      <PackageBanner pkg={pkg} studio={studio} />
    </I18nProvider>,
  );
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ').trim();

describe('the package banner', () => {
  it('says nothing when no package is worn', () => {
    expect(banner(null, true)).toBe('');
  });

  it('names the café’s own package and where it is chosen, with Studio’s Skins only for whoever may open it', () => {
    const open = banner({ name: 'Fernlight', server: false }, true);
    expect(open).toContain('data-part="skin-package"');
    expect(text(open)).toContain('Your own skin package is worn over the look picked here: Fernlight. Its layout is the package’s; your colours and corners still apply, and its own faces stay. It is chosen in Studio › Skins.');
    expect(open).toMatch(/<a href="\/studio\/add-ons#skins" target="_blank" rel="noopener"[^>]*>/);
    expect(text(open)).toContain('Open Studio › Skins');

    const shut = banner({ name: 'Fernlight', server: false }, false);
    expect(text(shut)).toContain('Your own skin package is worn over the look picked here: Fernlight.');
    expect(shut).not.toContain('<a ');
  });

  it('says when the server’s admin chose it for every café', () => {
    const html = banner({ name: 'Fernlight', server: true }, false);
    expect(text(html)).toContain('Fernlight was chosen by the server’s admin for every café, over the look picked here. Its layout is the package’s; your colours and corners still apply. Only someone who manages Studio can change it.');
    expect(html).not.toContain('<a ');
    expect(banner({ name: 'Fernlight', server: true }, true)).toContain('href="/studio/add-ons#skins"');
  });
});
