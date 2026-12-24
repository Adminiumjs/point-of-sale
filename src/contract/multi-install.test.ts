/**
 * TWO CAFÉS ON ONE SERVER, ONE A RELEASE BEHIND (V9).
 *
 * On each engine's server: the app installed twice, each on a database of its
 * own, both from the last release as it shipped (0.3.3, the published package
 * from downloads.adminium.dev held to RELEASES.json, `CONTRACT_LAST_TARBALL`)
 * with the demo café's sample; then one of them updated in place to this build,
 * the other left on 0.3.3. What a page may offer each one is what that
 * install's own served config says it can take:
 *
 *   - each install keeps its own version, and both are handed this build's
 *     guests' pages (a server serves the newest build of an app's pages): so
 *     the pages read each install's config for what it may read;
 *   - the updated install's public settings carry the venue's line under its
 *     name, its accent pair and its look (this build's new served fields); the
 *     other's don't, and this build's pages read that café as its own look,
 *     with nothing missing: the same venue, rules and free times on both;
 *   - this build writes nothing the release behind does not take;
 *   - a café's own skin is worn only by the install whose build speaks the
 *     contract it was written for: attached to the one on 0.3.3, it is refused;
 *   - in a real browser both draw with no error: the café a release behind in
 *     its own look, the updated one in its skin.
 *
 * It runs where a built Adminium is, after `npm run build:surface`, with the
 * released package beside it.
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { createPublicClient } from "@adminiumjs/public-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { publicGuestsPort } from "../guests/api.ts";
import { resolveSurfaceConfig } from "../publicConfig.ts";
import { appBundle, boot, Caller, ENGINES, LAST_TARBALL, missing, ok, releasedBundle, skinBundle, until, type Engine, type Server } from "./harness.ts";

const REPO = fileURLToPath(new URL("../..", import.meta.url));
const built = existsSync(join(REPO, "dist-surface", "pos", "customer", "skin-contract.json"));
const why =
  missing() ??
  (built ? null : "no built guests' side (npm run build:surface)") ??
  (LAST_TARBALL === "" ? "CONTRACT_LAST_TARBALL is not set (the published package of the last release)" : existsSync(LAST_TARBALL) ? null : `no package at ${LAST_TARBALL}`);
if (why !== null && process.env["ADMINIUM_REQUIRE_CONTRACT"] === "1") throw new Error(`the two-install contract must run here, and cannot: ${why}`);
// Its own ports inside the lane's hundred (`CONTRACT_PORT` + 80…91).
const PORT_BASE = Number(process.env["CONTRACT_PORT"] ?? 4931) + 80;
const SUFFIX = process.env["CONTRACT_DB_SUFFIX"] ?? "";
const ADMIN = { email: process.env["E2E_ADMIN_EMAIL"] ?? "e2e@adminium.local", password: process.env["E2E_ADMIN_PASSWORD"] ?? "adminium-e2e-password" };

/** The last release: one install stays on it. */
const RELEASED = "0.3.3";
/** This build: the release after the last. */
const NEXT = (JSON.parse(readFileSync(join(REPO, "manifest.json"), "utf8")) as { version: string }).version;
/** The columns this build's guests' pages may read that the release behind serves none of: the café's own look. */
const NEW_SERVED: Record<string, string[]> = { settings: ["accent", "accent_dark", "look", "tagline"] };

type Which = "next" | "last";
type Served = { publishableKey: string; publicKeys?: Record<string, string>; tables?: Record<string, string>; skin?: { key: string } };
type Refs = Record<string, { expose?: string[]; writable?: string[] }>;

describe.skipIf(why !== null)(`two cafés on one server, one a release behind${why === null ? "" : ` — skipped: ${why}`}`, () => {
  ENGINES.forEach(([engine, available], index) => {
    describe.skipIf(!available)(`on ${engine} (this build ${NEXT})`, () => {
      let server: Server;
      let staff: Caller;
      const db: Record<Which, string> = { next: "", last: "" };
      const mount: Record<Which, string> = { next: "", last: "" };
      const files: string[] = [];

      const served = async (which: Which) => ok(await new Caller(server.base).get<Served>(`${mount[which]}surface-config.json`));
      /** Every door this install's browser keys open, by the app's table it reads: what each may read and write. */
      const refsOf = async (which: Which): Promise<Refs> => {
        const doc = await served(which);
        const shortOf = (ref: string) => Object.entries(doc.tables ?? {}).find(([, real]) => ref === real || new RegExp(`^${real}_\\d+$`).test(ref))?.[0] ?? ref;
        const out: Refs = {};
        for (const key of [doc.publishableKey, ...Object.values(doc.publicKeys ?? {})]) {
          const config = ok(await new Caller(server.base, { origin: server.base, authorization: `Bearer ${key}` }).get<{ data: { refs: Refs } }>("/api/v1/public/config"));
          for (const [name, spec] of Object.entries(config.data.refs)) {
            const ref = shortOf(name);
            const had = out[ref];
            out[ref] = had === undefined ? spec : { expose: [...(had.expose ?? []), ...(spec.expose ?? [])], writable: [...(had.writable ?? []), ...(spec.writable ?? [])] };
          }
        }
        return out;
      };
      /** This build's guests' pages on an install, as a fresh tab boots them from that install's own config. */
      const guestsPort = async (which: Which) => {
        const config = await resolveSurfaceConfig({ baked: {}, hostedCustomer: true, base: `${server.base}${mount[which]}`, origin: server.base });
        if (config === null) throw new Error(`${which}: the guests' pages were served no key`);
        const asBrowser: typeof fetch = (input, init) => fetch(input, { ...init, headers: { ...(init?.headers as Record<string, string>), origin: server.base } });
        const client = createPublicClient({ baseUrl: config.baseUrl, publishableKey: config.publishableKey, fetch: asBrowser });
        return publicGuestsPort(client!, config.tables ?? {});
      };

      beforeAll(async () => {
        server = await boot(engine as Engine, PORT_BASE + index * 4, `pos_two_${engine}`);
        staff = new Caller(server.base, { origin: server.base });
        await staff.signIn(ADMIN.email, ADMIN.password);
        const released = releasedBundle(LAST_TARBALL);
        expect(released.version).toBe(RELEASED);
        ok(await staff.post(`/api/v1/apps/upload?expectedSha512=${encodeURIComponent(released.integrity)}`, released.buffer));
        for (const which of ["next", "last"] as const) {
          const file = join(tmpdir(), `pos-two-${engine}-${which}-${String(PORT_BASE)}${SUFFIX}.db`);
          rmSync(file, { force: true });
          writeFileSync(file, "");
          files.push(file);
          db[which] = ok(await staff.post<{ id: string }>("/api/v1/connections", { name: `cafe-${which}`, engine: "sqlite", dsn: `sqlite:${file}` }), 201).id;
          const body = { key: "pos", version: RELEASED, connectionId: db[which] };
          const plan = ok(await staff.post<{ plan: { checksum: string; installable: boolean } }>("/api/v1/apps/plan", body)).plan;
          if (!plan.installable) throw new Error(`${which}: not installable: ${JSON.stringify(plan).slice(0, 2000)}`);
          ok(await staff.post("/api/v1/apps/install", { ...body, planChecksum: plan.checksum, addOns: [], publicAccess: true }));
          const on = `?connectionId=${encodeURIComponent(db[which])}`;
          const added = await staff.post(`/api/v1/apps/pos/sample-data${on}`);
          if (![200, 202].includes(added.status)) throw new Error(`${which}: the sample: ${JSON.stringify(added.body).slice(0, 1500)}`);
          await until(async () => (ok(await staff.get<{ loaded: boolean }>(`/api/v1/apps/pos/sample-data${on}`)).loaded ? true : undefined), `${which}'s sample`, 600_000);
        }
        ok(await staff.put("/api/v1/public-api", { enabled: true }));
        ok(await staff.put("/api/v1/settings/email", { publicOrigin: server.base }));
        const apps = ok(await staff.get<{ apps: { key: string; slug?: string; connectionName?: string | null }[] }>("/api/v1/apps")).apps.filter((a) => a.key === "pos");
        for (const which of ["next", "last"] as const) {
          const slug = apps.find((a) => a.connectionName === `cafe-${which}`)?.slug ?? "";
          mount[which] = slug === "" ? "/apps/pos/customer/" : `/apps/pos/${slug}/customer/`;
        }
        expect(mount.next).not.toBe(mount.last);
        // This build, as the next release: updated in place on one café only.
        expect(NEXT).not.toBe(RELEASED);
        const build = appBundle();
        ok(await staff.post(`/api/v1/apps/upload?expectedSha512=${encodeURIComponent(build.integrity)}`, build.buffer));
        const plan = ok(await staff.post<{ plan: { checksum: string; installable: boolean } }>("/api/v1/apps/plan", { key: "pos", version: NEXT, connectionId: db.next })).plan;
        expect(plan.installable, JSON.stringify(plan).slice(0, 2000)).toBe(true);
        const updated = ok(
          await staff.post<{ from: string; to: string }>(`/api/v1/apps/pos/update?connectionId=${encodeURIComponent(db.next)}`, { planChecksum: plan.checksum, publicAccess: true, roleGrants: true, roleTables: true, publicWider: true }),
        );
        expect([updated.from, updated.to]).toEqual([RELEASED, NEXT]);
      }, 1_200_000);

      afterAll(async () => {
        await server?.stop();
        for (const file of files) rmSync(file, { force: true });
      });

      it("keeps each café on its own version, and hands both this build's guests' pages: why the pages ask each config", async () => {
        const apps = ok(await staff.get<{ apps: { key: string; version: string; connectionName?: string | null }[] }>("/api/v1/apps")).apps.filter((a) => a.key === "pos");
        expect(apps.map((a) => [a.connectionName, a.version]).sort()).toEqual([
          ["cafe-last", RELEASED],
          ["cafe-next", NEXT],
        ]);
        const page = async (which: Which, path: string) => (await fetch(`${server.base}${mount[which]}${path}`)).text();
        expect(await page("last", "")).toBe(await page("next", ""));
        for (const which of ["next", "last"] as const) expect((JSON.parse(await page(which, "skin-contract.json")) as { contract: string }).contract, which).toBe("1.1");
      });

      it("serves the café's look only where the install takes it, and reads the one behind as its own look", async () => {
        const [n, l] = [await refsOf("next"), await refsOf("last")];
        for (const [ref, columns] of Object.entries(NEW_SERVED)) {
          for (const column of columns) {
            expect(n[ref]?.expose ?? [], `next ${ref}.${column}`).toContain(column);
            expect(l[ref]?.expose ?? [], `last ${ref}.${column}`).not.toContain(column);
          }
        }
        // This build writes nothing the release behind does not take.
        const writes = (refs: Refs) => Object.fromEntries(Object.entries(refs).filter(([, s]) => (s.writable ?? []).length > 0).map(([ref, s]) => [ref, [...new Set(s.writable)].sort()]));
        expect(writes(l)).toEqual(writes(n));
        const [fresh, behind] = [await guestsPort("next"), await guestsPort("last")];
        const [freshVenue, behindVenue] = [await fresh.venue(), await behind.venue()];
        expect([behindVenue.tagline, behindVenue.accent, behindVenue.accentDark, behindVenue.look]).toEqual([null, null, null, null]);
        expect(behindVenue.name).toBe(freshVenue.name);
        expect(behindVenue.address).toBe(freshVenue.address);
        expect(await behind.rules()).toEqual(await fresh.rules());
      });

      it("hands a café's own skin only to the install whose build speaks its contract", async () => {
        for (const which of ["next", "last"] as const) {
          const key = `local-${which}-skin`;
          const skin = skinBundle("skins/fernlight", (f) => {
            const m = JSON.parse((f["manifest.json"] as Buffer).toString("utf8")) as Record<string, unknown>;
            f["manifest.json"] = Buffer.from(JSON.stringify({ ...m, key, name: which }));
          });
          ok(await staff.post(`/api/v1/add-ons/upload?expectedSha512=${encodeURIComponent(skin.integrity)}`, skin.buffer));
          const attached = await staff.post("/api/v1/add-ons", { key, version: "1.0.0", attachTo: ["pos"], connectionId: db[which] });
          if (attached.status !== 200) {
            // 0.3.3 speaks no skin contract: refused at attach, by name.
            expect(which).toBe("last");
            expect(JSON.stringify(attached.body)).toContain("SKIN_CONTRACT");
            continue;
          }
          const state = ok(await staff.get<{ shops: { wears: boolean }[] }>(`/api/v1/add-ons/${key}/skin`));
          expect(state.shops[0]?.wears, which).toBe(which === "next");
        }
        expect((await served("next")).skin?.key).toBe("local-next-skin");
        expect((await served("last")).skin).toBeUndefined();
      });

      it("draws both in a real browser with no error: the one behind in its own look, the updated one in its skin", async () => {
        const { chromium } = await import("@playwright/test");
        const browser = await chromium.launch();
        try {
          const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: "en-US" });
          page.setDefaultTimeout(45_000);
          const errors: string[] = [];
          page.on("pageerror", (e) => errors.push(String(e)));
          await page.goto(`${server.base}${mount.last}`);
          await page.waitForSelector("main#main h2", { timeout: 30_000 });
          expect(await page.locator("header").first().innerText()).toContain("Daybreak Coffee");
          expect(await page.getAttribute("html", "data-kit-skin")).toBeNull();
          await page.goto(`${server.base}${mount.next}`);
          await page.waitForSelector('[data-kit-slot="header"]', { timeout: 30_000 });
          expect(await page.getAttribute("html", "data-kit-skin")).toBe("local-next-skin");
          expect(await page.locator('[data-kit-slot="header"]').textContent()).toContain("Daybreak Coffee");
          await page.waitForSelector("main#main h2", { timeout: 30_000 });
          expect(errors).toEqual([]);
        } finally {
          await browser.close();
        }
      }, 300_000);
    });
  });
});
