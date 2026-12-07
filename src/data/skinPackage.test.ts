/**
 * The skin package the guests' pages wear, as the till reads it: the customer config's `skin` entry (its name, and
 * whether the server's admin chose it for every café), and whether this person may open Studio's Skins.
 */
import { describe, expect, it, vi } from 'vitest';

import { mayOpenStudio, readSkinPackage } from './skinPackage';

const GUESTS = 'https://till.example.test/apps/pos/corner/customer/';
const json = (status: number, body: unknown) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** A `fetch` answering by address; anything else is a 404. */
function served(routes: Record<string, () => Response>) {
  return vi.fn(async (input: unknown, init?: RequestInit) => {
    expect(init?.credentials).toBe('same-origin');
    const at = routes[String(input)];
    return at === undefined ? json(404, {}) : at();
  }) as unknown as typeof fetch;
}

const entry = (more: Record<string, unknown> = {}) => ({
  key: 'local-fernlight-skin',
  version: '1.0.0',
  contract: '1.0',
  kit: '1.2',
  base: '/apps/pos/corner/customer/_skin/abc123/',
  data: { path: 'skin.json', integrity: 'sha256-x' },
  files: {},
  ...more,
});

describe('readSkinPackage', () => {
  it('names the package by its own skin.json, chosen by the café', async () => {
    const fetchImpl = served({
      [`${GUESTS}surface-config.json`]: () => json(200, { skin: entry() }),
      'https://till.example.test/apps/pos/corner/customer/_skin/abc123/skin.json': () => json(200, { name: 'Fernlight' }),
    });
    expect(await readSkinPackage(GUESTS, fetchImpl)).toEqual({ name: 'Fernlight', server: false });
  });

  it('says when the server’s admin chose it for every café', async () => {
    const fetchImpl = served({
      [`${GUESTS}surface-config.json`]: () => json(200, { skin: entry({ set: 'server' }) }),
      'https://till.example.test/apps/pos/corner/customer/_skin/abc123/skin.json': () => json(200, { name: 'Fernlight' }),
    });
    expect(await readSkinPackage(GUESTS, fetchImpl)).toEqual({ name: 'Fernlight', server: true });
  });

  it('falls back to the key when the skin.json can’t be read, and never leaves the origin for it', async () => {
    expect(await readSkinPackage(GUESTS, served({ [`${GUESTS}surface-config.json`]: () => json(200, { skin: entry() }) }))).toEqual({ name: 'local-fernlight-skin', server: false });
    const away = served({ [`${GUESTS}surface-config.json`]: () => json(200, { skin: entry({ base: 'https://evil.example/_skin/x/' }) }) });
    expect(await readSkinPackage(GUESTS, away)).toEqual({ name: 'local-fernlight-skin', server: false });
    expect(away).toHaveBeenCalledTimes(1);
  });

  it('is null with no skin, a broken config or a failed read', async () => {
    expect(await readSkinPackage(GUESTS, served({ [`${GUESTS}surface-config.json`]: () => json(200, { skin: null }) }))).toBeNull();
    expect(await readSkinPackage(GUESTS, served({ [`${GUESTS}surface-config.json`]: () => json(200, {}) }))).toBeNull();
    expect(await readSkinPackage(GUESTS, served({ [`${GUESTS}surface-config.json`]: () => json(200, '<html>') }))).toBeNull();
    expect(await readSkinPackage(GUESTS, served({}))).toBeNull();
  });
});

describe('mayOpenStudio', () => {
  const boot = (body: unknown, status = 200) => served({ '/api/v1/bootstrap': () => json(status, body) });
  it('is true only when the session may manage Studio', async () => {
    expect(await mayOpenStudio(boot({ data: { systemActions: ['manifests.manage', 'texts.read'] } }))).toBe(true);
    expect(await mayOpenStudio(boot({ data: { systemActions: ['texts.read'] } }))).toBe(false);
    expect(await mayOpenStudio(boot({ data: {} }))).toBe(false);
    expect(await mayOpenStudio(boot({}, 401))).toBe(false);
    expect(await mayOpenStudio(boot('<html>'))).toBe(false);
  });
});
