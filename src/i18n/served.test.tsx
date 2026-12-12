/**
 * The words people changed in Adminium, read over the app's own.
 *
 * A side's config names where the changed words are and which languages the
 * server offers. The till then takes those languages (a language the server
 * added included, which the host's language may now name), reads the changed
 * words of this side's parts once per language, lays them over the shipped
 * ones, falls back to English for a word nobody wrote, and never shows a key.
 * Plural forms are the language's own, as `Intl` names them. Nothing named,
 * nothing changes and nothing is asked. Rendered to static markup (this suite
 * runs in node), so the words are read before the first frame, as the start-up
 * reads them.
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { needLines } from '../data/legalNeeds';
import { wordingOf } from '../state/texts';
import { I18nProvider, initialLocale, lookUp, pluralForm, pluralOrder, setHostLocale, useI18n } from './index';
import { isLocaleTag, nativeName, offeredTags, resolveLocale } from './locales';
import { changedWords, partsOfSide, servedLanguages, setServedWords } from './served';

const SWAHILI = { tag: 'sw-KE', name: 'Kiswahili', dir: 'ltr', plurals: ['one', 'other'] };
const ENGLISH = { tag: 'en-US', name: 'English (US)', dir: 'ltr', plurals: ['one', 'other'] };
const NEEDS = { missing: ['privacy'], identityMissing: true, importFailed: false };

/** A server answering `_words/<part>/<tag>.json` from a table, counting what it was asked. */
function server(table: Record<string, Record<string, string>>) {
  const asked: string[] = [];
  const fetchImpl = vi.fn(async (url: string | URL | Request) => {
    const at = String(url);
    asked.push(at);
    const m = /_words\/([a-z]+)\/([^/?]+)\.json/.exec(at);
    const words = m === null ? undefined : table[`${m[1]}/${decodeURIComponent(m[2]!)}`];
    return words === undefined ? new Response('<!doctype html>', { status: 404 }) : Response.json(words);
  }) as unknown as typeof fetch;
  return { fetchImpl, asked };
}

afterEach(() => {
  setServedWords(null);
  setHostLocale('en-US');
  vi.unstubAllGlobals();
});

describe('the config', () => {
  it('names nothing on an older server: the app’s own eight languages, no words asked', async () => {
    setServedWords({ appName: 'Daybreak' });
    expect(servedLanguages()).toBeNull();
    expect(offeredTags()).toEqual(['en-US', 'de-DE', 'fr-FR', 'cs-CZ', 'da-DK', 'zh-CN', 'zh-TW', 'ar-EG']);
    const { fetchImpl, asked } = server({});
    expect(await changedWords('de-DE', { side: 'staff', fetchImpl })).toEqual({ screens: {}, legal: {} });
    expect(asked).toEqual([]);
  });

  it('offers the server’s languages in its order, with its name and direction, and drops a broken entry', () => {
    setServedWords({ languages: [ENGLISH, { tag: 'sw_KE', name: 'Kiswahili', dir: 'ltr', plurals: ['one', 'other'] }, { tag: 7 }, { tag: 'de-DE', name: 'Deutsch' }, { tag: 'sw-KE' }] });
    expect(offeredTags()).toEqual(['en-US', 'sw-KE', 'de-DE']);
    expect(nativeName('sw-KE')).toBe('Kiswahili');
    expect(isLocaleTag('sw-KE')).toBe(true);
    expect(isLocaleTag('fr-FR')).toBe(false);
    expect(resolveLocale(['sw'])).toBe('sw-KE');
    expect(resolveLocale(['fr-FR'])).toBe('en-US');
  });

  it('serves the till its staff and shared parts, the guests’ pages their customer and shared parts', () => {
    expect(partsOfSide('staff')).toEqual(['staff', 'shared']);
    expect(partsOfSide('customer')).toEqual(['customer', 'shared']);
    expect(partsOfSide(null)).toEqual([]);
  });

  it('asks each part of a language once, with the version, and takes a failed ask as no change', async () => {
    setServedWords({ translations: { v: 4, base: '/apps/pos/customer/_words' } }, 'customer');
    const { fetchImpl, asked } = server({ 'customer/de-DE': { 'guest.bookTitle': 'Einen Tisch buchen' }, 'legal/de-DE': { 'needs.title': 'ignored by the kit' } });
    const first = await changedWords('de-DE', { fetchImpl });
    const again = await changedWords('de-DE', { fetchImpl });
    expect(again).toBe(first);
    expect(first.screens).toEqual({ 'guest.bookTitle': 'Einen Tisch buchen' });
    expect(asked.sort()).toEqual([
      '/apps/pos/customer/_words/customer/de-DE.json?v=4',
      '/apps/pos/customer/_words/legal/de-DE.json?v=4',
      '/apps/pos/customer/_words/shared/de-DE.json?v=4',
    ]);
  });

  it('keeps the words already read when the till reads its config again for a token', async () => {
    const doc = { translations: { v: 2, base: '/apps/pos/staff/_words/' } };
    setServedWords(doc, 'staff');
    const { fetchImpl, asked } = server({ 'staff/de-DE': { 'common.cancel': 'Lassen' } });
    const first = await changedWords('de-DE', { fetchImpl });
    setServedWords(doc, 'staff');
    expect(await changedWords('de-DE', { fetchImpl })).toBe(first);
    expect(asked).toHaveLength(3);
  });
});

describe('a word', () => {
  it('is the changed word, else the shipped one, else English, and never the key', () => {
    expect(lookUp('common.cancel', 'de-DE', { 'common.cancel': 'Lassen' })).toEqual({ raw: 'Lassen', tag: 'de-DE' });
    expect(lookUp('common.cancel', 'de-DE', {})).toEqual({ raw: 'Abbrechen', tag: 'de-DE' });
    expect(lookUp('common.cancel', 'sw-KE', {})).toEqual({ raw: 'Cancel', tag: 'en-US' });
    expect(lookUp('common.cancel', 'sw-KE', { 'common.cancel': 'Ghairi' })).toEqual({ raw: 'Ghairi', tag: 'sw-KE' });
    expect(lookUp('no.such.key', 'de-DE', {})).toBeNull();
  });

  it('keeps the texts box’s lines as shipped in the app’s languages, so the yes the till records is in the words shown', () => {
    const changed = { 'guest.textsLabel': 'SMS bitte', 'guest.textsSub': 'Immer.' };
    expect(lookUp('guest.textsLabel', 'de-DE', changed)?.raw).toBe('SMS zu meinem Tisch oder meiner Abholung');
    expect(lookUp('guest.textsSub', 'de-DE', changed)?.raw).toBe('Eine Erinnerung an Ihren Tisch oder eine Nachricht, wenn Ihre Bestellung bereit ist.');
    // In a language the server added, what was written there is what the guest reads, and what the yes is recorded with.
    expect(wordingOf(lookUp('guest.textsLabel', 'sw-KE', { 'guest.textsLabel': 'Nitumie SMS' })!.raw, lookUp('guest.textsSub', 'sw-KE', {})!.raw, 'sw-KE')).toBe('Nitumie SMS. A reminder for your table, or word that your order is ready.');
  });

  it('takes the plural forms of the language it is written in, for any tag', () => {
    expect(pluralOrder('fr-FR')).toEqual(['one', 'many', 'other']);
    expect(pluralOrder('cs-CZ')).toEqual(['one', 'few', 'many', 'other']);
    expect(pluralOrder('sw-KE')).toEqual(['one', 'other']);
    expect(pluralOrder('not a tag')).toEqual(['other']);
    expect(pluralForm('{count} kitu|{count} vitu', 1, 'sw-KE')).toBe('{count} kitu');
    expect(pluralForm('{count} kitu|{count} vitu', 3, 'sw-KE')).toBe('{count} vitu');
    expect(pluralForm('{n} kus|{n} kusy|{n} kusu|{n} kusů', 1.5, 'cs-CZ')).toBe('{n} kusu');
  });
});

describe('the legal lines', () => {
  it('stay the kit’s own in its languages, and in an added language read the written words over English', () => {
    const german = needLines(NEEDS, 'de-DE');
    expect(needLines(NEEDS, 'de-DE', { 'needs.title': 'Rechtstexte' })).toEqual(german);
    expect(german?.lines.map((line) => line.key)).toEqual(['privacy', 'identity']);
    expect(needLines(NEEDS, 'sw-KE')).toEqual(needLines(NEEDS, 'en-US'));
    expect(needLines(NEEDS, 'sw-KE', { 'needs.title': 'Maandishi ya kisheria' })?.title).toBe('Maandishi ya kisheria');
    expect(needLines(null, 'sw-KE')).toBeNull();
  });
});

describe('the till', () => {
  function Probe() {
    const seen = useI18n();
    return (
      <p data-locale={seen.locale} data-dir={seen.dir}>
        {seen.t('common.cancel')}|{seen.t('common.close')}|{seen.t('common.itemsCount', undefined, 2)}|{needLines(NEEDS, seen.locale, seen.legal)?.title}
      </p>
    );
  }

  it('opens in a language the server added, its changed words over English, and the legal kit’s written words', async () => {
    const { fetchImpl } = server({ 'shared/sw-KE': { 'common.itemsCount': '{count} kitu|{count} vitu' }, 'staff/sw-KE': { 'common.cancel': 'Ghairi' }, 'legal/sw-KE': { 'needs.title': 'Maandishi ya kisheria' } });
    vi.stubGlobal('fetch', fetchImpl);
    setServedWords({ translations: { v: 1, base: '/_words/' }, languages: [ENGLISH, { ...SWAHILI, dir: 'rtl' }] }, 'staff');
    setHostLocale('sw_KE');
    expect(initialLocale()).toBe('sw-KE');
    await changedWords('sw-KE');
    const html = renderToStaticMarkup(<I18nProvider><Probe /></I18nProvider>);
    expect(html).toContain('data-locale="sw-KE"');
    expect(html).toContain('data-dir="rtl"');
    // A word nobody wrote in Swahili is the English, never its key.
    expect(html).toContain('Ghairi|Close|2 vitu|Maandishi ya kisheria');
  });

  it('leaves the till’s own language for a host language the server does not offer', () => {
    setServedWords({ languages: [ENGLISH, SWAHILI] }, 'staff');
    setHostLocale('sw-KE');
    setHostLocale('pl-PL');
    expect(initialLocale()).toBe('sw-KE');
  });
});
