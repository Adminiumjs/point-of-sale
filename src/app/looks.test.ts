import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { tokensFor } from "../styles/sheet.ts";
import { brandCss, heldAccent } from "./brand.ts";
import { isLook, LOOK_IDS, LOOKS } from "./looks.ts";

describe("the guests' pages' built-in looks", () => {
  it("are Editorial and Corner, and nothing else is one", () => {
    expect([...LOOK_IDS]).toEqual(["editorial", "corner"]);
    expect(isLook("corner")).toBe(true);
    expect(isLook("cafe")).toBe(false);
    expect(isLook("clear")).toBe(false);
  });
  it("hold the owner's accent to the same values the sheet sets", () => {
    for (const look of LOOK_IDS)
      for (const theme of ["light", "dark"] as const) {
        const tokens = tokensFor(theme, look);
        for (const [name, value] of Object.entries(LOOKS[look].tokens[theme])) expect(tokens.get(name), `${look} ${theme} ${name}`).toBe(value);
        expect(tokens.get(theme === "light" ? "--accent-light" : "--accent-dark"), `${look} ${theme} accent`).toBe(LOOKS[look].accent[theme]);
      }
  });
  it("hold an owner's accent over the look worn", () => {
    const own = heldAccent({ accent: "#0f766e", accentDark: "#5fd0c8" });
    const corner = heldAccent({ accent: "#0f766e", accentDark: "#5fd0c8" }, LOOKS.corner);
    expect(own).not.toBeNull();
    expect(corner).not.toBeNull();
    expect(brandCss({ accent: "#0f766e", accentDark: null }, LOOKS.editorial)).toContain("--accent:");
  });
  it("are declared in the manifest's look setting, beside the café's own", () => {
    const manifest = JSON.parse(readFileSync(join(process.cwd(), "manifest.json"), "utf8")) as { requiredSchema: { tables: { ref: string; columns: { ref: string; enum?: string[] }[] }[] } };
    const look = manifest.requiredSchema.tables.find((t) => t.ref === "settings")!.columns.find((c) => c.ref === "look")!;
    expect(look.enum).toEqual(["cafe", ...LOOK_IDS]);
  });
  it("change only tokens: every rule of the sheet is a font face or a look's block", () => {
    const sheet = readFileSync(join(process.cwd(), "src/styles/looks.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const selectors = [...sheet.matchAll(/(^|\n)\s*([^{}\n][^{}]*)\{/g)].map((m) => m[2]!.trim());
    for (const s of selectors) expect(s, s).toMatch(/^(@font-face|@media \(prefers-color-scheme: dark\)|:root\[data-look="(editorial|corner)"\](:not\(\[data-theme="light"\]\)|\[data-theme="dark"\])?)$/);
    // Inside a look's block, only custom properties and the colour scheme.
    const bodies = [...sheet.matchAll(/:root\[data-look[^{]*\{([^}]*)\}/g)].map((m) => m[1]!);
    for (const body of bodies) for (const decl of body.split(";").map((d) => d.trim()).filter((d) => d !== "")) expect(decl, decl).toMatch(/^(--[\w-]+|color-scheme)\s*:/);
  });
});
