import { describe, expect, it } from "vitest";

import { DEMO_VENUE } from "../guests/demoPort.ts";
import { useGuests } from "../guests/store.ts";
import { needsOf } from "../data/legalNeeds.ts";
import { seesGuestLook } from "../state/store.ts";
import { DEMO } from "../surface.ts";
import { checkedLook, guestsAddress, showPreview, stopPreview, usePreview, venueWith } from "./lookPreview.ts";

describe("the café's look, previewed", () => {
  it("takes only values the saved row could hold", () => {
    expect(checkedLook({ tagline: "Coffee since 1998", accent: "#0f766e", accent_dark: "teal", look: "corner" })).toEqual({ tagline: "Coffee since 1998", accent: "#0f766e", look: "corner" });
    expect(checkedLook({ look: "clear", tagline: "x".repeat(61) })).toEqual({});
    expect(checkedLook({ look: "cafe", accent: "" })).toEqual({ look: "cafe", accent: null });
  });
  it("draws the values over the venue read, and the venue read again when it closes", () => {
    const venue = { ...DEMO_VENUE };
    expect(venueWith(venue, { accent: "#0f766e", look: "corner" })).toMatchObject({ name: venue.name, accent: "#0f766e", look: "corner", tagline: null });
    useGuests.setState({ venue });
    let closed = false;
    showPreview({ look: "editorial", tagline: "Hello" }, { makeLive: async () => true, close: () => (closed = true) });
    expect(usePreview.getState().preview).toEqual({ state: "shown" });
    expect(useGuests.getState().venue).toMatchObject({ look: "editorial", tagline: "Hello" });
    stopPreview();
    expect(usePreview.getState().preview).toBeNull();
    expect(useGuests.getState().venue).toEqual(venue);
    expect(closed).toBe(false);
  });
  it("opens the guests' pages of the same install", () => {
    expect(guestsAddress("/apps/pos/staff/guestlook", "https://cafe.test")).toBe("https://cafe.test/apps/pos/customer/");
    expect(guestsAddress("/apps/pos/harbour/staff/", "https://cafe.test")).toBe("https://cafe.test/apps/pos/harbour/customer/");
  });
});

describe("the Guest pages screen's reads", () => {
  it("takes Adminium's legal needs as it reads them out, and none for anything else", () => {
    expect(needsOf({ data: { reads: true, needs: { missing: ["privacy", 3], identityMissing: true } } })).toEqual({ missing: ["privacy"], identityMissing: true, importFailed: false });
    expect(needsOf({ data: { reads: false, needs: null } })).toBeNull();
    expect(needsOf(null)).toBeNull();
  });
  it("is offered to whoever may write the settings, once they are read", () => {
    const row = { id: "1", tagline: null, accent: null, accent_dark: null, look: null };
    const access = (actions: string[]) => ({ tables: { settings: actions }, roles: [] }) as never;
    expect(seesGuestLook({ connected: true, access: access(["read", "update"]), guestLook: row })).toBe(true);
    // The demo shows it to everyone; a real till only to whoever may update the settings.
    expect(seesGuestLook({ connected: true, access: access(["read"]), guestLook: row })).toBe(DEMO);
    expect(seesGuestLook({ connected: true, access: null, guestLook: null })).toBe(false);
  });
});
