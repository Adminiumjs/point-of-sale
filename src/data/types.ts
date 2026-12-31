// Domain types for Point of Sale. Ported from the design comp's implied data
// model — see src/data/demo.ts for the seed data these describe.

import type { RateNo, RateSum, TaxMode, TaxSettings } from '../state/tax';

export type ServiceMode = 'restaurant' | 'retail';
export type Theme = 'light' | 'dark';
/**
 * What was chosen on a line: option ids by their group's id (menu v1). A
 * radio group holds one, a check group any number up to its `max`.
 */
export type Selection = Record<string, string[]>;

export type View =
  | 'login'
  | 'register'
  | 'floor'
  | 'payment'
  | 'complete'
  | 'kitchen'
  | 'reservations'
  | 'refund'
  | 'shiftclose'
  | 'eod'
  | 'staff'
  | 'menu86'
  | 'labels'
  | 'loyalty'
  | 'giftcards'
  | 'pickup'
  | 'display'
  | 'book'
  | 'manage'
  | 'email'
  | 'balance'
  | 'tillsettings'
  | 'guestlook';

export interface Staff {
  id: string;
  name: string;
  initials: string;
  role: string;
  pin: string;
  email?: string | null;
  /** Who they are in Staff rota (`staff.rota_member_id`), once a manager has linked them. */
  rotaMember?: string | null;
}

/** Someone clocked in and not out yet: the open `time_clock` row. */
export interface ClockEntry {
  staffId: string;
  /** The row: a temporary key until saved. */
  rid?: string;
  /** A millisecond stamp. */
  since: number;
}

export interface MenuItem {
  id: string;
  name: string;
  price: number;
  cat: string;
  icon: string;
  image: string;
  available?: boolean;
  /** What a scanner reads off its label (menu v1's `barcode`). */
  barcode?: string | null;
  /** Which of the business's tax rates it is sold at: its own, or its category's. Absent: the first. */
  rate?: RateNo;
  /** …and to take away, where that is another one. */
  rateAway?: RateNo;
}

export interface Category {
  slug: string;
  name: string;
  icon: string;
  tint: string | null;
}

export interface LineItem {
  key: string;
  /** The line's row: a temporary key until the server has saved it. */
  rid?: string;
  id: string;
  qty: number;
  /** The chosen options (menu v1): the item's own groups, by id. */
  selection: Selection;
  note: string;
  seat: number;
  sent: boolean;
  /** Sold to take away: an item may be taxed otherwise then. */
  away?: boolean;
  /** The tax rate Adminium sold it at, once it has said so: the menu here may be older. */
  rateNo?: RateNo;
  /** What one costs as Adminium says it, once it has said so: the menu may have changed since it was rung up, or a manager gave it another price. */
  price?: number;
  /**
   * A reward the ticket's member spent points on (wave 2): the line is the
   * reward's item, free. Its points are taken when the ticket is paid.
   */
  rewardId?: string;
  /**
   * Money put onto a gift card (wave 2): the line sells the load. It has no
   * menu item, no tax and no discount, and never goes to the kitchen; the
   * card is credited when the ticket is paid.
   */
  giftCard?: {
    cardId: string;
    code: string;
    amount: number;
    /** A card kept by Offers & gift cards: the line names it by `card_id`, and Adminium loads it when the ticket is paid. */
    offers?: true;
  };
}
/** One reduction of a ticket (a code, an offer, a staff discount), as Adminium worked it out. */
export interface AppliedLine {
  name: string;
  /** `code`, `voucher`, `offer`, `staff`… — Offers' own word for where it came from. */
  kind: string;
  amount: number;
}
/**
 * A ticket's figures as ADMINIUM decided them — the only figures a screen
 * shows as fact. Kept on the ticket from its last read, and dropped the moment
 * the till changes the ticket again: until the next answer is in, the screens
 * show the till's own estimate, labelled as one.
 */
export interface ServerFigures {
  subtotal: number;
  /** The goods: what a reduction and the tax are worked out on. */
  goods: number;
  /** The whole reduction: codes, offers and the staff discount. */
  discount: number;
  net: number;
  tax: number;
  total: number;
  /** Net and tax of each rate something on it is sold at. */
  rates: RateSum[];
  /** Whether its prices contain the tax. */
  mode: TaxMode;
  /** What is still owing (the tip is none of it). */
  due: number;
  /** The reductions, one line each. */
  applied: AppliedLine[];
  /** When it was read: a millisecond stamp. */
  at: number;
}
/** A code typed on a ticket (`ticket_codes`), so it can be taken off again. */
export interface TicketCode {
  id: string;
  typed: string;
  /** A reward its guest swapped points for: what the line says, since what was typed is only the voucher's number. */
  reward?: { voucherId: string; name: string; last4: string; amount: number; memberId?: string; itemId?: string };
}
/**
 * A gift card looked up for this ticket and kept for Payment. Its code lives
 * here, in memory, until the ticket is paid or left — it is never stored.
 */
export interface KeptCard {
  code: string;
  last4: string;
  balance: number | null;
}

export interface Ticket {
  number: number;
  /** The ticket's row: a temporary key until saved. Absent until the ticket is first written. */
  rid?: string;
  /** The booking seated at this ticket, when it was opened by "Seat now". */
  reservationId?: string;
  /** The loyalty member the ticket is for (wave 2): they earn its points. */
  customerId?: string;
  /** That guest as a member in Offers, once the points are kept there: Adminium gives them the points when it is paid. */
  pointsMember?: string;
  /** To take away: every line rung up on it is, unless a line says otherwise. */
  away?: boolean;
  /** The rates it was opened with: a change in Settings is for the next ticket. */
  tax?: TaxSettings;
  /** Taken for pickup (wave 2): how it came in. The order itself lives in `pickups`. */
  pickup?: PickupChannel;
  table: string | null;
  seats: number;
  openedAt: number;
  items: LineItem[];
  /**
   * The discount saved on the ticket's row, read back with it. Its label is
   * empty here — the register words it in the till's language when it loads.
   */
  discount?: Discount;
  /** Adminium's figures for it, while nothing the till changed is still unsaved. */
  server?: ServerFigures;
  /** Opened before tickets kept a tax rate of their own: it can never be paid, only moved to a new ticket. */
  rateless?: boolean;
  /**
   * Such a ticket already holds payments (Adminium was asked). Its items can
   * move to a new ticket; money cannot — so there is no button, and a manager
   * finishes it from the dashboard. Undefined until the answer is in.
   */
  partPaid?: boolean;
  /** The codes typed on it (Offers). */
  codes?: TicketCode[];
  /** A gift card looked up for it, used at Pay. */
  card?: KeptCard;
}

export interface HeldTicket {
  number: number;
  rid?: string;
  /** Its loyalty member, parked with it. */
  customerId?: string;
  table: string | null;
  at: number;
  seats: number;
  items: LineItem[];
  /** Its discount, parked with it: resuming the ticket brings it back. */
  discount?: Discount;
  /** To take away, and the rates it was opened with. */
  away?: boolean;
  tax?: TaxSettings;
}

export type TableStatus = 'open' | 'occupied' | 'attention';

export interface TableInfo {
  /** The table's row, when the floor was read from Adminium. */
  id?: string;
  zone: string;
  label: string;
  seats: number;
  status: TableStatus;
  total?: number;
  /** When it was seated: a millisecond stamp (it was minutes in the demo, and a stamp when connected). */
  since?: number;
  server?: string;
  /** A message key (see TABLES in data/demo.ts), not literal copy. */
  note?: string;
}

export type DiscountKind = 'pct' | 'amt' | 'comp';

export interface Discount {
  kind: DiscountKind;
  value: number;
  label: string;
}

/** `online`: a payment Adminium took from a pay link (a reader's is a `card` at the till, `online` in the table). */
export type PayMethod = 'cash' | 'card' | 'qr' | 'gift_card' | 'online';

export interface Split {
  /** The payment's own key, made on the device: a refund names it. */
  id?: string;
  method: PayMethod;
  amount: number;
  /** What a gift card held after it paid, as Adminium answered. */
  cardLeft?: number;
  /** A gift card's code, when it paid (`payments.reference`). */
  reference?: string;
  tendered?: number;
  change?: number;
  /** How a card or an online payment was taken: on a card reader, by a pay link, or on a standalone terminal. */
  via?: 'reader' | 'link' | 'terminal';
  /** The tip the guest chose on a card reader, inside `amount`. */
  tip?: number;
  /** The card's last four, from a reader or a terminal slip. */
  last4?: string;
  /** What a reader said the card was ("Visa ••4242"). */
  paidWith?: string;
  /** The reader it was taken on, by its name. */
  reader?: string;
  /** The payment service a pay link was paid through. */
  provider?: string;
}

export interface SaleLine {
  name: string;
  qty: number;
  unit: number;
  line: number;
  mod: string;
  note: string;
  /** The tax rate it was sold at, in hundredths of a percent; absent for a gift card. */
  rateBp?: number;
}

export interface Sale {
  /** The ticket's row, so the receipt can be emailed after it closed. */
  rid?: string;
  /** The member the ticket was for, when there was one (`tickets.customer_id`). */
  customerId?: string;
  /** The booking it was for, when there was one (`tickets.reservation_id`). */
  reservationId?: string;
  number: number;
  table: string | null;
  items: SaleLine[];
  subtotal: number;
  /** Amount taken off the goods. Recorded so the receipt's rows add up to its
   * total — without it a comped or discounted sale printed a subtotal, a tax
   * and a tip that summed to more than the total beneath them. */
  discount: number;
  discountLabel: string;
  tax: number;
  /** Net and tax of each rate on it: a receipt names them once there is more than one. */
  rates?: RateSum[];
  taxMode?: TaxMode;
  tip: number;
  total: number;
  splits: Split[];
  change: number;
  at: number;
  staff: string;
  /** The loyalty member it was for: what it earned, and their balance after. */
  member?: { name: string; earned: number; balance: number | null };
  /** How the guest asked for their receipt on the customer display (wave 2). */
  receipt?: { via: ReceiptVia; to: string | null };
  /** The addresses its receipt was emailed to from the till, in order. */
  emailedTo?: string[];
  /** The reductions Adminium applied, one row each (Offers). */
  reductions?: AppliedLine[];
  /** It had been paid before the cashier was done: the card had been charged after all, or somebody wrote the payment down. */
  paidAlready?: true;
  /** True while the figures are the till's own estimate (the demo's always are). */
  estimate?: boolean;
  /** What each gift card that paid has left. */
  cardBalances?: { last4: string; left: number }[];
  /**
   * Cards sold on this ticket, by their last four. A card's whole code is
   * never the till's to hold: it is printed by Offers, once (`cardPrints.ts`).
   */
  newCards?: { cardId: string; last4: string; amount: number }[];
}

export type KdsStatus = 'new' | 'cooking' | 'ready';

export interface KdsItem {
  n: string;
  q: number;
  m: string;
}

export interface KdsOrder {
  number: number;
  /** The ticket's row, so a bump is saved on it. */
  rid?: string;
  /** `null` for a ticket opened without a table — rendered through
   * `tableName()`, which turns it into the localized "New ticket" /
   * "Walk-in sale" label rather than a hardcoded English word. */
  table: string | null;
  at: number;
  status: KdsStatus;
  items: KdsItem[];
}

export interface ShiftTotals {
  orders: number;
  gross: number;
  card: number;
  cash: number;
  qr: number;
  /** The part of `card` taken on a card reader through Adminium (the rest on a standalone terminal). */
  reader?: number;
  /** Paid from gift cards (wave 2): not money into the drawer or the bank today. */
  gift: number;
  tips: number;
  refunds: number;
  /** The part of `refunds` paid out of the drawer — the drawer count leaves it out. */
  cashRefunds: number;
  comps: number;
}

/** One line of a closed sale, as Refund reads it. */
export interface PastLine {
  /** The `ticket_items` row, which a refund names. */
  rid?: string;
  name: string;
  qty: number;
  unit: number;
  line: number;
  mod: string;
  /** How many of it earlier refunds already gave back. */
  refunded: number;
  /** A refund that could not be sent took it back already, on the shelf or damaged: with the next one nothing comes back. */
  tookBack?: true;
  /** Its part of a refund that could not be sent, and that nobody has given back since. */
  owed?: number;
  /** Money put on a gift card: it is on the card, and is never refunded from here. */
  giftCard?: true;
  /** The tax rate it was sold at. */
  rateNo?: RateNo;
}

/** A closed (paid) ticket, as Refund reads it. */
export interface PastSale {
  rid?: string;
  number: number;
  table: string | null;
  /** A millisecond stamp. */
  closedAt: number;
  /** How it was paid: the first payment's method. */
  method: PayMethod;
  lines: PastLine[];
  subtotal: number;
  discount: number;
  tax: number;
  /** Net and tax of each rate it was sold at. */
  rates?: RateSum[];
  taxMode?: TaxMode;
  total: number;
  /** What earlier refunds on it came to; one that could not be sent gave nothing back. */
  refunded: number;
  /** What refunds that could not be sent would have given back, less what was given back since: 0 once all of it was. Left out when none failed. */
  notSent?: number;
  /** Points taken for a refund that could not be sent, and not used up by one made since. */
  pointsAhead?: number;
  /** The tip as it stands, one entered after payment included. */
  tip?: number;
  /** Who took the ticket. */
  staffId?: string;
  /** The loyalty member it was for: a refund takes back the points it earned. */
  customerId?: string;
  /** It earned in Offers: Adminium takes the points back with the refund, and the till writes nothing. */
  pointsMember?: string;
  /** The gift card that paid for it, by code: a refund can go back onto it. */
  giftCardCode?: string;
  /** How it was paid, payment by payment: a refund goes back to one of them. */
  payments?: PastPayment[];
}
/** One payment of a closed sale. */
export interface PastPayment {
  id: string;
  method: PayMethod;
  amount: number;
  /** Who took it. */
  staffId?: string;
  /** A gift card's last four, when one paid. */
  last4?: string;
  /** How a card or an online payment was taken: a reader or a pay link (the money goes back through the service), a standalone terminal. */
  via?: 'reader' | 'link' | 'terminal';
  /** The card's last four, for a reader or a terminal slip. */
  cardLast4?: string;
  /** What the reader said the card was ("Visa ••4242"). */
  paidWith?: string;
  /** The payment service, for one Adminium took. */
  provider?: string;
}
/** Where a returned item goes (Inventory): back on the shelf, written off, or nowhere. */
export type BackTo = 'shelf' | 'damaged' | 'none';

export interface Extra {
  v: string;
  icon: string;
}

/** A menu item's group of options (menu v1): a size, a milk, the extras. */
export interface ModifierGroup {
  id: string;
  itemId: string;
  slug: string;
  name: string;
  kind: 'radio' | 'check';
  min: number;
  max: number;
  options: { id: string; slug: string; name: string; delta: number; available: boolean }[];
}

export type ReservationStatus = 'confirmed' | 'seated' | 'no_show' | 'cancelled';

export interface Reservation {
  id: string;
  code: string | null;
  name: string;
  mobile: string | null;
  email: string | null;
  partySize: number;
  /** A millisecond stamp. */
  startsAt: number;
  status: ReservationStatus;
  channel: 'online' | 'phone' | 'walk_in';
  tableId: string | null;
  occasion: string | null;
  request: string | null;
  note: string | null;
  /** The guest ticked the booking form's box for texts (`texts_ok`). Never set by the till. */
  textsOk?: boolean;
}

/** The venue's booking rules (the one-row `booking_rules`). */
export interface BookingRules {
  opens: string;
  closes: string;
  slotMinutes: number;
  coversPerSlot: number;
  daysAhead: number;
  maxParty: number;
  holdMinutes: number;
  cancelHours: number;
  occasions: string[];
}

/** The venue's own details, as a receipt prints them (`settings`). */
export interface VenueDetails {
  name: string;
  address: string | null;
  phone: string | null;
  /** The line a receipt ends on. */
  footer: string | null;
}

/** A loyalty member (wave 2's `customers`). */
export interface Member {
  id: string;
  /** The number on their card, which Adminium gives them. */
  memberNo: string | null;
  name: string;
  mobile: string | null;
  email: string | null;
  /** A millisecond stamp. */
  joinedAt: number;
  /** What they can spend now. */
  points: number;
  /** Every point they ever earned: the tier reads this, so spending never lowers it. */
  lifetime: number;
  visits: number;
}

/** Something a member can spend points on: an item from the menu, free. */
export interface Reward {
  id: string;
  name: string;
  /** What it costs, in points. */
  points: number;
  /** The menu item it gives. */
  itemId: string;
  icon: string;
}

/** One line of a member's points history (`loyalty_ledger`). */
export interface PointsEntry {
  id: string;
  kind: 'earn' | 'redeem' | 'adjust' | 'refund';
  /** Signed: what it added or took. */
  points: number;
  rewardId: string | null;
  note: string | null;
  /** A millisecond stamp. */
  at: number;
}

/** A gift card (wave 2's `gift_cards`). Its balance is Adminium's rollup of its history. */
export interface GiftCard {
  id: string;
  /** `GC-7Q2KX9M4`: Adminium makes it. */
  code: string;
  /** Inactive until the ticket that sells it is paid. */
  status: 'inactive' | 'active' | 'void';
  balance: number;
  /** A millisecond stamp, once sold. */
  issuedAt: number | null;
}

/** One line of a card's history (`gift_card_ledger`). */
export interface GiftCardEntry {
  id: string;
  kind: 'issue' | 'reload' | 'redeem' | 'refund' | 'adjust';
  /** Signed: what it added or took. */
  amount: number;
  /** A millisecond stamp. */
  at: number;
}

/** How the guest wants their receipt (wave 2's `tickets.receipt_via`). */
export type ReceiptVia = 'email' | 'text' | 'print' | 'none';

export type PickupChannel = 'till' | 'phone' | 'web' | 'app';
export type PickupStage = 'queued' | 'making' | 'ready' | 'collected';

/** An order someone will collect (wave 2's ticket columns `channel`, `pickup_*`). */
export interface PickupOrder {
  /** The ticket's row (a temporary key until saved). */
  rid: string;
  number: number;
  /** Who collects it: the ticket's customer. */
  name: string;
  mobile: string | null;
  /** The customer's row, which a text goes to (`tickets.customer_id`). */
  customerId?: string;
  channel: PickupChannel;
  stage: Exclude<PickupStage, 'collected'>;
  /** Millisecond stamps. */
  placedAt: number;
  readyAt: number | null;
  notifiedAt: number | null;
  /** "2× Latte", as last known — the live ticket's lines win while it is on this till. */
  items: string[];
}

export interface Toast {
  msg: string;
  kind: 'default' | 'success' | 'error';
}
