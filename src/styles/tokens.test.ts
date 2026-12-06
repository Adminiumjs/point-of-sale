/**
 * THE CAFÉ'S OWN TOKENS, MEASURED: every pair the guests' pages draw is read at AA in both themes.
 *
 * `tokens.css` is read as text (the `:root` block, then the dark one over it), each colour resolved through its
 * `var()`s and `color-mix()`es and flattened onto the ground it is drawn on, and the WCAG 2 ratio taken. Text 4.5:1; a
 * control's edge and the accent as a fill 3:1. The kit's own `aaFailures` reads the same set as a skin's. Product
 * research, not legal advice: AA is the bar, not a ruling.
 */
import { aaFailures, appFaceProblem, SKIN_TOKENS, APP_TOKENS, type ResolvedTokens } from "@adminiumjs/skin-kit";
import { describe, expect, it } from "vitest";

import { flatten, ratio, resolve, rgbaHex as hexOf, tokensFor, type Rgba } from "./sheet.ts";

const WHITE: Rgba = { r: 255, g: 255, b: 255, a: 1 };
const GROUNDS = ["--bg", "--surface", "--surface-2", "--surface-3"];
const TEXTS = ["--fg", "--fg-muted", "--fg-subtle", "--accent", "--pos", "--warn", "--danger", "--info"];
const STATUSES = ["--pos", "--warn", "--danger", "--info"];

export const LOOKS_MEASURED: (string | null)[] = [null, "editorial", "corner"];

export function asKit(theme: "light" | "dark", look: string | null = null): Record<string, string> {
  const tokens = tokensFor(theme, look);
  const page = flatten(resolve("var(--bg)", tokens), WHITE);
  const out: Record<string, string> = {};
  for (const name of [...GROUNDS, ...TEXTS, "--border-control", "--accent-fg", "--accent-2", "--accent-2-fg"]) out[name] = hexOf(flatten(resolve(`var(${name})`, tokens), page));
  out["--scrim-photo"] = tokens.get("--scrim-photo")!;
  return out;
}

for (const look of LOOKS_MEASURED)
for (const theme of ["light", "dark"] as const) {
  describe(`${look === null ? "the café's own tokens" : `the ${look} look's tokens`}, ${theme}`, () => {
    const tokens = tokensFor(theme, look);
    const color = (name: string) => resolve(`var(${name})`, tokens);
    const on = (fg: string, ground: Rgba) => ratio(flatten(color(fg), ground), ground);
    const ground = (name: string) => flatten(color(name), flatten(color("--bg"), WHITE));

    for (const g of GROUNDS) {
      it(`reads every text token on ${g} at 4.5:1`, () => {
        const low = TEXTS.map((t) => [t, on(t, ground(g))] as const).filter(([, r]) => r < 4.5);
        expect(low.map(([t, r]) => `${t} ${r.toFixed(2)}`)).toEqual([]);
      });
      it(`draws a control's edge and the accent as a fill on ${g} at 3:1`, () => {
        expect(on("--border-control", ground(g))).toBeGreaterThanOrEqual(3);
        expect(on("--accent", ground(g))).toBeGreaterThanOrEqual(3);
      });
      it(`reads the accent's words on its own tint over ${g} at 4.5:1`, () => {
        expect(on("--accent", flatten(color("--accent-soft"), ground(g)))).toBeGreaterThanOrEqual(4.5);
      });
    }

    it("reads each accent's own words on it, and the danger button's, at 4.5:1", () => {
      expect(on("--accent-fg", ground("--accent"))).toBeGreaterThanOrEqual(4.5);
      expect(on("--accent-2-fg", ground("--accent-2"))).toBeGreaterThanOrEqual(4.5);
      expect(on("--danger-fg", ground("--danger"))).toBeGreaterThanOrEqual(4.5);
    });

    for (const s of STATUSES) {
      it(`reads ${s} on its own ${s}-soft chip over --surface at 4.5:1`, () => {
        expect(on(s, flatten(color(`${s}-soft`), ground("--surface")))).toBeGreaterThanOrEqual(4.5);
      });
    }

    it("reads white on the photo scrim over a white photo at 4.5:1, and the scrim is at least .60", () => {
      const scrim = color("--scrim-photo");
      expect(scrim.a).toBeGreaterThanOrEqual(0.6);
      expect(ratio(color("--scrim-fg"), flatten(scrim, WHITE))).toBeGreaterThanOrEqual(4.5);
    });

    it("keeps the shadow colour at .6 or under", () => {
      expect(color("--shadow-color").a).toBeLessThanOrEqual(0.6);
    });

    it("finds no pair under AA by the kit's own reckoning", () => {
      const kit: ResolvedTokens = { light: asKit("light", look), dark: asKit("dark", look) };
      // The kit also reads its derived 12% status chip, which the café does not draw: its own `-soft` chips are read above.
      expect(aaFailures(kit).filter((p) => p.theme === theme && !/-soft$/.test(p.on)).map((p) => `${p.theme} ${p.fg} on ${p.on} ${p.ratio.toFixed(2)}`)).toEqual([]);
    });
  });
}

describe("the default look's AA fix (comp map O1)", () => {
  it("draws a control's edge in #84848f (light) and #8b8b96 (dark), not --border-strong's 1.1–1.5:1", () => {
    expect(tokensFor("light").get("--border-strong")).toBe("#e2e2e8");
    expect(tokensFor("light").get("--border-control")).toBe("#84848f");
    expect(tokensFor("dark").get("--border-control")).toBe("#8b8b96");
  });
});

describe("the shared names", () => {
  it("defines every token a look may set and every token the app keeps", () => {
    const light = tokensFor("light");
    expect([...SKIN_TOKENS, ...APP_TOKENS].filter((t) => !light.has(t))).toEqual([]);
  });
  it("takes the café's own faces as literal family lists", () => {
    const light = tokensFor("light");
    expect(appFaceProblem(light.get("--app-font-text"))).toBeNull();
    expect(appFaceProblem(light.get("--app-font-mono"))).toBeNull();
  });
});
