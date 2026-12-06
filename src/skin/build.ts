/**
 * The slots' props, built from what the guests' pages already read: the
 * venue's public settings (its name, mark, address, tagline) and the page's
 * own steps. Nothing here reads a row a slot is not given.
 */
import { bandLinks } from "../guests/legal.ts";
import { useGuests } from "../guests/store.ts";
import type { Brand, SlotInput } from "./props.ts";

export function useBrand(): Brand {
  const venue = useGuests((s) => s.venue);
  const name = venue?.name ?? "";
  const tagline = venue?.tagline ?? null;
  return { name, mark: venue?.mark ?? "", logo: null, tagline: tagline === "" ? null : tagline };
}

export function useFooter(): SlotInput<"footer"> {
  const brand = useBrand();
  const address = useGuests((s) => s.venue?.address ?? null);
  // The legal pages written, read-only: the band after the footer always draws them too.
  const legal = bandLinks(useGuests((s) => s.legal)).map((l) => ({ to: l.to, label: l.label }));
  // The year on the venue's clock is the browser's here: a © line, never a date the guest acts on.
  return { brand, line: brand.name === "" ? null : `© ${String(new Date().getFullYear())} ${brand.name}`, lines: [], address: address === "" ? null : address, legal };
}

/** The owner's one line above the header: none until the café's look layer gives it one. */
export function useAnnouncement(): SlotInput<"announcement"> | null {
  return null;
}
