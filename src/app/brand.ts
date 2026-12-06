/**
 * The café's brand on the guests' pages: its accent, held to AA.
 *
 * The owner may type an accent (and one for the dark theme) on the venue's
 * settings. The kit's `holdOwnerTheme` holds it over the café's own colours
 * (`POS_LOOK`, the same values `tokens.css` sets): a colour that would not read
 * as words on every ground, or whose own words would not read on it, is moved
 * until it does; one that is not a colour at all is left out. The held pair is
 * written as `--accent` / `--accent-fg` while the guests' pages are drawn
 * (`GuestsApp`); the till keeps the café's own. Nothing typed means nothing
 * written, so an install with no accent looks as it always has.
 */
import { holdOwnerTheme, type HeldTheme, type HoldLook } from "@adminiumjs/skin-kit";

/** The café's own colours, light and dark, as `tokens.css` sets them (`brand.test.ts` holds the two together). */
export const POS_LOOK: HoldLook = {
  tokens: {
    light: {
      "--bg": "#f6f6f8",
      "--surface": "#ffffff",
      "--surface-2": "#fafafa",
      "--surface-3": "#f1f1f4",
      "--border-control": "#84848f",
      "--fg": "#191920",
      "--fg-muted": "#4a4a54",
      "--fg-subtle": "#5a5a65",
      "--accent-fg": "#ffffff",
      "--accent-2": "#191920",
      "--accent-2-fg": "#ffffff",
      "--pos": "#0b7d59",
      "--warn": "#a95800",
      "--danger": "#cf273c",
      "--info": "#1c59e0",
    },
    dark: {
      "--bg": "#0a0a0d",
      "--surface": "#141419",
      "--surface-2": "#1a1a20",
      "--surface-3": "#24242c",
      "--border-control": "#8b8b96",
      "--fg": "#f4f4f6",
      "--fg-muted": "#b7b7c3",
      "--fg-subtle": "#a1a1ad",
      "--accent-fg": "#0f0f14",
      "--accent-2": "#f4f4f6",
      "--accent-2-fg": "#0f0f14",
      "--pos": "#3ecf8e",
      "--warn": "#e0a458",
      "--danger": "#ff6b6b",
      "--info": "#6ea8ff",
    },
  },
  accent: { light: "#4f46e5", dark: "#99a5ff" },
};

export interface OwnerBrand {
  accent: string | null;
  accentDark: string | null;
}

/** The owner's accent as held, with the words drawn on it, per theme; null when the owner typed none that holds. */
export function heldAccent(owner: OwnerBrand | null, ground: HoldLook = POS_LOOK): { light: { accent: string; fg: string }; dark: { accent: string; fg: string } } | null {
  const held: HeldTheme = holdOwnerTheme(ground, { accent: owner?.accent ?? null, accentDark: owner?.accentDark ?? null });
  if (held.accentPair === null) return null;
  const fg = (theme: "light" | "dark") => held.tokens[theme]["--accent-fg"] ?? ground.tokens[theme]["--accent-fg"]!;
  return { light: { accent: held.accentPair.light, fg: fg("light") }, dark: { accent: held.accentPair.dark, fg: fg("dark") } };
}

/** The sheet that writes the held accent over the café's own; null when there is none. */
export function brandCss(owner: OwnerBrand | null, ground: HoldLook = POS_LOOK): string | null {
  const pair = heldAccent(owner, ground);
  if (pair === null) return null;
  const one = (p: { accent: string; fg: string }) => `--accent: ${p.accent}; --accent-fg: ${p.fg};`;
  // On the root (every token reads the accent there), one step over a look's own blocks, so the owner's accent wins.
  return [`:root:root:root:root { ${one(pair.light)} }`, `:root:root:root:root[data-theme="dark"] { ${one(pair.dark)} }`].join("\n");
}

/** Write the brand's sheet into the page; the returned function takes it out again. */
export function applyBrand(owner: OwnerBrand | null, ground: HoldLook = POS_LOOK): () => void {
  if (typeof document === "undefined") return () => {};
  const css = brandCss(owner, ground);
  if (css === null) return () => {};
  const style = document.createElement("style");
  style.dataset["brand"] = "pos";
  style.textContent = css;
  document.head.append(style);
  return () => style.remove();
}
