/**
 * What this install still needs of its legal texts, as Adminium reads it out for a member of staff
 * (`GET /api/v1/legal/apps/pos`, 0.3.89+): the needed kinds with no published text, whether nothing names the
 * business, whether the earlier texts could not be copied. Read only on a hosted till, through its own session; the
 * demo and an older Adminium read none, and the Guest pages screen then draws no lines.
 */
import { kitSetIn, LEGAL_NEED_WORDS, legalNeedLines, type LegalNeedLines, type LegalNeedsFacts } from '@adminiumjs/legal-kit';

let reader: (() => Promise<LegalNeedsFacts | null>) | null = null;

/** The hosted till's way to ask (`main.tsx`), set once its session is up. */
export function setLegalNeedsReader(read: () => Promise<LegalNeedsFacts | null>): void {
  reader = read;
}

/** The needs, or null: no reader, a refusal, an Adminium that reads none out. */
export async function readLegalNeeds(): Promise<LegalNeedsFacts | null> {
  if (reader === null) return null;
  try {
    return await reader();
  } catch {
    return null;
  }
}

/** Adminium's answer, as the till takes it: only a list of kinds it can read. */
export function needsOf(reply: unknown): LegalNeedsFacts | null {
  const data = (reply as { data?: { reads?: unknown; needs?: unknown } } | null)?.data;
  const needs = data?.needs as { missing?: unknown; identityMissing?: unknown; importFailed?: unknown } | null | undefined;
  if (needs === null || needs === undefined || !Array.isArray(needs.missing)) return null;
  return {
    missing: needs.missing.filter((k): k is string => typeof k === 'string'),
    identityMissing: needs.identityMissing === true,
    importFailed: needs.importFailed === true,
  };
}

/**
 * The lines to show for the needs, in the reader's language: the kit's own words in a language it ships (they are
 * locked there), and in one the server added the kit's English under the words written there (`written`, the
 * server's `_words/legal`, by the kit's ids). Null when nothing is needed.
 */
export function needLines(needs: LegalNeedsFacts | null | undefined, tag: string, written: Readonly<Record<string, string>> = {}): LegalNeedLines | null {
  // The kit says which lines and in what order; its words for this language are laid over them.
  const shape = legalNeedLines(needs, 'en-US');
  if (shape === null) return null;
  const words = kitSetIn(LEGAL_NEED_WORDS, 'needs', tag, written);
  return { title: words.title, where: words.where, lines: shape.lines.map((line) => ({ key: line.key, text: words[line.key] })) };
}
