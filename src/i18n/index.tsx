/**
 * A tiny, dependency-free i18n runtime for this example app.
 *
 * Deliberately not i18next: the app ships as a self-contained demo people clone
 * and read, so a ~120-line context beats a 40 KB dependency. It covers exactly
 * what the app needs — message lookup with `{placeholder}` substitution, a
 * persisted locale, `lang`/`dir` stamping on <html>, and memoized `Intl`
 * formatters for money, numbers and dates.
 *
 * Plurals: `t()` takes an optional `count`, and a message may carry
 * `|`-separated variants selected through `Intl.PluralRules`, e.g.
 *   "{count} item|{count} items"           (en: one|other)
 *   "{count} položka|{count} položky|{count} položek"  (cs: one|few|other)
 * The variant order is the locale's own CLDR category order, declared per
 * locale in `PLURAL_ORDER` so a translator never has to guess.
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
  LOCALES,
  dirFor,
  isLocaleTag,
  resolveLocale,
  type LocaleTag,
} from './locales';
import { MESSAGES, type MessageKey } from './messages';
import { tenantCurrency, tenantZone } from './ambient';
import { mountKey } from '../lib/mountKey';

/** The reader's language: this install's own (a later install's key carries its slug, `lib/mountKey.ts`). */
const STORAGE_KEY = mountKey('pos-locale');

/** CLDR cardinal categories, in the order translators write `|` variants. */
const PLURAL_ORDER: Record<LocaleTag, Intl.LDMLPluralRule[]> = {
  'en-US': ['one', 'other'],
  'de-DE': ['one', 'other'],
  'fr-FR': ['one', 'other'],
  'da-DK': ['one', 'other'],
  'cs-CZ': ['one', 'few', 'other'],
  'zh-CN': ['other'],
  'zh-TW': ['other'],
  'ar-EG': ['zero', 'one', 'two', 'few', 'many', 'other'],
};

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

export function setHostLocale(tag: string): void {
  if (!isLocaleTag(tag)) return; // an unknown tag leaves the till's own choice
  hostLocale = tag;
  applyLocale?.(tag);
}

function initialLocale(): LocaleTag {
  if (hostLocale !== null) return hostLocale;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (isLocaleTag(stored)) return stored;
  } catch {
    // Private mode / storage disabled — fall through to the browser's list.
  }
  return resolveLocale(navigator.languages ?? [navigator.language]);
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<LocaleTag>(initialLocale);
  const dir = dirFor(locale);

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
    el.setAttribute('lang', LOCALES[locale].tag);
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
    const bundle = MESSAGES[locale];
    const fallback = MESSAGES[DEFAULT_LOCALE];
    const pr = new Intl.PluralRules(locale);
    const nf = new Intl.NumberFormat(locale);

    const t: TFunction = (key, params, count) => {
      let raw = bundle[key] ?? fallback[key] ?? key;

      if (count !== undefined && raw.includes('|')) {
        const variants = raw.split('|');
        const order = PLURAL_ORDER[locale];
        const idx = order.indexOf(pr.select(count));
        raw = variants[idx === -1 ? variants.length - 1 : Math.min(idx, variants.length - 1)];
      }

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
      money: (v, currency = tenantCurrency()) =>
        new Intl.NumberFormat(locale, { style: 'currency', currency }).format(v),
      number: (n, opts) => (opts ? new Intl.NumberFormat(locale, opts).format(n) : nf.format(n)),
      /* The TENANT's clock when there is a tenant: a receipt prints the shop's
       * time, not the zone of whoever has the page open. `undefined` in the demo
       * keeps the reader's clock, which is all a demo has. */
      date: (d, opts) => new Intl.DateTimeFormat(locale, { timeZone: tenantZone(), ...opts }).format(d),
    };
  }, [locale, dir, setLocale]);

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

export { LOCALES, LOCALE_TAGS, DEFAULT_LOCALE, type LocaleTag } from './locales';
export type { MessageKey } from './messages';
