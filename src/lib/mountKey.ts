/**
 * A browser-storage key of THIS install of the till and the guests' pages.
 *
 * One Adminium may install the app once per database: the first install's
 * pages at `/apps/pos/customer/`, a later one's at
 * `/apps/pos/<slug>/customer/` — the same origin. Keys written by both
 * under one name would hand a guest of one café the other's language, and
 * one till the other's. So a later install's keys carry its slug
 * (`pos-locale:<slug>`).
 *
 * The bare mount keeps the key it always had, so the language people chose
 * survives the update. A mapped domain is its own origin (its own
 * storage), and the demo and a standalone build are not mounts at all: all
 * three keep the bare key too.
 */

/** `:<slug>` for a later install's mount (`/apps/<key>/<slug>/<side>/`), else nothing. */
export function mountSuffix(base: string): string {
  const parts = base.split("/").filter((part) => part !== "");
  return parts.length === 4 && parts[0] === "apps" ? `:${parts[2]}` : "";
}

/**
 * The mount a page at `pathname` is on: `configBase` (`staffConnection.ts`)
 * for the one branch that yields a slug — a later install's
 * `/apps/<key>/<slug>/<side>/` — and the baked base for everything else
 * (which has no slug either way). `mountKey.test.ts` holds the two equal.
 *
 * Not imported from there: that module loads `surface.ts`, whose build-time
 * `import.meta.env` reads throw where nothing defines it, and the language
 * store computes its key at load: anything that imports it outside Vite
 * (Playwright's loader, plain node) would die on import.
 */
export function mountBase(baked: string, pathname: string): string {
  const b = baked.split("/").filter((part) => part !== "");
  if (b.length !== 3 || b[0] !== "apps") return baked;
  const [, appKey, side] = b;
  const [root, app, slug, foundSide] = pathname.split("/").filter((part) => part !== "");
  const later =
    root === "apps" && app === appKey && foundSide === side && slug !== undefined && slug !== "staff" && slug !== "customer";
  return later ? `/apps/${appKey}/${slug}/${side}/` : baked;
}

/**
 * The base Vite baked in; `/` where nothing did. Outside Vite (Playwright's
 * loader, plain node) `import.meta.env` is undefined and reading it throws.
 * Kept as the literal `import.meta.env.BASE_URL` so a build still swaps in
 * the string.
 */
function bakedBase(): string {
  try {
    return import.meta.env.BASE_URL;
  } catch {
    return "/";
  }
}

/** The mount this page was opened at; the baked base where there is no page (a test, a worker). */
function currentBase(): string {
  const baked = bakedBase();
  return typeof location === "undefined" ? baked : mountBase(baked, location.pathname);
}

/** `name` for the bare mount, `name:<slug>` for a later install's. */
export function mountKey(name: string, base: string = currentBase()): string {
  return `${name}${mountSuffix(base)}`;
}
