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
import { ReaderHolds } from '../components/ReaderHolds';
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

describe('a charge that is still open', () => {
  const RUN = { phase: 'sending' as const, attemptId: 'pat_1', readerId: READER.id, label: 'Front counter', amount: 0, tip: null, paidWith: null, last4: null, race: false, cancelling: false, again: true, rid: '1', seq: 1 };

  it('is on the card tab again after a reload, at a till without a reader of its own too', () => {
    for (const readerId of [READER.id, null]) {
      const shown = payment({ readerId, charge: RUN });
      expect(shown).toContain('data-reader-cancel');
      expect(shown).not.toContain('data-terminal-slip');
      expect(shown).not.toContain('data-charge=');
    }
    expect(payment({ charge: RUN, unsureWay: 'cash' })).toContain('Take it anyway');
  });

  it('that gives no answer to Cancel: the amount may still be on the reader, and the till can wait on', () => {
    const shown = payment({ unsure: { ...UNSURE, open: true } });
    expect(shown).toContain('Front counter hasn’t answered yet, and the amount may still be on it.');
    expect(shown).toContain('Wait for the reader');
    expect(shown).not.toContain('mark this payment as checked');
  });
});

describe('a card that was charged without its payment being written down', () => {
  it('is said as that, and asked about in its own words', () => {
    const shown = payment({ unsure: { ...UNSURE, taken: true }, unsureWay: 'cash' });
    expect(shown).toContain('The card was charged');
    expect(shown).toContain('The payment isn’t written down on this ticket.');
    expect(shown).toContain('If that money isn’t given back, the guest pays twice.');
    expect(shown).not.toContain('The card may already have been charged');
    // On the reader once more is not "another way".
    expect(payment({ unsure: { ...UNSURE, taken: true }, unsureWay: 'reader' })).toContain('Charge the $13.86 again?');
    expect(payment({ unsure: { ...UNSURE, taken: true, anyway: true }, payMethod: 'cash' })).toContain('The guest may be paying twice.');
  });
});

describe('an amount that is still on the reader', () => {
  const holds = (one: object) => {
    Object.assign(first, { takeOff: [{ key: 'k', ticket: '1', number: 1041, attemptId: 'pat_1', readerId: READER.id, reader: 'Front counter', state: 'on', at: 0, ...one }] });
    return renderToStaticMarkup(<I18nProvider><ReaderHolds /></I18nProvider>).replaceAll(/<!-- -->/g, '');
  };
  it('is said on every screen until it is off, and then what is left to do', () => {
    expect(holds({})).toContain('Front counter still has the amount of ticket #1041 on it. Don’t hold a card to it.');
    expect(holds({})).not.toContain('<button');
    expect(holds({ attemptId: null, state: 'lost' })).toMatch(/may still have the amount of ticket #1041 on it\. Cancel it on the reader itself.*It’s off/);
    expect(holds({ state: 'charged', amount: 15.16 })).toMatch(/The card was charged \$15\.16 on Front counter after all.*Give it back in Adminium, under Payments\..*It’s given back/);
    expect([holds({ state: 'unanswered' }), holds({ state: 'paid' })]).toEqual(['', '']);
  });
});

describe('a ticket with nothing left to pay', () => {
  const server = { subtotal: 12.8, goods: 12.8, discount: 0, net: 12.8, rates: [], mode: 'added' as const, tax: 1.06, total: 13.86, due: 0, paid: 13.86, applied: [] };
  it('is only closed, on every tab', () => {
    for (const payMethod of ['card', 'cash', 'qr'] as const) {
      const shown = payment({ payMethod, splits: [{ id: 'p-1', method: 'card', amount: 13.86 }], ticket: { number: 7, rid: '1', table: null, seats: 1, openedAt: 0, items: [], server } as never });
      expect(shown).toContain('Nothing left to pay: close the ticket');
    }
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
