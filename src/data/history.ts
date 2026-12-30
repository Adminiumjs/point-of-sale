/**
 * Closed sales, read when Refund asks — never at boot.
 *
 * Refund starts from "Today's tickets" and can find an older sale by its
 * number. Neither belongs in the boot read set (a busy day is hundreds of
 * tickets nobody refunds), so they are read on demand, through the same port
 * the snapshot uses, and only for the ticket being looked at: its lines, their
 * options (for the line's description), how it was paid, and what earlier
 * refunds already gave back.
 *
 *   demoHistory   the demo's seeded sales
 *   portHistory   Adminium's tables, as the signed-in staff member
 *
 * The till adds the sales it closes itself (the store keeps them), so a sale
 * rung up a minute ago is on the list before any read.
 */
import { DEMO } from '../surface';
import { pointsFor } from '../state/points';
import { addRates, ratesOfRow, taxOfRow, type RateNo, type RateSum } from '../state/tax';
import { seedSales } from './demo';
import { listAll, listIn } from './listing';
import { wayOf } from './payments';
import type { ListCondition, SnapshotPort } from './snapshotPort';
import type { PastLine, PastSale, PayMethod } from './types';
import { instant, venueDay, venueMidnight } from './venueTime';

export interface SalesHistory {
  /** Today's paid tickets, newest first. */
  today(): Promise<PastSale[]>;
  /** Paid tickets with this number, whenever they closed. */
  find(number: string): Promise<PastSale[]>;
  /** What was taxed at each rate since a moment, refunds taken off, and what was given back; a refund that could not be sent is in neither. */
  taxes(since: number): Promise<DayTaxes>;
}

export interface DayTaxes {
  /** One row for each rate, in money: added up from what Adminium worked out ticket by ticket. */
  rates: RateSum[];
  /** What was given back in all; left out where there is nobody to ask (the demo). */
  refunds?: number;
}
const NO_TAXES: DayTaxes = { rates: [] };

export const demoHistory: SalesHistory = {
  today: async () => seedSales(),
  find: async (number) => seedSales().filter((sale) => String(sale.number) === digits(number)),
  // One rate: nothing to tell apart.
  taxes: async () => NO_TAXES,
};

/** Before the hosted till sets its reader: nothing to list (the demo lists its own). */
const noHistory: SalesHistory = { today: async () => [], find: async () => [], taxes: async () => NO_TAXES };
let current: SalesHistory = DEMO ? demoHistoryFor() : noHistory;
function demoHistoryFor(): SalesHistory {
  return demoHistory;
}
export const history = (): SalesHistory => current;
/** Read from Adminium from now on (the hosted till). */
export function setHistory(next: SalesHistory): void {
  current = next;
}

const digits = (value: string): string => value.replace(/\D+/g, '');

type Num = number | string;
type Key = number | string;
interface WireTicket {
  id: Key;
  number: string | null;
  table_id: Key | null;
  subtotal: Num;
  tax: Num;
  total: Num;
  tax_rate_bp?: Num | null;
  tax_rate_2_bp?: Num | null;
  tax_rate_3_bp?: Num | null;
  tax_mode?: string | null;
  tip?: Num | null;
  tip_now?: Num | null;
  staff_id?: Key | null;
  closed_at: string | null;
  customer_id: Key | null;
  points_member?: Key | null;
}
interface WireLine {
  id: Key;
  ticket_id: Key;
  name: string;
  qty: Num;
  unit_price: Num;
  price?: Num | null;
  voided_at: string | null;
  gift_card_id: Key | null;
  /** The same, of a card Offers keeps. */
  card_id?: Key | null;
  rate_no?: Num | null;
}
interface WireOption {
  ticket_item_id: Key;
  modifier_id: Key | null;
}
interface WirePayment {
  id?: Key;
  ticket_id: Key;
  method: PayMethod;
  reference: string | null;
  amount?: Num | null;
  staff_id?: Key | null;
  /** The last four of a gift card kept by Offers, when one paid, and what it paid (`amount` stays nothing). */
  card_last4?: string | null;
  /** A payment Adminium took, or one a standalone terminal's slip recorded: the card's last four, the reader's words, the service. */
  payment_last4?: string | null;
  approval_code?: string | null;
  paid_with?: string | null;
  provider?: string | null;
  card_amount?: Num | null;
  paid_at: string;
}
interface WireRefund {
  id: Key;
  ticket_id: Key;
  amount: Num;
  tax?: Num | null;
  refund_state?: string | null;
  refunded_at?: string | null;
}
interface WireRefundItem {
  refund_id: Key;
  ticket_item_id: Key;
  qty: Num;
  back_to?: string | null;
}
/** A line of the points history the till keeps itself. */
interface WirePoints {
  ticket_id: Key | null;
  kind: string;
  points: Num;
}

/** The gift card that paid, when one did: a refund can go back onto it. */
const giftCodeOf = (paid: WirePayment[]): string | undefined => paid.find((p) => p.method === 'gift_card' && p.reference !== null)?.reference ?? undefined;

const n = (value: Num | null | undefined): number => (value === null || value === undefined ? 0 : Number(value));
const key = (value: Key): string => String(value);
const round2 = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

/**
 * Sales read through the port. `optionName` names a chosen option (menu v1, the
 * snapshot's groups); `tableLabel` a table id.
 */
export function portHistory(
  port: SnapshotPort,
  deps: { timeZone?: string; optionName: (id: string) => string | null; tableLabel: (id: string) => string | null },
): SalesHistory {
  const read = async (where: ListCondition): Promise<PastSale[]> => {
    const tickets = await listAll<WireTicket>(port, 'tickets', { size: 100, max: 200, where, order: 'closed_at.desc' });
    if (tickets.length === 0) return [];
    const ids = tickets.map((row) => row.id);
    const [lines, payments, refunds] = await Promise.all([
      listIn<WireLine>(port, 'ticketItems', 'ticket_id', ids, 200),
      listIn<WirePayment>(port, 'payments', 'ticket_id', ids, 200),
      listIn<WireRefund>(port, 'refunds', 'ticket_id', ids, 200),
    ]);
    const kept = lines.filter((row) => row.voided_at === null);
    const [options, refundItems] = await Promise.all([
      listIn<WireOption>(port, 'ticketItemModifiers', 'ticket_item_id', kept.map((row) => row.id), 200),
      listIn<WireRefundItem>(port, 'refundItems', 'refund_id', refunds.map((row) => row.id), 200),
    ]);
    // A refund that could not be sent gave nothing back: its lines can go back another way.
    const lost = new Set(refunds.filter((row) => row.refund_state === 'not-sent').map((row) => key(row.id)));
    const given = new Map<string, number>();
    for (const row of refundItems) if (!lost.has(key(row.refund_id))) given.set(key(row.ticket_item_id), (given.get(key(row.ticket_item_id)) ?? 0) + n(row.qty));
    // What the unsent one did besides the money stays done: the goods are back, and the points were taken.
    const tookBack = new Set(refundItems.filter((row) => lost.has(key(row.refund_id)) && (row.back_to === 'shelf' || row.back_to === 'damaged')).map((row) => key(row.ticket_item_id)));
    const members = tickets.filter((row) => row.customer_id !== null && row.customer_id !== undefined && refunds.some((one) => lost.has(key(one.id)) && key(one.ticket_id) === key(row.id)));
    const taken = members.length === 0 ? [] : (await listIn<WirePoints>(port, 'loyaltyLedger', 'ticket_id', members.map((row) => row.id), 200)).filter((row) => row.kind === 'refund');
    const pointsAhead = (ticket: WireTicket, included: boolean): number => {
      const of = (id: Key | null): boolean => id !== null && key(id) === key(ticket.id);
      const due = refunds.filter((row) => of(row.ticket_id) && !lost.has(key(row.id))).reduce((sum, row) => sum + pointsFor(n(row.amount) - (included ? 0 : n(row.tax))), 0);
      return Math.max(0, -taken.filter((row) => of(row.ticket_id)).reduce((sum, row) => sum + n(row.points), 0) - due);
    };
    const backOn = (ticket: WireTicket): number => round2(refunds.filter((r) => key(r.ticket_id) === key(ticket.id) && !lost.has(key(r.id))).reduce((sum, r) => sum + n(r.amount), 0));
    /**
     * What the ticket's unsent refunds still owe, in all and line by line: a
     * piece given back since, in cash say, is no longer owed, and one tried
     * twice is owed once. The money of a refund goes to its lines by their price.
     */
    const owedOn = (ticket: WireTicket, own: WireLine[]): { all: number; lines: Map<string, number> } => {
      const missing = new Map(own.map((row) => [key(row.id), Math.max(0, n(row.qty) - (given.get(key(row.id)) ?? 0))]));
      const worth = new Map(own.map((row) => [key(row.id), n(row.price ?? row.unit_price)]));
      const lines = new Map<string, number>();
      let all = 0;
      // The last try first: its figures are the newest.
      for (const refund of refunds.filter((r) => key(r.ticket_id) === key(ticket.id) && lost.has(key(r.id))).sort((a, b) => (b.refunded_at ?? '').localeCompare(a.refunded_at ?? ''))) {
        const items = refundItems.filter((row) => key(row.refund_id) === key(refund.id));
        // One that names no line cannot be told from what was given back since.
        if (items.length === 0) {
          all += n(refund.amount);
          continue;
        }
        const value = items.reduce((sum, row) => sum + n(row.qty) * (worth.get(key(row.ticket_item_id)) ?? 0), 0);
        let still = 0;
        for (const row of items) {
          const line = key(row.ticket_item_id);
          const pieces = Math.min(n(row.qty), missing.get(line) ?? 0);
          if (pieces <= 0 || value <= 0) continue;
          missing.set(line, (missing.get(line) ?? 0) - pieces);
          const part = pieces * (worth.get(line) ?? 0);
          still += part;
          lines.set(line, (lines.get(line) ?? 0) + (n(refund.amount) * part) / value);
        }
        if (value > 0) all += (n(refund.amount) * still) / value;
      }
      return { all: round2(all), lines };
    };
    return tickets.map((ticket) => {
      const failed = refunds.some((row) => key(row.ticket_id) === key(ticket.id) && lost.has(key(row.id)));
      const own = kept.filter((row) => key(row.ticket_id) === key(ticket.id));
      const owed = failed ? owedOn(ticket, own) : null;
      const pastLines: PastLine[] = own.map((row) => ({
        rid: key(row.id),
        name: row.name,
        qty: n(row.qty),
        unit: n(row.price ?? row.unit_price),
        line: round2(n(row.price ?? row.unit_price) * n(row.qty)),
        mod: options
          .filter((o) => key(o.ticket_item_id) === key(row.id) && o.modifier_id !== null)
          .map((o) => deps.optionName(key(o.modifier_id!)))
          .filter((name): name is string => name !== null)
          .join(' · '),
        refunded: given.get(key(row.id)) ?? 0,
        ...(tookBack.has(key(row.id)) ? { tookBack: true as const } : {}),
        ...(owed?.lines.has(key(row.id)) === true ? { owed: owed.lines.get(key(row.id))! } : {}),
        // The till's own card or one of Offers: neither goes back here.
        ...((row.gift_card_id ?? row.card_id ?? null) === null ? {} : { giftCard: true as const }),
        ...(n(row.rate_no) >= 1 && n(row.rate_no) <= 3 ? { rateNo: n(row.rate_no) as RateNo } : {}),
      }));
      const paid = payments.filter((p) => key(p.ticket_id) === key(ticket.id)).sort((a, b) => a.paid_at.localeCompare(b.paid_at));
      const filled = (value: string | null | undefined): value is string => value !== null && value !== undefined && value !== '';
      const paidWith = paid.flatMap((p) => {
        if (p.id === undefined) return [];
        const way = wayOf(p);
        return [
          {
            id: key(p.id),
            method: p.method,
            amount: n(p.method === 'gift_card' && p.card_amount !== null && p.card_amount !== undefined ? p.card_amount : p.amount),
            ...(p.staff_id === null || p.staff_id === undefined ? {} : { staffId: key(p.staff_id) }),
            ...(filled(p.card_last4) ? { last4: p.card_last4 } : {}),
            // How a card or an online payment was taken, and where its money goes back.
            ...(way === 'reader' || way === 'link' || way === 'terminal' ? { via: way } : {}),
            ...(filled(p.payment_last4) ? { cardLast4: p.payment_last4 } : {}),
            ...(filled(p.paid_with) ? { paidWith: p.paid_with } : {}),
            ...(filled(p.provider) ? { provider: p.provider } : {}),
          },
        ];
      });
      const subtotal = n(ticket.subtotal);
      const tax = n(ticket.tax);
      const total = n(ticket.total);
      const wire = ticket as unknown as Record<string, unknown>;
      const taxed = taxOfRow(wire);
      const rates = ratesOfRow(wire, taxed);
      const ahead = failed ? pointsAhead(ticket, taxed.mode === 'included') : 0;
      return {
        rid: key(ticket.id),
        number: Number(/(\d+)/.exec(ticket.number ?? '')?.[1] ?? ticket.id),
        table: ticket.table_id === null ? null : deps.tableLabel(key(ticket.table_id)),
        closedAt: ticket.closed_at === null ? 0 : instant(ticket.closed_at),
        method: paid[0]?.method ?? 'card',
        lines: pastLines,
        subtotal,
        // Total = goods after the discount (+ tax, where it is not in them), so what is left over is the discount.
        discount: Math.max(0, round2(subtotal + (taxed.mode === 'included' ? 0 : tax) - total)),
        tax,
        ...(rates.length === 0 ? {} : { rates }),
        ...(taxed.mode === 'included' ? { taxMode: taxed.mode } : {}),
        total,
        tip: n(ticket.tip_now ?? ticket.tip),
        ...(ticket.staff_id === null || ticket.staff_id === undefined ? {} : { staffId: key(ticket.staff_id) }),
        refunded: backOn(ticket),
        ...(owed === null ? {} : { notSent: owed.all }),
        ...(ahead > 0 ? { pointsAhead: ahead } : {}),
        ...(ticket.customer_id === null || ticket.customer_id === undefined ? {} : { customerId: key(ticket.customer_id) }),
        ...(ticket.points_member === null || ticket.points_member === undefined ? {} : { pointsMember: key(ticket.points_member) }),
        ...(giftCodeOf(paid) === undefined ? {} : { giftCardCode: giftCodeOf(paid)! }),
        // Payment by payment: a refund goes back to the one it names.
        ...(paidWith.length === 0 ? {} : { payments: paidWith }),
      };
    });
  };
  return {
    today: () =>
      read({
        and: [
          { column: 'status', op: 'eq', value: 'paid' },
          { column: 'closed_at', op: 'gte', value: venueMidnight(venueDay(Date.now(), deps.timeZone), deps.timeZone) },
        ],
      }),
    taxes: async (since) => {
      const from = new Date(since).toISOString();
      const [sold, back] = await Promise.all([
        listAll<WireTicket>(port, 'tickets', { size: 100, max: 10_000, where: { and: [{ column: 'status', op: 'eq', value: 'paid' }, { column: 'closed_at', op: 'gte', value: from }] }, order: 'closed_at.desc' }),
        listAll<WireRefund>(port, 'refunds', { size: 100, max: 10_000, where: { column: 'refunded_at', op: 'gte', value: from } }),
      ]);
      // A refund's rates are its ticket's, which may be from another day.
      const known = new Map(sold.map((row) => [key(row.id), row]));
      const others = [...new Set(back.map((row) => row.ticket_id).filter((id) => !known.has(key(id))))];
      for (const row of others.length === 0 ? [] : await listIn<WireTicket>(port, 'tickets', 'id', others, 200)) known.set(key(row.id), row);
      let rates: RateSum[] = [];
      let refunded = 0;
      for (const row of sold) rates = addRates(rates, ratesOfRow(row as unknown as Record<string, unknown>));
      for (const row of back) {
        // A refund that could not be sent gave nothing back.
        if (row.refund_state === 'not-sent') continue;
        refunded = round2(refunded + n(row.amount));
        const ticket = known.get(key(row.ticket_id));
        if (ticket === undefined) continue;
        rates = addRates(rates, ratesOfRow(row as unknown as Record<string, unknown>, taxOfRow(ticket as unknown as Record<string, unknown>)), -1);
      }
      return { rates, refunds: refunded };
    },
    find: (number) => {
      const typed = number.trim();
      const bare = digits(typed);
      if (bare === '') return Promise.resolve([]);
      /*
       * Adminium numbers a ticket with its digits alone ("1043"); the sample
       * data's history is spelled "S-1042", padded to four ("S-0990"). All are
       * asked for, and whatever the cashier typed.
       */
      const spellings = [...new Set([typed, bare, `S-${bare}`, `S-${bare.padStart(4, '0')}`])];
      return read({ and: [{ column: 'status', op: 'eq', value: 'paid' }, { column: 'number', op: 'in', value: spellings }] });
    },
  };
}
