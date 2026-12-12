/**
 * A tiny, dependency-free i18n runtime for this example app.
 *
 * Deliberately not i18next: the app ships as a self-contained demo people clone
 * and read, so a ~200-line context beats a 40 KB dependency. It covers exactly
 * what the app needs — message lookup with `{placeholder}` substitution, a
 * persisted locale, `lang`/`dir` stamping on <html>, and memoized `Intl`
 * formatters for money, numbers and dates.
 *
 * Where a word comes from, first to last:
 *   1. the words people changed in Adminium for this language (`served.ts`,
 *      from Adminium 0.3.99), this side's parts only;
 *   2. the words this app ships in that language (`translations/`);
 *   3. English. A language the server added and nobody wrote a word of reads
 *      English throughout; a key is never shown.
 *
 * Plurals: `t()` takes an optional `count`, and a message may carry
 * `|`-separated variants selected through `Intl.PluralRules`, e.g.
 *   "{count} item|{count} items"                                   (en: one|other)
 *   "{count} položka|{count} položky|{count} položky|{count} položek"  (cs: one|few|many|other)
 * One form per plural category of the word's language, in CLDR's order (zero,
 * one, two, few, many, other), the categories being the ones `Intl` names for
 * that language — so any language the server offers writes its own forms, and a
 * word read in English takes English's.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import {
  DEFAULT_LOCALE,
  asTag,
  dirFor,
  isLocaleTag,
  isShippedTag,
  resolveLocale,
  type LocaleTag,
} from './locales';
import { LOCKED, MESSAGES, type MessageKey } from './messages';
import { changedNow, changedWords, NO_CHANGES, type ChangedWords } from './served';
import { tenantCurrency, tenantZone } from './ambient';
import { mountKey } from '../lib/mountKey';

/** The reader's language: this install's own (a later install's key carries its slug, `lib/mountKey.ts`). */
const STORAGE_KEY = mountKey('pos-locale');

/** CLDR's plural categories, in the order translators write `|` variants. */
const CLDR_ORDER: readonly Intl.LDMLPluralRule[] = ['zero', 'one', 'two', 'few', 'many', 'other'];

/** A language's plural categories in CLDR's order, as `Intl` names them; `other` alone for a tag it cannot read. */
export function pluralOrder(tag: string): Intl.LDMLPluralRule[] {
  try {
    const categories = new Intl.PluralRules(tag).resolvedOptions().pluralCategories;
    return CLDR_ORDER.filter((category) => categories.includes(category));
  } catch {
    return ['other'];
  }
}

/** The form of a `|` word for `count`, in the language the word is written in. */
export function pluralForm(raw: string, count: number, tag: string): string {
  const variants = raw.split('|');
  let category: Intl.LDMLPluralRule = 'other';
  try {
    category = new Intl.PluralRules(tag).select(count);
  } catch {
    // A tag Intl cannot read has one form.
  }
  const idx = pluralOrder(tag).indexOf(category);
  return variants[idx === -1 ? variants.length - 1 : Math.min(idx, variants.length - 1)]!;
}

/**
 * A word in one language: the changed word, the shipped one, else English, and the language it is written in (its
 * plural forms are that language's). A locked key takes no change in a language the app ships.
 */
export function lookUp(key: string, tag: LocaleTag, changed: Readonly<Record<string, string>>): { raw: string; tag: LocaleTag } | null {
  const edited = LOCKED.has(key) && isShippedTag(tag) ? undefined : changed[key];
  if (edited !== undefined && edited !== '') return { raw: edited, tag };
  const own = isShippedTag(tag) ? (MESSAGES[tag] as Readonly<Record<string, string>>)[key] : undefined;
  if (own !== undefined && own !== '') return { raw: own, tag };
  const english = (MESSAGES[DEFAULT_LOCALE] as Readonly<Record<string, string>>)[key];
  return english === undefined ? null : { raw: english, tag: DEFAULT_LOCALE };
}

export type TFunction = (
  key: MessageKey,
  params?: Record<string, string | number>,
  count?: number,
) => string;

interface I18nValue {
  locale: LocaleTag;
  dir: 'ltr' | 'rtl';
  setLocale: (t: LocaleTag) => void;
  t: TFunction;
  /**
   * The legal kit's words written in Adminium for this language (by the kit's ids), for `kitSetIn`: empty in the
   * kit's own languages, where its words are locked, and wherever nobody wrote any.
   */
  legal: Readonly<Record<string, string>>;
  /** Currency is a property of the money, not of the reader's language. */
  money: (minorOrMajor: number, currency?: string) => string;
  number: (n: number, opts?: Intl.NumberFormatOptions) => string;
  date: (d: Date | number, opts?: Intl.DateTimeFormatOptions) => string;
}

const I18nContext = createContext<I18nValue | null>(null);

/**
 * The locale the Adminium host frame pushed, and the live setter that applies
 * it.
 *
 * Module scope because it arrives from the embed bridge BEFORE React mounts —
 * the dashboard hands its locale over during the handshake — and again later
 * when an operator switches language there. Neither is persisted: the host's
 * language is the host's setting, and writing it here would leave the till
 * stuck in it once opened on its own.
 */
let hostLocale: LocaleTag | null = null;
let applyLocale: ((next: LocaleTag) => void) | null = null;

/**
 * The host's language. One the page offers is taken — the eight it ships, or one the server added and names in
 * its config (`languages`) — written as `de-DE` whatever spelling the host used; any other leaves the till's own.
 */
export function setHostLocale(tag: string): void {
  const offered = asTag(tag);
  if (offered === null || !isLocaleTag(offered)) return; // a language the page does not offer leaves the till's own choice
  hostLocale = offered;
  applyLocale?.(offered);
}

/** The language the page opens in: the host's, the reader's last choice, else the browser's best offered match. */
export function initialLocale(): LocaleTag {
  if (hostLocale !== null) return hostLocale;
  try {
    const stored = asTag(localStorage.getItem(STORAGE_KEY));
    if (isLocaleTag(stored)) return stored;
  } catch {
    // Private mode / storage disabled — fall through to the browser's list.
  }
  return resolveLocale(navigator.languages ?? [navigator.language]);
}

/** Reads the changed words of the language the page opens in, so the first frame already shows them. Never throws. */
export async function preloadChangedWords(): Promise<void> {
  await changedWords(initialLocale());
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<LocaleTag>(initialLocale);
  const dir = dirFor(locale);
  // The changed words, kept with the language they are for: a switch never shows another language's.
  const [changed, setChanged] = useState<{ tag: LocaleTag; words: ChangedWords }>(() => ({ tag: locale, words: changedNow(locale) ?? NO_CHANGES }));

  useEffect(() => {
    let live = true;
    void changedWords(locale).then((words) => {
      if (live) setChanged((was) => (was.tag === locale && was.words === words ? was : { tag: locale, words }));
    });
    return () => {
      live = false;
    };
  }, [locale]);

  // Register the un-persisted setter for `setHostLocale`, so a language switch
  // in the dashboard re-renders this frame live rather than on the next load.
  useEffect(() => {
    applyLocale = setLocaleState;
    // A host locale that arrived after the first render picked its locale, but
    // before this effect registered the setter, would otherwise be lost.
    if (hostLocale !== null) setLocaleState(hostLocale);
    return () => {
      applyLocale = null;
    };
  }, []);

  // Stamp <html> so CSS logical properties resolve and screen readers announce
  // the right language. This is the single switch that turns RTL on.
  useEffect(() => {
    const el = document.documentElement;
    el.setAttribute('lang', locale);
    el.setAttribute('dir', dir);
  }, [locale, dir]);

  const setLocale = useCallback((next: LocaleTag) => {
    setLocaleState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Not being able to remember the choice is not a reason to refuse it.
    }
  }, []);

  const value = useMemo<I18nValue>(() => {
    const words = changed.tag === locale ? changed.words : NO_CHANGES;
    const nf = new Intl.NumberFormat(locale);

    const t: TFunction = (key, params, count) => {
      const found = lookUp(key, locale, words.screens);
      // Every key is typed off the English, so `found` is never null for one; a key built at run time that names no
      // word says nothing rather than show itself.
      let raw = found?.raw ?? '';

      if (count !== undefined && found !== null && raw.includes('|')) raw = pluralForm(raw, count, found.tag);

      const all = count === undefined ? params : { count, ...params };
      if (!all) return raw;
      return raw.replace(/\{(\w+)\}/g, (m: string, name: string) =>
        name in all ? String(all[name as keyof typeof all]) : m,
      );
    };

    return {
      locale,
      dir,
      setLocale,
      t,
      legal: words.legal,
      money: (v, currency = tenantCurrency()) =>
        new Intl.NumberFormat(locale, { style: 'currency', currency }).format(v),
      number: (n, opts) => (opts ? new Intl.NumberFormat(locale, opts).format(n) : nf.format(n)),
      /* The TENANT's clock when there is a tenant: a receipt prints the shop's
       * time, not the zone of whoever has the page open. `undefined` in the demo
       * keeps the reader's clock, which is all a demo has. */
      date: (d, opts) => new Intl.DateTimeFormat(locale, { timeZone: tenantZone(), ...opts }).format(d),
    };
  }, [locale, dir, setLocale, changed]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (ctx === null) throw new Error('useI18n must be used inside <I18nProvider>');
  return ctx;
}

/** Shorthand for the common case. */
export function useT(): TFunction {
  return useI18n().t;
}

export { LOCALES, LOCALE_TAGS, DEFAULT_LOCALE, nativeName, offeredTags, type LocaleTag, type ShippedTag } from './locales';
export type { MessageKey } from './messages';
