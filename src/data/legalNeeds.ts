/**
 * What this install still needs of its legal texts, as Adminium reads it out for a member of staff
 * (`GET /api/v1/legal/apps/pos`, 0.3.89+): the needed kinds with no published text, whether nothing names the
 * business, whether the earlier texts could not be copied. Read only on a hosted till, through its own session; the
 * demo and an older Adminium read none, and the Guest pages screen then draws no lines.
 */
import type { LegalNeedsFacts } from '@adminiumjs/legal-kit';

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
