/**
 * A CARD AT THE TILL THROUGH ADMINIUM, AND A PAY LINK.
 *
 * The store over a memory sink, a stand-in desk and a stand-in of Adminium's
 * reader and link routes, as the till drives them:
 *
 *   - the till's reader takes what is due: the charge is followed until the
 *     payment is in the till's table, then the ticket closes with the tip the
 *     guest chose on the reader — the till's own tip set aside meanwhile;
 *   - a part of the balance goes on the reader, and the rest is cash;
 *   - declined, cancelled, a cancel that lost the race to the card, a reader
 *     busy at another till, no internet: each said, and none closes the
 *     ticket on a payment that was not taken;
 *   - a standalone terminal's slip: both fields required, then a `card`
 *     payment with the approval code and the last four, never a reference;
 *   - the QR tab: the ticket's pay link, closed by Cancel, and the ticket
 *     closed when the guest pays it; "Mark paid" as always while guests
 *     cannot pay online;
 *   - a charge whose answer never came: the card may have been charged, so no
 *     "try again", and another way only after the cashier's word; known after
 *     a reload; over once the payment turns up, or once it was looked at;
 *   - payments off, or no reader for this till: the card tab is a standalone
 *     terminal, and the tip stays the till's.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setDesk, type Desk, type DeskReply } from '../data/desk';
import { setPayDesk, type PayDesk } from '../data/payDesk';
import { forgetCharge, keepCharge, keptCharge, toTakeOff, type ChargeView, type PayLink, type TillReader } from '../data/payments';
import { SinkError, memorySink, type DataSink, type MemorySink, type SinkRow } from '../data/sink';
import { remaining, tipAmt } from './calc';
import { usePos } from './store';
import { cardPanel, qrPanel, TIMING } from './tillPay';
import { setSink } from './writes';
import { outbox } from './writes';

const INITIAL = usePos.getState();
const s = () => usePos.getState();
let sink: MemorySink;

const settled = async () => {
  for (let i = 0; i < 30; i += 1) {
    await outbox().idle();
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};
const until = async (check: () => boolean, label: string) => {
  for (let i = 0; i < 400; i += 1) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`waited for ${label}`);
};

/** The ticket as Adminium reads it: 24.14 owing until a payment is in. */
const TICKET = (due: string, paid = '0.00'): SinkRow => ({ id: 1, status: 'open', tax_rate_bp: 825, subtotal: '22.30', goods: '22.30', own_discount: '0.00', net: '22.30', tax: '1.84', total: '24.14', due, paid });
const READER: TillReader = { id: 'prd_1', label: 'Front counter', mode: 'live', online: true, lastSeenAt: 0, locationName: null };

interface Ledger {
  due: string;
  payments: SinkRow[];
}

function standInDesk(ledger: Ledger): Desk {
  const reply = (data: SinkRow = {}): DeskReply => ({ data });
  return {
    one: async () => TICKET(ledger.due),
    rows: async (ref, where) => {
      if (ref !== 'payments') return [];
      const w = JSON.stringify(where ?? {});
      const ref_ = /"payment_ref","op":"eq","value":"([^"]+)"/.exec(w)?.[1];
      if (ref_ !== undefined) return ledger.payments.filter((p) => p['payment_ref'] === ref_);
      if (w.includes('not_null')) return ledger.payments.filter((p) => p['payment_ref'] !== null && p['payment_ref'] !== undefined);
      return ledger.payments;
    },
    create: async (_ref, values) => reply(values),
    patch: async (_ref, _id, values) => reply(values),
    dryCreate: async (_ref, values) => reply(values),
    dryUpdate: async (_ref, _id, values) => reply(values),
    oneByOne: async () => ({ results: [], notRun: 0 }),
    lookUp: async () => ({ found: false }),
    stockWords: async () => [],
    writtenBy: async () => null,
    cardPrintUrl: async () => '',
  };
}

/** Adminium's reader and link routes, scripted: what each poll answers, and what was asked. */
function standInPay(over: Partial<PayDesk> = {}): PayDesk & { asked: { op: string; args: unknown[] }[] } {
  const asked: { op: string; args: unknown[] }[] = [];
  const base: PayDesk = {
    readers: async () => [READER],
    charge: async () => view('on_reader'),
    charged: async () => view('on_reader'),
    cancel: async () => view('cancelled'),
    payLink: async () => link(),
    closeLink: async () => undefined,
    ...over,
  };
  const spy = <K extends keyof PayDesk>(op: K) =>
    (async (...args: unknown[]) => {
      asked.push({ op, args });
      return (base[op] as (...a: unknown[]) => unknown)(...args);
    }) as PayDesk[K];
  return { asked, readers: spy('readers'), charge: spy('charge'), charged: spy('charged'), cancel: spy('cancel'), payLink: spy('payLink'), closeLink: spy('closeLink') };
}
const view = (state: ChargeView['state'], more: Partial<ChargeView> = {}): ChargeView => ({ attemptId: 'pat_1', state, amount: 24.14, currency: 'USD', tip: null, brand: null, last4: null, message: null, ...more });
const link = (): PayLink => ({ id: 'plk_1', url: 'https://pay.example/pay/abcdef', mode: 'live', expiresAt: Date.now() + 3_600_000 });

let closes = 0;
/** A sink that answers the close the way Adminium does: paid once nothing is owing. */
function closingSink(ledger: Ledger): DataSink {
  return {
    insert: (ref, values, children) => sink.insert(ref, values, children),
    remove: (ref, id) => sink.remove(ref, id),
    update: async (ref, id, patch) => {
      if (patch['status'] !== 'paid') return sink.update(ref, id, patch);
      if (Number(ledger.due) > 0) throw new SinkError('owing', 'refused', 409, 'STATE_MOVE_REFUSED');
      closes += 1;
      return { ...TICKET('0.00', '24.14'), status: 'paid', charged: (24.14 + Number(patch['tip'] ?? 0)).toFixed(2), tip: patch['tip'] };
    },
  };
}

let ledger: Ledger;
const connect = (pay: PayDesk, more: Partial<ReturnType<typeof usePos.getState>> = {}) => {
  setDesk(standInDesk(ledger));
  setPayDesk(pay);
  setSink(closingSink(ledger));
  usePos.setState({ connected: true, payments: { on: true, online: false, test: false, refund: true }, readers: [READER], readerId: READER.id, ...more });
};
/** A ticket of 24.14 on the register, on Payment. */
const toPayment = async () => {
  s().tapTile('croissant');
  await settled();
  s().openPay();
  await settled();
};

beforeEach(() => {
  TIMING.poll = 5;
  TIMING.linkPoll = 5;
  TIMING.latePoll = 5;
  TIMING.cancelWait = 30_000;
  TIMING.cancelAnswer = 40;
  TIMING.offPoll = 5;
  TIMING.offLate = 5;
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
  TIMING.shown = 5;
  sink = memorySink({ firstNumber: 2001 });
  setSink(sink);
  setDesk(null);
  setPayDesk(null);
  ledger = { due: '24.14', payments: [] };
  usePos.setState(INITIAL, true);
  usePos.setState({ ticket: { number: 1, table: null, seats: 2, openedAt: 0, items: [] }, held: [], kds: [], discount: null, view: 'register', cardPrints: [] });
});
afterEach(() => {
  // Nothing goes on asking behind the next test's back.
  usePos.setState({ view: 'register' });
  setDesk(null);
  setPayDesk(null);
  vi.unstubAllGlobals();
});

describe('the till’s card reader', () => {
  it('takes what is due, follows the charge until the payment is in, and closes the ticket with the reader’s tip', async () => {
    let polls = 0;
    const pay = standInPay({
      charged: async () => {
        polls += 1;
        // The card being read: still on the reader, never a failure.
        if (polls === 2) return view('processing');
        if (polls < 3) return view('on_reader');
        // The reader took it: Adminium writes the payment into the till's table, tip beside it.
        if (ledger.payments.length === 0) {
          ledger.payments.push({ id: 'p-reader', ticket_id: 1, method: 'online', amount: '24.14', tip: '3.35', payment_ref: 'pat_1', payment_last4: '4242', paid_with: 'Visa ••4242', approval_code: 'DEMO01' });
          ledger.due = '0.00';
        }
        return view('paid', { tip: 3.35, last4: '4242', brand: 'Visa' });
      },
    });
    connect(pay);
    // The guest chose a tip on the display; the reader asks for its own.
    usePos.setState({ tip: 2 });
    await toPayment();
    expect(cardPanel(s())).toBe('reader');
    expect(tipAmt(s())).toBe(0);
    expect(s().tipBefore).toEqual({ tip: 2, tipCustom: '' });
    expect(remaining(s())).toBe(24.14);

    s().onCharge();
    await until(() => s().charge?.phase === 'on_reader', 'the reader to hold the amount');
    await until(() => polls >= 2, 'the card being read');
    expect(s().charge?.phase === 'on_reader' || s().charge?.phase === 'recording' || s().view === 'complete').toBe(true);
    // The whole balance: no amount named, Adminium reads what is due itself.
    expect(pay.asked.find((a) => a.op === 'charge')!.args).toEqual([1, 'prd_1', null]);
    await until(() => s().view === 'complete', 'the sale to close');
    expect(s().lastSale).toMatchObject({ tip: 3.35, total: 27.49 });
    expect(s().lastSale!.splits).toEqual([{ method: 'card', via: 'reader', amount: 27.49, tip: 3.35, reader: 'Front counter', id: 'p-reader', last4: '4242', paidWith: 'Visa ••4242' }]);
    // The till wrote no payment of its own: Adminium did.
    expect(sink.calls.some((c) => c.ref === 'payments')).toBe(false);
    // And the next guest's tip is theirs again.
    expect(s().tipBefore).toBeNull();
    expect(s().charge).toBeNull();
  });

  it('puts a part on the reader, and the rest is cash', async () => {
    const pay = standInPay({
      charge: async () => view('on_reader', { amount: 12.07 }),
      charged: async () => {
        if (ledger.payments.length === 0) {
          ledger.payments.push({ id: 'p-half', ticket_id: 1, method: 'online', amount: '12.07', tip: '2.00', payment_ref: 'pat_1', payment_last4: '4242' });
          ledger.due = '12.07';
        }
        return view('paid', { amount: 12.07, tip: 2 });
      },
    });
    connect(pay);
    await toPayment();
    s().setSplitFraction(0.5);
    s().onCharge();
    await until(() => s().splits.length === 1 && s().charge === null, 'the reader’s part');
    expect(pay.asked.find((a) => a.op === 'charge')!.args).toEqual([1, 'prd_1', '12.07']);
    expect(s().splits[0]).toMatchObject({ via: 'reader', amount: 14.07, tip: 2 });
    await settled();
    // What is left is the goods' balance.
    expect(remaining(s())).toBe(12.07);
    expect(s().view).toBe('payment');
  });

  it('says a declined card, a cancel and a busy reader, and closes nothing', async () => {
    let answer: ChargeView = view('declined');
    connect(standInPay({ charged: async () => answer }));
    await toPayment();
    s().onCharge();
    await until(() => s().charge?.phase === 'declined', 'the decline');
    expect(s().view).toBe('payment');

    // Try again: a new charge, then the cashier cancels it on the till.
    answer = view('on_reader');
    s().onCharge();
    await until(() => s().charge?.phase === 'on_reader', 'the second charge');
    s().cancelCharge();
    answer = view('cancelled');
    await until(() => s().charge?.phase === 'cancelled', 'the cancel');
    expect(s().view).toBe('payment');
    expect(s().splits).toEqual([]);

    // Another till holds the reader.
    setPayDesk(standInPay({ charge: async () => Promise.reject(new SinkError('busy', 'refused', 409, 'CONFLICT', null, { reason: 'reader-busy' })) }));
    s().onCharge();
    await until(() => s().charge?.phase === 'busy', 'the busy reader');
  });

  it('a cancel that lost the race to the card is a payment, and it is recorded', async () => {
    let tapped = false;
    const pay = standInPay({
      charged: async () => (tapped ? view('paid', { tip: 0 }) : view('on_reader')),
      cancel: async () => {
        tapped = true;
        ledger.payments.push({ id: 'p-race', ticket_id: 1, method: 'online', amount: '24.14', tip: '0.00', payment_ref: 'pat_1', payment_last4: '4242' });
        ledger.due = '0.00';
        return view('paid');
      },
    });
    connect(pay);
    await toPayment();
    s().onCharge();
    await until(() => s().charge?.phase === 'on_reader', 'the charge');
    s().cancelCharge();
    await until(() => s().charge?.race === true, 'the race');
    await until(() => s().view === 'complete', 'the sale to close');
    expect(s().lastSale!.splits[0]).toMatchObject({ via: 'reader', amount: 24.14 });
  });

  it('without the internet the reader is refused, and the cashier is sent to a standalone terminal', async () => {
    connect(standInPay());
    await toPayment();
    usePos.setState({ online: false });
    s().onCharge();
    expect(s().charge?.phase).toBe('nonet');
    s().useTerminal();
    await settled();
    expect(cardPanel(s())).toBe('terminal');
    // The till's tip is the till's again on a standalone terminal.
    expect(s().tipBefore).toBeNull();
  });

  it('a ticket the reader paid while the till was away only closes: nothing is charged again', async () => {
    const pay = standInPay();
    connect(pay);
    await toPayment();
    // Read back after a reload: the reader's payment is on the ticket, and nothing is owing.
    ledger.due = '0.00';
    await s().refreshTicket(s().ticket.rid);
    usePos.setState({ splits: [{ id: 'p-earlier', method: 'card', via: 'reader', amount: 24.14, tip: 0 }] });
    s().onCharge();
    await until(() => s().view === 'complete', 'the sale to close');
    expect(pay.asked.some((a) => a.op === 'charge')).toBe(false);
  });

  it('keeps the cashier on the charge: another tab waits until it ends', async () => {
    connect(standInPay());
    await toPayment();
    s().onCharge();
    await until(() => s().charge?.phase === 'on_reader', 'the charge');
    s().setMethod('cash');
    expect(s().payMethod).toBe('card');
  });
});

describe('a charge whose answer never came', () => {
  /** What Adminium says while nobody has marked the charge as checked. */
  const notChecked = () => new SinkError('An earlier card payment got no answer', 'refused', 409, 'CONFLICT', null, { reason: 'reader-busy', unanswered: true });
  /** The page loaded anew: the ticket and its payments are read back, what the device keeps stays. */
  const reload = async () => {
    const { ticket, splits } = s();
    usePos.setState(INITIAL, true);
    usePos.setState({ ticket, splits, held: [], kds: [], discount: null, view: 'register', cardPrints: [], connected: true, payments: { on: true, online: false, test: false, refund: true }, readers: [READER], readerId: READER.id });
    s().openPay();
    await settled();
  };
  const unanswered = async (over: Partial<PayDesk> = {}, more: Partial<ReturnType<typeof usePos.getState>> = {}) => {
    const pay = standInPay({ charge: async () => view('sending'), charged: async () => view('unanswered', { message: 'The payment service never answered.' }), ...over });
    connect(pay, more);
    await toPayment();
    s().onCharge();
    await until(() => s().unsure !== null, 'the till to say that nobody knows');
    return pay;
  };
  const paidTickets = () => sink.calls.filter((c) => c.ref === 'payments');

  it('is not a failed one: the till says that nobody knows, and takes nothing another way unasked', async () => {
    const pay = await unanswered();
    expect(s().unsure).toMatchObject({ reader: 'Front counter', anyway: false, notYet: false });
    expect(s().charge).toBeNull();
    // Cash, the QR code, a terminal: each is asked about first, and No changes nothing.
    for (const way of ['cash', 'qr'] as const) {
      s().setMethod(way);
      expect([s().payMethod, s().unsureWay]).toEqual(['card', way]);
      s().payAnyway(false);
      expect([s().payMethod, s().unsureWay, s().unsure?.anyway]).toEqual(['card', null, false]);
    }
    s().useTerminal();
    expect([cardPanel(s()), s().unsureWay]).toEqual(['reader', 'terminal']);
    s().payAnyway(false);
    expect(cardPanel(s())).toBe('reader');
    // Not on the button alone either: whatever tab is open.
    usePos.setState({ payMethod: 'cash', cash: '30' });
    s().onCharge();
    await settled();
    expect(s().unsureWay).toBe('cash');
    expect(paidTickets()).toEqual([]);
    // It never went to the reader again by itself.
    expect(pay.asked.filter((a) => a.op === 'charge')).toHaveLength(1);
  });

  it('takes cash once the cashier confirmed, and forgets the charge with the ticket', async () => {
    await unanswered();
    s().setMethod('cash');
    s().payAnyway(true);
    expect([s().payMethod, s().unsure?.anyway]).toEqual(['cash', true]);
    // The till's own tip is the till's again.
    expect(s().tipBefore).toBeNull();
    ledger.due = '0.00';
    s().cashPreset(30);
    s().onCharge();
    await until(() => s().view === 'complete', 'the sale to close');
    expect(paidTickets()).toHaveLength(1);
    expect([keptCharge(1), s().unsure]).toEqual([null, null]);
  });

  it('takes a standalone terminal’s slip once the cashier confirmed', async () => {
    await unanswered();
    s().useTerminal();
    s().payAnyway(true);
    expect(cardPanel(s())).toBe('terminal');
    s().setSlip('code', 'A1B2');
    s().setSlip('last4', '1881');
    ledger.due = '0.00';
    s().onCharge();
    await until(() => s().view === 'complete', 'the sale to close');
    expect(paidTickets()[0]!.values).toMatchObject({ method: 'card', approval_code: 'A1B2', payment_last4: '1881' });
  });

  it('is asked anew each time Payment opens', async () => {
    await unanswered();
    s().setMethod('cash');
    s().payAnyway(true);
    usePos.setState({ view: 'register' });
    s().openPay();
    await settled();
    expect([s().payMethod, s().unsure?.anyway]).toEqual(['card', false]);
  });

  it('is known after a reload, also while Adminium cannot be asked', async () => {
    await unanswered();
    setPayDesk(standInPay({ charged: async () => Promise.reject(new SinkError('no answer', 'offline', 0, 'NO_ANSWER')) }));
    await reload();
    expect(s().unsure).toMatchObject({ reader: 'Front counter', anyway: false });
    s().setMethod('cash');
    expect([s().payMethod, s().unsureWay]).toEqual(['card', 'cash']);
  });

  it('is learned after a reload in the middle of a charge', async () => {
    connect(standInPay({ charge: async () => view('sending'), charged: async () => view('sending') }));
    await toPayment();
    s().onCharge();
    await until(() => s().charge?.phase === 'sending' && keptCharge(1) !== null, 'the charge');
    setPayDesk(standInPay({ charged: async () => view('unanswered') }));
    await reload();
    await until(() => s().unsure !== null, 'the till to learn it');
    expect(keptCharge(1)).toMatchObject({ attemptId: 'pat_1', unanswered: true });
  });

  it('is told by Adminium of a charge another till sent, and is not “taking another payment”', async () => {
    await unanswered({ charge: async () => Promise.reject(notChecked()) });
    expect(s().unsure).toMatchObject({ reader: 'Front counter', notYet: false });
    expect(keptCharge(1)).toMatchObject({ attemptId: null, unanswered: true });
    // The payment turns up under the other till's charge.
    ledger.payments.push({ id: 'p-other', ticket_id: 1, method: 'online', amount: '24.14', tip: '2.00', payment_ref: 'pat_other', payment_last4: '4242', paid_with: 'Visa ••4242' });
    ledger.due = '0.00';
    await until(() => s().view === 'complete', 'the sale to close');
    expect(s().lastSale).toMatchObject({ tip: 2, total: 26.14 });
    expect(s().lastSale!.splits).toEqual([{ method: 'card', via: 'reader', amount: 26.14, tip: 2, reader: 'Front counter', id: 'p-other', last4: '4242', paidWith: 'Visa ••4242' }]);
  });

  it('is the ticket’s payment when it turns up late: the ticket closes on it, and nothing else is taken', async () => {
    let late = false;
    await unanswered({ charged: async () => (late ? view('paid', { tip: 1.5, last4: '4242', brand: 'Visa' }) : view('unanswered')) });
    // The cashier has turned to cash already, and typed it.
    s().setMethod('cash');
    s().payAnyway(true);
    s().cashPreset(30);
    ledger.payments.push({ id: 'p-late', ticket_id: 1, method: 'online', amount: '24.14', tip: '1.50', payment_ref: 'pat_1', payment_last4: '4242', paid_with: 'Visa ••4242' });
    ledger.due = '0.00';
    late = true;
    await until(() => s().charge?.late === true, 'the late payment on the card tab');
    expect([s().payMethod, s().unsure]).toEqual(['card', null]);
    await until(() => s().view === 'complete', 'the sale to close');
    expect(s().lastSale!.splits).toEqual([{ method: 'card', via: 'reader', amount: 25.64, tip: 1.5, reader: 'Front counter', id: 'p-late', last4: '4242', paidWith: 'Visa ••4242' }]);
    expect(paidTickets()).toEqual([]);
    expect(keptCharge(1)).toBeNull();
  });

  it('that paid a part leaves the rest to take', async () => {
    let late = false;
    await unanswered({ charged: async () => (late ? view('paid', { amount: 12.07 }) : view('unanswered', { amount: 12.07 })) }, {});
    ledger.payments.push({ id: 'p-part', ticket_id: 1, method: 'online', amount: '12.07', tip: '0.00', payment_ref: 'pat_1', payment_last4: '4242' });
    ledger.due = '12.07';
    late = true;
    await until(() => s().splits.length === 1, 'the part');
    await settled();
    expect(s().view).toBe('payment');
    expect(remaining(s())).toBe(12.07);
    expect([s().unsure, keptCharge(1)]).toEqual([null, null]);
  });

  it('is counted once when the late payment was read back with the ticket', async () => {
    await unanswered();
    ledger.payments.push({ id: 'p-late', ticket_id: 1, method: 'online', amount: '24.14', tip: '0.00', payment_ref: 'pat_1', payment_last4: '4242' });
    ledger.due = '0.00';
    setPayDesk(standInPay({ charged: async () => view('paid') }));
    usePos.setState({ splits: [{ id: 'p-late', method: 'card', via: 'reader', amount: 24.14, tip: 0 }] });
    await reload();
    await until(() => keptCharge(1) === null, 'the charge to be settled');
    await settled();
    expect(s().splits).toHaveLength(1);
    expect(s().unsure).toBeNull();
    s().onCharge();
    await until(() => s().view === 'complete', 'the sale to close');
  });

  it('that charged nothing leaves the ticket as it was', async () => {
    let answer = view('unanswered');
    await unanswered({ charged: async () => answer });
    answer = view('cancelled');
    await until(() => s().unsure === null, 'the answer');
    expect([keptCharge(1), s().payMethod, s().charge]).toEqual([null, 'card', null]);
    s().setMethod('cash');
    expect([s().payMethod, s().unsureWay]).toEqual(['cash', null]);
  });

  it('goes on a reader again only once it was marked as checked in Adminium', async () => {
    let checked = false;
    let sent = 0;
    const pay = await unanswered({
      charge: async () => {
        sent += 1;
        if (sent === 1) return view('sending');
        return checked ? view('on_reader', { attemptId: 'pat_2' }) : Promise.reject(notChecked());
      },
      charged: async (id) => {
        if (id === 'pat_1') return view('unanswered');
        if (ledger.payments.length === 0) {
          ledger.payments.push({ id: 'p-second', ticket_id: 1, method: 'online', amount: '24.14', tip: '0.00', payment_ref: 'pat_2', payment_last4: '1881' });
          ledger.due = '0.00';
        }
        return view('paid', { attemptId: 'pat_2', last4: '1881' });
      },
    });
    s().chargeChecked();
    await until(() => s().unsure?.notYet === true, 'Adminium to say not yet');
    expect(s().charge).toBeNull();
    // The charge it is about is still the same one.
    expect(keptCharge(1)).toMatchObject({ attemptId: 'pat_1', unanswered: true });
    checked = true;
    s().chargeChecked();
    await until(() => s().view === 'complete', 'the sale to close');
    expect(s().lastSale!.splits[0]).toMatchObject({ id: 'p-second', via: 'reader', last4: '1881' });
    expect(pay.asked.filter((a) => a.op === 'charge')).toHaveLength(3);
  });

  it('is not mentioned any more once Adminium says that it was marked as checked: cash as usual, unasked', async () => {
    let checked = false;
    await unanswered({ charged: async () => view('unanswered', checked ? { checked: true } : {}) });
    s().setMethod('cash');
    expect(s().unsureWay).toBe('cash');
    checked = true;
    await until(() => s().unsure === null, 'the mark');
    expect([s().unsureWay, s().charge, keptCharge(1)?.unanswered, keptCharge(1)?.checked]).toEqual([null, null, false, true]);
    // Payment opened anew, and the page loaded anew: still nothing to say.
    s().openPay();
    await settled();
    expect(s().unsure).toBeNull();
    await reload();
    expect(s().unsure).toBeNull();
    s().setMethod('cash');
    expect([s().payMethod, s().unsureWay]).toEqual(['cash', null]);
  });

  it('marked while the cashier took cash anyway: the warning goes, the cash stays chosen', async () => {
    let checked = false;
    await unanswered({ charged: async () => view('unanswered', checked ? { checked: true } : {}) });
    s().setMethod('cash');
    s().payAnyway(true);
    expect([s().payMethod, s().unsure?.anyway]).toEqual(['cash', true]);
    checked = true;
    await until(() => s().unsure === null, 'the mark');
    expect(s().payMethod).toBe('cash');
  });

  (['the button of the notice', 'the usual button'] as const).forEach((press) => {
    it(`marked as checked, the card goes on the reader as usual: ${press}`, async () => {
      let checked = false;
      let sent = 0;
      const pay = await unanswered({
        charge: async () => ((sent += 1) === 1 ? view('sending') : view('on_reader', { attemptId: 'pat_2' })),
        charged: async (id) => (id === 'pat_1' ? view('unanswered', checked ? { checked: true } : {}) : view('on_reader', { attemptId: 'pat_2' })),
      });
      checked = true;
      if (press === 'the usual button') {
        await until(() => s().unsure === null, 'the mark');
        s().onCharge();
      } else s().chargeChecked();
      await until(() => s().charge?.attemptId === 'pat_2', press);
      expect(pay.asked.filter((a) => a.op === 'charge')).toHaveLength(2);
      expect(s().unsure).toBeNull();
      expect(keptCharge(1)).toMatchObject({ attemptId: 'pat_2', unanswered: false });
      expect(keptCharge(1)).not.toHaveProperty('checked');
    });
  });

  it('marked as checked, is still the ticket’s payment when it turns up late', async () => {
    let answer = view('unanswered');
    await unanswered({ charged: async () => answer });
    answer = view('unanswered', { checked: true });
    await until(() => s().unsure === null, 'the mark');
    ledger.payments.push({ id: 'p-late', ticket_id: 1, method: 'online', amount: '24.14', tip: '0.00', payment_ref: 'pat_1', payment_last4: '4242' });
    ledger.due = '0.00';
    answer = view('paid', { last4: '4242' });
    await until(() => s().view === 'complete', 'the sale to close');
    expect(s().lastSale!.splits).toHaveLength(1);
    expect(s().lastSale!.splits[0]).toMatchObject({ id: 'p-late', via: 'reader' });
  });

  it('is not taken for the one that was checked when another till’s charge has no answer', async () => {
    let sent = 0;
    // The first one is marked before this till heard that it got no answer: nothing is said about it.
    connect(standInPay({ charge: async () => ((sent += 1) === 1 ? view('sending') : Promise.reject(notChecked())), charged: async () => view('unanswered', { checked: true }) }));
    await toPayment();
    s().onCharge();
    await until(() => keptCharge(1)?.checked === true, 'the mark');
    expect([s().unsure, s().charge]).toEqual([null, null]);
    s().onCharge();
    await until(() => s().unsure !== null, 'the other charge');
    await settled();
    expect(s().unsure).not.toBeNull();
    expect(keptCharge(1)).toMatchObject({ attemptId: null, unanswered: true });
  });

  it('stays when Adminium cannot be asked: no terminal is offered in its place', async () => {
    let sent = 0;
    await unanswered({ charge: async () => ((sent += 1) === 1 ? view('sending') : Promise.reject(new SinkError('no answer', 'offline', 0, 'NO_ANSWER'))) });
    s().chargeChecked();
    await until(() => s().toast !== null, 'the toast');
    expect([s().charge, s().unsure?.anyway, s().unsure?.asking]).toEqual([null, false, false]);
    usePos.setState({ online: false });
    s().chargeChecked();
    await settled();
    expect([s().charge, s().unsure?.asking]).toEqual([null, false]);
  });

  it('belongs to its ticket: the next one starts clean, and it is there when the ticket is back', async () => {
    await unanswered();
    const { ticket } = s();
    usePos.setState({ view: 'register', ticket: { number: 2, table: null, seats: 1, openedAt: 0, items: [] } });
    await settled();
    expect(s().unsure).toBeNull();
    usePos.setState({ ticket });
    s().openPay();
    await settled();
    expect(s().unsure).not.toBeNull();
  });

  it('holds a till with no reader of its own to the same question', async () => {
    connect(standInPay({ charged: async () => view('unanswered') }), { readerId: null });
    s().tapTile('croissant');
    await settled();
    keepCharge(1, { attemptId: 'pat_1', reader: 'Front counter', unanswered: true });
    s().openPay();
    await settled();
    expect(cardPanel(s())).toBe('terminal');
    s().setSlip('code', 'A1B2');
    s().setSlip('last4', '1881');
    s().onCharge();
    await settled();
    expect([s().unsureWay, paidTickets().length]).toEqual(['terminal', 0]);
  });

  it('a charge that ended is not kept: declined, cancelled, refused', async () => {
    connect(standInPay());
    await toPayment();
    for (const state of ['declined', 'cancelled', 'failed'] as const) {
      setPayDesk(standInPay({ charged: async () => view(state) }));
      s().onCharge();
      await until(() => s().charge?.phase === state, state);
      expect([keptCharge(1), s().unsure]).toEqual([null, null]);
    }
  });
});

describe('a charge that is still open', () => {
  const reload = async () => {
    const { ticket, splits } = s();
    usePos.setState(INITIAL, true);
    usePos.setState({ ticket, splits, held: [], kds: [], discount: null, view: 'register', cardPrints: [], connected: true, payments: { on: true, online: false, test: false, refund: true }, readers: [READER], readerId: READER.id });
    s().openPay();
  };
  const cash = () => sink.calls.filter((c) => c.ref === 'payments').map((c) => [c.values?.['method'], c.values?.['amount']]);
  const net = () => new SinkError('no answer', 'offline', 0, 'NO_ANSWER');
  /** On the reader, as `state` says it, until `answer` says something else. */
  const charged = async (state: 'sending' | 'on_reader', over: Partial<PayDesk> = {}) => {
    const now = { answer: view(state) };
    const pay = standInPay({ charge: async () => view(state), charged: async () => now.answer, cancel: async () => view(state), ...over });
    connect(pay);
    await toPayment();
    s().onCharge();
    await until(() => s().charge?.phase === state && s().charge?.attemptId === 'pat_1', 'the charge');
    return { pay, now };
  };

  (['sending', 'on_reader'] as const).forEach((state) => {
    it(`is there again after a reload while it is ${state}, and every other way is asked about first`, async () => {
      const { now } = await charged(state);
      await reload();
      // At once, before Adminium was asked anything.
      expect(s().charge).toMatchObject({ attemptId: 'pat_1', label: 'Front counter', again: true });
      for (const way of ['cash', 'qr', 'gift_card'] as const) {
        s().setMethod(way);
        expect([s().payMethod, s().unsureWay]).toEqual(['card', way]);
        s().payAnyway(false);
      }
      s().useTerminal();
      expect([cardPanel(s()), s().unsureWay]).toEqual(['reader', 'terminal']);
      s().payAnyway(false);
      expect(cash()).toEqual([]);
      // The card goes through: the payment closes the ticket as if nothing had been.
      ledger.payments.push({ id: 'p-reader', ticket_id: 1, method: 'online', amount: '24.14', tip: '1.00', payment_ref: 'pat_1', payment_last4: '4242' });
      ledger.due = '0.00';
      now.answer = view('paid', { tip: 1, last4: '4242', brand: 'Visa' });
      await until(() => s().view === 'complete', 'the sale to close');
      expect(s().lastSale!.splits).toEqual([{ method: 'card', via: 'reader', amount: 25.14, tip: 1, reader: 'Front counter', id: 'p-reader', last4: '4242', paidWith: 'Visa ••4242' }]);
      expect(s().lastSale!.paidAlready).toBeUndefined();
    });
  });

  it('is taken off the reader before the money is taken another way', async () => {
    const { pay } = await charged('on_reader', { cancel: async () => view('cancelled') });
    await reload();
    s().setMethod('cash');
    s().payAnyway(true);
    await until(() => s().payMethod === 'cash', 'cash');
    expect(pay.asked.filter((a) => a.op === 'cancel')).toHaveLength(1);
    // Off for sure: nothing is left to warn of.
    expect([s().unsure, s().charge, keptCharge(1)]).toEqual([null, null, null]);
  });

  it('that cannot be taken off stays in sight while the money is taken another way', async () => {
    await charged('sending');
    await reload();
    s().setMethod('cash');
    s().payAnyway(true);
    await until(() => s().payMethod === 'cash', 'cash');
    expect(s().unsure).toMatchObject({ anyway: true, open: true });
    ledger.due = '0.00';
    s().cashPreset(30);
    s().onCharge();
    await until(() => s().view === 'complete', 'the sale to close');
    expect([cash(), keptCharge(1)]).toEqual([[['cash', 24.14]], null]);
  });

  it('that was paid after all, as the cashier turned to cash, is the payment', async () => {
    const { now } = await charged('on_reader', {
      cancel: async () => {
        ledger.payments.push({ id: 'p-race', ticket_id: 1, method: 'online', amount: '24.14', tip: '0.00', payment_ref: 'pat_1', payment_last4: '4242' });
        ledger.due = '0.00';
        now.answer = view('paid', { tip: 0, last4: '4242' });
        return now.answer;
      },
    });
    await reload();
    s().setMethod('cash');
    s().payAnyway(true);
    await until(() => s().view === 'complete', 'the sale to close');
    expect([cash(), s().lastSale!.splits[0]!.id]).toEqual([[], 'p-race']);
  });

  it('comes back with its ticket when another was on the register meanwhile', async () => {
    await charged('on_reader');
    s().go('register');
    s().hold();
    s().tapTile('croissant');
    await settled();
    s().openPay();
    await settled();
    expect([s().charge, s().unsure]).toEqual([null, null]);
    s().go('register');
    s().resumeHeld(s().held[0]!.number);
    await settled();
    s().openPay();
    expect(s().charge).toMatchObject({ attemptId: 'pat_1', again: true });
    s().setMethod('cash');
    expect([s().payMethod, s().unsureWay]).toEqual(['card', 'cash']);
  });

  it('keeps nobody waiting once Cancel was pressed: another way after the question, or away from Payment', async () => {
    await charged('sending');
    // Before Cancel it is as always: off the reader first.
    s().setMethod('cash');
    expect([s().payMethod, s().unsureWay]).toEqual(['card', null]);
    s().cancelCharge();
    await settled();
    s().setMethod('cash');
    expect([s().payMethod, s().unsureWay]).toEqual(['card', 'cash']);
    s().payAnyway(false);
    s().leaveCharge();
    expect([s().view, s().charge]).toEqual(['register', null]);
    s().openPay();
    expect(s().charge).toMatchObject({ attemptId: 'pat_1', again: true });
  });

  it('says what may have happened when a cancel gets no answer, and waits on if the cashier wants to', async () => {
    TIMING.cancelWait = 20;
    const { now } = await charged('sending');
    s().cancelCharge();
    await until(() => s().unsure !== null, 'the till to say it');
    expect(s().unsure).toMatchObject({ open: true, anyway: false });
    s().useTerminal();
    expect(s().unsureWay).toBe('terminal');
    s().payAnyway(false);
    // "Wait for the reader": the same charge, not a second one.
    s().chargeChecked();
    await until(() => s().charge?.attemptId === 'pat_1', 'the charge again');
    now.answer = view('declined');
    await until(() => s().charge?.phase === 'declined', 'its end');
    expect(keptCharge(1)).toBeNull();
  });

  it('becomes one somebody has to look at when Adminium gives up asking', async () => {
    TIMING.cancelWait = 20;
    const { now } = await charged('sending');
    s().cancelCharge();
    await until(() => s().unsure?.open === true, 'the till to say it');
    now.answer = view('unanswered');
    await until(() => s().unsure?.open === false, 'Adminium to give up');
    expect(keptCharge(1)).toMatchObject({ attemptId: 'pat_1', unanswered: true });
  });

  it('on a reader that dropped off the network asks before the standalone terminal', async () => {
    await charged('on_reader', { readers: async () => [{ ...READER, online: false }] });
    await until(() => s().charge?.phase === 'offline', 'the reader to be off');
    s().useTerminal();
    expect([cardPanel(s()), s().unsureWay]).toEqual(['reader', 'terminal']);
    s().payAnyway(true);
    await until(() => cardPanel(s()) === 'terminal', 'the slip');
    expect(s().unsure).toMatchObject({ open: true, anyway: true });
  });

  it('that cannot be asked about says so until it can, and asks before another way', async () => {
    let up = true;
    await charged('on_reader', { charged: async () => (up ? view('on_reader') : Promise.reject(net())) });
    up = false;
    await until(() => s().charge?.phase === 'nonet', 'the line to be down');
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(s().charge?.phase).toBe('nonet');
    s().useTerminal();
    expect(s().unsureWay).toBe('terminal');
    up = true;
    await until(() => s().charge?.phase === 'on_reader', 'the line to be back');
  });

  it('is known although its sending was never answered, and after a reload in the middle of it', async () => {
    let refuse: (error: unknown) => void = () => undefined;
    connect(standInPay({ charge: () => new Promise((_ok, no) => (refuse = no)) }));
    await toPayment();
    s().onCharge();
    await until(() => keptCharge(1) !== null, 'it to be known before it is sent');
    refuse(net());
    await until(() => s().unsure !== null, 'the till to say it');
    expect(s().unsure).toMatchObject({ open: true });
    await reload();
    expect(s().unsure).toMatchObject({ open: true, reader: 'Front counter' });
    s().setMethod('cash');
    expect(s().unsureWay).toBe('cash');
  });

  it('that Adminium refused to send leaves nothing behind', async () => {
    connect(standInPay({ charge: async () => Promise.reject(new SinkError('off', 'refused', 422, 'VALIDATION_FAILED', null, { reason: 'reader-offline' })) }));
    await toPayment();
    s().onCharge();
    await until(() => s().charge?.phase === 'offline', 'the refusal');
    expect(keptCharge(1)).toBeNull();
    s().useTerminal();
    expect([cardPanel(s()), s().unsureWay]).toEqual(['terminal', null]);
  });

  it('given up while it was being sent is taken off as soon as it has a name', async () => {
    let answer: (view: ChargeView) => void = () => undefined;
    const pay = standInPay({ charge: () => new Promise((ok) => (answer = ok)) });
    connect(pay);
    await toPayment();
    s().onCharge();
    await until(() => keptCharge(1) !== null, 'the sending');
    s().cancelCharge();
    s().leaveCharge();
    answer(view('sending'));
    await until(() => pay.asked.some((a) => a.op === 'cancel'), 'the cancel');
    expect(keptCharge(1)).toMatchObject({ attemptId: 'pat_1', unanswered: false });
  });

  it('is shown at a till with no reader of its own', async () => {
    connect(standInPay(), { readerId: null });
    s().tapTile('croissant');
    await settled();
    keepCharge(1, { attemptId: 'pat_1', reader: 'Front counter', unanswered: false });
    s().openPay();
    expect(s().charge).toMatchObject({ attemptId: 'pat_1' });
    s().setMethod('cash');
    expect([s().payMethod, s().unsureWay]).toEqual(['card', 'cash']);
  });
});

describe('an amount given up while it is on the reader', () => {
  const net = () => new SinkError('no answer', 'offline', 0, 'NO_ANSWER');
  const reload = async () => {
    const { ticket, splits } = s();
    usePos.setState(INITIAL, true);
    usePos.setState({ ticket, splits, held: [], kds: [], discount: null, view: 'register', cardPrints: [], connected: true, payments: { on: true, online: false, test: false, refund: true }, readers: [READER], readerId: READER.id });
    s().openPay();
  };
  /** A reader that holds the amount until a cancel really arrives, as Adminium's does; and a line that can be down. */
  const holding = (over: Partial<PayDesk> = {}) => {
    const reader = { on: false, up: true, cancels: 0, paid: null as Partial<ChargeView> | null };
    const answer = () => (reader.paid !== null ? view('paid', reader.paid) : view(reader.on ? 'on_reader' : 'cancelled'));
    const pay = standInPay({
      charge: async () => {
        if (Number(ledger.due) <= 0) throw new SinkError('At most 0.00 USD can be taken.', 'refused', 422, 'VALIDATION_FAILED', null, { reason: 'amount' });
        reader.on = true;
        return view('on_reader');
      },
      charged: async () => (reader.up ? answer() : Promise.reject(net())),
      cancel: async () => {
        if (!reader.up) throw net();
        reader.cancels += 1;
        if (reader.paid === null) reader.on = false;
        return answer();
      },
      ...over,
    });
    connect(pay);
    return { reader, pay };
  };
  const onReader = async () => {
    await toPayment();
    s().onCharge();
    await until(() => s().charge?.phase === 'on_reader', 'the charge');
  };
  /** Cash, asked about and confirmed, and the ticket closed on it. */
  const payCash = async () => {
    s().setMethod('cash');
    if (s().unsureWay !== null) s().payAnyway(true);
    await until(() => s().payMethod === 'cash', 'cash');
    ledger.due = '0.00';
    s().cashPreset(30);
    s().onCharge();
    await until(() => s().view === 'complete', 'the sale to close');
  };
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  it('comes off once the line is back, after the ticket was paid in cash and closed; until then the till says so', async () => {
    const { reader } = holding();
    await onReader();
    await reload();
    reader.up = false;
    await payCash();
    expect(keptCharge(1)).toBeNull();
    expect(s().takeOff).toMatchObject([{ ticket: '1', attemptId: 'pat_1', reader: 'Front counter', state: 'on' }]);
    await pause(30);
    expect([reader.on, s().takeOff.length]).toEqual([true, 1]);
    reader.up = true;
    await until(() => !reader.on, 'the amount to come off');
    await until(() => s().takeOff.length === 0, 'the till to stop saying it');
    expect([reader.cancels, toTakeOff()]).toEqual([1, []]);
  });

  it('is still asked for after a reload', async () => {
    const { reader } = holding();
    await onReader();
    await reload();
    reader.up = false;
    await payCash();
    usePos.setState(INITIAL, true);
    expect(s().takeOff).toEqual([]);
    usePos.setState({ connected: true });
    expect(s().takeOff).toMatchObject([{ attemptId: 'pat_1', state: 'on' }]);
    reader.up = true;
    await until(() => !reader.on && s().takeOff.length === 0, 'the amount to come off');
  });

  it('is asked for at once when the till is back online', async () => {
    const { reader } = holding();
    TIMING.offPoll = 60_000;
    await onReader();
    await reload();
    reader.up = false;
    await payCash();
    await pause(30);
    usePos.setState({ online: false });
    reader.up = true;
    usePos.setState({ online: true });
    await until(() => !reader.on, 'the amount to come off');
  });

  it('a Cancel that got no answer goes out again, by itself and with "Take it anyway"', async () => {
    TIMING.cancelWait = 20;
    TIMING.offPoll = 60_000;
    const { reader } = holding();
    await onReader();
    reader.up = false;
    s().cancelCharge();
    await until(() => s().unsure !== null, 'the till to say it');
    expect(s().unsure).toMatchObject({ open: true });
    await pause(20);
    reader.up = true;
    await payCash();
    // Off before the cash was taken: nothing is left to warn of.
    expect([reader.on, reader.cancels, s().lastSale!.paidAlready]).toEqual([false, 1, undefined]);
  });

  it('whose sending was never answered is asked for by its ticket', async () => {
    let first = true;
    const reader = { on: false, cancels: 0 };
    holding({
      charge: async () => {
        reader.on = true;
        if (!first) return view('on_reader');
        first = false;
        throw new SinkError('bad gateway', 'offline', 502, 'BAD_GATEWAY');
      },
      cancel: async () => {
        reader.cancels += 1;
        reader.on = false;
        return view('cancelled');
      },
    });
    await toPayment();
    s().onCharge();
    await until(() => s().unsure !== null, 'the till to say it');
    await payCash();
    expect([reader.on, reader.cancels, toTakeOff()]).toEqual([false, 1, []]);
  });

  it('that can no longer be asked for: to be looked at on the reader, until somebody says it is off', async () => {
    let up = false;
    holding({ charge: async () => Promise.reject(up ? new SinkError('At most 0.00 USD can be taken.', 'refused', 422, 'VALIDATION_FAILED', null, { reason: 'amount' }) : net()) });
    await toPayment();
    s().onCharge();
    await until(() => s().unsure !== null, 'the till to say it');
    await payCash();
    up = true;
    await until(() => s().takeOff[0]?.state === 'lost', 'the till to say where to look');
    s().takenOff(s().takeOff[0]!.key);
    expect([s().takeOff, toTakeOff()]).toEqual([[], []]);
  });

  it('charged after all beside the cash: said as money to give back, also after a reload, until that is done', async () => {
    const { reader } = holding();
    await onReader();
    await reload();
    reader.up = false;
    await payCash();
    reader.paid = { tip: 2, last4: '4242', unwritten: true };
    reader.up = true;
    await until(() => s().takeOff[0]?.state === 'charged', 'the late payment');
    expect(s().takeOff[0]).toMatchObject({ amount: 26.14, ticket: '1' });
    usePos.setState(INITIAL, true);
    usePos.setState({ connected: true });
    expect(s().takeOff[0]).toMatchObject({ state: 'charged' });
    s().takenOff(s().takeOff[0]!.key);
    expect(toTakeOff()).toEqual([]);
  });

  it('charged and written down on its ticket is that ticket’s payment, and nothing to give back', async () => {
    const { reader } = holding();
    await onReader();
    await reload();
    ledger.payments.push({ id: 'p-race', ticket_id: 1, method: 'online', amount: '24.14', tip: '0.00', payment_ref: 'pat_1', payment_last4: '4242' });
    ledger.due = '0.00';
    reader.paid = { tip: 0, last4: '4242' };
    s().setMethod('cash');
    s().payAnyway(true);
    await until(() => s().view === 'complete', 'the sale to close');
    await until(() => toTakeOff().length === 0, 'the list to be empty');
    expect([sink.calls.some((c) => c.ref === 'payments'), s().takeOff]).toEqual([false, []]);
  });

  it('comes off too when its ticket closes on a payment written down by hand', async () => {
    TIMING.cancelWait = 20;
    const { reader } = holding();
    await onReader();
    reader.up = false;
    s().cancelCharge();
    await until(() => s().unsure !== null, 'the till to say it');
    ledger.payments.push({ id: 'p-hand', ticket_id: 1, method: 'cash', amount: '24.14', tip: '0.00', payment_ref: null });
    ledger.due = '0.00';
    await s().refreshTicket();
    s().onCharge();
    await until(() => s().view === 'complete', 'the sale to close');
    expect(toTakeOff()).toHaveLength(1);
    reader.up = true;
    await until(() => !reader.on && s().takeOff.length === 0, 'the amount to come off');
  });

  it('is not taken off when the cashier waits for the reader again', async () => {
    TIMING.cancelWait = 20;
    TIMING.offPoll = 60_000;
    const { reader } = holding();
    await onReader();
    reader.up = false;
    s().cancelCharge();
    await until(() => s().unsure !== null, 'the till to say it');
    await pause(20);
    reader.up = true;
    s().chargeChecked();
    await until(() => s().charge?.phase === 'on_reader', 'the charge again');
    expect([toTakeOff(), s().takeOff, reader.on]).toEqual([[], [], true]);
  });
});

describe('the ticket is read again before anything is offered', () => {
  const unansweredNow = async (over: Partial<PayDesk>) => {
    connect(standInPay({ charge: async () => view('sending'), ...over }));
    await toPayment();
    s().onCharge();
    await until(() => s().unsure !== null, 'the till to say that nobody knows');
  };
  const byHand = () => {
    ledger.payments.push({ id: 'p-hand', ticket_id: 1, method: 'card', amount: '24.14', tip: '2.00', payment_ref: null });
    ledger.due = '0.00';
  };
  const wrote = () => sink.calls.filter((c) => c.ref === 'payments');

  it('written down by hand and marked as checked: the ticket closes on that payment', async () => {
    let checked = false;
    await unansweredNow({ charged: async () => view('unanswered', checked ? { checked: true } : {}) });
    byHand();
    checked = true;
    await until(() => s().view === 'complete', 'the sale to close');
    expect(s().lastSale!.splits).toEqual([{ id: 'p-hand', method: 'card', amount: 26.14 }]);
    expect(s().lastSale).toMatchObject({ tip: 2, change: 0, paidAlready: true });
    expect([wrote(), keptCharge(1)]).toEqual([[], null]);
  });

  it('is closed once, however often Charge is pressed', async () => {
    connect(standInPay());
    await toPayment();
    byHand();
    await s().refreshTicket();
    closes = 0;
    s().onCharge();
    s().onCharge();
    s().onCharge();
    await until(() => s().view === 'complete', 'the sale to close');
    await settled();
    expect(closes).toBe(1);
    expect(s().toast?.kind).not.toBe('error');
  });

  it('a busy reader says nothing of a card that was charged already', async () => {
    let state: ChargeView = view('unanswered');
    let sent = 0;
    await unansweredNow({
      charge: async () => {
        sent += 1;
        if (sent === 1) return view('sending');
        throw new SinkError('busy', 'refused', 409, 'CONFLICT', null, { reason: 'reader-busy' });
      },
      charged: async () => state,
    });
    state = view('paid', { tip: 0, unwritten: true });
    await until(() => s().unsure?.taken === true, 'the till to say it');
    s().chargeChecked();
    await until(() => s().unsureWay === 'reader', 'the question');
    s().payAnyway(true);
    await until(() => sent === 2 && s().charge === null, 'the refusal');
    expect(s().unsure?.taken).toBe(true);
    expect(keptCharge(1)).toMatchObject({ taken: true });
  });

  it('a part written down by hand: what is left is on screen, and said', async () => {
    let checked = false;
    await unansweredNow({ charged: async () => view('unanswered', checked ? { checked: true } : {}) });
    ledger.payments.push({ id: 'p-hand', ticket_id: 1, method: 'cash', amount: '10.00', tip: '0.00', payment_ref: null });
    ledger.due = '14.14';
    checked = true;
    await until(() => s().unsure === null, 'the mark');
    expect(remaining(s())).toBe(14.14);
    expect(s().splits.map((one) => one.id)).toEqual(['p-hand']);
    expect(s().toast?.msg).toContain('$14.14');
  });

  it('marked, but the ticket cannot be read: nothing is offered yet', async () => {
    let checked = false;
    await unansweredNow({ charged: async () => view('unanswered', checked ? { checked: true } : {}) });
    const whole = standInDesk(ledger);
    setDesk({ ...whole, one: async () => Promise.reject(new SinkError('no answer', 'offline', 0, 'NO_ANSWER')) });
    checked = true;
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(s().unsure).not.toBeNull();
    setDesk(whole);
    await until(() => s().unsure === null, 'the mark');
  });

  it('refused because less is due: nothing is due, so the ticket closes and no other way is offered', async () => {
    connect(standInPay({ charge: async () => Promise.reject(new SinkError('At most 0.00 USD can be taken.', 'refused', 422, 'VALIDATION_FAILED', null, { reason: 'amount' })) }));
    await toPayment();
    byHand();
    s().onCharge();
    await until(() => s().view === 'complete', 'the sale to close');
    expect(wrote()).toEqual([]);
  });

  it('nothing due and nothing on screen: Charge closes the ticket on what Adminium holds, whichever tab is open', async () => {
    connect(standInPay());
    await toPayment();
    s().setMethod('cash');
    byHand();
    await s().refreshTicket();
    s().onCharge();
    await until(() => s().view === 'complete', 'the sale to close');
    expect(wrote()).toEqual([]);
    expect(s().lastSale).toMatchObject({ change: 0, splits: [{ id: 'p-hand' }] });
  });

  it('an earlier part payment is not the late one, and the late one is', async () => {
    connect(standInPay({ charge: async () => Promise.reject(new SinkError('no answer', 'refused', 409, 'CONFLICT', null, { reason: 'reader-busy', unanswered: true })) }));
    // The first till took a part on the reader; this one has read what is due, and not the payment.
    ledger.due = '12.07';
    ledger.payments.push({ id: 'p-one', ticket_id: 1, method: 'online', amount: '12.07', tip: '0.00', payment_ref: 'pat_one', payment_last4: '4242' });
    await toPayment();
    s().onCharge();
    await until(() => keptCharge(1)?.before !== undefined, 'the payments that are there');
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect([s().unsure !== null, s().charge, s().splits.map((one) => one.id)]).toEqual([true, null, ['p-one']]);
    s().setMethod('cash');
    expect([s().payMethod, s().unsureWay]).toEqual(['card', 'cash']);
    s().payAnyway(false);
    ledger.payments.push({ id: 'p-late', ticket_id: 1, method: 'online', amount: '12.07', tip: '0.00', payment_ref: 'pat_other', payment_last4: '1881' });
    ledger.due = '0.00';
    await until(() => s().view === 'complete', 'the sale to close');
    expect(s().lastSale!.splits.map((one) => one.id)).toEqual(['p-one', 'p-late']);
  });

  it('a late payment that closes the ticket is said on the terminal tab too, and on the receipt’s screen', async () => {
    let answer = view('unanswered');
    await unansweredNow({ charged: async () => answer });
    TIMING.shown = 40;
    s().useTerminal();
    s().payAnyway(true);
    s().setSlip('code', 'A1B2');
    ledger.payments.push({ id: 'p-late', ticket_id: 1, method: 'online', amount: '24.14', tip: '0.00', payment_ref: 'pat_1', payment_last4: '4242' });
    ledger.due = '0.00';
    answer = view('paid', { last4: '4242' });
    await until(() => s().charge?.late === true, 'the late payment');
    expect([s().payMethod, s().slip.code]).toEqual(['card', '']);
    await until(() => s().view === 'complete', 'the sale to close');
    expect(s().lastSale!.paidAlready).toBe(true);
  });

  it('taken, but not written down: said, no way unasked, and closed once somebody wrote it down', async () => {
    TIMING.poll = 1;
    let answer = view('unanswered');
    const pay = standInPay({ charge: async () => view('sending'), charged: async () => answer });
    connect(pay);
    await toPayment();
    s().onCharge();
    await until(() => s().unsure !== null, 'the till to say that nobody knows');
    answer = view('paid', { tip: 0, last4: '4242', unwritten: true });
    await until(() => s().unsure?.taken === true, 'the till to say it');
    s().setMethod('cash');
    expect([s().payMethod, s().unsureWay]).toEqual(['card', 'cash']);
    s().payAnyway(false);
    // On the reader once more only after the cashier's word.
    s().chargeChecked();
    await until(() => s().unsureWay === 'reader', 'the question');
    s().payAnyway(false);
    expect(pay.asked.filter((a) => a.op === 'charge')).toHaveLength(1);
    byHand();
    await until(() => s().view === 'complete', 'the sale to close');
  });

  it('taken and not written down is said too when the charge was marked before, or was never in doubt', async () => {
    TIMING.poll = 1;
    let answer = view('unanswered');
    await unansweredNow({ charged: async () => answer });
    answer = view('unanswered', { checked: true });
    await until(() => s().unsure === null, 'the mark');
    answer = view('paid', { tip: 0, unwritten: true });
    await until(() => s().unsure?.taken === true, 'the till to say it');
    expect(keptCharge(1)).toMatchObject({ taken: true });
    s().payAnyway(false);
    usePos.setState({ view: 'register' });
    forgetCharge(1);
    usePos.setState({ unsure: null });
    s().openPay();
    s().onCharge();
    await until(() => s().unsure?.taken === true, 'the till to say it of a new charge');
  });

  it('a parked ticket that is merged brings its charge along: asked, and on the reader only once it was marked', async () => {
    let checked = false;
    let sent = 0;
    const pay = standInPay({ charge: async () => ((sent += 1) === 1 ? view('sending') : view('on_reader', { attemptId: 'pat_2' })), charged: async (id) => (id === 'pat_2' ? view('on_reader', { attemptId: 'pat_2' }) : view('unanswered', checked ? { checked: true } : {})) });
    connect(pay);
    await toPayment();
    s().onCharge();
    await until(() => s().unsure !== null, 'the till to say that nobody knows');
    usePos.setState({ view: 'register' });
    s().hold();
    s().tapTile('croissant');
    await settled();
    s().doMerge(s().held[0]!.number);
    await settled();
    expect([keptCharge(1), keptCharge(2)]).toMatchObject([null, { attemptId: 'pat_1', unanswered: true, moved: true }]);
    s().openPay();
    expect(s().unsure).not.toBeNull();
    s().setMethod('cash');
    expect([s().payMethod, s().unsureWay]).toEqual(['card', 'cash']);
    s().payAnyway(false);
    // Adminium knows the charge by the other ticket, and would take this one: the till does not ask it to.
    s().chargeChecked();
    await until(() => s().unsure?.notYet === true, 'not yet');
    expect(sent).toBe(1);
    checked = true;
    await until(() => s().unsure === null, 'the mark');
    s().onCharge();
    await until(() => s().charge?.attemptId === 'pat_2', 'the new charge');
  });

  it('two tickets that each hold such a charge are not merged', async () => {
    connect(standInPay({ charge: async () => view('sending'), charged: async () => view('unanswered') }));
    await toPayment();
    s().onCharge();
    await until(() => s().unsure !== null, 'the till to say that nobody knows');
    usePos.setState({ view: 'register' });
    s().hold();
    s().tapTile('croissant');
    await settled();
    keepCharge(2, { attemptId: 'pat_2', reader: 'Front counter', unanswered: true });
    s().doMerge(s().held[0]!.number);
    expect([s().held.length, s().toast?.kind]).toEqual([1, 'error']);
    expect([keptCharge(1)?.attemptId, keptCharge(2)?.attemptId]).toEqual(['pat_1', 'pat_2']);
  });
});

describe('a standalone terminal', () => {
  it('records what the terminal took from its slip: both fields required, a card payment with the code and the last four', async () => {
    connect(standInPay(), { readerId: null });
    await toPayment();
    expect(cardPanel(s())).toBe('terminal');
    s().onCharge();
    await settled();
    expect(s().slip.tried).toBe(true);
    expect(sink.calls.some((c) => c.ref === 'payments')).toBe(false);

    s().setSlip('code', ' ab-12c9 ');
    s().setSlip('last4', '42 42x');
    expect(s().slip).toMatchObject({ code: 'ab12c9', last4: '4242' });
    ledger.due = '0.00';
    s().onCharge();
    await until(() => s().view === 'complete', 'the sale to close');
    const paid = sink.calls.find((c) => c.ref === 'payments')!;
    expect(paid.values).toMatchObject({ method: 'card', amount: 24.14, approval_code: 'AB12C9', payment_last4: '4242' });
    expect(Object.keys(paid.values!)).not.toContain('payment_ref');
    expect(s().lastSale!.splits[0]).toMatchObject({ method: 'card', via: 'terminal', last4: '4242' });
  });

  it('is the card tab whenever payments are off: no reader is offered, and the tip stays the till’s', async () => {
    connect(standInPay(), { payments: { on: false, online: false, test: false, refund: false } });
    usePos.setState({ tip: 2 });
    await toPayment();
    expect(cardPanel(s())).toBe('terminal');
    expect(s().tipBefore).toBeNull();
    expect(tipAmt(s())).toBeGreaterThan(0);
  });

  it('a test reader is offered only to someone rehearsing', async () => {
    const test: TillReader = { ...READER, id: 'prd_t', mode: 'test' };
    connect(standInPay(), { readers: [test], readerId: test.id });
    expect(cardPanel(s())).toBe('terminal');
    usePos.setState({ payments: { on: false, online: false, test: true, refund: false } });
    expect(cardPanel(s())).toBe('reader');
  });
});

describe('the QR tab', () => {
  it('shows the ticket’s pay link while guests can pay online, and closes the ticket when it is paid', async () => {
    const pay = standInPay();
    connect(pay, { payments: { on: true, online: true, test: false, refund: true } });
    await toPayment();
    expect(qrPanel(s())).toBe('link');
    s().setMethod('qr');
    await until(() => s().link?.phase === 'waiting', 'the link');
    expect(s().link).toMatchObject({ amount: 24.14, link: { url: 'https://pay.example/pay/abcdef' } });
    // The guest pays on their phone: Adminium writes the payment.
    ledger.payments.push({ id: 'p-link', ticket_id: 1, method: 'online', amount: '24.14', tip: '0.00', payment_ref: 'pat_9', payment_last4: null, provider: 'Stripe' });
    ledger.due = '0.00';
    await until(() => s().view === 'complete', 'the sale to close');
    expect(s().lastSale!.splits).toEqual([{ method: 'online', via: 'link', amount: 24.14, id: 'p-link', provider: 'Stripe' }]);
    expect(s().lastSale!.tip).toBe(0);
  });

  it('Cancel closes the link; leaving the tab closes it too', async () => {
    const pay = standInPay();
    connect(pay, { payments: { on: true, online: true, test: false, refund: true } });
    await toPayment();
    s().setMethod('qr');
    await until(() => s().link?.phase === 'waiting', 'the link');
    s().closeLink();
    await settled();
    expect(s().link?.phase).toBe('closed');
    expect(pay.asked.filter((a) => a.op === 'closeLink')).toHaveLength(1);
    s().newLink();
    await until(() => s().link?.phase === 'waiting', 'a new link');
    s().setMethod('cash');
    await settled();
    expect(s().link).toBeNull();
    expect(pay.asked.filter((a) => a.op === 'closeLink')).toHaveLength(2);
  });

  it('a link the till could not close stays open, and the till goes on waiting for it', async () => {
    connect(standInPay({ closeLink: async () => Promise.reject(new SinkError('screens only', 'refused', 403, 'FORBIDDEN')) }), { payments: { on: true, online: true, test: false, refund: false } });
    await toPayment();
    s().setMethod('qr');
    await until(() => s().link?.phase === 'waiting', 'the link');
    s().closeLink();
    await until(() => s().toast !== null, 'the toast');
    expect(s().link?.phase).toBe('waiting');
    // Paid after all: the till sees it, and closes the ticket.
    ledger.payments.push({ id: 'p-late', ticket_id: 1, method: 'online', amount: '24.14', tip: '0.00', payment_ref: 'pat_late', payment_last4: null });
    ledger.due = '0.00';
    await until(() => s().view === 'complete', 'the sale to close');
  });

  it('marks the ticket paid by hand, as always, while guests cannot pay online', async () => {
    connect(standInPay(), { payments: { on: true, online: false, test: false, refund: true } });
    await toPayment();
    expect(qrPanel(s())).toBe('mark');
    ledger.due = '0.00';
    s().setMethod('qr');
    s().onCharge();
    await until(() => s().view === 'complete', 'the sale to close');
    expect(sink.calls.find((c) => c.ref === 'payments')!.values).toMatchObject({ method: 'qr' });
  });
});
