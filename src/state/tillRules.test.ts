/**
 * WHAT THE TILL SAYS AND SENDS WHERE THE SERVER HOLDS THE RULES: a price that
 * changed, a cashier's limit for a discount, a tip after payment, a gift card
 * that holds less than this till thought, hours to be corrected.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setDesk, type Desk } from '../data/desk';
import { demoCards } from '../data/giftCards';
import { memorySink, SinkError, type MemorySink, type SinkRow } from '../data/sink';
import { source } from '../data/source';
import type { PastSale } from '../data/types';
import { fromField, toField } from '../components/AskHours';
import { typedAmount } from '../components/TipAfter';
import { linesTotal } from './calc';
import { MANAGER_ROLE } from './may';
import { discountShare, overLimit, usePos } from './store';
import { outbox, setSink } from './writes';

const INITIAL = usePos.getState();
const s = () => usePos.getState();
let sink: MemorySink;
const settled = async () => {
  for (let i = 0; i < 30; i += 1) {
    await outbox().idle();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};
const access = (...roles: string[]) => ({ tables: {}, roles: roles.map((slug) => ({ slug, name: slug })) }) as never;
const rows = (ref: string) => sink.calls.filter((c) => c.ref === ref);
const desk = (over: Partial<Desk>): Desk => ({ rows: async () => [], one: async () => ({}), ...over }) as Desk;

beforeEach(() => {
  sink = memorySink({ firstNumber: 2001 });
  setSink(sink);
  usePos.setState(INITIAL, true);
  usePos.setState({ ticket: { number: 1, table: null, seats: 2, openedAt: 0, items: [] }, held: [], kds: [], discount: null });
});
afterEach(() => {
  setDesk(null);
  vi.restoreAllMocks();
});

describe('a price that changed on the menu', () => {
  it('shows what the server charges, once, and adds up to its subtotal', async () => {
    const row: SinkRow = { id: 1, status: 'open', tax_rate_bp: 825, subtotal: '4.20', goods: '4.20', own_discount: '0', net: '4.20', tax: '0.35', total: '4.55', due: '4.55' };
    setDesk(desk({ one: async () => row, rows: async (ref) => (ref === 'ticket_items' ? [{ id: 1, price: '4.20' }] : []) }));
    usePos.setState({ connected: true });
    s().tapTile('croissant');
    await settled();
    expect(s().ticket.items.map((li) => li.price)).toEqual([4.2]);
    expect(linesTotal(s().ticket.items)).toBe(4.55);
  });
});

describe('a discount by hand', () => {
  const bowl = () => {
    s().tapTile('croissant');
    return s();
  };
  it('is measured against the goods, whatever its kind', () => {
    const at = bowl();
    expect([discountShare(at, 'pct', 15), discountShare(at, 'comp', 0), discountShare(at, 'amt', 1.9), discountShare(at, 'amt', 50)]).toEqual([15, 100, 50, 100]);
    expect(overLimit(at, 'comp', 0)).toBe(false);
    vi.spyOn(source, 'discountMax').mockReturnValue(20);
    expect([overLimit(at, 'pct', 20), overLimit(at, 'pct', 25), overLimit(at, 'amt', 5)]).toEqual([false, true, true]);
  });

  it('carries a manager’s word when it goes further than a cashier’s own', async () => {
    vi.spyOn(source, 'discountMax').mockReturnValue(20);
    bowl();
    usePos.setState({ access: access('pos-cashier') });
    s().applyDiscount('pct', 50, '50%');
    await settled();
    expect(sink.calls.at(-1)!.values).not.toHaveProperty('discount_allowed');
    usePos.setState({ access: access(MANAGER_ROLE) });
    s().applyDiscount('pct', 50, '50%');
    await settled();
    expect(sink.calls.at(-1)!.values).toMatchObject({ discount_value: 50, discount_allowed: 50 });
    s().applyDiscount('pct', 10, '10%');
    await settled();
    expect(sink.calls.at(-1)!.values).not.toHaveProperty('discount_allowed');
  });
});

describe('a tip after payment', () => {
  const sale = { rid: '7', number: 7, tip: 2, payments: [{ id: 'p1', staffId: 'nobody' }] };
  it('saves what is more or less than before, with who entered it', async () => {
    usePos.setState({ access: access('pos-cashier'), sales: [{ rid: '7', number: 7, tip: 2 } as PastSale] });
    const tips = s().shiftTotals.tips;
    expect(await s().changeTip(sale, 5.5)).toBeNull();
    expect(rows('tip_changes')[0]!.values).toMatchObject({ ticket_id: '7', amount: 3.5 });
    expect(rows('tip_changes')[0]!.values).toHaveProperty('staff_id');
    expect(rows('tip_changes')[0]!.values).not.toHaveProperty('by_manager');
    expect(rows('tip_changes')[0]!.values).not.toHaveProperty('payment_id');
    expect([s().sales[0]!.tip, Math.round((s().shiftTotals.tips - tips) * 100)]).toEqual([5.5, 350]);
    // The same tip again is nothing to save.
    expect(await s().changeTip({ ...sale, tip: 5.5 }, 5.5)).toBeNull();
    expect(rows('tip_changes')).toHaveLength(1);
  });

  it('says to ask a manager when the shift is closed, and changes nothing', async () => {
    usePos.setState({ access: access('pos-cashier') });
    sink.failNext(new SinkError('no', 'refused', 409, 'STATE_MOVE_REFUSED', null, {}));
    expect(await s().changeTip(sale, 5)).toMatch(/manager/);
    expect(s().shiftTotals.tips).toBe(INITIAL.shiftTotals.tips);
  });

  it('is a manager’s word where a manager enters it', async () => {
    usePos.setState({ access: access(MANAGER_ROLE) });
    await s().changeTip(sale, 0);
    expect(rows('tip_changes')[0]!.values).toMatchObject({ amount: -2, by_manager: true });
  });

  it('reads an amount as people type it', () => {
    expect(['5', '5,5', ' 5.50 ', '0', '', '5.555', '-1', 'x'].map(typedAmount)).toEqual([5, 5.5, 5.5, 0, null, null, null, null]);
  });
});

describe('a gift card that pays', () => {
  const card = { ...demoCards()[0]!, status: 'active' as const, balance: 100 };
  const order = () => sink.calls.filter((c) => c.ref === 'gift_card_ledger' || c.ref === 'payments').map((c) => `${c.ref} ${String(c.values!['kind'] ?? c.values!['method'])} ${String(c.values!['amount'])}`);
  beforeEach(() => usePos.setState({ cards: { [card.id]: card }, giftSel: card.id }));

  it('is taken off the card first, then written as the payment', async () => {
    s().tapTile('croissant');
    await settled();
    s().payWithGiftCard();
    await settled();
    expect(order()).toEqual(['gift_card_ledger redeem -4.11', 'payments gift_card 4.11']);
  });

  it('says what is left on the card when it holds less, and takes no payment', async () => {
    s().tapTile('croissant');
    await settled();
    sink.failNext(new SinkError('no', 'refused', 409, 'BALANCE_EXCEEDED', null, { balance: '1.50' }));
    s().payWithGiftCard();
    await settled();
    expect(order()).toEqual(['gift_card_ledger redeem -4.11']);
    expect([s().cards[card.id]!.balance, s().paying]).toEqual([1.5, false]);
  });

  it('gives the card its money back when the payment is not taken', async () => {
    s().tapTile('croissant');
    await settled();
    const insert = sink.insert.bind(sink);
    vi.spyOn(sink, 'insert').mockImplementation(async (ref, values, children) => {
      if (ref === 'payments') throw new SinkError('no', 'refused', 409, 'BALANCE_EXCEEDED', null, { balance: '0' });
      return insert(ref, values, children);
    });
    s().payWithGiftCard();
    await settled();
    expect(order()).toEqual(['gift_card_ledger redeem -4.11', 'gift_card_ledger refund 4.11']);
    expect(s().cards[card.id]!.balance).toBe(100);
  });
});

describe('hours to correct', () => {
  it('sends the right times to a manager, and says why it could not', async () => {
    const made: SinkRow[] = [];
    setDesk(desk({ create: async (_ref, values) => (made.push(values), { data: values }) }));
    const from = Date.parse('2026-05-04T08:00:00Z');
    expect(await s().askHours({ clockId: '12', from, to: null, reason: ' ' })).toBeNull();
    expect(made).toEqual([{ clock_id: 12, wants_in: '2026-05-04T08:00:00.000Z', wants_out: null, reason: null }]);
    setDesk(null);
    expect(await s().askHours({ clockId: '12', from, to: null, reason: '' })).toMatch(/connection/);
  });

  it('keeps a time through its field', () => {
    const at = new Date(2026, 4, 4, 8, 5).getTime();
    expect([toField(at), fromField(toField(at)), fromField('')]).toEqual(['2026-05-04T08:05', at, null]);
  });
});
