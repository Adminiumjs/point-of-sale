/**
 * The parts of the till that work only with an add-on.
 *
 * Point of Sale needs no add-on to sell: the printed receipt is its own,
 * drawn here and printed at once, offline included. Two things are better
 * done by an add-on the shop may or may not have, so the manifest SUGGESTS
 * them and names a feature for each (`addOns.features`):
 *
 *   emailed-receipts   the receipt emailed to a guest, drawn by Invoices &
 *                      Receipts on an 80 mm roll and carried by the email;
 *   shelf-labels       a sheet of shelf labels from an item's barcode, drawn
 *                      by Barcode labels (retail).
 *
 *   stock              how many are left on a tile, and where a returned item
 *                      goes (Inventory);
 *   offers             codes, vouchers and staff discounts on the ticket,
 *                      worked out by Offers & gift cards;
 *   gift-cards         gift cards kept by Offers & gift cards, once the shop
 *                      has brought the till's own cards in;
 *   rota-clock         working hours kept in Staff rota, once a manager has
 *                      moved them there: the till shows who is in, and "Clock
 *                      in" opens the rota's shared clock (`state/rotaClock.ts`);
 *   points             the guests' points kept by Offers & gift cards, once
 *                      the shop has moved them there. Only an Offers that
 *                      keeps points switches it on (`FEATURE_TABLES`).
 *
 * A feature is ON when every add-on it needs is attached to this app and
 * switched on for it — which is exactly what the staff config's `addOns`
 * lists. Off, its buttons are not there at all: a button whose request the
 * server would refuse is a promise the till cannot keep.
 *
 * The list below is the manifest's, repeated for the screens; a test holds
 * the two together.
 */
import type { AttachedAddOn } from './staffConnection';

export const FEATURES = {
  'emailed-receipts': ['invoices'],
  'shelf-labels': ['barcode-labels'],
  stock: ['inventory'],
  offers: ['offers'],
  'gift-cards': ['offers'],
  points: ['offers'],
  'rota-clock': ['staff-rota'],
} as const satisfies Record<string, readonly string[]>;

/** A feature that needs a table of its add-on: an older version of it, still attached, has no such table and does not switch it on. */
const FEATURE_TABLES: Partial<Record<keyof typeof FEATURES, { addOn: string; table: string }>> = { points: { addOn: 'offers', table: 'points_members' }, 'rota-clock': { addOn: 'staff-rota', table: 'members' } };

export type FeatureId = keyof typeof FEATURES;
export type Features = Readonly<Record<FeatureId, boolean>>;

/** Every feature off: a hosted till before its config says otherwise. */
export const NO_FEATURES: Features = { 'emailed-receipts': false, 'shelf-labels': false, stock: false, offers: false, 'gift-cards': false, points: false, 'rota-clock': false };

/**
 * The demo's: it stands for a shop that attached Invoices & Receipts, Offers &
 * gift cards and Inventory. The email is asked for and queued (in memory, like
 * every demo write). Codes, offers, staff discounts, gift cards and stock
 * words are on too — answered by the demo's own shop (`data/demoShop.ts`)
 * from the demo café's own figures, with no add-on called: the demo has no
 * server, so its figures are its own, and it says so nowhere as an estimate.
 * It has no Adminium to draw a label sheet, so shelf labels stay off rather
 * than offer a button that could only pretend; and it keeps the till's own
 * points, which every shop starts with.
 */
export const DEMO_FEATURES: Features = { 'emailed-receipts': true, 'shelf-labels': false, stock: true, offers: true, 'gift-cards': true, points: false, 'rota-clock': false };

/** Which features the attached add-ons switch on. */
export function featuresOf(addOns: Readonly<Record<string, AttachedAddOn>> | null | undefined): Features {
  const present = new Set(Object.keys(addOns ?? {}));
  const on = (id: FeatureId) => {
    const own = FEATURE_TABLES[id];
    return FEATURES[id].every((key) => present.has(key)) && (own === undefined || addOns?.[own.addOn]?.tables?.[own.table] !== undefined);
  };
  return { 'emailed-receipts': on('emailed-receipts'), 'shelf-labels': on('shelf-labels'), stock: on('stock'), offers: on('offers'), 'gift-cards': on('gift-cards'), points: on('points'), 'rota-clock': on('rota-clock') };
}
