/**
 * The café's legal texts on the guests' pages (product research, not legal advice).
 *
 *   - THE TEXTS are the café's own, kept by Adminium for this install (0.3.86+), written by the owner in Studio ›
 *     Legal texts and published as numbered versions: a legal notice and a privacy notice. Nothing on these pages is
 *     paid (a free table booking, a gift card's balance), so there are no terms, no withdrawal text and no "Cancel a
 *     contract" (plan 84 §4).
 *   - THE LEGAL NOTICE adds the business as Adminium serves it (its name, address, phone; whatever else the owner
 *     wrote in Studio: representative, e-mail, VAT number, register).
 *   - THE BAND, after the footer on every guest page and never in a slot, links only the pages the café has written
 *     (Studio tells the owner what is missing). Nothing to link: no band at all.
 *   - THE BOOKING FORM'S PRIVACY LINE, above "Confirm booking": what the name and mobile are for, and the privacy
 *     notice when it is written (GDPR Art. 13).
 *
 * Any failure reads as none: an install on an older Adminium, or one that keeps no texts, draws no band and no page.
 */
import { LOCALES as KIT_LOCALES, labels, parse, type Block, type Locale } from "@adminiumjs/legal-kit";
import type { PublicClient, PublicLegalIdentity } from "@adminiumjs/public-client";

import { locale } from "../i18n/ambient.ts";

/** The kinds of text the café writes. */
export const LEGAL_KINDS = ["legal_notice", "privacy"] as const;
export type LegalKind = (typeof LEGAL_KINDS)[number];

/** The business the texts name, as Adminium serves it (every field optional). */
export type LegalIdentity = PublicLegalIdentity;

export interface LegalTexts {
  /** The newest published version's number; null while nothing is published. */
  version: number | null;
  /** Each text the café wrote, by kind (an empty one is not there). */
  texts: Partial<Record<LegalKind, string>>;
  identity: LegalIdentity | null;
}

export const NO_LEGAL: LegalTexts = { version: null, texts: {}, identity: null };

/** This install's texts, or none for any failure. */
export async function readLegal(client: Pick<PublicClient, "legal">): Promise<LegalTexts> {
  try {
    const read = await client.legal();
    const texts: Partial<Record<LegalKind, string>> = {};
    for (const kind of LEGAL_KINDS) {
      const body = read.texts[kind]?.body ?? "";
      if (body.trim() !== "") texts[kind] = body;
    }
    return { version: read.version, texts, identity: read.identity };
  } catch {
    return NO_LEGAL;
  }
}

/** A legal page's address after `legal/`, and the route id a skin's link names it by. */
export const LEGAL_PAGES = ["legal-notice", "privacy"] as const;
export type LegalPage = (typeof LEGAL_PAGES)[number];

/** The kind of text each page shows. */
export const KIND_OF: Record<LegalPage, LegalKind> = { "legal-notice": "legal_notice", privacy: "privacy" };

export const isLegalPage = (page: unknown): page is LegalPage => typeof page === "string" && (LEGAL_PAGES as readonly string[]).includes(page);

/** Where a legal page is, under the guests' mount. */
export const legalPath = (page: LegalPage): string => `legal/${page}`;

const LABEL_OF = { "legal-notice": "legalNotice", privacy: "privacy" } as const;

/** The page's language as the kit knows it (one of the eight; else US English). */
export const kitLocale = (): Locale => ((KIT_LOCALES as readonly string[]).includes(locale()) ? locale() : "en-US") as Locale;

/** A page's name, in the reader's language: the same words as Adminium's Studio (the legal kit's). */
export function pageName(page: LegalPage): string {
  const words = labels(LABEL_OF[page]);
  return words[kitLocale()] ?? words["en-US"];
}

/** Whether the café wrote the text a page shows. */
export const written = (legal: LegalTexts | null | undefined, page: LegalPage): boolean => ((legal ?? NO_LEGAL).texts[KIND_OF[page]] ?? "").trim() !== "";

/** One link of the band. */
export interface BandLink {
  to: LegalPage;
  label: string;
}

/** The band's links, in its order: each page only once it is written. */
export function bandLinks(legal: LegalTexts | null | undefined): BandLink[] {
  return LEGAL_PAGES.filter((page) => written(legal, page)).map((page) => ({ to: page, label: pageName(page) }));
}

/** A page's text as the small Markdown's blocks (text only, never markup); none when not written. */
export function blocksOf(legal: LegalTexts | null | undefined, page: LegalPage): Block[] {
  const body = (legal ?? NO_LEGAL).texts[KIND_OF[page]] ?? "";
  return body.trim() === "" ? [] : parse(body);
}
