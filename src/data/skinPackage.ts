/**
 * THE SKIN PACKAGE THE GUESTS' PAGES WEAR, AS THE TILL'S "GUEST PAGES" SCREEN SAYS IT.
 *
 * A café's own skin package is chosen in Adminium Studio › Skins, never on the till: the screen only says that one
 * is worn over the look picked here, and by whom it was chosen. Two reads, both in the hosted build only:
 *
 *   - `readSkinPackage`: the same install's customer `surface-config.json` (`…/staff/` → `…/customer/`), whose
 *     `skin` entry is the package the guests' pages wear now. `set: "server"` is the server's admin choosing it for
 *     every café on the server (Studio's every-install switch); the name is the package's own (`skin.json`'s
 *     `name`), else its key.
 *   - `mayOpenStudio`: whether this person may open Studio's Skins (`GET /api/v1/bootstrap`'s `systemActions`
 *     holds `manifests.manage`). Discovery only: Studio refuses anyone else on its own.
 *
 * Either read failing is "nothing to say": no banner, no link.
 */

/** The package worn over the guests' pages: its name, and whether the server's admin chose it for every café. */
export interface SkinPackage {
  name: string;
  server: boolean;
}

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const word = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null);

/** The package's own name, from its `skin.json` (same origin, under the entry's `base`); null when it can't be read. */
async function packageName(entry: Json, at: string, fetchImpl: typeof fetch): Promise<string | null> {
  const base = word(entry['base']);
  const data = isRecord(entry['data']) ? word(entry['data']['path']) : null;
  if (base === null || data === null || data.includes('..')) return null;
  try {
    const url = new URL(`${base.endsWith('/') ? base : `${base}/`}${data}`, at);
    if (url.origin !== new URL(at).origin) return null;
    const res = await fetchImpl(url.href, { credentials: 'same-origin', cache: 'no-store' });
    if (!res.ok) return null;
    const doc = (await res.json()) as unknown;
    return isRecord(doc) ? word(doc['name']) : null;
  } catch {
    return null;
  }
}

/** The package the guests' pages at `guests` (their mount's address, ending in `/`) wear, or null for none. */
export async function readSkinPackage(guests: string, fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis)): Promise<SkinPackage | null> {
  try {
    const res = await fetchImpl(`${guests}surface-config.json`, { credentials: 'same-origin', cache: 'no-store' });
    if (!res.ok) return null;
    const doc = (await res.json()) as unknown;
    const skin = isRecord(doc) ? doc['skin'] : null;
    if (!isRecord(skin)) return null;
    const key = word(skin['key']);
    if (key === null) return null;
    const name = word(skin['name']) ?? (await packageName(skin, guests, fetchImpl)) ?? key;
    return { name, server: skin['set'] === 'server' };
  } catch {
    // A proxy's HTML error page throws in `json()`; so does a dropped socket.
    return null;
  }
}

/** Whether the signed-in person may open Studio's Skins (`manifests.manage`); false on any failure. */
export async function mayOpenStudio(fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis)): Promise<boolean> {
  try {
    const res = await fetchImpl('/api/v1/bootstrap', { credentials: 'same-origin', headers: { accept: 'application/json' } });
    if (!res.ok) return false;
    const body = (await res.json()) as unknown;
    const data = isRecord(body) ? body['data'] : null;
    const actions = isRecord(data) ? data['systemActions'] : null;
    return Array.isArray(actions) && actions.includes('manifests.manage');
  } catch {
    return false;
  }
}

/** Studio's Skins, where a package is chosen. */
export const STUDIO_SKINS = '/studio/add-ons#skins';
