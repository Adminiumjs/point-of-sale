/**
 * A SERVED LOOK (plan 86 K2): a preview or throwaway server names one of the
 * looks the café may pick in the customer `surface-config.json` (`look`), and
 * the guests' pages wear it for that page load over the saved choice:
 *
 *   - each look the Guest pages screen offers is read from the config and worn
 *     (the root's `data-look`, none for the café's own);
 *   - an unknown id, a non-string or "" is ignored: the saved choice stays;
 *   - nothing is stored: no storage written, the venue as read left as it was,
 *     and the next page load (nothing served) wears the saved choice again;
 *   - a preview tab's unsaved look wins over it, and closing the preview
 *     brings the served look back; a skin package wins over every look.
 *
 * This suite runs in node: the root's attribute is the one `GuestsApp` sets
 * from `rootLook`, proven here from the config read to the value worn.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { GuestVenue, GuestsPort } from "../guests/api.ts";
import { NO_LEGAL } from "../guests/legal.ts";
import { useGuests } from "../guests/store.ts";
import { resolveSurfaceConfig } from "../publicConfig.ts";
import { showPreview, stopPreview } from "./lookPreview.ts";
import { OFFERED_LOOKS, rootLook, servedLook, takeServedLook, type OfferedLook } from "./looks.ts";

const BASE = "/apps/pos/customer/";

/** The customer config as a preview server serves it, with `look` as given. */
async function served(look: unknown) {
  const fetchImpl = (async (url: string) => {
    if (url !== `${BASE}surface-config.json`) return new Response(null, { status: 404 });
    return Response.json({ publishableKey: "pk_test", baseUrl: "http://cafe.test", look });
  }) as typeof fetch;
  const config = await resolveSurfaceConfig({ baked: {}, hostedCustomer: true, base: BASE, origin: "http://cafe.test", fetchImpl });
  if (config === null) throw new Error("no config read");
  return config;
}

/** A venue whose saved look is `look`, read as Adminium answers it. */
function portWith(look: string | null): GuestsPort & { read: GuestVenue } {
  const read: GuestVenue = { name: "Daybreak", mark: "D", phone: null, address: null, tagline: null, accent: null, accentDark: null, look };
  const refused = () => Promise.reject(new Error("not in this test"));
  return {
    read,
    timeZone: () => "UTC",
    venue: async () => read,
    legal: async () => NO_LEGAL,
    rules: async () => ({ opens: "08:00", closes: "18:00", slotMinutes: 30, maxParty: 6, daysAhead: 14, holdMinutes: 15, cancelHours: 2, occasions: [] }),
    availability: async () => [],
    book: refused,
    find: refused,
    change: refused,
    cancel: refused,
    textsReady: async () => false,
  };
}

/** The page loading as `bootGuests` does it: the config's look taken, then the venue read over the saved choice. */
async function load(look: unknown, saved: string | null) {
  takeServedLook((await served(look)).look);
  const port = portWith(saved);
  await useGuests.getState().start(port);
  return port;
}

/** What `GuestsApp` puts on the root as `data-look` (no skin package worn), the café's own as "cafe". */
const worn = (): OfferedLook => rootLook(useGuests.getState().venue?.look ?? null, false) ?? "cafe";

/** A storage that records every key written to it. */
function recording(): Storage & { written: string[] } {
  const map = new Map<string, string>();
  const written: string[] = [];
  return {
    written,
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      written.push(`${k}=${v}`);
      map.set(k, v);
    },
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  };
}

const g = globalThis as { localStorage?: Storage; sessionStorage?: Storage };
let stores: { local: ReturnType<typeof recording>; session: ReturnType<typeof recording> };

beforeEach(() => {
  stores = { local: recording(), session: recording() };
  g.localStorage = stores.local;
  g.sessionStorage = stores.session;
  useGuests.setState({ venue: null, port: null });
});

afterEach(() => {
  stopPreview();
  takeServedLook(undefined);
  delete g.localStorage;
  delete g.sessionStorage;
});

describe("the served config's look", () => {
  it("offers the café's own first, then the built-in looks, as the Guest pages screen does", () => {
    expect(OFFERED_LOOKS).toEqual(["cafe", "editorial", "corner"]);
  });

  for (const id of OFFERED_LOOKS) {
    it(`wears ${id} when the config names it, over the saved choice`, async () => {
      // The café saved another look, so wearing the served one shows.
      const saved = id === "corner" ? "editorial" : "corner";
      expect((await served(id)).look).toBe(id);
      await load(id, saved);
      expect(worn()).toBe(id);
      expect(rootLook(useGuests.getState().venue!.look, false)).toBe(id === "cafe" ? null : id);
    });
  }

  it("ignores an unknown id, a non-string and an empty string: the saved choice stays", async () => {
    for (const look of ["glitter", "Corner", " corner", 3, "", null, true, ["corner"], { id: "corner" }]) {
      expect((await served(look)).look, JSON.stringify(look)).toBeUndefined();
      takeServedLook(look);
      expect(servedLook(), JSON.stringify(look)).toBeNull();
    }
    await load("glitter", "editorial");
    expect(worn()).toBe("editorial");
    await load(undefined, "corner");
    expect(worn()).toBe("corner");
  });

  it("stores nothing: no storage written, the venue as read untouched, and the next load wears the saved choice", async () => {
    const port = await load("corner", "editorial");
    expect(worn()).toBe("corner");
    // The venue as Adminium answered it keeps the saved choice: the served look is drawn over a copy, in memory.
    expect(port.read.look).toBe("editorial");
    // Nothing the page kept for the tab or the browser.
    expect(stores.local.written).toEqual([]);
    expect(stores.session.written).toEqual([]);
    // The next page load: a config with no look leaves nothing behind, and the saved choice is worn.
    await load(undefined, "editorial");
    expect(servedLook()).toBeNull();
    expect(worn()).toBe("editorial");
  });

  it("stands in for the saved choice only: a preview tab's unsaved look wins, and closing it brings the served look back", async () => {
    await load("corner", "editorial");
    expect(worn()).toBe("corner");
    const here = { makeLive: async () => true, close: () => {} };
    showPreview({ look: "cafe" }, here);
    expect(worn()).toBe("cafe");
    showPreview({ look: "editorial" }, here);
    expect(worn()).toBe("editorial");
    stopPreview();
    expect(worn()).toBe("corner");
    // A preview that changes no look leaves the served one worn.
    showPreview({ tagline: "Hello" }, here);
    expect(worn()).toBe("corner");
  });

  it("gives way to a skin package, as every look does", async () => {
    await load("corner", "editorial");
    expect(rootLook(useGuests.getState().venue!.look, true)).toBeNull();
  });
});
