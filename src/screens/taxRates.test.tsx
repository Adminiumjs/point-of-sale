/**
 * TAX BY RATE ON THE TILL'S SCREENS: the ticket, the receipt, a refund's
 * figures; and where a shop with one rate sees what it always saw. Rendered to
 * static markup (node), which reads the store's first state.
 */
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TicketPane } from '../components/TicketPane';
import { demoSource } from '../data/demoSource';
import type { LineItem, MenuItem, PastSale, Sale } from '../data/types';
import { I18nProvider } from '../i18n';
import { refundMoney, usePos, type PosState } from '../state/store';
import type { TaxSettings } from '../state/tax';
import { Complete } from './Complete';
import { CustomerDisplay } from './CustomerDisplay';

const first = usePos.getInitialState();
const were = { ...first };
afterEach(() => {
  Object.assign(first, were);
  vi.restoreAllMocks();
});
const html = (node: ReactElement, state: Partial<PosState>) => {
  Object.assign(first, state);
  return renderToStaticMarkup(<I18nProvider>{node}</I18nProvider>).replaceAll(/<!-- -->/g, '');
};

const CAFE: TaxSettings = { rates: [1900, 700, null], mode: 'added' };
const thing = (id: string, name: string, price: number, over: Partial<MenuItem> = {}): MenuItem => ({ id, name, price, cat: 'food', icon: 'utensils', image: '', available: true, ...over });
const MENU = [thing('stew', 'Stew', 13.35, { rate: 2 }), thing('lemonade', 'Lemonade', 4.2), thing('latte', 'Latte', 4.9, { rateAway: 2 })];
const cafe = (tax: TaxSettings = CAFE, menu = MENU) => {
  vi.spyOn(demoSource, 'menu').mockReturnValue(menu);
  vi.spyOn(demoSource, 'tax').mockReturnValue(tax);
};
const li = (id: string, qty = 1, over: Partial<LineItem> = {}): LineItem => ({ key: id, id, qty, selection: {}, note: '', seat: 0, sent: false, ...over });
const ticket = (items: LineItem[], over = {}) => ({ ticket: { number: 6305, table: null, seats: 1, openedAt: 0, items, ...over } });

describe('the ticket', () => {
  it('has a row for each rate on it', () => {
    cafe();
    const shown = html(<TicketPane />, ticket([li('stew'), li('lemonade', 2)]));
    expect(shown.match(/data-tax-row/g)).toHaveLength(2);
    expect(shown).toMatch(/Tax · 19%.*\$1\.60.*Tax · 7%.*\$0\.93/s);
  });
  it('one row where everything is at one rate, and says so where prices contain the tax', () => {
    cafe({ ...CAFE, mode: 'included' });
    const shown = html(<TicketPane />, ticket([li('lemonade')]));
    expect(shown.match(/data-tax-row/g)).toHaveLength(1);
    expect(shown).toContain('Includes tax · 19%');
  });
  it('asks “eat in or take away” only where an item is taxed differently to take away', () => {
    cafe();
    const shown = html(<TicketPane />, ticket([li('latte', 1, { away: true }), li('lemonade')]));
    expect(shown).toContain('data-away');
    // The switch on the one line it matters for.
    expect(shown.match(/aria-pressed="true"[^>]*>.*?Take away/gs)).toHaveLength(1);
    expect(shown).toContain('Tax · 7%');
    cafe(CAFE, MENU.slice(0, 2));
    expect(html(<TicketPane />, ticket([li('stew')]))).not.toContain('data-away');
  });
});

describe('the customer display', () => {
  it('keeps its one word for one rate, and names each of several', () => {
    cafe();
    expect(html(<CustomerDisplay />, ticket([li('lemonade')]))).not.toContain('19%');
    expect(html(<CustomerDisplay />, ticket([li('lemonade'), li('stew')]))).toMatch(/19%.*7%/s);
  });
});

const sale = (over: Partial<Sale>): Partial<PosState> => ({
  lastSale: {
    number: 6305, table: null, subtotal: 17.55, discount: 0, discountLabel: '', tax: 1.73, tip: 0, total: 19.28, splits: [{ method: 'cash', amount: 19.28 }], staff: 'Maya', at: Date.UTC(2026, 11, 28),
    items: [{ name: 'Stew', qty: 1, unit: 13.35, line: 13.35, mod: '', note: '', rateBp: 700 }, { name: 'Lemonade', qty: 1, unit: 4.2, line: 4.2, mod: '', note: '', rateBp: 1900 }],
    ...over,
  } as Sale,
});

describe('the receipt', () => {
  it('marks each item with a letter and lists net, tax and gross for each rate', () => {
    const shown = html(<Complete />, sale({ rates: [{ no: 1, bp: 1900, net: 4.2, tax: 0.8 }, { no: 2, bp: 700, net: 13.35, tax: 0.93 }], taxMode: 'added' }));
    expect(shown).toContain('data-tax-table');
    expect(shown).toMatch(/\$13\.35<span[^>]*> B<\/span>/);
    expect(shown).toMatch(/\$4\.20<span[^>]*> A<\/span>/);
    for (const words of ['A · 19%', 'B · 7%', '$14.28', '$5.00']) expect(shown, words).toContain(words);
  });
  it('is as it always was for one rate on top', () => {
    const shown = html(<Complete />, sale({ rates: [{ no: 1, bp: 825, net: 17.55, tax: 1.45 }], taxMode: 'added' }));
    expect(shown).not.toContain('data-tax-table');
    expect(shown).toContain('>Tax<');
  });
  it('one rate inside the prices: no tax on top of the subtotal, one row below the total', () => {
    const shown = html(<Complete />, sale({ total: 17.55, tax: 2.8, rates: [{ no: 1, bp: 1900, net: 14.75, tax: 2.8 }], taxMode: 'included' }));
    expect(shown.match(/data-tax-table/g)).toHaveLength(1);
    expect(shown).toContain('$14.75');
  });
});

describe('a refund before Adminium has answered', () => {
  const past = (over: Partial<PastSale> = {}): PastSale =>
    ({ number: 1, subtotal: 17.55, discount: 0, tax: 1.73, total: 19.28, refunded: 0, rates: [{ no: 1, bp: 1900, net: 4.2, tax: 0.8 }, { no: 2, bp: 700, net: 13.35, tax: 0.93 }], lines: [{ name: 'Stew', qty: 1, unit: 13.35, refunded: 0, rateNo: 2 }, { name: 'Lemonade', qty: 1, unit: 4.2, refunded: 0, rateNo: 1 }], ...over }) as unknown as PastSale;
  it('gives an item back at the rate it was sold at', () => {
    expect(refundMoney(past(), [0])).toEqual({ sub: 13.35, tax: 0.93, total: 14.28, rates: [{ no: 2, bp: 700, net: 13.35, tax: 0.93 }] });
    expect(refundMoney(past(), [0, 1])).toMatchObject({ sub: 17.55, tax: 1.73, total: 19.28 });
  });
  it('one rate inside the prices: the item’s price, and the tax in it', () => {
    expect(refundMoney(past({ taxMode: 'included', tax: 2.8, total: 17.55, rates: [{ no: 1, bp: 1900, net: 14.75, tax: 2.8 }] }), [1])).toEqual({ sub: 3.53, tax: 0.67, total: 4.2 });
  });
});
