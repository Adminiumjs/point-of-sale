import { describe, expect, it } from "vitest";

import { tokensFor } from "../styles/sheet.ts";
import { brandCss, heldAccent, POS_LOOK } from "./brand.ts";

describe("the café's brand on the guests' pages", () => {
  it("writes nothing when the owner typed no accent", () => {
    expect(brandCss(null)).toBeNull();
    expect(brandCss({ accent: null, accentDark: null })).toBeNull();
  });
  it("holds a typed accent, with words that read on it, in both themes", () => {
    const pair = heldAccent({ accent: "#0f766e", accentDark: null });
    expect(pair).not.toBeNull();
    expect(pair!.light.accent).toMatch(/^#[0-9a-f]{6}$/);
    const css = brandCss({ accent: "#0f766e", accentDark: null })!;
    expect(css).toContain(":root:root:root:root {");
    expect(css).toContain(':root:root:root:root[data-theme="dark"] {');
    expect(css).toMatch(/--accent: #[0-9a-f]{6}; --accent-fg: #[0-9a-f]{6};/);
  });
  it("moves a pale accent until it reads", () => {
    const pair = heldAccent({ accent: "#ffff00", accentDark: "#ffff00" })!;
    expect(pair.light.accent).not.toBe("#ffff00");
  });
  it("leaves out what is not a colour", () => {
    expect(brandCss({ accent: "red; } body { display: none", accentDark: null })).toBeNull();
  });
  it("holds over the same colours tokens.css sets", () => {
    for (const theme of ["light", "dark"] as const) {
      const tokens = tokensFor(theme);
      for (const [name, value] of Object.entries(POS_LOOK.tokens[theme])) expect(tokens.get(name), `${theme} ${name}`).toBe(value);
      expect(tokens.get(theme === "light" ? "--accent-light" : "--accent-dark"), `${theme} accent`).toBe(POS_LOOK.accent[theme]);
    }
  });
});
