/**
 * The guests' pages' built-in looks (`styles/looks.css`), as the values the owner's accent is held to (`brand.ts`):
 * each look's grounds, words and tones, light and dark. `looks.test.ts` holds them equal to the sheet.
 */
import type { HoldLook } from "@adminiumjs/skin-kit";

/** The looks a café may pick, beside its own (`cafe`, no `data-look`). */
export const LOOK_IDS = ["editorial", "corner"] as const;
export type LookId = (typeof LOOK_IDS)[number];

export const isLook = (value: unknown): value is LookId => typeof value === "string" && (LOOK_IDS as readonly string[]).includes(value);

/** Every look the Guest pages screen offers, in its order: the café's own first (`cafe`), then the built-in ones. */
export const OFFERED_LOOKS = ["cafe", ...LOOK_IDS] as const;
export type OfferedLook = (typeof OFFERED_LOOKS)[number];

/** One of the looks offered, by id, or null: an unknown id, a non-string and "" are none. */
export const offeredLookOf = (value: unknown): OfferedLook | null => (typeof value === "string" && (OFFERED_LOOKS as readonly string[]).includes(value) ? (value as OfferedLook) : null);

/**
 * The look a preview or throwaway server names in the served config (`look`, plan 86 K2), for this page load only:
 * held here and nowhere else (no setting, no storage), so the next load wears the café's saved choice again.
 */
let served: OfferedLook | null = null;

/** Take the served config's `look`: one of the looks offered, or nothing (anything else is ignored). */
export function takeServedLook(value: unknown): void {
  served = offeredLookOf(value);
}

/** The served config's look for this page load, or null. */
export const servedLook = (): OfferedLook | null => served;

/**
 * The look the guests' pages wear on the root (`data-look`): the venue's (the saved choice, a served look over it, a
 * preview tab's unsaved one over both), none for the café's own, and none while a skin package is worn (it wins).
 */
export const rootLook = (chosen: string | null, packageWorn: boolean): LookId | null => (isLook(chosen) && !packageWorn ? chosen : null);

export const LOOKS: Record<LookId, HoldLook> = {
  editorial: { tokens: { light: { "--bg": "#f4f0e8", "--surface": "#fbf9f4", "--surface-2": "#f7f3ec", "--surface-3": "#ebe5d9", "--border-control": "#8c8270", "--fg": "#17150f", "--fg-muted": "#47423a", "--fg-subtle": "#57513f", "--accent-fg": "#ffffff", "--accent-2": "#1f3a5f", "--accent-2-fg": "#ffffff", "--pos": "#0a6b4c", "--warn": "#8c4a00", "--danger": "#b01e32", "--info": "#1a52cc" }, dark: { "--bg": "#12110e", "--surface": "#1a1915", "--surface-2": "#211f1a", "--surface-3": "#2b2822", "--border-control": "#8d8676", "--fg": "#f2eee4", "--fg-muted": "#c8c1b2", "--fg-subtle": "#ada596", "--accent-fg": "#17150f", "--accent-2": "#a9c2e3", "--accent-2-fg": "#12110e", "--pos": "#3ecf8e", "--warn": "#e0a458", "--danger": "#ff6b6b", "--info": "#6ea8ff" } }, accent: { light: "#8a1d14", dark: "#f2a091" } },
  corner: { tokens: { light: { "--bg": "#f9f2e6", "--surface": "#fffaf2", "--surface-2": "#fbf5eb", "--surface-3": "#f0e5d4", "--border-control": "#7f6b54", "--fg": "#22180f", "--fg-muted": "#4c3e30", "--fg-subtle": "#5d4e3f", "--accent-fg": "#fffaf2", "--accent-2": "#f0a35c", "--accent-2-fg": "#22180f", "--pos": "#2b6a33", "--warn": "#874d00", "--danger": "#a5311e", "--info": "#285a8c" }, dark: { "--bg": "#15100c", "--surface": "#1d1712", "--surface-2": "#241d17", "--surface-3": "#2f261e", "--border-control": "#a08a72", "--fg": "#f6ece0", "--fg-muted": "#d3c4b2", "--fg-subtle": "#b9a995", "--accent-fg": "#15100c", "--accent-2": "#f4b376", "--accent-2-fg": "#15100c", "--pos": "#74c98a", "--warn": "#e8ae63", "--danger": "#ff8b73", "--info": "#8cb8e8" } }, accent: { light: "#4a2c1a", dark: "#e8c39e" } },
};
