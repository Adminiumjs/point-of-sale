import { describe, expect, it } from 'vitest';

import { DEMO_LEGAL } from './demoPort';
import { bandLinks, blocksOf, NO_LEGAL, readLegal, written } from './legal';
import { useGuests } from './store';

describe("the café's legal texts on the guests' pages", () => {
  it('reads the texts Adminium keeps, leaving out an empty one, and reads none on any failure', async () => {
    const read = await readLegal({
      legal: async () => ({ version: 3, publishedAt: '2026-07-01T00:00:00Z', texts: { legal_notice: { body: '## Us', source: 'own' }, privacy: { body: '  ', source: 'own' }, terms: { body: 'x', source: 'own' } }, identity: { name: 'Daybreak' } }),
    });
    // Terms are not a kind the café writes: nothing on these pages is paid.
    expect(read).toEqual({ version: 3, texts: { legal_notice: '## Us' }, identity: { name: 'Daybreak' } });
    expect(await readLegal({ legal: async () => Promise.reject(new Error('404')) })).toEqual(NO_LEGAL);
  });

  it('links in the band only the pages written, the legal notice first', () => {
    expect(bandLinks(null)).toEqual([]);
    expect(bandLinks(NO_LEGAL)).toEqual([]);
    expect(bandLinks(DEMO_LEGAL).map((l) => l.to)).toEqual(['legal-notice', 'privacy']);
    expect(bandLinks({ ...DEMO_LEGAL, texts: { privacy: 'x' } }).map((l) => l.to)).toEqual(['privacy']);
    expect(written(DEMO_LEGAL, 'privacy')).toBe(true);
  });

  it('draws a text as the small Markdown, as text', () => {
    const blocks = blocksOf({ ...NO_LEGAL, texts: { privacy: '## Kept\n\nYour <b>name</b>.' } }, 'privacy');
    expect(blocks.map((b) => b.kind)).toEqual(['heading', 'para']);
    expect(JSON.stringify(blocks)).toContain('<b>name</b>');
    expect(blocksOf(NO_LEGAL, 'privacy')).toEqual([]);
  });

  it('opens a legal page over the page, and closes it when the guest goes to another page', () => {
    useGuests.setState({ view: 'book', legalPage: null });
    useGuests.getState().openLegal('privacy');
    expect(useGuests.getState().legalPage).toBe('privacy');
    useGuests.getState().setView('manage');
    expect([useGuests.getState().view, useGuests.getState().legalPage]).toEqual(['manage', null]);
  });
});
