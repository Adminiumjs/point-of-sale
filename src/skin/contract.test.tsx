/**
 * THE GUESTS' PAGES' SKIN CONTRACT, HELD.
 *
 *  - `public/skin-contract.json` is a contract the kit reads, and it says what
 *    the guests' pages' own code does: the same slots, hosts (none), routes,
 *    rules slots and words as `props.ts`, `slot.tsx` and `routes.ts` (the kit's
 *    conformance check).
 *  - Its screens are the pages' own (`GUEST_SCREENS`), each a rules screen.
 *  - Each slot's props are the ones the page gives: the header's and the
 *    footer's are built with exactly the contract's fields.
 *  - A minor only adds: every released contract in `skin-contracts/` stays
 *    additive to the current one, and the current one is released as it is.
 *  - The manifest says the contract the guests' pages speak.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { contractProblems, parseContract, screenKindOf, type PropSpec, type SkinContract } from "@adminiumjs/skin-kit";
import { assertAdditive, checkSkin, contractConformance } from "@adminiumjs/skin-kit/testing";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { I18nProvider, type TFunction } from "../i18n/index.tsx";
import { useBrand, useFooter } from "./build.ts";
import { GUEST_SCREENS, HOSTS, RULES_SLOTS, SKIN_CONTRACT, SLOT_PROPS, type SlotId } from "./props.ts";
import { LEGAL_ROUTES, ROUTES, routeOf } from "./routes.ts";
import { WORDS } from "./slot.tsx";

const root = join(__dirname, "..", "..");
const read = (path: string): unknown => JSON.parse(readFileSync(join(root, path), "utf8"));
const contract = read("public/skin-contract.json") as SkinContract;
const SLOT_IDS = Object.keys(SLOT_PROPS) as SlotId[];

type V = Record<string, unknown>;

/** Every key path a value has, as `a.b[].c`. */
function keysOf(value: unknown, at = ""): string[] {
  if (Array.isArray(value)) return value.flatMap((v) => keysOf(v, `${at}[]`));
  if (value === null || typeof value !== "object") return [at];
  return Object.entries(value as V).flatMap(([k, v]) => [`${at}${at === "" ? "" : "."}${k}`, ...keysOf(v, `${at}${at === "" ? "" : "."}${k}`)]);
}

/** Every key path a prop spec allows, as `keysOf` writes them. */
function specKeys(spec: PropSpec, at = ""): string[] {
  if (spec.kind === "list") return [at, ...specKeys(spec.of!, `${at}[]`)];
  if (spec.kind !== "object") return [at];
  return [at, ...Object.entries(spec.props ?? {}).flatMap(([k, v]) => specKeys(v, `${at}${at === "" ? "" : "."}${k}`))].filter((p) => p !== "");
}

/** What the page hands the header and the footer, read through its own hooks. */
function slotValues(): { header: V; footer: V } {
  const out: { header?: V; footer?: V } = {};
  const Read = () => {
    out.header = { brand: useBrand(), page: "Book a table", steps: [{ label: "1 · When", current: true }] };
    out.footer = useFooter() as unknown as V;
    return null;
  };
  renderToStaticMarkup(
    <I18nProvider>
      <Read />
    </I18nProvider>,
  );
  return out as { header: V; footer: V };
}

describe("the guests' pages' skin contract", () => {
  it("is a contract the kit reads", () => {
    expect(contractProblems(contract)).toEqual([]);
    const parsed = parseContract(contract);
    expect([parsed.app, parsed.contract, parsed.kit, parsed.container]).toEqual(["pos", SKIN_CONTRACT, "1.2", "guests"]);
  });

  it("names what the page's own code draws (the kit's conformance check)", () => {
    expect(
      contractConformance(contract, {
        slots: SLOT_IDS,
        hosts: HOSTS,
        slotHosts: { announcement: [], header: [], footer: [] },
        rulesSlots: RULES_SLOTS,
        routes: ROUTES,
        words: Object.fromEntries(SLOT_IDS.map((id) => [id, Object.keys(WORDS[id](((k: string) => k) as TFunction) as object)])),
        views: [...GUEST_SCREENS],
        free: [],
      }),
    ).toEqual([]);
    expect(Object.keys(contract.slots).filter((id) => contract.slots[id]?.reusable === true)).toEqual([]);
  });

  it("places no host: the guests' pages follow the reader's language and theme", () => {
    expect(contract.hosts).toEqual({});
    for (const id of SLOT_IDS) {
      expect(contract.slots[id]!.hosts, id).toBeUndefined();
      expect(contract.slots[id]!.requiredHosts, id).toBeUndefined();
    }
  });

  it("calls every guest page a rules screen, and anything new one too", () => {
    expect([...contract.screens.rules].sort()).toEqual([...GUEST_SCREENS].sort());
    expect(contract.screens.bare).toEqual([]);
    for (const screen of GUEST_SCREENS) expect(screenKindOf(contract, screen, []), screen).toBe("rules");
    expect(screenKindOf(contract, "something-new", [])).toBe("rules");
  });

  it("lists route ids the page follows, the manifest's customer routes and the legal pages", () => {
    expect(contract.routes).toEqual([...ROUTES]);
    for (const route of contract.routes.filter((r) => !(LEGAL_ROUTES as readonly string[]).includes(r))) expect(routeOf(route), route).not.toBeNull();
    const manifest = read("manifest.json") as { frontends: { side: string; routes: Record<string, string> }[] };
    expect(Object.keys(manifest.frontends.find((f) => f.side === "customer")!.routes).sort()).toEqual(["book", "giftCard", "manage"]);
    for (const step of ["details", "confirmed", "find", "change"]) expect(contract.routes).not.toContain(step);
  });

  it("gives each slot exactly the props the page gives it", () => {
    for (const id of SLOT_IDS) expect(Object.keys(contract.slots[id]?.props ?? {}).sort(), id).toEqual([...SLOT_PROPS[id]].sort());
    const brand = { kind: "object", props: { name: { kind: "text" }, mark: { kind: "text" }, logo: { kind: "image", optional: true }, tagline: { kind: "text", optional: true } } };
    expect(contract.slots["header"]!.props["brand"]).toEqual(brand);
    expect(contract.slots["footer"]!.props["brand"]).toEqual(brand);
    // The step pills are a header prop (the P8 contract), each with its label and whether it is the current one.
    expect(contract.slots["header"]!.props["steps"]).toEqual({ kind: "list", of: { kind: "object", props: { label: { kind: "text" }, current: { kind: "bool" } } } });
    // The venue's address, from its settings (the P8 contract's address source).
    expect(contract.slots["footer"]!.props["address"]).toEqual({ kind: "text", optional: true });
    // The footer's legal links are read-only: a skin may repeat them, never replace them.
    expect(contract.slots["footer"]!.props["legal"]).toEqual({ kind: "list", of: { kind: "object", props: { label: { kind: "text" }, to: { kind: "route" } } } });
    expect(contract.slots["announcement"]!.props["link"]).toEqual({ kind: "object", optional: true, props: { label: { kind: "text" }, to: { kind: "target" } } });
  });

  it("builds the header and the footer with exactly the contract's fields", () => {
    const v = slotValues();
    for (const slot of ["header", "footer"] as const) {
      const allowed = new Set(Object.entries(contract.slots[slot]!.props).flatMap(([k, spec]) => specKeys(spec, k)));
      const given = Object.entries(v[slot]).flatMap(([k, x]) => keysOf(x, k));
      expect(given.filter((path) => !allowed.has(path)), slot).toEqual([]);
      expect(Object.keys(v[slot]).sort(), slot).toEqual(Object.keys(contract.slots[slot]!.props).sort());
    }
  });

  it("keeps the main content and the legal band guarded, and the privacy line and the legal parts out of every slot", () => {
    expect(contract.guards).toEqual(["[data-kit-band]", "main#main"]);
    for (const id of ["legal", "privacy", "booking", "balance", "code"]) {
      expect(Object.keys(contract.slots)).not.toContain(id);
      expect(Object.keys(contract.hosts)).not.toContain(id);
    }
    expect(contract.rulesSlots).toEqual(["header", "footer"]);
  });

  it("reserves the café's own faces, and draws its accent on its tint at AA", () => {
    const tokens = readFileSync(join(root, "src", "styles", "tokens.css"), "utf8");
    const named = [...tokens.matchAll(/--app-font-(?:text|mono):\s*([^;]+);/g)].flatMap((m) => [...m[1]!.matchAll(/"([^"]+)"/g)].map((f) => f[1]!));
    expect([...contract.reservedFaces].every((f) => named.includes(f))).toBe(true);
    expect([...contract.reservedFaces].sort()).toEqual(["JetBrains Mono", "Manrope"]);
    // The café's tint is the accent at 10% (light) and 12% (dark): a skin's is derived at the same share per theme (1.1).
    expect(tokens).toMatch(/:root \{[^}]*--accent-soft:\s*color-mix\(in srgb, var\(--accent\) 10%, transparent\)/);
    expect(tokens).toMatch(/:root\[data-theme="dark"\] \{[^}]*--accent-soft:\s*color-mix\(in srgb, var\(--accent\) 12%, transparent\)/);
    expect(contract.derived).toEqual({ "--accent-soft": ["--accent", "--surface", { light: 10, dark: 12 }] });
    expect(contract.aaPairs).toEqual([{ fg: "--accent", on: "--accent-soft", need: 4.5 }]);
  });

  it("shows no pages: three pages from a link have no site to hold one", () => {
    expect(parseContract(contract).pages).toBeUndefined();
  });

  it("fits a café's own skin package (Fernlight, `skins/fernlight/`), and refuses one that reaches past it", () => {
    const fern = read("skins/fernlight/skin.json") as Record<string, unknown>;
    const manifest = read("skins/fernlight/manifest.json") as { key: string; addOn: { attaches: { app: string }[]; skin: { of: unknown; data: string; assets: string[] } } };
    expect(manifest.key).toMatch(/^local-/);
    expect(manifest.addOn.attaches).toEqual([{ app: "pos" }]);
    expect(manifest.addOn.skin.of).toEqual({ app: "pos", contract: "1.0" });
    const files = manifest.addOn.skin.assets;
    expect(checkSkin(contract, fern, files)).toEqual({ ok: true, problems: [] });
    for (const file of files) expect(readdirSync(join(root, "skins", "fernlight", file.split("/")[0]!)), file).toContain(file.split("/")[1]);
    // Every face it brings carries its licence beside it.
    for (const face of fern["faces"] as { file: string }[]) expect(files.some((f) => /OFL-.*\.txt$/.test(f) && f.startsWith(face.file.split("/")[0]!))).toBe(true);
    // Its words in every language the guests' pages speak.
    expect(Object.keys(fern["words"] as object).sort()).toEqual(["ar", "cs", "da", "de", "en", "fr", "zh-CN", "zh-TW"]);
    const bad = (change: (s: Record<string, unknown>) => void) => {
      const copy = structuredClone(fern);
      change(copy);
      return checkSkin(contract, copy, files).ok;
    };
    const slots = (s: Record<string, unknown>) => s["slots"] as Record<string, Record<string, unknown>>;
    // A slot inside a page's main (the booking form, the balance), a legal slot, a prop the page never gives, a host
    // the page does not have, a link out of the page, the café's own face declared, another app's contract.
    expect(bad((s) => (slots(s)["book"] = { t: "text", text: "x" }))).toBe(false);
    expect(bad((s) => (slots(s)["balance"] = { t: "text", text: "x" }))).toBe(false);
    expect(bad((s) => (slots(s)["legal"] = { t: "text", text: "x" }))).toBe(false);
    expect(bad((s) => (slots(s)["footer"]!["c"] as unknown[]).push({ t: "text", text: "{brand.email}" }))).toBe(false);
    expect(bad((s) => (slots(s)["header"]!["c"] as unknown[]).push({ t: "host", name: "nav" }))).toBe(false);
    expect(bad((s) => (slots(s)["footer"]!["c"] as unknown[]).push({ t: "link", to: "javascript:alert(1)", text: "x" }))).toBe(false);
    expect(bad((s) => (slots(s)["footer"]!["c"] as unknown[]).push({ t: "link", to: "//evil.example", text: "x" }))).toBe(false);
    expect(bad((s) => (s["faces"] as unknown[]).push({ family: "Manrope", file: "fonts/archivo.woff2", weight: "400" }))).toBe(false);
    expect(bad((s) => (s["of"] = { app: "hotel", contract: "1.0" }))).toBe(false);
  });

  it("is released as it is, and only adds within a major", () => {
    expect(read(`skin-contracts/${contract.contract}.json`)).toEqual(contract);
    for (const file of readdirSync(join(root, "skin-contracts"))) {
      const released = read(join("skin-contracts", file)) as SkinContract;
      if (released.contract.split(".")[0] === contract.contract.split(".")[0]) expect(() => assertAdditive(released, contract), file).not.toThrow();
    }
  });

  it("is the contract the manifest says the guests' pages speak", () => {
    const manifest = read("manifest.json") as { frontends: { side: string; skin?: { contract: string } }[] };
    expect(SKIN_CONTRACT).toBe(contract.contract);
    expect(manifest.frontends.find((f) => f.side === "customer")?.skin).toEqual({ contract: contract.contract });
    expect(manifest.frontends.find((f) => f.side === "staff")?.skin).toBeUndefined();
  });
});
