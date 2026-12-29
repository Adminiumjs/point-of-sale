import { describe, expect, it } from 'vitest';

import { estimate } from './calc';
import { addRates, leftOf, rateNoOf, ratesOfRow, refundRates, taxOfRow, taxOn, type TaxSettings } from './tax';

const CAFE: TaxSettings = { rates: [1900, 700, null], mode: 'added' };
const STEW = { unit: 13.35, qty: 1, rate: 2 as const };
const LEMONADE = { unit: 4.2, qty: 2, rate: 1 as const };

describe('a ticket at several rates', () => {
  it('taxes each line at its rate and rounds once for each rate', () => {
    const e = estimate([STEW, LEMONADE], null, CAFE);
    expect(e.rates).toEqual([{ no: 1, bp: 1900, net: 8.4, tax: 1.6 }, { no: 2, bp: 700, net: 13.35, tax: 0.93 }]);
    expect([e.subtotal, e.tax, e.total]).toEqual([21.75, 2.53, 24.28]);
  });

  it('takes the tax out of prices that contain it: the guest pays the menu’s numbers', () => {
    const e = estimate([STEW, LEMONADE], null, { ...CAFE, mode: 'included' });
    expect(e.rates).toEqual([{ no: 1, bp: 1900, net: 7.06, tax: 1.34 }, { no: 2, bp: 700, net: 12.48, tax: 0.87 }]);
    expect([e.net, e.tax, e.total]).toEqual([21.75, 2.21, 21.75]);
  });

  it('shares a discount by what was sold at each rate, and no cent is lost', () => {
    expect(leftOf([1000, 500, 500], 333)).toEqual([834, 417, 416]);
    for (let off = 0; off <= 2000; off += 7) expect(leftOf([1000, 501, 499], off).reduce((a, b) => a + b, 0)).toBe(2000 - off);
    expect(leftOf([0, 0, 0], 0)).toEqual([0, 0, 0]);
  });

  it('sells at the first rate what names one the business has not filled in', () => {
    expect([rateNoOf(CAFE, 3), rateNoOf(CAFE, 2), rateNoOf(CAFE, undefined)]).toEqual([1, 2, 1]);
    // A rate of nothing is a rate.
    expect(rateNoOf({ rates: [1900, 0, null], mode: 'added' }, 2)).toBe(2);
    expect(taxOn(1000, 0, 'included')).toBe(0);
  });

  it('a gift card is at no rate', () => {
    expect(estimate([STEW, { unit: 25, qty: 1, load: true }], null, CAFE)).toMatchObject({ net: 13.35, tax: 0.93, total: 39.28, rates: [{ no: 2 }] });
  });
});

describe('a row from Adminium', () => {
  it('says its rates, the way they are counted, and net and tax of those that were used', () => {
    const row = { tax_rate_bp: 1900, tax_rate_2_bp: '700', tax_rate_3_bp: null, tax_mode: 'included', net_1: '0.00', tax_1: 0, net_2: '12.48', tax_2: '0.87', net_3: null };
    expect(taxOfRow(row)).toEqual({ rates: [1900, 700, null], mode: 'included' });
    expect(ratesOfRow(row)).toEqual([{ no: 2, bp: 700, net: 12.48, tax: 0.87 }]);
  });
  it('from before rates: one, on top', () => {
    expect(taxOfRow({ tax_rate_bp: 825 })).toEqual({ rates: [825, null, null], mode: 'added' });
    expect(ratesOfRow({ tax_rate_bp: 825, net: 10 })).toEqual([]);
  });
  it('adds a day up by rate, refunds taken off', () => {
    const day = addRates(addRates([], [{ no: 1, bp: 1900, net: 8.4, tax: 1.6 }, { no: 2, bp: 700, net: 13.35, tax: 0.93 }]), [{ no: 2, bp: 700, net: 13.35, tax: 0.93 }], -1);
    expect(day).toEqual([{ no: 1, bp: 1900, net: 8.4, tax: 1.6 }, { no: 2, bp: 700, net: 0, tax: 0 }]);
  });
});

describe('a refund at several rates', () => {
  // $4.20 at 19 % and $4.20 at 7 %, one of them free: the guest paid for one.
  const pair = { goods: [420, 420, 0], net: [420, 0, 0], tax: [80, 0, 0] } as const;
  it('never gives back more at a rate than was taken there, whichever goes first', () => {
    // The free one comes back: priced again nothing is owed. Then the other: all of it.
    expect(refundRates(pair, [0, 0, 0], [0, 420, 0], 0, 0)).toEqual({ amount: 0, rates: [{ no: 1, net: 0, tax: 0 }, { no: 2, net: 0, tax: 0 }, { no: 3, net: 0, tax: 0 }] });
    expect(refundRates(pair, [0, 420, 0], [420, 0, 0], 0, 500).rates[0]).toEqual({ no: 1, net: 420, tax: 80 });
  });
  it('puts money where there is still room when the goods’ own rate has given all it took', () => {
    const sold = { goods: [1000, 1000, 0], net: [1000, 500, 0], tax: [190, 35, 0] } as const;
    const all = refundRates(sold, [0, 0, 0], [0, 1000, 0], 0, 700);
    expect(all.rates[1]).toEqual({ no: 2, net: 500, tax: 35 });
    expect(all.rates[0]!.net + all.rates[0]!.tax).toBe(165);
  });
});
