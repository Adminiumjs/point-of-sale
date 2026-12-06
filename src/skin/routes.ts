/**
 * The guests' pages' routes, as a look may name them: the router's customer
 * entries (`surface-nav.ts`: book a table, manage a booking), the gift card's
 * balance (`GIFT_CARD_PATH`; the manifest's route `giftCard`, named `gift-card`
 * here, as a route id is lower case), and the legal pages (their screen comes
 * with the legal wiring). Anything else follows nowhere.
 */
import { useGuests, type GuestView } from "../guests/store.ts";
import { GIFT_CARD_PATH, SURFACE_NAV } from "../surface-nav.ts";

const CUSTOMER = SURFACE_NAV.filter((e) => e.side === "customer");

export const LEGAL_ROUTES = ["legal-notice", "privacy"] as const;
export type LegalRoute = (typeof LEGAL_ROUTES)[number];

/** Every route id: the router's customer entries, the gift card's balance, the legal pages. */
export const ROUTES = [...CUSTOMER.map((e) => e.id), "gift-card", ...LEGAL_ROUTES] as const;
export type RouteId = (typeof CUSTOMER)[number]["id"] | "gift-card" | LegalRoute;

export const isRoute = (to: string): to is RouteId => (ROUTES as readonly string[]).includes(to);

/** The guests' view a route opens, or null (a legal page). */
export function viewOf(to: string): GuestView | null {
  if (to === "gift-card") return "balance";
  const entry = CUSTOMER.find((e) => e.id === to);
  return entry === undefined ? null : (entry.view as GuestView);
}

/** The address a route reads under the surface's base: the router's own path. */
export function hrefOf(to: RouteId): string {
  if (to === "gift-card") return GIFT_CARD_PATH;
  const entry = CUSTOMER.find((e) => e.id === to);
  if (entry !== undefined) return entry.path === "" ? "./" : entry.path;
  return `legal/${to}`;
}

/** What following a route does, or null when it follows nowhere: a page of the guests', or a legal page over it. */
export function routeOf(to: string): (() => void) | null {
  if (!isRoute(to)) return null;
  if ((LEGAL_ROUTES as readonly string[]).includes(to)) return () => useGuests.getState().openLegal(to as LegalRoute);
  const view = viewOf(to);
  return view === null ? null : () => useGuests.getState().setView(view);
}

export function follow(to: string): void {
  routeOf(to)?.();
}
