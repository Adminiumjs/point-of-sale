/**
 * POINTS TO CHECK: what this app decided for every shop that runs it, where the law or the tax office may ask
 * something else of one of them. Adminium lists them for the owner in Studio, beside the legal texts, each until
 * somebody marks it as checked. Nothing is blocked while one is open.
 *
 * Not customers' points: those (`points.*`, `state/memberPoints.ts`) are what a guest collects and swaps.
 *
 * The words are in `points-to-check.json`, in the eight languages. They are product research, not legal advice.
 * `manifest.json` is kept by hand and holds the same block as `points`; the test beside this file holds the two equal.
 * When a text here changes, raise its point's `rev`: a mark is for the words somebody read. A key is never used again
 * for another matter.
 */
import type { ShippedTag } from '../i18n/locales';

import FILE from './points-to-check.json' with { type: 'json' };

export type InEveryLanguage = Record<ShippedTag, string>;

export interface PointToCheck {
  key: string;
  rev: number;
  ask: 'lawyer' | 'tax';
  /** ISO codes, or "EU"; none: everywhere. */
  countries?: string[];
  /** What it is about, for the links beside it: a legal text, words of the app, an e-mail, a setting. */
  where?: string[];
  title: InEveryLanguage;
  does: InEveryLanguage;
  why: InEveryLanguage;
  choice: InEveryLanguage;
}

/** The manifest's `points` block: where a better wording is suggested, and the list. The till keeps no country, so Adminium shows every point with the countries it is for. */
export const POINTS_TO_CHECK = FILE as { repository: string; list: PointToCheck[] };
