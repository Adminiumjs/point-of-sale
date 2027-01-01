/**
 * THE ADD-ONS THE TILL WORKS BETTER WITH, AND WHAT EACH SWITCHES ON.
 *
 * The manifest suggests two add-ons and names a feature for each; the till
 * repeats that list (`features.ts`) to know which buttons to show. These hold
 * the two copies together, and hold the manifest to the rule that Point of
 * Sale never REQUIRES an add-on: a café that never emails a receipt must not
 * be made to install an invoicing add-on to open its till.
 */
import { describe, expect, it } from 'vitest';

import manifest from '../manifest.json';
import { DEMO_FEATURES, FEATURES, NO_FEATURES, featuresOf, rotaTooOld } from './features';
import { LOCALE_TAGS } from './i18n/locales';

interface Need {
  key: string;
  range: string;
  reason: Record<string, string>;
}
interface Feature {
  id: string;
  label: Record<string, string>;
  requires: string[];
}
const addOns = (manifest as unknown as { addOns: { requires?: Need[]; suggests: Need[]; features: Feature[] } }).addOns;
const documents = (manifest as unknown as { documents: { kind: string; addOn: string; table: string; feature?: string; mapping: Record<string, unknown> }[] }).documents;

describe('the manifest and the till name the same features', () => {
  it('lists each feature once, with the add-ons the till checks for', () => {
    expect(Object.fromEntries(addOns.features.map((f) => [f.id, f.requires]))).toEqual(FEATURES);
  });

  it('requires no add-on: each is suggested, and only switches its own feature on', () => {
    expect(addOns.requires).toBeUndefined();
    expect(addOns.suggests.map((s) => s.key).sort()).toEqual(['barcode-labels', 'inventory', 'invoices', 'offers', 'staff-rota']);
    for (const feature of addOns.features) for (const key of feature.requires) expect(addOns.suggests.map((s) => s.key)).toContain(key);
  });

  it('gives every reason and every feature label in all eight languages', () => {
    const tags = [...LOCALE_TAGS].sort();
    for (const need of addOns.suggests) {
      expect(Object.keys(need.reason).sort(), need.key).toEqual(tags);
      // Translated, not copied: no language repeats the English words.
      for (const tag of tags) if (tag !== 'en-US') expect(need.reason[tag], `${need.key} ${tag}`).not.toBe(need.reason['en-US']);
    }
    for (const feature of addOns.features) {
      expect(Object.keys(feature.label).sort(), feature.id).toEqual(tags);
      for (const tag of tags) if (tag !== 'en-US') expect(feature.label[tag], `${feature.id} ${tag}`).not.toBe(feature.label['en-US']);
    }
  });

  it('draws each feature’s document through that feature’s add-on', () => {
    const receipt = documents.find((d) => d.kind === 'receipt')!;
    expect(receipt).toMatchObject({ addOn: 'invoices', table: 'tickets', feature: 'emailed-receipts' });
    // The amount taken, tip included — a stored figure, never one the add-on works out again.
    // The sale line by line, the voided lines left out; the stored figures; the amount taken, tip included.
    expect(receipt.mapping).toMatchObject({
      // …and after them what Offers & gift cards took off, each printed as taken off (nothing while it is away).
      items: {
        collections: [
          { table: 'ticket_items', via: 'ticket_id', unless: 'voided_at', columns: { desc: 'name', qty: 'qty', rate: 'price' } },
          { addOn: 'offers', table: 'applied', match: { table: 'source_table', row: 'source_row' }, columns: { desc: 'name', rate: 'amount' }, takenOff: ['rate'] },
        ],
      },
      // Without a tax the prices contain, so the rows add up to the total.
      subtotal: { column: 'paper_subtotal' },
      tax: { column: 'tax' },
      total: { column: 'total' },
      tip: { column: 'tip_now' },
      amount: { column: 'charged' },
      reference: { column: 'number' },
    });
    // The receipt's own number is Adminium's register, not the ticket's.
    expect(receipt.mapping).not.toHaveProperty('number');
    expect(receipt.mapping).not.toHaveProperty('invoiceNumber');
    const labels = documents.find((d) => d.kind === 'label-sheet')!;
    expect(labels).toMatchObject({ addOn: 'barcode-labels', table: 'menu_items', feature: 'shelf-labels' });
    expect(labels.mapping).toMatchObject({ code: { column: 'barcode' }, reference: { column: 'name' } });
    // How many labels is the till's to ask, per request — so the manifest lets a request fill it, and nothing maps it.
    expect((labels as { requestValues?: string[] }).requestValues).toEqual(['count']);
    expect(labels.mapping).not.toHaveProperty('count');
    for (const doc of documents) expect(FEATURES[doc.feature as keyof typeof FEATURES]).toContain(doc.addOn);
  });
});

describe('which features the attached add-ons switch on', () => {
  const addOn = { version: '1.0.3', settings: {} };

  it('switches a feature on only when all its add-ons are attached', () => {
    expect(featuresOf({})).toEqual(NO_FEATURES);
    expect(featuresOf(null)).toEqual(NO_FEATURES);
    expect(featuresOf({ invoices: addOn })).toEqual({ ...NO_FEATURES, 'emailed-receipts': true });
    expect(featuresOf({ 'barcode-labels': addOn })).toEqual({ ...NO_FEATURES, 'shelf-labels': true });
    expect(featuresOf({ invoices: addOn, 'barcode-labels': addOn, 'holiday-calendars': addOn })).toEqual({ ...NO_FEATURES, 'emailed-receipts': true, 'shelf-labels': true });
    // Offers switches two features on at once; Inventory one.
    expect(featuresOf({ offers: addOn })).toEqual({ ...NO_FEATURES, offers: true, 'gift-cards': true });
    expect(featuresOf({ inventory: addOn })).toEqual({ ...NO_FEATURES, stock: true });
    // Points need an Offers that keeps them: an older one, still attached, lists no such table.
    expect(featuresOf({ offers: { ...addOn, tables: { codes: 'offers_codes' } } })).toMatchObject({ offers: true, points: false });
    expect(featuresOf({ offers: { ...addOn, tables: { points_members: 'offers_points_members' } } })).toMatchObject({ offers: true, points: true });
  });

  it('offers the rota\'s clock only from the Staff rota that tells a till its names, as the manifest asks', () => {
    const rota = (version: string | null) => featuresOf({ 'staff-rota': { version, settings: {}, tables: { members: 'staff_rota_members' } } })['rota-clock'];
    expect(['1.0.68', '1.0.7', '0.9.99', null].map(rota)).toEqual([false, false, false, false]);
    expect(['1.0.69', '1.0.70', '1.1.0', '2.0.0'].map(rota)).toEqual([true, true, true, true]);
    // An older one that is there wants an update; none at all wants a connection.
    const old = (version: string) => rotaTooOld({ 'staff-rota': { version, settings: {}, tables: { members: 'staff_rota_members' } } });
    expect([old('1.0.68'), old('1.0.69'), rotaTooOld({}), rotaTooOld(null)]).toEqual([true, false, false, false]);
    expect(addOns.suggests.find((s) => s.key === 'staff-rota')).toMatchObject({ range: '>=1.0.69' });
  });

  it('starts a hosted till with everything off, and the demo with everything its own shop can answer', () => {
    expect(Object.values(NO_FEATURES).every((on) => !on)).toBe(true);
    // The demo's own shop answers codes, offers, gift cards and stock from memory; it has no Adminium to draw a label sheet with.
    expect(DEMO_FEATURES).toEqual({ 'emailed-receipts': true, 'shelf-labels': false, stock: true, offers: true, 'gift-cards': true, points: false, 'rota-clock': false });
  });
});
