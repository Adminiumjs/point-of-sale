/**
 * THE GUESTS' PAGES' SKIN SLOTS AND THEIR PROPS, AS TYPES.
 *
 * Point of Sale's customer side is three pages a guest opens from a link (book
 * a table, manage that booking, a gift card's balance), not a site: a look
 * draws its frame only, the owner's one line above the header (the
 * announcement), the header and the footer. Each slot is given exactly the
 * props below and nothing else, so a skin sees what the page chooses to show
 * and never the café's rows behind it. The café's own look (`own.tsx`) is the
 * built-in drawing of each, from the same props.
 *
 * What is never a slot, whatever the look:
 *   - every page's own main (the party, day and time grids, the guest's
 *     details, the confirmation and its code, finding a booking, the change
 *     and the cancel sheet, the gift card's form and balance): the page's,
 *     restyled through tokens only;
 *   - every figure on those pages (a booking code, a balance);
 *   - the privacy line under the booking form;
 *   - the legal band (the legal pages' links, after the footer; the footer's
 *     `legal` is read-only: a skin may repeat them, never replace them).
 *
 * Prop kinds, as the kit names them: text, image (`{ url, alt } | null`, only
 * ever drawn through `src`), route (a route id of the page's, `routes.ts`),
 * target (a route id or a checked `https:`/`mailto:` address the owner typed).
 * A slot's own words come as `t`, each in the guest's language.
 */
import type { Image, Link as KitLink } from "@adminiumjs/skin-kit";

import type { RouteId } from "./routes.ts";

export type { Image };
export type Link = KitLink<RouteId>;

/** A slot's own words, each in the guest's language. */
type Words<K extends string> = { readonly [k in K]: string };

/** The café as its frame shows it. */
export type Brand = {
  /** The venue's name (its settings). */
  name: string;
  /** Its initial ("D"), drawn on the accent while it has no logo. */
  mark: string;
  /** Its logo; null while it has none (the settings keep no picture yet). */
  logo: Image;
  /** The line under its name; null while it has none. */
  tagline: string | null;
};

/** A link the owner typed (the announcement): a route id of the page's, or a checked address. */
export type Target = { label: string; to: string };

/** One of the page's steps (1 · When, 2 · Details, 3 · Confirmed), the current one marked. */
export type Step = { label: string; current: boolean };

/** The page's own controls a slot may place: none (the guests' pages follow the reader's language and theme). */
export const HOSTS = [] as const;
export type HostId = (typeof HOSTS)[number];

export type SlotProps = {
  /** The owner's one line: its words, and a link to one of the page's routes or a checked address. */
  announcement: { text: string; link: Target | null; t: Words<"label"> };
  header: {
    brand: Brand;
    /** The page's title ("Book a table"): the page's one level-1 heading. */
    page: string;
    /** Where the guest is in the page's steps; none on a page without steps (the gift card's balance). */
    steps: Step[];
    t: Words<never>;
  };
  footer: {
    brand: Brand;
    /** "© 2026 Daybreak Coffee", or null where the owner's own lines take its place. */
    line: string | null;
    /** The owner's own lines, in the © line's place; none by default. */
    lines: string[];
    /** The venue's address (its settings), or null while it has none. */
    address: string | null;
    /** The legal pages that are written (read-only: the legal band after the footer always draws them). */
    legal: Link[];
    t: Words<never>;
  };
};

export type SlotId = keyof SlotProps;

type PropName<K extends SlotId> = Exclude<keyof SlotProps[K], "t">;

/** Every prop of every slot, by name: the contract (`public/skin-contract.json`) lists the same. */
export const SLOT_PROPS = {
  announcement: ["text", "link"],
  header: ["brand", "page", "steps"],
  footer: ["brand", "line", "lines", "address", "legal"],
} as const satisfies { readonly [K in SlotId]: readonly PropName<K>[] };

type Unlisted = { [K in SlotId]: Exclude<PropName<K>, (typeof SLOT_PROPS)[K][number]> }[SlotId];
export const SLOT_PROPS_COMPLETE: [Unlisted] extends [never] ? true : never = true;

export type SlotInput<K extends SlotId> = Omit<SlotProps[K], "t">;

/** On a rules screen only these slots draw (the frame); the screen's main is the page's own. Every guest page is one. */
export const RULES_SLOTS: readonly SlotId[] = ["header", "footer"];

/**
 * Every screen the guests' pages draw, by the name the contract gives it: booking a table, managing a booking, a gift
 * card's balance, the page for an address with nothing at it, the legal pages and a closed page. All are rules screens.
 */
export const GUEST_SCREENS = ["book", "manage", "balance", "not-found", "legal", "gated"] as const;
export type GuestScreen = (typeof GUEST_SCREENS)[number];

/** The skin contract the guests' pages speak (`public/skin-contract.json`; the manifest's customer frontend names it). */
export const SKIN_CONTRACT = "1.0";
