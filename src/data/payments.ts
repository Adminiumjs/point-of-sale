/**
 * THE PAYMENTS ADMINIUM TAKES FOR A TICKET: a card reader at the counter, a
 * pay link the guest scans, and what a standalone terminal leaves behind.
 *
 * Adminium writes every payment it takes into the till's own `payments`
 * table, as `online`, with its reference (`payment_ref`), the service it went
 * through (`provider`), what it was paid with (`paid_with`, "Visa ••4242" from
 * a reader) and a reader's approval code and last four. A payment taken on a
 * standalone terminal is the till's own `card` row with the approval code and
 * last four the cashier typed from the slip. Nothing here moves money: the
 * till asks Adminium (`data/desk.ts`) and shows what it answers.
 *
 * Which of these a ticket's payment was is read from the row itself
 * (`wayOf`): Adminium's row with a card's last four came from a reader, one
 * without from a pay link.
 */
import type { StaffPayments } from '../staffConnection';
import type { PayMethod, Split } from './types';

/** A reader paired in Adminium, as a till lists them. */
export interface TillReader {
  id: string;
  label: string;
  mode: 'test' | 'live';
  online: boolean;
  /** When it was last heard from (epoch ms). */
  lastSeenAt: number | null;
  locationName: string | null;
}

/** Where a charge on a reader stands, as Adminium answers it. */
export type ChargeState = 'sending' | 'on_reader' | 'processing' | 'paid' | 'declined' | 'cancelled' | 'failed' | 'unanswered';
export interface ChargeView {
  attemptId: string;
  state: ChargeState;
  /** What was asked of the card, tip apart. */
  amount: number;
  currency: string;
  tip: number | null;
  /** The card's brand ("Visa"), once the reader took it. */
  brand: string | null;
  last4: string | null;
  message: string | null;
  /** An `unanswered` charge somebody has looked at and marked as checked; an older Adminium does not say it. */
  checked?: true;
  /** With `paid`: Adminium could not write the payment down by itself. */
  unwritten?: true;
}

/** A ticket's pay link: the address its QR carries, and until when it works. */
export interface PayLink {
  id: string;
  url: string;
  mode: 'test' | 'live';
  expiresAt: number;
}

/** Nothing switched on: the till reads as it always has. */
export const NO_PAYMENTS: StaffPayments = { on: false, online: false, test: false, refund: false };

/**
 * The readers this till may take a card on: a live one while the till is
 * switched on in Adminium's Payments, a test one only for someone rehearsing
 * (a test charge on a real ticket would land nowhere).
 */
export function usableReaders(readers: readonly TillReader[], payments: StaffPayments): TillReader[] {
  return readers.filter((reader) => (reader.mode === 'live' ? payments.on : payments.test));
}

/** How one payment of a ticket was taken. */
export type PaymentWay = 'reader' | 'link' | 'terminal' | 'card' | 'cash' | 'qr' | 'gift_card';

/** The payment row's own word for how it was taken. */
export function wayOf(row: { method: string; payment_last4?: unknown; approval_code?: unknown }): PaymentWay {
  const filled = (value: unknown) => value !== null && value !== undefined && String(value) !== '';
  if (row.method === 'online') return filled(row.payment_last4) ? 'reader' : 'link';
  if (row.method === 'card') return filled(row.approval_code) ? 'terminal' : 'card';
  if (row.method === 'cash' || row.method === 'qr' || row.method === 'gift_card') return row.method;
  return 'card';
}

/** A refund of this payment sends the money back through the payment service, by itself. */
export const sendsBack = (way: PaymentWay | undefined): boolean => way === 'reader' || way === 'link';

/** The approval code on a terminal slip: letters and digits, at most 12. */
export const APPROVAL_CODE = /^[A-Za-z0-9]{1,12}$/;
/** The card's last four: exactly four digits. */
export const LAST_FOUR = /^\d{4}$/;

/** What is wrong with what was typed from a terminal slip, field by field. */
export function slipErrors(code: string, last4: string): { code: boolean; last4: boolean } {
  return { code: !APPROVAL_CODE.test(code.trim()), last4: !LAST_FOUR.test(last4.trim()) };
}

/** The approval code as it is kept: trimmed, in capitals. */
export const approvalOf = (code: string): string => code.trim().toUpperCase();

/** Why a refund that sends money back is made, as the till keeps it on the refund row. */
export const REFUND_REASONS = ['wrong-item', 'quality', 'changed-mind', 'other'] as const;
export type RefundReason = (typeof REFUND_REASONS)[number];

// ── which reader this till uses: a choice of the device, not of the shop ──

const READER_KEY = 'pos-reader';

/** The reader this device takes cards on, or null for a standalone terminal. */
export function chosenReader(): string | null {
  try {
    const kept = localStorage.getItem(READER_KEY);
    return kept === null || kept === '' ? null : kept;
  } catch {
    return null;
  }
}

/** Keep this device's choice; false when the browser keeps nothing. */
export function chooseReader(id: string | null): boolean {
  try {
    if (id === null) localStorage.removeItem(READER_KEY);
    else localStorage.setItem(READER_KEY, id);
    return true;
  } catch {
    return false;
  }
}

// ── the charges this till sent to a reader, by ticket: kept on the device, so a reload does not forget one ──

/** A charge that went to a reader and whose end this till has not seen. */
export interface KeptCharge {
  /** Adminium's name for it; null when this till was only told that there is one. */
  attemptId: string | null;
  /** The reader's name. */
  reader: string;
  /** Adminium said that it never got an answer: the card may have been charged. */
  unanswered: boolean;
  /** Somebody marked it as checked: nothing is said about it any more, and a payment that turns up late is still taken. */
  checked?: true;
  /** The card was charged, and the payment is not written down on the ticket. */
  taken?: true;
  /** It came with a ticket that was merged into this one: Adminium knows it by that ticket. */
  moved?: true;
  /** With no name for it: the payments that were on the ticket already when this till was told. A late one is none of them. */
  before?: string[];
  /** When it was kept (epoch ms). */
  at: number;
}

const CHARGES_KEY = 'pos-charges';
/** Adminium goes on asking about a charge for a month; after that the till forgets it too. */
const KEPT_FOR = 45 * 24 * 60 * 60_000;

function keptCharges(): Record<string, KeptCharge> {
  try {
    const read = JSON.parse(localStorage.getItem(CHARGES_KEY) ?? '{}') as Record<string, Partial<KeptCharge> | null> | null;
    const since = Date.now() - KEPT_FOR;
    return Object.fromEntries(
      Object.entries(read ?? {}).flatMap(([ticket, one]) =>
        typeof one?.at !== 'number' || one.at < since ? [] : [[ticket, { attemptId: typeof one.attemptId === 'string' ? one.attemptId : null, reader: String(one.reader ?? ''), unanswered: one.unanswered === true, ...(one.checked === true ? { checked: true as const } : {}), ...(one.taken === true ? { taken: true as const } : {}), ...(one.moved === true ? { moved: true as const } : {}), ...(Array.isArray(one.before) ? { before: one.before.map(String) } : {}), at: one.at }]],
      ),
    );
  } catch {
    return {};
  }
}
function writeCharges(all: Record<string, KeptCharge>): void {
  try {
    if (Object.keys(all).length === 0) localStorage.removeItem(CHARGES_KEY);
    else localStorage.setItem(CHARGES_KEY, JSON.stringify(all));
  } catch {
    // A browser that keeps nothing: known until the page is reloaded.
  }
}
export const keptCharge = (ticket: string | number): KeptCharge | null => keptCharges()[String(ticket)] ?? null;
/** Whether a ticket at this till still knows of this charge. */
export const chargeKept = (attemptId: string): boolean => Object.values(keptCharges()).some((one) => one.attemptId === attemptId);
export function keepCharge(ticket: string | number, charge: Omit<KeptCharge, 'at'>): void {
  writeCharges({ ...keptCharges(), [String(ticket)]: { ...charge, at: Date.now() } });
}
/** Its end is known, or its ticket is closed. */
export function forgetCharge(ticket: string | number): void {
  const { [String(ticket)]: gone, ...rest } = keptCharges();
  if (gone !== undefined) writeCharges(rest);
}

/**
 * A ticket merged into another takes its charge along: what is known of it
 * would be lost with the ticket. False when both hold one: neither may go.
 */
export function moveCharge(from: string | number, into: string | number): boolean {
  const goes = keptCharge(from);
  if (goes === null || goes.checked === true) return true;
  const there = keptCharge(into);
  if (there !== null && there.checked !== true) return false;
  keepCharge(into, { ...goes, moved: true });
  forgetCharge(from);
  return true;
}

// ── the amounts still to take off a reader: kept on the device, whatever becomes of their ticket ──

/** An amount the till gave up while it may still be on a reader. */
export interface ToTakeOff {
  key: string;
  /** The ticket, as the database names it, and the number people know it by. */
  ticket: string;
  number: number;
  /** Adminium's name for the charge; null while this till has none. */
  attemptId: string | null;
  readerId: string;
  /** The reader's name. */
  reader: string;
  /**
   * `on`: Adminium is asked to take it off until it is. `unanswered`: nobody knows, and a person looks. `paid`: the
   * card was charged, and its payment is looked for. `charged`: it was charged beside the money taken another way, and
   * has to be given back. `lost`: it cannot be asked about any more, only looked for on the reader itself.
   */
  state: 'on' | 'unanswered' | 'paid' | 'charged' | 'lost';
  /** Adminium answered the request: it goes on with it by itself, and is only asked how it stands. */
  sent?: true;
  /** What the card was charged, tip included. */
  amount?: number;
  /** When it was given up (epoch ms). */
  at: number;
}

const OFF_KEY = 'pos-take-off';
const OFF_STATES: readonly ToTakeOff['state'][] = ['on', 'unanswered', 'paid', 'charged', 'lost'];

export function toTakeOff(): ToTakeOff[] {
  try {
    const read = JSON.parse(localStorage.getItem(OFF_KEY) ?? '[]') as Partial<ToTakeOff>[];
    const since = Date.now() - KEPT_FOR;
    return read.flatMap((one) =>
      typeof one?.at !== 'number' || one.at < since || typeof one.key !== 'string' || typeof one.ticket !== 'string' || !OFF_STATES.includes(one.state!)
        ? []
        : [{ key: one.key, ticket: one.ticket, number: Number(one.number ?? 0), attemptId: typeof one.attemptId === 'string' ? one.attemptId : null, readerId: String(one.readerId ?? ''), reader: String(one.reader ?? ''), state: one.state!, ...(one.sent === true ? { sent: true as const } : {}), ...(typeof one.amount === 'number' ? { amount: one.amount } : {}), at: one.at }],
    );
  } catch {
    return [];
  }
}
export function keepToTakeOff(all: ToTakeOff[]): void {
  try {
    if (all.length === 0) localStorage.removeItem(OFF_KEY);
    else localStorage.setItem(OFF_KEY, JSON.stringify(all));
  } catch {
    // A browser that keeps nothing.
  }
}

// ── the wire ─────────────────────────────────────────────────────────────────

const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);
const amount = (value: unknown): number | null => (value === null || value === undefined || value === '' ? null : Number(value));

/** One reader from `GET /payments/terminal/readers`. */
export function readerOf(raw: unknown): TillReader | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const id = text(r['id']);
  if (id === null) return null;
  return {
    id,
    label: text(r['label']) ?? id,
    mode: r['mode'] === 'live' ? 'live' : 'test',
    online: r['online'] === true,
    lastSeenAt: typeof r['lastSeenAt'] === 'number' ? r['lastSeenAt'] : null,
    locationName: text(r['locationName']),
  };
}

const STATES: readonly ChargeState[] = ['sending', 'on_reader', 'processing', 'paid', 'declined', 'cancelled', 'failed', 'unanswered'];

/** A charge from the terminal routes' `data`. */
export function chargeOf(raw: unknown): ChargeView {
  const r = (raw ?? {}) as Record<string, unknown>;
  const said = STATES.includes(r['state'] as ChargeState) ? (r['state'] as ChargeState) : 'failed';
  // Only a card that was charged has a tip, if it is 0: such a charge did not fail, its payment could not be written down.
  const unwritten = said === 'failed' && amount(r['tip']) !== null;
  const state = unwritten ? 'paid' : said;
  return {
    attemptId: String(r['attemptId'] ?? ''),
    state,
    amount: amount(r['amount']) ?? 0,
    currency: text(r['currency']) ?? '',
    tip: amount(r['tip']),
    brand: text(r['brand']),
    last4: text(r['last4']),
    message: text(r['message']),
    ...(state === 'unanswered' && r['checked'] === true ? { checked: true as const } : {}),
    ...(unwritten ? { unwritten: true as const } : {}),
  };
}

/** A pay link from the links routes' `data`, or null. */
export function payLinkOf(raw: unknown): PayLink | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const id = text(r['id']);
  const url = text(r['url']);
  if (id === null || url === null || typeof r['expiresAt'] !== 'number') return null;
  return { id, url, mode: r['mode'] === 'live' ? 'live' : 'test', expiresAt: r['expiresAt'] };
}

/** A payment on a ticket, from its row, as the till shows it. */
export function splitOf(row: object): Split {
  const r = row as Record<string, unknown>;
  const cents = (value: unknown) => amount(value) ?? 0;
  const way = wayOf(r as { method: string });
  const via = way === 'reader' || way === 'link' || way === 'terminal' ? way : undefined;
  // One of Offers' cards is known by its last four, and by what it held after it paid.
  const card = text(r['card_last4']);
  const reference = card ?? r['reference'] ?? undefined;
  const took = r['method'] === 'gift_card' && amount(r['card_amount']) !== null ? r['card_amount'] : r['amount'];
  const last4 = text(r['payment_last4']);
  const paidWith = text(r['paid_with']);
  const provider = text(r['provider']);
  return {
    id: String(r['id']),
    // A card reader's payment is a card at the till.
    method: way === 'reader' ? 'card' : (r['method'] as PayMethod),
    amount: cents(took) + cents(r['tip']),
    ...(via === undefined ? {} : { via }),
    ...(via === 'reader' ? { tip: cents(r['tip']) } : {}),
    ...(last4 === null ? {} : { last4 }),
    ...(paidWith === null ? {} : { paidWith }),
    ...(provider === null ? {} : { provider }),
    ...(reference === undefined ? {} : { reference: String(reference) }),
    ...(card === null || amount(r['card_balance_after']) === null ? {} : { cardLeft: cents(r['card_balance_after']) }),
  };
}
