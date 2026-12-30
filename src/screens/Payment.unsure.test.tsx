/**
 * PAYMENT WHEN NOBODY KNOWS WHETHER THE CARD WAS CHARGED, as a cashier and as
 * a manager see it; and the refunds of a shift's reports. Rendered to static
 * markup (node), which reads the store's first state.
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';

import { I18nProvider } from '../i18n';
import { usePos, type PosState } from '../state/store';
import type { Unsure } from '../state/tillPay';
import { Payment } from './Payment';
import { refundsOf } from './useDayTaxes';

const first = usePos.getInitialState();
const were = { ...first };
afterEach(() => {
  Object.assign(first, were);
});
const READER = { id: 'prd_1', label: 'Front counter', mode: 'live' as const, online: true, lastSeenAt: 0, locationName: null };
const UNSURE: Unsure = { rid: '1', id: 1, reader: 'Front counter', asking: false, notYet: false, anyway: false };
const payment = (state: Partial<PosState>) => {
  Object.assign(first, {
    connected: true, payMethod: 'card', payments: { on: true, online: false, test: false, refund: false }, readers: [READER], readerId: READER.id,
    ticket: { number: 7, rid: '1', table: null, seats: 1, openedAt: 0, items: [], server: { subtotal: 12.8, goods: 12.8, discount: 0, net: 12.8, rates: [], mode: 'added', tax: 1.06, total: 13.86, due: 13.86, paid: 0, applied: [] } },
    ...state,
  });
  return renderToStaticMarkup(<I18nProvider><Payment /></I18nProvider>).replaceAll(/<!-- -->/g, '');
};
/** Who stands at the till: their role gives a manager the right to refund, and neither the right to look after payments. */
const WHO = { cashier: { payments: { on: true, online: false, test: false, refund: false } }, manager: { payments: { on: true, online: false, test: false, refund: true } } };

describe.each(Object.entries(WHO))('a charge without an answer, for a %s', (_who, state) => {
  it('says what may have happened and who has to look, and offers no “Try again”', () => {
    const shown = payment({ ...state, unsure: UNSURE });
    expect(shown).toContain('The card may already have been charged');
    expect(shown).toMatch(/Front counter gave no answer\..*mark this payment as checked in Adminium, under Payments\./);
    expect(shown).toContain('data-unsure-checked');
    expect(shown).toContain('Use a standalone terminal');
    expect(shown).not.toMatch(/try again/i);
    // The bar's own Charge button is not there either.
    expect(shown).not.toContain('data-charge');
    expect(shown).not.toContain('data-unsure-not-yet');
    expect(payment({ ...state, unsure: { ...UNSURE, notYet: true } })).toContain('Not marked as checked in Adminium yet.');
  });

  it('asks before the money is taken another way, and says what is confirmed', () => {
    const shown = payment({ ...state, unsure: UNSURE, unsureWay: 'cash' });
    expect(shown).toMatch(/role="alertdialog"/);
    expect(shown).toContain('Take the $13.86 another way?');
    expect(shown).toContain('the guest pays twice, and one payment has to be given back. By going on you confirm that you know this.');
    expect(shown).toContain('Take it anyway');
    // Confirmed: it stays in sight on the other tabs.
    const cash = payment({ ...state, unsure: { ...UNSURE, anyway: true }, unsureWay: null, payMethod: 'cash' });
    expect(cash).toContain('data-unsure-band');
    expect(cash).toContain('data-charge');
    expect(cash).not.toContain('alertdialog');
    const terminal = payment({ ...state, unsure: { ...UNSURE, anyway: true }, cardWay: 'terminal' });
    expect(terminal).toContain('data-terminal-slip');
    expect(terminal).toContain('data-unsure-band');
  });
});

describe('a till with no reader of its own', () => {
  it('says it too, and has nothing to charge again with', () => {
    const shown = payment({ readerId: null, unsure: UNSURE });
    expect(shown).toContain('The card may already have been charged');
    expect(shown).not.toContain('data-unsure-checked');
    expect(shown).not.toContain('data-terminal-slip');
  });
});

describe('Payment without such a charge', () => {
  it('is what it was', () => {
    const shown = payment({});
    expect(shown).not.toContain('unsure');
    expect(shown).toContain('data-charge');
  });
});

describe('the refunds of a shift’s reports', () => {
  it('are Adminium’s once read, else the till’s own sum', () => {
    expect([refundsOf(null, 28), refundsOf('failed', 28), refundsOf({ rates: [] }, 28), refundsOf({ rates: [], refunds: 14 }, 28), refundsOf({ rates: [], refunds: 0 }, 28)]).toEqual([28, 28, 28, 14, 0]);
  });
});
