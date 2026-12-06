/**
 * THE SKIN START-UP, AS THE GUESTS' PAGES RUN IT (the kit's `createSkinBoot`
 * with the café's links, no hosts and no free screen), as far as it needs no
 * DOM:
 *
 *   - a skin that fits the contract is one the kit takes; one that breaks it
 *     (a prop the page never gives, a host the page does not have, another
 *     app's or another major's, a slot inside a screen's main) is refused;
 *   - every guest page is a rules screen, and one nobody names is too;
 *   - the start-up is wired where it must be, and nowhere else: the guests'
 *     start on a real Adminium boots the config's skin before the first paint;
 *     the demo and the till never boot one; the config is read for it.
 *
 * Loading a package, `?skin=off`, the fallback and the CSS filter run in a real
 * browser: the contract's Chromium proof (`src/contract/skins.test.ts`).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { checkSkin } from "@adminiumjs/skin-kit/testing";
import { describe, expect, it } from "vitest";

import { resolveSurfaceConfig } from "../publicConfig.ts";
import { CONTRACT, SKIN } from "./kit.tsx";
import { GUEST_SCREENS } from "./props.ts";
import { smallEntry, smallSkin } from "./testing.ts";

describe("the skin start-up", () => {
  it("takes a skin that fits the contract, and refuses one that reaches past it", () => {
    expect(checkSkin(CONTRACT, smallSkin(), []).problems).toEqual([]);
    // A prop the page never gives (a guest's row behind the brand), a host the page does not have.
    const broken = smallSkin((s) => {
      const slots = s["slots"] as Record<string, { c: unknown[] }>;
      slots["footer"]!.c.push({ t: "text", text: "{brand.email}" }, { t: "host", name: "nav" });
    });
    expect(checkSkin(CONTRACT, broken, []).ok).toBe(false);
    // Written for another app or another major, a slot inside a screen's main.
    for (const of of [{ app: "hotel", contract: "1.0" }, { app: "pos", contract: "2.0" }]) {
      expect(checkSkin(CONTRACT, smallSkin((s) => (s["of"] = of)), []).ok, JSON.stringify(of)).toBe(false);
    }
    for (const inMain of ["book", "balance", "code"]) {
      expect(checkSkin(CONTRACT, smallSkin((s) => ((s["slots"] as Record<string, unknown>)[inMain] = { t: "text", text: "x" })), []).ok, inMain).toBe(false);
    }
  });

  it("calls every guest page a rules screen, and one nobody names too", () => {
    for (const screen of GUEST_SCREENS) expect(SKIN.isRulesScreen(screen), screen).toBe(true);
    expect(SKIN.isRulesScreen("something-new")).toBe(true);
  });
});

describe("where the start-up is wired", () => {
  const source = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");

  it("boots the config's skin in the guests' start on a real Adminium, before the page is drawn", () => {
    const main = source("main.tsx");
    const guests = main.slice(main.indexOf("async function bootGuests"), main.indexOf("async function boot()"));
    expect(guests).toContain("bootSkin(config.skin");
    expect(guests.indexOf("bootSkin(")).toBeLessThan(guests.indexOf("createRoot(mount).render"));
    // The till and the demo (its guests' pages on their own too) never boot one.
    expect(main.slice(main.indexOf("async function boot()")).includes("bootSkin")).toBe(false);
    expect(main.slice(0, main.indexOf("async function bootGuests")).includes("bootSkin")).toBe(false);
  });

  it("reads the config's skin entry, and leaves it out when there is none", async () => {
    const doc = (skin: unknown) => ({ baseUrl: "", publishableKey: "adm_pub_x", ...(skin === undefined ? {} : { skin }) });
    const read = (body: unknown) =>
      resolveSurfaceConfig({ baked: {}, hostedCustomer: true, base: "/apps/pos/customer/", origin: "http://cafe.test", fetchImpl: (async () => new Response(JSON.stringify(body))) as typeof fetch });
    expect((await read(doc(smallEntry())))?.skin).toEqual(smallEntry());
    expect(await read(doc(undefined))).not.toHaveProperty("skin");
    expect(await read(doc(null))).not.toHaveProperty("skin");
  });
});
