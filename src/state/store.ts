// Central POS store — a faithful port of the design comp's `class Component
// extends DCLogic`. One store is shared across register / floor / payment /
// kitchen, exactly like the comp's single-store shape. View routing is a single
// `view` state var (no router), also like the comp.

import type { GuestLook } from '../data/adminiumSource';
import { create } from 'zustand';

// Toast copy is produced inside actions, which are not React components — the
// ambient bridge hands back the same `t` the tree is rendering with.
import { t } from '../i18n/ambient';
/* The SEAM, not the seed. `demoSource` here meant a connected till read the
 * demo catalogue no matter what the server said — the swap had nowhere to
 * land. */
import { source } from '../data/source';
import { seedTicket } from '../data/demo';
import { asSinkError, dbKey, type RowId, type SinkError, type SinkRow } from '../data/sink';
import { desk, type Desk } from '../data/desk';
import type { StaffAccess, StaffPayments } from '../staffConnection';
import { chooseReader, chosenReader, forgetCharge, keptCharge, moveCharge, NO_PAYMENTS, sendsBack, type RefundReason, type TillReader, type ToTakeOff } from '../data/payments';
import { payDesk } from '../data/payDesk';
import {
  asksFirst,
  cancelReader as cancelOnReader,
  cardPanel,
  chargeChecked,
  chargeReader,
  chargeRunning,
  closeLink as closePayLink,
  EMPTY_SLIP,
  giveTipBack,
  openLink as openPayLink,
  qrPanel,
  recordSlip as recordTerminalSlip,
  setTipAside,
  toTerminal,
  closedWithCharge,
  keepTakingOff,
  leaveCharge,
  takenOff,
  turnAway,
  closePaid,
  watchCharge,
  type AnotherWay,
  type LinkRun,
  type ReaderRun,
  type Slip,
  type TillPayCtx,
  type Unsure,
} from './tillPay';
import { voucherTyped, type Brought, type FoundGuest, type GuestPoints, type MemberEntry, type Programme } from './memberPoints';
import { isPointsRefusal, NO_SWAP, pointsState, pointsTill, ticketBrings } from './pointsTill';
import { decide, keyGuests, lookAtPoints, markDoubled, pointsList, readAfter, runPointsMove, settlePoints as settleOldPoints, settleSale, takeOver, turnBack, type LateRow, type LateSale, type PointsAfter, type PointsLook, type PointsMoveOutcome } from './pointsMove';
import { pointsMoveDoorOf } from './pointsMoveDoor';
import { cardsToMove, runCardMove, type MoveOutcome } from './move';
import { moveDoorOf } from './moveDoor';
import { cardRefusal, codeRefusal, discountRefusal, refundRefusal, unavailableWords } from './refusals';
import { locale, tenantZone } from '../i18n/ambient';
import { DEMO_FEATURES, NO_FEATURES, type Features } from '../features';
import { DEMO, HOSTED } from '../surface';
import { bookingDays, seatFor, slotFull } from './bookings';
import { demoMembers, demoRewards, loyalty } from '../data/loyalty';
import { pointsFor, pointsLeft } from './points';
import { matches as matchesMember } from '../data/loyalty';
import { demoCards, giftCards, normaliseCode } from '../data/giftCards';
import { cardPrints, dropCardPrint, keepCardPrint, markCardsPaid, type CardPrint } from './cardPrints';
import { clockPlaceOf, keepHoursIn, keepLost, linkTo, lostClockIns, NO_SETTINGS, readRota, type ClockPlace, type LostClockIn, type RotaMember } from './rotaClock';
import { isManager, isOwner, mayIssueCards, mayRunCardMove, mayRunPointsMove } from './may';
import { printOnly } from '../components/print';
import { SESSION_STAFF_ID } from '../data/sessionOperator';
import type { OutboxState } from './outbox';
import { deviceKey, outbox, watchOutbox } from './writes';
import { boxFor, follow, maySendAgain, samePhone, TEXT_WORDING_VERSION, wordingOf, type TextOutcome } from './texts';
import { textLog, type TextAnswer, type TextFacts, type TextPerson, type TextStanding } from '../data/textLog';
import type {
  AppliedLine,
  BackTo,
  ClockEntry,
  Discount,
  DiscountKind,
  GiftCard,
  GiftCardEntry,
  HeldTicket,
  KdsOrder,
  LineItem,
  Member,
  PastSale,
  PickupChannel,
  PickupOrder,
  ReceiptVia,
  PointsEntry,
  PayMethod,
  Reservation,
  ReservationStatus,
  Reward,
  Sale,
  ServiceMode,
  Selection,
  ServerFigures,
  ShiftTotals,
  Split,
  Staff,
  TableInfo,
  Theme,
  Ticket,
  TicketCode,
  Toast,
  View,
} from '../data/types';
import {
  chargeTarget,
  chosenOptions,
  groupsOf,
  goodsOf,
  lineName,
  discountAmt,
  itemById,
  keyOf,
  freeKey,
  lineTotal,
  lineUnit,
  modLabel,
  money,
  netSub,
  itemsSub,
  type PricingState,
  regTotal,
  remaining,
  round2,
  lineRate,
  rateOn,
  subtotal,
  tableName,
  tax,
  tipAmt,
  ticketMode,
  ticketRates,
  total,
} from './calc';
import { RATE_NOS, rateNoOf, rateOfRow, ratesOfRow, refundRates, taxOfRow, taxOn, usedRates, type RateNo, type RateSum, type TaxSettings } from './tax';

type CardState = 'waiting' | 'reading' | 'approved' | 'declined';
type SplitMode = 'none' | 'even' | 'amount';

export interface PosState {
  // display / behaviour
  theme: Theme;
  /** True once the Adminium host frame chose the theme — never persisted. */
  themeFromHost: boolean;
  mode: ServiceMode;
  online: boolean;
  view: View;
  tick: number;

  // login
  loginStep: 'pin' | 'drawer';
  pin: string;
  pinErr: boolean;
  staffSel: string;
  drawer: number;

  // register
  cat: string;
  search: string;
  menuDensity: 'cozy' | 'dense';
  coursing: boolean;
  unavail: string[];
  ticket: Ticket;
  held: HeldTicket[];

  // modifier sheet
  sheetOpen: boolean;
  sheetId: string | null;
  sheetQty: number;
  /** What is chosen on the sheet, by group (menu v1). */
  sheetSel: Selection;
  sheetNote: string;
  sheetSeat: number;

  // overlays
  heldOpen: boolean;
  voidOpen: boolean;
  voidText: string;
  voidKey: string | null;
  /** The void is of ONE of the line's units ("remove one" on a sent line), not the whole line. */
  voidOne: boolean;
  moveOpen: boolean;
  discountOpen: boolean;
  discount: Discount | null;

  // payment
  payMethod: PayMethod;
  cash: string;
  tip: number | 'c';
  tipCustom: string;
  card: CardState;
  declined: boolean;
  splits: Split[];
  splitMode: SplitMode;
  splitN: number;
  splitCustom: string;

  // payments Adminium takes (`tillPay.ts`)
  /** What the staff config says of payments: all off in the demo, and from a server that does not say. */
  payments: StaffPayments;
  /** The readers paired in Adminium, as last read; null before the first read. */
  readers: TillReader[] | null;
  /** The reader this device takes cards on (its own choice, Till settings), or null for a standalone terminal. */
  readerId: string | null;
  /** The card tab, for this payment: the till's reader, or a standalone terminal. */
  cardWay: 'reader' | 'terminal';
  /** A charge on the reader, while it runs and as it ended. */
  charge: ReaderRun | null;
  /** An earlier charge of this ticket that nobody knows the end of: the card may have been charged. */
  unsure: Unsure | null;
  /** The way the cashier wants to take the money instead, while they are asked whether they mean it. */
  unsureWay: AnotherWay | null;
  /** Amounts that were given up and may still be on a reader, whatever became of their tickets. */
  takeOff: ToTakeOff[];
  /** What is typed from a standalone terminal's slip. */
  slip: Slip;
  /** The ticket's pay link, while the QR tab shows it. */
  link: LinkRun | null;
  /** The till's tip, set aside while a reader or a pay link takes the payment. */
  tipBefore: { tip: number | 'c'; tipCustom: string } | null;
  /** Why money is sent back through the payment service (a refund of a reader's or a pay link's payment). */
  refundReason: RefundReason | null;
  /** That refund's confirm step is open. */
  refundConfirm: boolean;
  /** Till settings: "Saved." after a reader is picked. */
  tillSaved: boolean;

  // sale + kitchen
  lastSale: Sale | null;
  /** What the add-ons attached to this till switch on (features.ts). */
  features: Features;
  kds: KdsOrder[];

  toast: Toast | null;

  /** What the outbox has not saved yet — the offline chip and the sign-in notice read it. */
  sync: OutboxState;
  /** The open shift's row (a temporary key until saved). */
  shiftRid: string | null;
  /** A payment is on its way to the server: the charge buttons wait for it. */
  paying: boolean;

  // Adminium's figures (0.3.0)
  /** A server decides this till's figures (false in the demo, whose estimate is all there is). */
  connected: boolean;
  /** A change to the ticket on the register is not saved yet: its figures are the till's estimate. */
  ticketBusy: boolean;
  /** This Adminium answers a ticket with no figures of its own (it predates them): the till's are all there are. */
  figureless: boolean;
  /** What the signed-in person may do, as the staff config says (null when it does not say). */
  access: StaffAccess | null;
  /** The till's gift cards have been brought into Offers & gift cards (`settings.cards_moved`). */
  cardsMoved: boolean;
  /** How the guests' pages look (`settings`), as last read or saved; null until read. */
  guestLook: GuestLook | null;
  /** How many of the till's own gift cards are not `moved` yet (none: there is nothing to bring in); null when not known. */
  ownCards: number | null;
  /** The old card tables are closed and this till has not noticed: nothing more until it reloads. */
  mustReload: boolean;

  // offers on the ticket
  /** Why a discount is given: Offers' own list, read when the discount sheet first opens. */
  reasons: { id: string; label: string }[] | null;
  /** A code is being looked up or saved. */
  codeBusy: boolean;
  /** A code that needs a named customer: asked for on the ticket until one is added. */
  codeAsk: { typed: string; noEmail: boolean; rid: string } | null;
  /** What Offers said of the last code typed, shown under the field: taken (and as what), or why not. */
  codeSaid: { ok: boolean; words: string } | null;
  /** What is typed in the ticket's code field and not applied yet: Pay applies it first, so it is never dropped. */
  codeDraft: string;
  /** The typed text Offers last refused: answered already, so Pay does not ask it a second time. */
  codeRefused: string | null;

  // gift cards kept by Offers
  /** What a gift card would cover on this ticket, as the dry run answered. */
  /**
   * `rid` is the ticket it was asked for — it pays no other — and `paymentId`
   * the key the payment is saved under, made once with the quote: a second
   * press after a lost reply is the same payment, never a second one.
   */
  cardPay: { code: string; covers: number; due: number; rid: string; paymentId: string } | null;
  cardPayBusy: boolean;
  /** Why the card cannot pay, in plain words. */
  cardPayWords: string | null;
  /** What is typed in Payment's gift card field (in memory only): no other payment is taken past it. */
  cardDraft: string;
  /** The typed card Adminium last answered for — what it covers, or why it cannot pay: asked already, so not asked twice. */
  cardAsked: string | null;
  /** The sheet that sells a new card, or tops one up. */
  cardSaleOpen: boolean;
  /** New cards waiting to be printed: which card and its print ticket — never its code (`cardPrints.ts`). */
  cardPrints: CardPrint[];
  /** The names the staff config stores the add-ons' tables under (`offers:gift_cards` → `offers_gift_cards`). */
  addOnTables: Record<string, string>;
  /** Bringing the till's cards into Offers. */
  cardMove: {
    open: boolean;
    later: boolean;
    figures: { count: number; cents: number } | null;
    busy: boolean;
    moved: number;
    of: number;
    outcome: MoveOutcome | null;
    failed: boolean;
  };

  /** Inventory's stock words, by menu item. */
  stock: Record<string, { state: 'in' | 'low' | 'out'; exact: number | null }>;

  /** The floor as it stands: which tables are free, and since when one is not. */
  floor: TableInfo[];
  /** Bookings from today on. */
  reservations: Reservation[];

  /** The open shift's takings, kept up as the till sells and refunds. */
  shiftTotals: ShiftTotals;
  /** When the open shift began. */
  shiftStart: number;
  /** The sales this till closed since it opened, newest first (Refund lists them). */
  sales: PastSale[];
  /** Every active staff member, and who is clocked in. */
  roster: Staff[];
  clock: ClockEntry[];
  /** When someone clocked out, this session. */
  clockedOutAt: Record<string, number>;

  // close shift
  closeCount: number;

  // refund
  refundSale: PastSale | null;
  /** Indexes of the chosen sale's lines being given back. */
  refundSel: number[];
  refundMethod: PayMethod;
  refundDone: { total: number; count: number } | null;
  refunding: boolean;
  /** The payment the refund goes back to. */
  refundPayment: string | null;
  /** Where each returned line goes (Inventory, retail), by line index. */
  refundGoes: Record<number, BackTo>;
  /** What Adminium says the refund comes to, and what each payment can still take back. */
  refundQuote: { amount: number; tax: number; rates?: RateSum[]; payments: { key: string; took: number; max: number }[] } | null;
  refundQuoting: boolean;
  /** Why the refund cannot be made, in plain words. */
  refundWords: string | null;

  // reservations
  resvDay: number;
  resvSel: string | null;
  /** The New reservation sheet is open (the demo card's shortcut opens it too). */
  resvNewOpen: boolean;

  // loyalty (wave 2)
  /** The rewards on offer, read when Loyalty first opens. */
  rewards: Reward[];
  /** Every member the till has seen this session, by id: what it last knew of them. */
  members: Record<string, Member>;
  /** The points history this till wrote, by member — shown before any read has it. */
  pointsLog: Record<string, PointsEntry[]>;
  loyaltyQuery: string;
  /** The members the search found, by id. */
  loyaltyResults: string[];
  loyaltySel: string | null;
  /** The chosen member's latest history, newest first. */
  loyaltyActivity: PointsEntry[];
  loyaltyBusy: boolean;
  enrollOpen: boolean;

  // points kept by Offers
  /** When the owner moved the points into Offers (`settings.points_in_offers`); null while the till keeps its own. */
  pointsMoved: string | null;
  /** Offers' rules, levels and rewards, as last read. */
  programme: Programme | null;
  /** What the till knows of each guest's points, by guest. */
  guestPoints: Record<string, GuestPoints>;
  /** A yes, or a reward, is on its way to Offers. */
  pointsBusy: boolean;
  /** The tickets whose guest was asked and said not now. */
  notNow: string[];
  /** The sheet that swaps points for a reward. */
  swap: { open: boolean; first: string | null; busy: boolean; words: string | null; wrong: boolean };
  /** The sheet that finds a member for the ticket. */
  findOpen: boolean;
  foundQuery: string;
  /** Who the search found; null when there was no answer. */
  found: FoundGuest[] | null;
  foundBusy: boolean;
  /** Who the Loyalty screen shows. */
  picked: FoundGuest | null;
  pickedPoints: GuestPoints | null;
  /** Their points were asked for and no answer came. */
  pickedUnread: boolean;
  pickedActivity: { entries: MemberEntry[]; ends: { points: number; on: string } | null } | null;
  /** What the chosen person brought from the till's own time, for a manager who may take it back. */
  pickedBrought: Brought | null;
  /** Moving the till's own points into Offers. */
  pointsMove: {
    open: boolean;
    later: boolean;
    look: PointsLook | null;
    busy: boolean;
    done: number;
    of: number;
    outcome: PointsMoveOutcome | null;
    /** No answer part-way: nothing has switched over, and pressing again goes on. */
    broke: boolean;
    after: PointsAfter | null;
    /** The switch was turned back a moment ago. */
    back: boolean;
    /** The figures were asked for and no answer came. */
    unread: boolean;
  };

  // gift cards (wave 2)
  /** Every card the till has looked at this session, by id: what it last knew of it. */
  cards: Record<string, GiftCard>;
  giftSel: string | null;
  /** The chosen card's latest history, newest first. */
  giftActivity: GiftCardEntry[];
  /** The history this till wrote, by card — shown before any read has it. */
  giftLog: Record<string, GiftCardEntry[]>;
  giftBusy: boolean;

  // customer display (wave 2)
  /** The guest's side of the ticket: where they are, whether they signed, the receipt they want. */
  display: { step: 'order' | 'sign'; signed: boolean; receipt: ReceiptVia | ''; receiptTo: string };
  /** The custom-tip pad (the display's, which Payment's Custom opens too). */
  tipPad: string | null;

  // pickup (wave 2)
  /** Orders waiting to be collected, oldest first. */
  pickups: PickupOrder[];
  /** The sheet that makes the ticket on the register a pickup order. */
  pickupSheetOpen: boolean;

  // texts (plan 80)
  /**
   * How each text the till asked for ended, by what it was about:
   * `pickup:<ticket>`, `booking:<reservation>`, `receipt:<ticket>`. Kept for
   * the session, so a card says what happened until it leaves the screen.
   */
  texts: Record<string, TextOutcome>;
  /** Whether texts can go at all, as Adminium last said; null until asked. No box is drawn while it is not true. */
  textsReady: boolean | null;
  /** Where people stand on the shop's texts, as Adminium last said, by `whoKey`; null when it could not say. */
  textStandings: Record<string, TextStanding | null>;

  // actions
  toggleTheme: () => void;
  setTheme: (t: Theme) => void;
  /** Theme pushed by the Adminium host frame. Applied, never written to storage. */
  setHostTheme: (t: Theme) => void;
  setMode: (m: ServiceMode) => void;
  toggleOnline: () => void;
  toggleDeclined: () => void;
  go: (v: View | 'move' | 'discount') => void;
  doTick: () => void;
  showToast: (msg: string, kind?: Toast['kind']) => void;

  selStaff: (id: string) => void;
  pinPush: (d: string) => void;
  autofillPin: () => void;
  drawerAdj: (v: number) => void;
  drawerPreset: (v: number) => void;
  openShift: () => void;

  setCat: (slug: string) => void;
  setSearch: (q: string) => void;
  setDensity: (d: 'cozy' | 'dense') => void;
  toggleCoursing: () => void;
  /** The whole ticket to take away, or for here again. */
  setAway: (away: boolean) => void;
  /** One line to take away, or for here. */
  setLineAway: (key: string, away: boolean) => void;
  emptyTicket: () => void;
  resetTicket: () => void;

  tapTile: (id: string) => void;
  /** A scanned barcode: the item it belongs to joins the ticket, as a tap on its tile would. */
  scanCode: (code: string) => void;
  inc: (k: string) => void;
  dec: (k: string) => void;
  removeKey: (k: string) => void;
  send: () => void;
  hold: () => void;
  resumeHeld: (n: number) => void;

  openSheet: (id: string) => void;
  closeSheet: () => void;
  sheetQtyInc: () => void;
  sheetQtyDec: () => void;
  /** Pick an option: a radio group holds one, a check group up to its `max`. */
  toggleOption: (groupId: string, optionId: string) => void;
  setSheetNote: (n: string) => void;
  setSheetSeat: (n: number) => void;
  sheetAdd: () => void;

  openVoid: (k: string, one?: boolean) => void;
  setVoidText: (t: string) => void;
  closeVoid: () => void;
  confirmVoid: () => void;

  openMove: () => void;
  closeMove: () => void;
  doMove: (label: string) => void;
  doMerge: (n: number) => void;
  openDiscount: () => void;
  closeDiscount: () => void;
  /** `reason`, when one was chosen, is what the ticket records as why; the label is what the receipt prints. */
  applyDiscount: (kind: DiscountKind, value: number, label: string, reason?: string) => void;
  clearDiscount: () => void;

  /** Read the ticket's figures from Adminium (the ticket on the register when none is named). */
  refreshTicket: (rid?: string) => Promise<void>;
  /** A ticket opened before the update: its lines move to a new one, and it is voided. */
  carryOver: () => void;
  /** Offers' reasons for a discount. */
  loadReasons: () => void;
  /** What a staff discount would do, with nothing saved (Offers' dry run). */
  previewDiscount: (kind: DiscountKind, value: number, reasonId: string) => Promise<DiscountPreview>;
  /** Give a staff discount through Offers: null when saved, else why not. */
  giveDiscount: (kind: DiscountKind, value: number, label: string, reasonId: string) => Promise<string | null>;
  /** A code, a voucher or a gift card, typed or scanned on the ticket. */
  applyCode: (typed: string) => Promise<void>;
  removeCode: (id: string) => Promise<void>;
  dismissCodeAsk: () => void;
  clearCodeSaid: () => void;
  setCodeDraft: (typed: string) => void;
  setCardDraft: (typed: string) => void;
  /** Forget the gift card kept for Payment. */
  forgetCard: () => void;
  /** Ask what a gift card would cover on this ticket. */
  quoteCard: (code: string) => Promise<void>;
  /** Take what the card covers. */
  payCard: () => Promise<void>;
  setCardSale: (open: boolean) => void;
  /** A card the customer already holds, found by its code for a top-up: Offers' answer, never the till's memory. */
  findCardToTopUp: (code: string) => Promise<TopUpCard | { words: string }>;
  /** Money for a card the customer holds, as a line on the ticket: Adminium loads it when the ticket is paid. */
  topUpCard: (card: TopUpCard, amount: number) => boolean;
  /** Where a new card prints, once — or null, with the reason said. The entry is gone once the address is in hand. */
  cardPrintUrl: (cardId: string) => Promise<string | null>;
  /** The address already in hand for a card (good for under a minute), or null: a second tap opens it without asking again. */
  cardPrintHeld: (cardId: string) => string | null;
  /** The print page was opened on its address: only now is the card's entry gone. */
  cardPrinted: (cardId: string) => void;
  /** Sell a new gift card for this much: a line on the ticket, loaded by Adminium when it is paid. */
  sellCard: (amount: number) => Promise<boolean>;
  /** The banner's figures: how many of the till's cards hold money, and how much. */
  loadCardMove: () => Promise<void>;
  openCardMove: (open: boolean) => void;
  laterCardMove: () => void;
  runMove: () => Promise<void>;
  /** The stock words of these menu items. */
  loadStock: (ids: string[]) => Promise<void>;

  openPay: () => void;
  closeHeld: () => void;
  openHeld: () => void;
  setMethod: (m: PayMethod) => void;
  setTip: (i: number | 'c') => void;
  cashPush: (d: string) => void;
  cashPreset: (v: number) => void;
  setSplitN: (n: number) => void;
  setSplitFraction: (f: number) => void;
  clearSplit: () => void;
  onCharge: () => void;
  /** The card tab's way for this payment: the till's reader, or a standalone terminal. */
  setCardWay: (way: 'reader' | 'terminal') => void;
  /** Take the amount off the reader. */
  cancelCharge: () => void;
  /** Leave the reader for a standalone terminal (the reader is off the network, or there is no internet). */
  useTerminal: () => void;
  /** Another way: the reader's charge ended, and the cashier picks another tab. */
  dropCharge: () => void;
  /** The charge without an answer was marked as checked in Adminium: charge again (Adminium refuses until it was). */
  chargeChecked: () => void;
  /** Payment is open: ask how the charge kept for its ticket stands. */
  watchCharge: () => void;
  /** Leave Payment while a charge's answer is overdue. */
  leaveCharge: () => void;
  /** An amount is off the reader, or its money was given back: the cashier's word. */
  takenOff: (key: string) => void;
  /** Ask again for what is still to come off a reader. */
  keepTakingOff: () => void;
  /** The money is taken another way although the card may have been charged: the cashier's word, or their No. */
  payAnyway: (yes: boolean) => void;
  setSlip: (field: 'code' | 'last4', value: string) => void;
  /** Close the ticket's pay link (Cancel). */
  closeLink: () => void;
  /** A new pay link, after one closed or ran out. */
  newLink: () => void;
  /** Read the paired readers again. */
  loadReaders: () => Promise<void>;
  /** This till's reader (null: a standalone terminal), kept on this device. */
  pickReader: (id: string | null) => void;
  setRefundReason: (reason: RefundReason) => void;
  /** Open or close the confirm step of a refund that sends money back. */
  setRefundConfirm: (open: boolean) => void;
  newOrder: () => void;
  printReceipt: () => void;
  /** Text the receipt of the sale that just closed to the guest's number on file, when they agreed. */
  sendReceipt: (kind: 'text') => Promise<TextOutcome | null>;
  /**
   * Email the receipt of the sale that just closed to the guest's address:
   * one message in the outbox, which Adminium sends with the receipt drawn by
   * Invoices & Receipts attached. `invalid` for an address that is not one,
   * `off` while the feature is off, `none` with no saved sale to send.
   */
  emailReceipt: (to: string) => 'queued' | 'invalid' | 'off' | 'none';

  bumpK: (n: number) => void;
  openTable: (t: TableInfo) => void;

  /** 86 an item, or put it back on sale. */
  toggle86: (id: string) => void;

  clockIn: (staffId: string) => void;
  clockOut: (staffId: string) => void;
  /** Nobody has saved the shop's settings yet: no tax rate, so no ticket can be paid and no gift card sold. */
  noSettings: boolean;
  /** When a manager moved the working hours into Staff rota (`settings.clock_in_rota`); null while the till keeps its own. */
  clockInRota: string | null;
  /** The people of Staff rota, as it last told; null while it hasn't, or isn't there. */
  rotaMembers: RotaMember[] | null;
  /** Staff rota is attached, in a version too old to tell the till who is in. */
  rotaOld: boolean;
  /** A read of Staff rota that failed: what is shown may be old. */
  rotaStale: boolean;
  /** Clock-ins of this till that Adminium no longer took, until somebody has seen to them. */
  clockLost: LostClockIn[];
  /** Read who is in, whom each person is linked to, and the till's own open rows. */
  loadRota: () => Promise<void>;
  linkRota: (staffId: string, memberId: string | null) => Promise<boolean>;
  /** A manager's one press: the hours are kept in Staff rota from now on, or at the till again. */
  moveClock: (where: 'rota' | 'till') => Promise<boolean>;
  clearLost: (one: LostClockIn) => void;
  /** Ask a manager to put an entry of the time clock right; null when it was sent, else why not. */
  askHours: (ask: { clockId: string; from: number; to: number | null; reason: string }) => Promise<string | null>;
  /** The tip of a paid ticket, as it should be, all together; null when it was saved, else why not. */
  changeTip: (sale: TippedSale, tip: number) => Promise<string | null>;
  addStaff: (person: { name: string; role: string; email: string }) => Promise<boolean>;
  deactivateStaff: (staffId: string) => void;

  openRefund: () => void;
  pickRefundSale: (sale: PastSale) => void;
  toggleRefundLine: (i: number) => void;
  setRefundMethod: (m: PayMethod) => void;
  /** Send the money back to this payment. */
  setRefundPayment: (id: string) => void;
  /** Cash instead, for a payment whose refund could not be sent. */
  setRefundCash: () => void;
  setRefundGoes: (i: number, to: BackTo) => void;
  /** Ask Adminium what the chosen lines come to. */
  quoteRefund: () => Promise<void>;
  processRefund: () => Promise<void>;
  /** Back from a chosen sale to the list, or from the list to the register. */
  refundBack: () => void;

  openShiftClose: () => void;
  closeCountAdj: (v: number) => void;
  finishShift: () => Promise<void>;

  resvSetDay: (i: number) => void;
  resvPick: (id: string | null) => void;
  seatResv: (id: string) => void;
  assignResvTable: (id: string, table: TableInfo) => void;
  setResvStatus: (id: string, status: ReservationStatus) => void;
  saveResvNote: (id: string, note: string) => void;
  createResv: (draft: { name: string; mobile: string; party: number; startsAt: number; note: string }) => boolean;

  openLoyalty: () => void;
  loyaltySearch: (query: string) => void;
  loyaltyPick: (id: string) => void;
  /** Put a member on the ticket on the register: they earn its points. */
  attachMember: (id: string) => void;
  /** Take them off again, and any reward they were spending on it. */
  detachMember: () => void;
  /** Spend the chosen member's points on a reward: its item joins the ticket, free. */
  redeemReward: (rewardId: string) => void;
  setEnrollOpen: (open: boolean) => void;
  // points kept by Offers
  followGuest: () => Promise<void>;
  sayYes: (customerId: string, address?: string) => Promise<boolean>;
  notNowPoints: () => void;
  openSwap: (open: boolean, rewardId?: string) => void;
  swapReward: (rewardId: string, proof: string) => Promise<boolean>;
  undoReward: (codeId: string) => Promise<void>;
  useReward: (voucherId: string) => Promise<void>;
  setFindOpen: (open: boolean) => void;
  findGuests: (query: string) => void;
  takeGuest: (guest: FoundGuest) => Promise<void>;
  enrollGuest: (who: { name: string; mobile: string; email: string; textsOk: boolean }) => Promise<boolean>;
  pickGuest: (guest: FoundGuest | null) => void;
  undoBrought: (reason: string) => Promise<boolean>;
  openPointsMove: (open: boolean) => void;
  laterPointsMove: () => void;
  lookPoints: () => Promise<void>;
  movePoints: () => Promise<void>;
  turnBackPoints: () => Promise<void>;
  takeOverRow: (row: LateRow) => Promise<void>;
  /** The owner's word on rows no paid ticket stands behind. */
  decideRows: (ids: string[], counts: boolean) => Promise<void>;
  settleLateSale: (sale: LateSale) => Promise<void>;
  pointsGuests: () => Promise<{ number: string; name: string; mobile: string; email: string; points: number; ever: number }[] | null>;
  /** A new member; `textsOk`: they said yes to texts at the counter, recorded by Adminium in the box's words. */
  enroll: (person: { name: string; mobile: string; email: string; textsOk?: boolean }) => Promise<boolean>;

  openGiftCards: () => void;
  /** Look a card up by its code; false when there is none. */
  findGiftCard: (code: string) => Promise<boolean>;
  /** A new card, not yet paid for: it is sold by putting an amount on the ticket. */
  issueGiftCard: () => Promise<boolean>;
  /** Put this much on the chosen card: a line on the ticket, credited when the ticket is paid. */
  loadGiftCard: (amount: number) => void;
  /** Pay the ticket from the chosen card, as far as its balance goes. */
  payWithGiftCard: () => void;

  /** The guest's tip on the display: a preset by index, or 'custom' for the pad. */
  displayTip: (choice: number | 'custom') => void;
  openTipPad: () => void;
  tipPadPush: (key: string) => void;
  applyTipPad: () => void;
  closeTipPad: () => void;
  displayContinue: () => void;
  displayBack: () => void;
  displaySign: () => void;
  displayReceipt: (via: ReceiptVia) => void;
  displayReceiptTo: (to: string) => void;
  /** Signed and chosen: saved on the ticket, and the display is ready for the till again. */
  displayDone: () => void;

  setPickupSheet: (open: boolean) => void;
  /** Make the ticket on the register an order someone will collect. */
  /** `textsOk`: they said yes to texts (in person, or on the phone for a phone order), recorded by Adminium. */
  markPickup: (order: { name: string; mobile: string; channel: PickupChannel; textsOk?: boolean }) => Promise<boolean>;
  /** Queued → making → ready → handed off. */
  advancePickup: (rid: string) => void;
  /**
   * Text them that it is ready: one row in the outbox, which Adminium sends to
   * the customer's number if they agreed. Busy until it settles; the order is
   * noted as told only when the text really went.
   */
  notifyPickup: (rid: string) => Promise<TextOutcome | null>;
  /** Text a booking's guest a reminder of their table: the same row, the same honest result. */
  messageBooking: (id: string) => Promise<TextOutcome | null>;
  /** Ask Adminium whether texts can go at all (a provider, a sender, not switched off). */
  loadTextsReady: () => Promise<boolean>;
  /** Ask Adminium where a member (`customer`) or a booking's guest (`booking`) stands; kept in `textStandings`. */
  readStanding: (who: TextWho) => Promise<TextStanding | null>;
  /**
   * The guest's yes (or no) given at the counter, in the words the till's box
   * showed: recorded by Adminium, named to the staff member signed in.
   */
  recordTextAnswer: (who: TextWho, answer: { state: 'yes' | 'no'; how: TextAnswer['how'] }) => Promise<boolean>;
  /**
   * Where the sale's receipt would be texted, masked (`••• 0166`), when the
   * till may offer it: texts are set up and Adminium says the member (else the
   * booking's guest) agreed. Null otherwise, and null until it has asked.
   */
  receiptPhone: (sale: Pick<Sale, 'customerId' | 'reservationId'> | null) => string | null;
}

/** Whose texts: a member, or a booking's guest, by the till's key. */
export interface TextWho {
  kind: 'customer' | 'booking';
  id: string;
}
/** The key `textStandings` keeps one under. */
export const whoKey = (who: TextWho): string => `${who.kind}:${who.id}`;
/** The person a sale's text receipt is about: the member when there is one (their own number), else the booking. */
export const receiptWho = (sale: Pick<Sale, 'customerId' | 'reservationId'> | null): TextWho | null =>
  sale === null ? null : sale.customerId !== undefined ? { kind: 'customer', id: sale.customerId } : sale.reservationId !== undefined ? { kind: 'booking', id: sale.reservationId } : null;

// Timers held module-side (mirrors the comp's this._ct / this._pt handles).
let ptTimer: ReturnType<typeof setTimeout>;
let ctTimer: ReturnType<typeof setTimeout>;
let ct2Timer: ReturnType<typeof setTimeout>;
let ttTimer: ReturnType<typeof setTimeout>;

const curStaffOf = (s: PosState): Staff => {
  const roster = source.staff();
  return roster.find((x: Staff) => x.id === s.staffSel) ?? (roster[0] as Staff);
};

/*
 * What to reset after a partial payment lands.
 *
 * A "charge part of the balance" amount is consumed once it is paid. Clearing
 * `splitCustom` while leaving `splitMode: 'amount'` in place left the badge
 * reading "By amount · $0.00" over a charge button already targeting the whole
 * remaining balance — the screen and the button disagreed about what the next
 * tap would take. An even split is mid-sequence and stays as it is.
 */
const clearAmountSplit = (s: PosState): { splitMode?: SplitMode; splitCustom: string } =>
  s.splitMode === 'amount' ? { splitMode: 'none', splitCustom: '' } : { splitCustom: '' };

/** What the drawer should hold: the float, plus cash taken, less cash given back. */
export const expectedDrawer = (s: Pick<PosState, 'drawer' | 'shiftTotals'>): number =>
  round2(s.drawer + s.shiftTotals.cash - s.shiftTotals.cashRefunds);

/**
 * What giving back these lines of a sale comes to: the lines at what they were
 * sold for, less their share of any discount, plus the tax on that. Never more
 * than the sale has left after earlier refunds.
 */
export function refundMoney(sale: PastSale, sel: number[]): { sub: number; tax: number; total: number; rates?: RateSum[] } {
  const goods = sel.reduce((sum, i) => {
    const l = sale.lines[i];
    return l === undefined ? sum : sum + l.unit * Math.max(0, l.qty - l.refunded);
  }, 0);
  const left = Math.max(0, round2(sale.total - sale.refunded));
  if ((sale.rates?.length ?? 0) > 1) {
    const { amount, rates } = backByRate(sale, sel);
    const total = Math.min(amount / 100, left);
    const tax$ = rates.reduce((sum, one) => sum + one.tax, 0) / 100;
    return { sub: round2(total - tax$), tax: tax$, total, rates: usedRates(rates.map((one) => ({ ...one, bp: sale.rates!.find((x) => x.no === one.no)?.bp ?? 0, net: one.net / 100, tax: one.tax / 100 }))) };
  }
  const share = sale.subtotal > 0 ? Math.max(0, 1 - sale.discount / sale.subtotal) : 1;
  const sub = round2(goods * share);
  const bp = sale.rates?.[0]?.bp ?? source.tax().rates[0];
  const tax$ = taxOn(Math.round(sub * 100), bp, sale.taxMode ?? 'added') / 100;
  const total = Math.min(sale.taxMode === 'included' ? sub : round2(sub + tax$), left);
  return { sub: sale.taxMode === 'included' ? round2(sub - tax$) : sub, tax: round2(Math.min(tax$, total)), total: Math.max(0, total) };
}

/** The rates a sale was made at, as a ticket keeps them. */
const taxOfSale = (sale: PastSale): TaxSettings => {
  const bp = (no: RateNo): number | null => sale.rates?.find((one) => one.no === no)?.bp ?? null;
  return { rates: [bp(1) ?? 0, bp(2), bp(3)], mode: sale.taxMode ?? 'added' };
};

/** The same for a sale at several rates: each line's money goes back at the rate it was sold at. In cents. */
function backByRate(sale: PastSale, sel: number[]) {
  type Three = [number, number, number];
  const goods: Three = [0, 0, 0];
  const before: Three = [0, 0, 0];
  const back: Three = [0, 0, 0];
  sale.lines.forEach((l, i) => {
    if (l.giftCard === true) return;
    const at = (l.rateNo ?? 1) - 1;
    const unit = Math.round(l.unit * 100);
    goods[at] += unit * l.qty;
    before[at] += unit * l.refunded;
    if (sel.includes(i)) back[at] += unit * Math.max(0, l.qty - l.refunded);
  });
  const of = (what: 'net' | 'tax'): Three => RATE_NOS.map((no) => Math.round((sale.rates?.find((one) => one.no === no)?.[what] ?? 0) * 100)) as Three;
  return refundRates({ goods, net: of('net'), tax: of('tax') }, before, back, Math.round(sale.refunded * 100));
}

/** A paid ticket as the tip sheet needs it. */
export interface TippedSale {
  rid?: string | undefined;
  number: number;
  tip: number;
  /** Its payments: a tip belongs to whoever took the ticket, or took its payment. */
  payments: readonly { id?: string | undefined; staffId?: string | undefined }[];
}

/** How much of the goods a discount takes, in percent: what the owner's limit for cashiers is held against. */
export const discountShare = (s: PricingState, kind: DiscountKind, value: number): number => {
  if (kind === 'comp') return 100;
  if (kind === 'pct') return value;
  const goods = s.ticket.server?.goods ?? itemsSub(goodsOf(s.ticket.items));
  return goods <= 0 ? 100 : Math.min(100, Math.ceil((value / goods) * 100 - 1e-9));
};
/** Whether this discount goes further than a cashier's own. */
export const overLimit = (s: PricingState, kind: DiscountKind, value: number): boolean => {
  const max = source.discountMax();
  return max !== null && discountShare(s, kind, value) > max;
};
/** A manager who gives more than a cashier may says so on the ticket: Adminium takes that word from no one else. */
const allowed = (s: PosState, kind: DiscountKind, value: number): SinkRow =>
  isManager(s.access) && overLimit(s, kind, value) ? { discount_allowed: discountShare(s, kind, value) } : {};

/** What a dry run of a staff discount answered. */
export type DiscountPreview =
  | { ok: true; discount: number; tax: number; total: number; applied: AppliedLine[] }
  | { ok: false; words: string };

const num = (value: unknown): number => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const blank = (value: unknown): boolean => value === null || value === undefined || value === '';

/** What kind of reduction a line is, in words: Offers' own word for where it came from, said plainly. */
export const kindWord = (kind: string): string =>
  t(kind === 'staff' ? 'offers.kind.staff' : kind === 'code' ? 'offers.kind.code' : kind === 'voucher' ? 'offers.kind.voucher' : 'offers.kind.offer');

/**
 * A reduction's name: text, or text by locale. An engine that keeps JSON as
 * text (SQLite) reads the by-locale form back as the text of an object, so
 * that is read as one too — never shown as it came.
 */
export const nameOf = (raw: unknown): string => {
  let value = raw;
  if (typeof value === 'string') {
    if (!value.trimStart().startsWith('{')) return value;
    try {
      value = JSON.parse(value) as unknown;
    } catch {
      return raw as string;
    }
  }
  if (value === null || typeof value !== 'object') return typeof raw === 'string' ? raw : '';
  const by = value as Record<string, unknown>;
  const pick = by[locale()] ?? by['en-US'] ?? Object.values(by)[0];
  return typeof pick === 'string' ? pick : '';
};

/**
 * A ticket's reductions as lines: Offers keeps several rows for one offer (a
 * row per line it touched), so they are folded by name and kind.
 */
/** Whether a reduction is this code's reward: shown once, as the reward it is. */
export const isRewardLine = (line: AppliedLine, code: TicketCode): boolean => code.reward !== undefined && line.kind === 'voucher' && (line.name === code.reward.name || line.name.endsWith(`· ${code.reward.name}`));

export function foldApplied(rows: readonly { name?: unknown; kind?: unknown; amount?: unknown }[]): AppliedLine[] {
  const out: (AppliedLine & { cents: number })[] = [];
  for (const row of rows) {
    const name = nameOf(row.name);
    const kind = String(row.kind ?? '');
    const cents = Math.round(num(row.amount) * 100);
    const at = out.findIndex((one) => one.name === name && one.kind === kind);
    if (at >= 0) out[at] = { ...out[at]!, cents: out[at]!.cents + cents, amount: (out[at]!.cents + cents) / 100 };
    else out.push({ name, kind, cents, amount: cents / 100 });
  }
  return out.filter((one) => one.cents !== 0).map(({ name, kind, amount }) => ({ name, kind, amount }));
}

/**
 * Adminium's figures, read off a ticket's row as it answered it. Null for a
 * row that carries none (the demo's memory answers with what it was sent).
 * With Offers the reduction is `discount` — codes, offers and the staff
 * discount together; without it, the till's own (`own_discount`).
 */
export function figuresOfRow(row: SinkRow, applied: AppliedLine[], offers: boolean): ServerFigures | null {
  if (blank(row['total']) || blank(row['subtotal'])) return null;
  const first = offers ? row['discount'] : row['own_discount'];
  const discount = blank(first) ? (offers ? row['own_discount'] : row['discount']) : first;
  return {
    subtotal: num(row['subtotal']),
    goods: num(row['goods']),
    discount: num(discount),
    net: num(row['net']),
    tax: num(row['tax']),
    total: num(row['total']),
    rates: ratesOfRow(row),
    mode: taxOfRow(row).mode,
    due: num(row['due']),
    applied,
    at: Date.now(),
  };
}

const withoutServer = (tk: Ticket): Ticket => {
  const { server: _gone, ...rest } = tk;
  return rest;
};

/**
 * Which of the three gift card states a till is in, from the three things that decide it.
 *
 *   1  the till keeps its own cards: Offers & gift cards is not attached;
 *   2  Offers is attached and the till still holds cards of its own that have
 *      not been brought in — its old screens stay, with the banner that opens
 *      the move;
 *   3  the cards are Offers': the move is done (`settings.cards_moved`), or
 *      there never was anything to move — a shop that attached Offers before
 *      it sold a card of its own needs no move, and is asked for none.
 *
 * `own` is how many of the till's own cards are not yet `moved`; null when
 * that is not known, which is never read as "none".
 */
export const cardStateOf = (c: { offers: boolean; moved: boolean; own: number | null }): 1 | 2 | 3 | 4 =>
  // 4: the cards were moved and Offers is now switched off. The till's own card tables are closed for good, so the
  // old screens must not come back (every save on them would be refused); there are no gift cards until Offers is on again.
  !c.offers ? (c.moved ? 4 : 1) : c.moved || c.own === 0 ? 3 : 2;

/** The till's own state (`cardStateOf`). */
export const cardState = (s: Pick<PosState, 'features' | 'cardsMoved'> & { ownCards?: number | null }): 1 | 2 | 3 | 4 =>
  cardStateOf({ offers: s.features['gift-cards'], moved: s.cardsMoved, own: s.ownCards ?? null });

/** Nothing reaches the server right now: the demo's switch, or a write waiting to try again. */
export const isOffline = (s: Pick<PosState, 'online' | 'sync'>): boolean => !s.online || s.sync.retrying;

/** The figures on screen are the till's estimate, and a server will say otherwise soon. */
export const showsEstimate = (s: Pick<PosState, 'connected' | 'ticket' | 'figureless'>): boolean => s.connected && !s.figureless && s.ticket.server === undefined;

/** A card found for a top-up: its key in Offers, its last four and what it holds now. */
export interface TopUpCard {
  cardId: string;
  last4: string;
  balance: number | null;
}

/**
 * A ticket from before the update that already holds payments — as Adminium
 * answered, or as this till took them. Until the answer is in it counts as
 * such: the button that moves its items shows only once nothing was paid.
 */
export const partPaidBefore = (s: Pick<PosState, 'ticket' | 'splits'>): boolean => s.ticket.rateless === true && (s.ticket.partPaid !== false || s.splits.length > 0);

/**
 * Whether Till settings is this person's: while the till takes payments
 * through Adminium (or they rehearse it), for those who may change the till's
 * settings. A screens-only cashier's till keeps the reader a manager chose.
 */
export const seesTillSettings = (s: Pick<PosState, 'connected' | 'payments' | 'access'>): boolean =>
  !DEMO && s.connected && (s.payments.on || s.payments.test) && (s.access === null || (s.access.tables['settings'] ?? []).includes('update'));

/** Whether the Guest pages screen (how the guests' pages look) is this person's: whoever may write the settings. */
export const seesGuestLook = (s: Pick<PosState, 'connected' | 'access' | 'guestLook'>): boolean =>
  s.guestLook !== null && (DEMO || (s.connected && (s.access === null || (s.access.tables['settings'] ?? []).includes('update'))));

/** Whether the banner that brings the till's cards into Offers is this person's to see. */
export const seesCardMove = (s: Pick<PosState, 'access' | 'addOnTables'>): boolean => mayRunCardMove(s.access, s.addOnTables);
/** Whether the way to the points move is this person's to see. */
/** Whose word it is what becomes of the till's own points: the owner's. */
export const decidesPoints = (s: Pick<PosState, 'access'>): boolean => isOwner(s.access);
export const seesPointsMove = (s: Pick<PosState, 'access' | 'addOnTables'>): boolean => mayRunPointsMove(s.access, s.addOnTables);
/** Whether "Sell a new card" is this person's: making a card is a grant of its own in Offers. */
export const sellsNewCards = (s: Pick<PosState, 'access' | 'addOnTables'>): boolean => mayIssueCards(s.access, s.addOnTables);

/** The reductions last read for a ticket, for the receipt of the sale that closes it. */
const lastApplied = new Map<string, AppliedLine[]>();
/** The tip the settling payment carried: the ticket closes with the same one. */
let settleTip: number | null = null;
/** A card's print address, once Adminium has handed it over: in memory only, for the under-a-minute it is good for. */
const printUrls = new Map<string, { url: string; until: number }>();
const PRINT_URL_MS = 50_000;
/** Which read of the ticket's figures is the latest. */
let figureSeq = 0;
/** Which refund quote is the latest. */
let quoteSeq = 0;

const DISCOUNT_KIND = { pct: 'percent', amt: 'amount', comp: 'comp' } as const;

/** A sale's payments in the order a refund offers them: a card's first. */
export const payOrder = (sale: PastSale): NonNullable<PastSale['payments']> => {
  const rank: Record<PayMethod, number> = { card: 0, online: 0, gift_card: 1, qr: 2, cash: 3 };
  return [...(sale.payments ?? [])].sort((a, b) => rank[a.method] - rank[b.method]);
};

/** The chosen payment's money goes back through the payment service, by itself: unless it is given in cash instead. */
export const refundSendsBack = (s: Pick<PosState, 'refundSale' | 'refundPayment' | 'refundMethod'>): boolean =>
  s.refundMethod !== 'cash' && sendsBack(s.refundSale?.payments?.find((x) => x.id === s.refundPayment)?.via);


/** A booking code for the demo, which has no server to make one: never one already taken. */
function demoCode(taken: Reservation[]): string {
  const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  for (;;) {
    let code = 'MR-';
    for (let i = 0; i < 4; i += 1) code += alphabet[Math.floor(Math.random() * alphabet.length)];
    if (!taken.some((r) => r.code === code)) return code;
  }
}

/** Whether a parked ticket goes out of the door: as it was parked, or, from another till, when all of its goods do. */
const awayOf = (h: HeldTicket): { away?: boolean } => {
  if (h.away !== undefined) return { away: h.away };
  const goods = h.items.filter((li) => li.giftCard === undefined);
  return goods.length > 0 && goods.every((li) => li.away === true) ? { away: true } : {};
};

/** The ticket on the register, parked on the held tray — its member goes with it. */
const parked = (tk: Ticket, discount: Discount | null = null): HeldTicket => ({
  number: tk.number,
  rid: tk.rid,
  table: tk.table,
  at: Date.now(),
  seats: tk.seats,
  items: tk.items,
  ...(tk.customerId === undefined ? {} : { customerId: tk.customerId }),
  ...(tk.away === undefined ? {} : { away: tk.away }),
  ...(tk.tax === undefined ? {} : { tax: tk.tax }),
  ...(discount === null ? {} : { discount }),
});

/**
 * A discount read back from its ticket's row, worded as the discount sheet
 * words one — in the till's language now, since the row keeps no label.
 */
export const worded = (discount: Discount | undefined): Discount | null => {
  if (discount === undefined) return null;
  if (discount.label !== '') return discount;
  const label =
    discount.kind === 'comp'
      ? t('discount.comp')
      : discount.kind === 'pct'
        ? t('discount.pctOff', { pct: discount.value })
        : t('discount.amountOff', { amount: money(discount.value) });
  return { ...discount, label };
};

/** Which member search is the latest: an older answer arriving late is dropped. */
let searchSeq = 0;
/** Which member's history is being read. */
let activitySeq = 0;
/** Which card's history is being read. */
let cardSeq = 0;

/** A card code for the demo, which has no server to make one. */
function demoGiftCode(): string {
  const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  let code = 'GC-';
  for (let i = 0; i < 8; i += 1) code += alphabet[Math.floor(Math.random() * alphabet.length)];
  return code;
}

/**
 * An address a receipt can be sent to: something@somewhere.tld, no spaces, at
 * most 254 characters. Deliberately loose — the mail server is the judge of an
 * address; this only catches a name or a number typed into the wrong field.
 */
export const isEmailAddress = (value: string): boolean =>
  value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

const initialTheme = (): Theme => {
  try {
    const stored = localStorage.getItem('pos-theme');
    if (stored === 'dark' || stored === 'light') return stored;
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
  } catch {
    /* no storage — fall through to light */
  }
  return 'light';
};

export const usePos = create<PosState>()((set, get) => {
  const nextNum = (): number => {
    const s = get();
    const nums = [s.ticket.number, ...s.held.map((h) => h.number)];
    if (s.lastSale) nums.push(s.lastSale.number);
    return Math.max(...nums) + 1;
  };
  const freshTicket = (): Ticket => ({
    number: nextNum(),
    tax: source.tax(),
    table: get().mode === 'retail' ? '—' : null,
    seats: 2,
    openedAt: Date.now(),
    items: [],
  });
  const setItems = (items: LineItem[]) =>
    set((s) => ({ ticket: { ...s.ticket, items } }));
  const addLine = (
    id: string,
    opt: { qty?: number; selection?: Selection; note?: string; seat?: number; rewardId?: string } = {},
  ) => {
    const items = get().ticket.items.slice();
    const selection = opt.selection ?? {};
    const away = get().ticket.away === true;
    const k = keyOf(id, selection, opt.note, opt.seat, opt.rewardId, away);
    // A line another till has sent the other way since is not joined, whatever its key says.
    const i = items.findIndex((x) => x.key === k && (x.away === true) === away);
    if (i >= 0) {
      items[i] = { ...items[i], qty: items[i].qty + (opt.qty || 1) };
    } else {
      const rid = outbox().temp();
      items.push({
        key: freeKey(k, items, rid),
        rid,
        id,
        qty: opt.qty || 1,
        selection,
        note: opt.note || '',
        seat: opt.seat || 0,
        sent: false,
        ...(away ? { away: true } : {}),
        ...(opt.rewardId === undefined ? {} : { rewardId: opt.rewardId }),
      });
    }
    setItems(items);
    const ticketRid = ensureTicket();
    if (i >= 0) {
      saveQty(items[i]);
    } else {
      const li = items[items.length - 1];
      // The chosen options are saved with the line, in the same write.
      const options = chosenOptions(li).map((o) => ({ modifier_id: itemKey(o.id), price_delta: o.delta }));
      void outbox().insert(ticketRid, 'ticket_items', lineValues(ticketRid, li), {
        temp: li.rid,
        onSaved: (row) => knowRate(li.rid, row),
        ...(options.length === 0 ? {} : { children: [{ ref: 'ticket_item_modifiers', via: 'ticket_item_id', rows: options }] }),
        onRefused: (error) => {
          dropLine(li.rid);
          refused(error);
        },
      });
    }
  };
  /** The rate Adminium sold a line at, from its answer: the menu here may be older. An answer from before the last press says nothing. */
  const knowRate = (rid: string | undefined, row: Readonly<Record<string, unknown>>) => {
    const sold = rateOfRow(row as Parameters<typeof rateOfRow>[0]);
    if (rid === undefined || sold.rateNo === undefined) return;
    const away = row['takeaway'] === true || row['takeaway'] === 1;
    const known = (items: LineItem[]) => items.map((li) => (li.rid === rid && (li.away === true) === away && li.rateNo !== sold.rateNo ? { ...li, ...sold } : li));
    set((s) => ({ ticket: { ...s.ticket, items: known(s.ticket.items) } }));
  };
  /** Lines that go out of the door, or stay: Adminium taxes them again. */
  const sendAway = (keys: string[], away: boolean) => {
    if (keys.length === 0) return;
    const items = get().ticket.items;
    const next = items.filter((li) => !keys.includes(li.key));
    // In the order they stand; each key is free among the lines that stay and those already changed.
    const changed = new Map<LineItem, LineItem>();
    for (const li of items) {
      if (!keys.includes(li.key)) continue;
      const { away: _was, rateNo: _rate, ...rest } = li;
      // Its key says so too, so the same item rung up again joins the right line.
      const key = freeKey(keyOf(li.id, li.selection, li.note, li.seat, li.rewardId, away), [...next, ...changed.values()], li.rid);
      changed.set(li, { ...rest, ...(away ? { away: true } : {}), key });
    }
    set((s) => ({ ticket: { ...withoutServer(s.ticket), items: items.map((li) => changed.get(li) ?? li) } }));
    const ticketRid = ensureTicket();
    for (const [was, li] of changed) {
      if (li.rid !== undefined && was.away !== li.away) void outbox().update(ticketRid, 'ticket_items', li.rid, { takeaway: away }, { onRefused: refused, onSaved: (row) => knowRate(li.rid, row) });
    }
  };
  /** The item as it is usually had: every required choice at its first free option. */
  const usualChoice = (itemId: string): Selection => {
    const selection: Selection = {};
    for (const group of groupsOf(itemId)) {
      if (group.kind !== 'radio' || group.min < 1) continue;
      const open = group.options.filter((o) => o.available);
      const pick = open.find((o) => o.delta === 0) ?? open[0];
      if (pick !== undefined) selection[group.id] = [pick.id];
    }
    return selection;
  };
  // ---- saving (the outbox) ----
  /** Who rang it up: a staff row's key, or nobody for a session with no staff row. */
  const staffKey = () => {
    const id = curStaffOf(get()).id;
    return id === SESSION_STAFF_ID ? null : dbKey(id);
  };
  const tableKey = (label: string | null) => {
    if (label === null || label === '—') return null;
    // The floor as it stands — a table added or renamed since boot is on it, not in the boot read.
    const id = get().floor.find((x) => x.label === label)?.id;
    return id === undefined ? null : dbKey(id);
  };
  const itemKey = (id: string) => dbKey(id);
  const refused = (error: SinkError) =>
    get().showToast(
      // Offers is attached and cannot answer: the save is refused by name, never sold at full price in silence.
      error.reason === 'add-on-unavailable' ? unavailableWords() : error.field === null ? t('toast.notSaved') : t('toast.notSavedField', { field: error.field }),
      'error',
    );
  /** A write to the till's own card tables, refused because they are closed: the cards have moved, and this till must reload. */
  const refusedCard = (error: SinkError) => {
    if (get().noSettings) get().showToast(t('till.noSettings'), 'error');
    else if (error.code === 'RECORD_LOCKED' || error.code === 'STATE_MOVE_REFUSED') set({ mustReload: true });
    else refused(error);
  };
  const offline = () => isOffline(get());
  /** Adminium's answer for a ticket, onto the ticket when it is still the one on the register. */
  const applyFigures = (rid: string, row: SinkRow, applied: AppliedLine[], codes?: TicketCode[]) => {
    // These are the newest figures: a read of the ticket begun before them must not land after and put older ones back.
    figureSeq += 1;
    if (get().ticket.rid === rid) lastApplied.set(rid, applied);
    set((st) => {
      if (st.ticket.rid !== rid) return {};
      const fig = figuresOfRow(row, applied, st.features.offers);
      const open = row['status'] === undefined || row['status'] === 'open' || row['status'] === 'sent';
      // A ticket from before tickets kept their own rate: it can never be paid. A row that does not say keeps what was known.
      const rateless = 'tax_rate_bp' in row ? open && blank(row['tax_rate_bp']) : st.ticket.rateless === true;
      // …and the rates it was opened with are its own from its first save.
      const tax = 'tax_rate_bp' in row && !blank(row['tax_rate_bp']) ? { tax: taxOfRow(row) } : {};
      return {
        ticket: {
          ...withoutServer(st.ticket),
          ...(fig === null || st.ticketBusy ? {} : { server: fig }),
          rateless,
          ...tax,
          ...(codes === undefined ? {} : { codes }),
        },
      };
    });
    askPartPaid(rid);
    void alignLines(rid);
  };
  /**
   * The menu changed after this till read it, or a manager gave a line another
   * price: Adminium's subtotal is not the lines' as this till knows them. Their
   * prices are read, so the lines add up to what the guest pays.
   */
  const alignLines = async (rid: string): Promise<void> => {
    const { ticket: tk, ticketBusy } = get();
    const d = desk();
    const id = outbox().resolve(rid);
    if (tk.rid !== rid || tk.server === undefined || ticketBusy || d === null || id === undefined) return;
    if (Math.abs(round2(itemsSub(tk.items)) - tk.server.subtotal) < 0.005) return;
    const rows = await d.rows('ticket_items', { and: [{ column: 'ticket_id', op: 'eq', value: dbKey(id) }, { column: 'voided_at', op: 'is_null' }] }, 1000).catch(() => null);
    if (rows === null || get().ticket.rid !== rid) return;
    const priceOf = new Map(rows.filter((row) => !blank(row['price'])).map((row) => [String(row['id']), num(row['price'])]));
    let moved = false;
    const items = get().ticket.items.map((li) => {
      const price = li.rid === undefined || li.giftCard !== undefined ? undefined : priceOf.get(String(outbox().resolve(li.rid) ?? li.rid));
      if (price === undefined || Math.abs(price - round2(lineUnit(li))) < 0.005) return li;
      moved = true;
      return { ...li, price };
    });
    if (!moved) return;
    set((st) => ({ ticket: { ...st.ticket, items } }));
    get().showToast(t('toast.menuPrice'));
  };
  /**
   * A ticket from before the update that cannot be paid: does it already hold
   * payments? Asked of Adminium once per ticket. Its items can be carried to a
   * new ticket; a payment cannot follow them.
   */
  const askPartPaid = (rid: string) => {
    const tk = get().ticket;
    const d = desk();
    const id = outbox().resolve(rid);
    if (tk.rid !== rid || tk.rateless !== true || tk.partPaid !== undefined || d === null || id === undefined) return;
    void d
      .rows('payments', { column: 'ticket_id', op: 'eq', value: dbKey(id) }, 200)
      .then((rows) => set((st) => (st.ticket.rid === rid ? { ticket: { ...st.ticket, partPaid: rows.length > 0 } } : {})))
      .catch(() => undefined);
  };
  /** Vouchers read once: a reward's name and last four do not change. */
  const heldVouchers = new Map<string, SinkRow>();
  /** The codes on a ticket; one that is a reward says which, since what was typed is only its number. */
  const rewardCodes = async (d: Desk, rows: SinkRow[], applied: AppliedLine[]): Promise<TicketCode[]> => {
    const codes: TicketCode[] = [];
    for (const row of rows) {
      const code: TicketCode = { id: String(row['id']), typed: String(row['typed'] ?? '') };
      const voucherId = voucherTyped(code.typed);
      if (voucherId !== null) {
        const known = heldVouchers.get(voucherId) ?? (await d.one('offers:vouchers', voucherId).catch(() => null));
        if (known !== null) heldVouchers.set(voucherId, known);
        const name = String(known?.['public_name'] ?? '');
        const memberId = known?.['points_member_id'];
        const reward = get().programme?.rewards.find((one) => one.id === String(known?.['points_reward_id'] ?? ''));
        code.reward = {
          voucherId,
          name: name === '' ? t('ticket.reward') : name,
          last4: String(known?.['code_last4'] ?? ''),
          amount: 0,
          ...(blank(memberId) ? {} : { memberId: String(memberId) }),
          ...(reward?.worth === 'thing' && reward.sourceRow !== null && reward.source === 'pos:menu_items' ? { itemId: reward.sourceRow } : {}),
        };
      }
      codes.push(code);
    }
    // What each took off: Offers' line for it carries its name. Two of one name share theirs.
    for (const line of applied) {
      const mine = codes.filter((code) => isRewardLine(line, code));
      for (const code of mine) code.reward!.amount = round2(line.amount / mine.length);
    }
    return codes;
  };
  const refreshTicket = async (rid?: string): Promise<void> => {
    const d = desk();
    const target = rid ?? get().ticket.rid;
    if (d === null || target === undefined) return;
    const id = outbox().resolve(target);
    if (id === undefined || outbox().pendingIn(target) > 0) return;
    const seq = ++figureSeq;
    try {
      const offers = get().features.offers;
      const [row, appliedRows, codeRows] = await Promise.all([
        d.one('tickets', id),
        // The lines and the codes are for showing; the figures do not wait on them, nor fail with them.
        offers
          ? d.rows('offers:applied', { and: [{ column: 'source_table', op: 'eq', value: 'pos:tickets' }, { column: 'source_row', op: 'eq', value: String(id) }] }, 400).catch(() => [] as SinkRow[])
          : Promise.resolve([] as SinkRow[]),
        offers
          ? d.rows('ticket_codes', { and: [{ column: 'ticket_id', op: 'eq', value: dbKey(id) }, { column: 'removed_at', op: 'is_null' }] }, 200).catch(() => [] as SinkRow[])
          : Promise.resolve([] as SinkRow[]),
      ]);
      // Changed again while it was being read: the next read is the one that counts.
      if (seq !== figureSeq || outbox().pendingIn(target) > 0) return;
      // An Adminium that reads a ticket back with no figures of its own has none to wait for.
      if (figuresOfRow(row, [], offers) === null) {
        set({ figureless: true });
        return;
      }
      const applied = foldApplied(appliedRows);
      applyFigures(target, row, applied, offers ? await rewardCodes(d, codeRows, applied) : undefined);
    } catch {
      /* No answer: the estimate stays on screen, labelled as one. */
    }
  };
  /** The ticket on the register as the server knows it, once everything before is saved; null with nobody to ask. */
  const savedTicket = async (): Promise<{ d: Desk; rid: string; id: RowId } | null> => {
    const d = desk();
    if (d === null || offline()) return null;
    const rid = ensureTicket();
    await outbox().idle(rid);
    const id = outbox().resolve(rid);
    return id === undefined ? null : { d, rid, id };
  };
  /** The figures are not in yet: money waits for them. */
  const awaitingTotal = (): boolean => {
    if (!showsEstimate(get())) return false;
    get().showToast(t('toast.totalComing'));
    // A read that got no answer is asked again, rather than waited for.
    if (!get().ticketBusy) void refreshTicket();
    return true;
  };
  /** The server's number for a ticket that just saved, everywhere it is shown. */
  const renumber = (rid: string, row: SinkRow) => {
    const n = Number(row['number']);
    if (!Number.isFinite(n)) return;
    set((s) => ({
      ticket: s.ticket.rid === rid ? { ...s.ticket, number: n } : s.ticket,
      held: s.held.map((h) => (h.rid === rid ? { ...h, number: n } : h)),
      kds: s.kds.map((o) => (o.rid === rid ? { ...o, number: n } : o)),
      pickups: s.pickups.map((p) => (p.rid === rid ? { ...p, number: n } : p)),
    }));
    // A pickup order taken before its number came back is called by the real one.
    if (get().pickups.some((p) => p.rid === rid)) void saveTicket(rid, { pickup_code: String(n) });
  };
  /**
   * The codes on a held ticket whose lines are about to move: each asks for
   * goods on its ticket, so with one still on it a line could not leave. They
   * come off first; its guest's rewards are handed back, to be put on again.
   */
  const takeCodesOff = async (from: string): Promise<string[]> => {
    const d = desk();
    if (d === null || offline()) return [];
    await outbox().idle(from);
    const id = outbox().resolve(from);
    if (id === undefined) return [];
    const codes = await d.rows('ticket_codes', { and: [{ column: 'ticket_id', op: 'eq', value: dbKey(id) }, { column: 'removed_at', op: 'is_null' }] }, 50);
    for (const code of codes) await d.patch('ticket_codes', String(code['id']), { removed_at: new Date().toISOString() });
    return codes.map((code) => String(code['typed'] ?? '')).filter((typed) => voucherTyped(typed) !== null);
  };
  /** The rewards of a ticket that was merged into the one on the register, put on it: they need their guest on it too. */
  const bringRewards = async (rewards: string[], from: string, customerId: string) => {
    if (get().ticket.customerId === undefined) {
      const member = get().members[customerId] ?? (await loyalty().member(customerId));
      if (member === null) return;
      set((st) => ({ members: { ...st.members, [customerId]: member } }));
      get().attachMember(customerId);
    }
    // Once the goods they are for have moved.
    await outbox().idle(from);
    const saved = await savedTicket();
    if (saved === null || get().ticket.customerId !== customerId) return;
    for (const typed of rewards) await saved.d.create('ticket_codes', { ticket_id: dbKey(saved.id), typed });
    await refreshTicket(saved.rid);
  };
  /** A table taken or freed, on the floor the screens draw. */
  const occupy = (label: string | null, taken: boolean) => {
    if (label === null || label === '—') return;
    set((s) => ({
      floor: s.floor.map((tb) =>
        tb.label !== label
          ? tb
          : taken
            ? { ...tb, status: tb.status === 'open' ? 'occupied' : tb.status, since: tb.since ?? Date.now() }
            : { id: tb.id, zone: tb.zone, label: tb.label, seats: tb.seats, status: 'open' },
      ),
    }));
  };
  /** The ticket on the register as a row, written the first time it is needed. */
  const ensureTicket = (): string => {
    const tk = get().ticket;
    if (tk.rid !== undefined) return tk.rid;
    const rid = outbox().temp();
    set((s) => ({ ticket: { ...s.ticket, rid } }));
    void outbox().insert(
      rid,
      'tickets',
      {
        table_id: tableKey(tk.table),
        staff_id: staffKey(),
        shift_id: get().shiftRid,
        guests: Math.max(1, tk.seats || 1),
        status: 'open',
        held: false,
        ...(tk.reservationId === undefined ? {} : { reservation_id: tk.reservationId }),
        ...(tk.customerId === undefined ? {} : { customer_id: dbKey(tk.customerId) }),
      },
      { temp: rid, onSaved: (row) => renumber(rid, row), onRefused: refused },
    );
    return rid;
  };
  const lineValues = (ticketRid: string, li: LineItem) => ({
    ticket_id: ticketRid,
    menu_item_id: li.giftCard === undefined ? itemKey(li.id) : null,
    name: lineName(li),
    qty: li.qty,
    unit_price: round2(lineUnit(li)),
    seat: li.seat,
    notes: li.note === '' ? null : li.note,
    ...(li.away === true ? { takeaway: true } : {}),
    ...(li.rewardId === undefined ? {} : { reward_id: dbKey(li.rewardId) }),
    // A card of the till's own is named by `gift_card_id`; one kept by Offers by `card_id`.
    ...(li.giftCard === undefined ? {} : li.giftCard.offers === true ? { card_id: dbKey(li.giftCard.cardId) } : { gift_card_id: dbKey(li.giftCard.cardId) }),
  });
  /** A line the server would not take comes off the screen again. */
  const dropLine = (rid: string | undefined) => {
    if (rid === undefined) return;
    forgetPrints(get().ticket.items.filter((x) => x.rid === rid));
    set((s) => ({ ticket: { ...s.ticket, items: s.ticket.items.filter((x) => x.rid !== rid) } }));
  };
  /** A new card whose line leaves the ticket is not sold: there is nothing of it left to print. */
  const forgetPrints = (lines: readonly LineItem[]) => {
    const gone = lines.flatMap((li) => (li.giftCard?.offers === true ? [li.giftCard.cardId] : []));
    if (gone.length === 0) return;
    gone.forEach(dropCardPrint);
    set({ cardPrints: cardPrints() });
  };
  /** A line that sells money for one of Offers' cards — a new card, or a top-up: Adminium loads the card when the ticket is paid. */
  const addCardLine = (cardId: string, last4: string, amount: number) => {
    const li: LineItem = {
      key: `gift:${cardId}`,
      rid: outbox().temp(),
      id: '',
      qty: 1,
      selection: {},
      note: '',
      seat: 0,
      sent: false,
      giftCard: { cardId, code: last4, amount: round2(amount), offers: true },
    };
    set((st) => ({ ticket: { ...st.ticket, items: [...st.ticket.items, li] }, cardSaleOpen: false }));
    const ticketRid = ensureTicket();
    void outbox().insert(ticketRid, 'ticket_items', lineValues(ticketRid, li), {
      temp: li.rid,
      onRefused: (error) => {
        dropLine(li.rid);
        refused(error);
      },
    });
  };
  const saveQty = (li: LineItem) => {
    if (li.rid === undefined) return;
    void outbox().update(ensureTicket(), 'ticket_items', li.rid, { qty: li.qty }, { onRefused: refused });
  };
  /** A line taken off is struck, sent or not: a cashier may change a ticket's lines and delete none. */
  const removeLine = (li: LineItem) => {
    if (li.rid === undefined) return;
    void outbox().update(ensureTicket(), 'ticket_items', li.rid, { voided_at: new Date().toISOString(), voided_by: staffKey() }, { onRefused: refused });
  };
  const saveTicket = (rid: string | undefined, patch: SinkRow) => {
    if (rid === undefined) return Promise.resolve(null);
    return outbox().update(rid, 'tickets', rid, patch, { onRefused: refused });
  };
  /**
   * One payment, saved before the screen moves on: money waits for the server.
   * The payment that settles the ticket carries its tip, the way the Overview
   * adds tips up; a device-made key makes a retried one the same payment.
   */
  const savePayment = async (split: Split, settles: boolean, extra: SinkRow = {}): Promise<boolean> => {
    const rid = ensureTicket();
    const tip = settles ? tipAmt(get()) : 0;
    // Nothing to take is no payment.
    if (split.amount <= 0.004) return false;
    if (settles) settleTip = tip;
    const id = deviceKey();
    split.id = id;
    set({ paying: true });
    const row = await outbox().insert(
      rid,
      'payments',
      {
        id,
        ticket_id: rid,
        method: split.method,
        amount: round2(split.amount - tip),
        tip,
        tendered: split.tendered ?? null,
        change: split.change ?? null,
        ...(split.reference === undefined ? {} : { reference: split.reference }),
        ...extra,
        staff_id: staffKey(),
      },
      {
        onRefused: (error) => {
          // More than is owing: the server says what is, and the ticket is read again.
          if (error.code === 'BALANCE_EXCEEDED' && !blank(error.details['balance'])) {
            const balance = num(error.details['balance']);
            get().showToast(balance <= 0.005 ? t('unsure.alreadyPaid') : t('toast.stillOwing', { amount: money(balance) }), 'error');
            void refreshTicket(rid);
          } else refused(error);
        },
      },
    );
    set({ paying: false });
    return row !== null;
  };

  /**
   * A payment is in — taken on a reader, through a pay link, or recorded from
   * a terminal slip: it joins the ticket's, and closes the ticket when it
   * settles it. `tipless`: the payment carried no tip of the till's (a reader
   * collects its own, inside the split; a pay link takes none).
   */
  const took = (split: Split, settles: boolean, tipless: boolean, left?: number, already = false) => {
    const now = get();
    const splits = now.splits.concat([split]);
    set({ charge: null, link: null, slip: EMPTY_SLIP });
    if (settles) {
      if (tipless) settleTip = 0;
      set({ tipBefore: null });
      void finalize(splits, 0, already);
      return;
    }
    set({ splits, ...clearAmountSplit(now) });
    if (now.ticket.rid !== undefined) void refreshTicket(now.ticket.rid);
    get().showToast(t('toast.cardSharePaid', { rem: money(left ?? Math.max(0, round2(remaining(now) - (split.amount - (split.tip ?? 0))))) }), 'success');
  };
  /** What `tillPay.ts` borrows: the till's own doors, so its payments are saved and settled as every other. */
  const payCtx: TillPayCtx = {
    get,
    set,
    savePayment,
    took,
    settle: (splits, tip, already) => {
      settleTip = tip;
      set({ charge: null, link: null, slip: EMPTY_SLIP, unsure: null, unsureWay: null, tipBefore: null });
      void finalize(splits, 0, already);
    },
    alignTip: () => alignTip(),
    refreshTicket: (rid) => refreshTicket(rid),
    awaitingTotal: () => awaitingTotal(),
    offline: () => offline(),
  };

  /**
   * What the ticket's member earns and spends, written to their history once
   * the ticket is paid: one `earn` row (it is a visit) and one `redeem` row per
   * reward line. Adminium's rollups keep their balance; the till keeps what it
   * knows of them up to date on screen, and says it on the receipt.
   */
  const settlePoints = (s: PosState, ticketRid: string): Sale['member'] => {
    const memberId = s.ticket.customerId;
    if (memberId === undefined) return undefined;
    const member = s.members[memberId];
    /*
     * Once the points are Offers', Adminium gives them itself, to the member
     * the ticket names, and counts the visit from the ticket itself. The
     * till's own history is closed: nothing is written here.
     */
    const inOffers = pointsState(s) >= 3;
    const earned = inOffers ? 0 : pointsFor(netSub(s));
    const bought = goodsOf(s.ticket.items).filter((x) => x.rewardId === undefined).map(lineName);
    const at = Date.now();
    const entries: PointsEntry[] = [];
    const write = (kind: PointsEntry['kind'], points: number, rewardId: string | null, note: string | null, visit: number) => {
      const id = deviceKey();
      if (inOffers) return;
      entries.unshift({ id, kind, points, rewardId, note, at });
      void outbox().insert(
        ticketRid,
        'loyalty_ledger',
        {
          id,
          customer_id: dbKey(memberId),
          kind,
          // What a sale earned is Adminium's sum of the ticket: the till's own is for the receipt.
          ...(kind === 'earn' ? {} : { points }),
          visit,
          reward_id: rewardId === null ? null : dbKey(rewardId),
          ticket_id: ticketRid,
          note,
          staff_id: staffKey(),
        },
        { onRefused: (error) => refusedPoints(error, kind === 'earn' ? ticketRid : undefined) },
      );
    };
    write('earn', earned, null, bought.length === 0 ? null : bought.join(' · ').slice(0, 200), 1);
    let spent = 0;
    for (const li of s.ticket.items) {
      if (li.rewardId === undefined) continue;
      const reward = s.rewards.find((r) => r.id === li.rewardId);
      const cost = (reward?.points ?? 0) * li.qty;
      spent += cost;
      write('redeem', -cost, li.rewardId, reward?.name ?? null, 0);
    }
    set((st) => {
      const was = st.members[memberId];
      return {
        members:
          was === undefined
            ? st.members
            : { ...st.members, [memberId]: { ...was, points: was.points + earned - spent, lifetime: was.lifetime + earned, visits: was.visits + 1 } },
        pointsLog: { ...st.pointsLog, [memberId]: [...entries, ...(st.pointsLog[memberId] ?? [])] },
      };
    });
    if (inOffers) {
      const theirs = s.guestPoints[memberId]?.member;
      // Said on the receipt for a member only: a guest who was not asked, or said not now, earned nothing.
      if (s.ticket.pointsMember === undefined || theirs == null || pointsState(s) !== 3) return undefined;
      const got = ticketBrings(s);
      return { name: member?.name ?? theirs.name, earned: got, balance: theirs.balance + got };
    }
    return { name: member?.name ?? '', earned, balance: member === undefined ? null : member.points + earned - spent };
  };

  /**
   * A row of the till's own points that Adminium did not take. Once they are
   * Offers', that history is closed. A till that had not heard of it (offline
   * during the move) marks its sale, and the owner's page lists it.
   */
  const refusedPoints = (error: SinkError, earnedOn?: string) => {
    if (error.details['column'] === 'points_shut' || pointsState(get()) >= 3) {
      if (earnedOn !== undefined) void outbox().update(earnedOn, 'tickets', earnedOn, { points_missed: 1 }, { onRefused: () => undefined });
      return;
    }
    refused(error);
  };

  /** Whether a sale's points are the till's own to take back: not one that earned in Offers, and none once the points have moved (the owner's page lists it). */
  const earnedTheOldWay = (s: PosState, sale: PastSale): boolean => sale.pointsMember === undefined && s.pointsMoved === null;

  /**
   * The cards a paid ticket put money on: one ledger row each (`issue` for a
   * card sold now, `reload` for one already in use), and a new card switched
   * on. Adminium's rollup keeps the balance; the till keeps its own view.
   */
  const settleGiftLoads = (s: PosState, ticketRid: string) => {
    const at = Date.now();
    for (const li of s.ticket.items) {
      const load = li.giftCard;
      // A card kept by Offers is loaded by Adminium when the ticket is paid: the till writes nothing.
      if (load === undefined || load.offers === true) continue;
      const card = s.cards[load.cardId];
      const kind: GiftCardEntry['kind'] = card?.status === 'active' ? 'reload' : 'issue';
      const id = deviceKey();
      void outbox().insert(
        ticketRid,
        'gift_card_ledger',
        { id, card_id: dbKey(load.cardId), kind, amount: load.amount, ticket_id: ticketRid, staff_id: staffKey() },
        { onRefused: refusedCard },
      );
      if (kind === 'issue') {
        void outbox().update(ticketRid, 'gift_cards', dbKey(load.cardId), { status: 'active', issued_at: new Date(at).toISOString() }, { onRefused: refusedCard });
      }
      set((st) => {
        const was = st.cards[load.cardId];
        const entry: GiftCardEntry = { id, kind, amount: load.amount, at };
        return {
          cards:
            was === undefined
              ? st.cards
              : { ...st.cards, [load.cardId]: { ...was, status: 'active', balance: round2(was.balance + load.amount), issuedAt: was.issuedAt ?? at } },
          giftLog: { ...st.giftLog, [load.cardId]: [entry, ...(st.giftLog[load.cardId] ?? [])] },
        };
      });
    }
  };

  /** Payment, for the ticket on the register. */
  const toPayment = () => {
    const cur = get();
    // A gift card kept on the ticket is offered first: Payment opens on its tab, with the code in its field.
    const kept = cardState(cur) === 3 && !offline() ? (cur.ticket.card?.code ?? '') : '';
    /*
     * Resume a part-paid ticket instead of restarting it.
     *
     * This used to reset `splits: []` unconditionally, so stepping back to
     * the ticket to add a forgotten item and pressing Pay again silently
     * discarded every payment already collected — the balance jumped back to
     * full and the guest who had already handed over cash was asked again.
     */
    if (cur.splits.length) {
      set({ view: 'payment', cardDraft: kept, cardAsked: null, cardPay: null, cardPayWords: null, ...(kept === '' ? {} : { payMethod: 'gift_card' as PayMethod }), ...payReset(cur) });
      alignTip();
      return;
    }
    clearTimeout(ctTimer);
    clearTimeout(ct2Timer);
    set({
      view: 'payment',
      payMethod: kept === '' ? 'card' : 'gift_card',
      cardDraft: kept, cardAsked: null,
      cardPay: null,
      cardPayWords: null,
      cash: '',
      splits: [],
      splitMode: 'none',
      splitN: 0,
      splitCustom: '',
      card: 'waiting',
      ...payReset(cur),
      // NOT the tip: the guest may have chosen one on the customer display
      // already, and Payment keeps it.
    });
    alignTip();
  };
  /** A charge or a pay link of another ticket is not this one's; a charge still running is kept, and followed. */
  const payReset = (cur: PosState): Partial<PosState> => ({
    ...(chargeRunning(cur.charge) && cur.charge?.rid === cur.ticket.rid ? {} : { charge: null }),
    link: null,
    slip: EMPTY_SLIP,
    cardWay: 'reader' as const,
    // The card of this ticket may have been charged: said first, and asked anew, each time Payment opens.
    ...(cur.unsure !== null && cur.unsure.rid === cur.ticket.rid ? { payMethod: 'card' as const, unsure: { ...cur.unsure, anyway: false, notYet: false } } : { unsure: null }),
    unsureWay: null,
  });
  /**
   * A reader collects its own tip and a pay link takes none: while either
   * takes the payment the till's tip is set aside, and given back otherwise.
   */
  const alignTip = () => {
    const s = get();
    const aside = (s.payMethod === 'card' && cardPanel(s) === 'reader') || (s.payMethod === 'qr' && qrPanel(s) === 'link');
    if (aside) setTipAside(payCtx);
    else giveTipBack(payCtx);
  };

  /** `already`: the ticket had been paid before the cashier was done, and the receipt's screen says so. */
  const finalize = async (splits: Split[], change: number, already = false) => {
    closing += 1;
    try {
      await close(splits, change, already);
    } finally {
      closing -= 1;
    }
  };
  let closing = 0;
  const close = async (splits: Split[], change: number, already: boolean) => {
    const before = get();
    const rid = before.ticket.rid;
    // The till's own tip, and what guests chose on a card reader (inside those payments).
    const tip = round2((settleTip ?? tipAmt(before)) + splits.reduce((sum, x) => sum + (x.via === 'reader' ? (x.tip ?? 0) : 0), 0));
    settleTip = null;
    /*
     * The ticket is paid only once the server says so; the receipt shows after.
     * No figure is sent: the tax and the total are Adminium's, and a ticket
     * with something still owing is refused rather than closed.
     */
    let closed: SinkRow | null = null;
    if (rid !== undefined) {
      const paid = { status: 'paid', closed_at: new Date().toISOString(), tip };
      let without = false;
      closed = await outbox().update(rid, 'tickets', rid, paid, {
        onRefused: (error) => {
          // Points never hold up a sale: refused over them, the ticket is paid without its member.
          if (isPointsRefusal(error)) without = true;
          else notClosed(rid, error, splits);
        },
      });
      if (closed === null && without) {
        const named = get().ticket.rid === rid ? get().ticket.pointsMember : undefined;
        const name = (memberId: string | undefined) => {
          set((st) => {
            const { pointsMember: _was, ...rest } = st.ticket;
            return st.ticket.rid === rid ? { ticket: { ...rest, ...(memberId === undefined ? {} : { pointsMember: memberId }) } } : {};
          });
          return outbox().update(rid, 'tickets', rid, { points_member: memberId === undefined ? null : Number(memberId) }, { onRefused: () => undefined });
        };
        await name(undefined);
        closed = await outbox().update(rid, 'tickets', rid, paid, {
          onRefused: (error) => {
            notClosed(rid, error, splits);
            // It was not the points: they are the member's still.
            if (named !== undefined) void name(named);
          },
        });
      }
      if (closed === null) return;
      const closedId = outbox().resolve(rid);
      if (closedId !== undefined) {
        closedWithCharge(payCtx, closedId, before.ticket.number);
        forgetCharge(closedId);
      }
      // The sale's figures are the ones Adminium closed it with.
      applyFigures(rid, closed, lastApplied.get(rid) ?? []);
    }
    const s = get();
    // Cards sold on this ticket now hold their money: each can be printed, once, on the ticket its sale was handed.
    const waiting = cardPrints();
    const newCards = s.ticket.items.flatMap((li) => {
      const made = li.giftCard?.offers === true ? waiting.find((one) => one.cardId === li.giftCard!.cardId) : undefined;
      return li.giftCard === undefined || made === undefined ? [] : [{ cardId: made.cardId, last4: made.last4, amount: li.giftCard.amount }];
    });
    if (newCards.length > 0) {
      markCardsPaid(newCards.map((one) => one.cardId));
      set({ cardPrints: cardPrints() });
    }
    const cardBalances = splits.flatMap((x) => (x.cardLeft === undefined ? [] : [{ last4: x.reference ?? '', left: x.cardLeft }]));
    // What was taken in all, tip included: Adminium's `charged` when it answered one.
    const charged = closed !== null && !blank(closed['charged']) ? num(closed['charged']) : round2(regTotal(s) + tip);
    const member = s.ticket.rid === undefined ? undefined : settlePoints(s, s.ticket.rid);
    if (s.ticket.rid !== undefined) settleGiftLoads(s, s.ticket.rid);
    const sale: Sale = {
      ...(s.ticket.rid === undefined ? {} : { rid: s.ticket.rid }),
      ...(s.ticket.customerId === undefined ? {} : { customerId: s.ticket.customerId }),
      ...(s.ticket.reservationId === undefined ? {} : { reservationId: s.ticket.reservationId }),
      number: s.ticket.number,
      table: s.ticket.table,
      items: s.ticket.items.map((x) => ({
        name: lineName(x),
        qty: x.qty,
        unit: lineUnit(x),
        line: lineTotal(x),
        mod: modLabel(x),
        note: x.note,
        ...rateOn(x, s.ticket.tax),
      })),
      subtotal: subtotal(s),
      discount: discountAmt(s),
      discountLabel: s.discount ? s.discount.label : '',
      tax: tax(s),
      rates: ticketRates(s),
      taxMode: ticketMode(s),
      tip,
      total: charged,
      splits,
      change,
      at: Date.now(),
      staff: curStaffOf(s).name,
      ...(s.ticket.server === undefined || s.ticket.server.applied.length === 0 ? {} : { reductions: s.ticket.server.applied }),
      ...(already ? { paidAlready: true as const } : {}),
      ...(showsEstimate(s) ? { estimate: true } : {}),
      ...(cardBalances.length === 0 ? {} : { cardBalances }),
      ...(newCards.length === 0 ? {} : { newCards }),
      ...(member === undefined ? {} : { member }),
      ...(s.display.receipt === '' ? {} : { receipt: { via: s.display.receipt, to: s.display.receipt !== 'email' || s.display.receiptTo.trim() === '' ? null : s.display.receiptTo.trim() } }),
    };
    get().showToast(t('toast.paymentComplete', { amount: money(sale.total) }), 'success');
    // Paid: the table is free again.
    occupy(s.ticket.table, false);
    // The shift's takings follow, the way the connected till adds them up from payments.
    const took = (m: PayMethod) => round2(splits.filter((x) => x.method === m).reduce((sum, x) => sum + x.amount, 0));
    const was = s.shiftTotals;
    const shiftTotals: ShiftTotals = {
      ...was,
      orders: was.orders + 1,
      gross: round2(was.gross + regTotal(s)),
      card: round2(was.card + took('card')),
      ...(splits.some((x) => x.via === 'reader') || was.reader !== undefined
        ? { reader: round2((was.reader ?? 0) + splits.filter((x) => x.via === 'reader').reduce((sum, x) => sum + x.amount, 0)) }
        : {}),
      cash: round2(was.cash + took('cash')),
      // A pay link is the QR the cashier showed: counted with QR and wallets.
      qr: round2(was.qr + took('qr') + took('online')),
      gift: round2(was.gift + took('gift_card')),
      tips: round2(was.tips + sale.tip),
      comps: s.discount?.kind === 'comp' ? round2(was.comps + sale.discount) : was.comps,
    };
    const past: PastSale = {
      ...(s.ticket.rid === undefined ? {} : { rid: s.ticket.rid }),
      number: sale.number,
      table: sale.table,
      closedAt: sale.at,
      method: splits[0]?.method ?? 'card',
      lines: s.ticket.items.map((x) => ({
        ...(x.rid === undefined ? {} : { rid: x.rid }),
        name: lineName(x),
        qty: x.qty,
        unit: lineUnit(x),
        line: lineTotal(x),
        mod: modLabel(x),
        refunded: 0,
        ...(x.giftCard === undefined ? { rateNo: rateNoOf(s.ticket.tax ?? source.tax(), lineRate(x)) } : { giftCard: true as const }),
      })),
      subtotal: sale.subtotal,
      discount: sale.discount,
      tax: sale.tax,
      ...(sale.rates === undefined ? {} : { rates: sale.rates }),
      ...(sale.taxMode === undefined ? {} : { taxMode: sale.taxMode }),
      total: round2(sale.total - sale.tip),
      tip: sale.tip,
      ...(staffKey() === null ? {} : { staffId: String(staffKey()) }),
      refunded: 0,
      ...(s.ticket.customerId === undefined ? {} : { customerId: s.ticket.customerId }),
      ...(s.ticket.pointsMember === undefined ? {} : { pointsMember: s.ticket.pointsMember }),
      // A card of the till's own paid: a refund can go back onto it by its code.
      ...(splits.find((x) => x.method === 'gift_card' && x.cardLeft === undefined)?.reference === undefined
        ? {}
        : { giftCardCode: splits.find((x) => x.method === 'gift_card' && x.cardLeft === undefined)!.reference! }),
      payments: splits.flatMap((x, i) =>
        x.id === undefined
          ? []
          : [
              {
                id: x.id,
                method: x.method,
                // What a refund can give back of it: a reader's tip is no part of that.
                amount: round2(x.amount - (x.via === 'reader' ? (x.tip ?? 0) : 0)),
                // The one that closed the ticket was taken by whoever stands at the till now.
                ...(i !== splits.length - 1 || staffKey() === null ? {} : { staffId: String(staffKey()) }),
                ...(x.cardLeft === undefined || x.reference === undefined ? {} : { last4: x.reference }),
                ...(x.via === undefined ? {} : { via: x.via }),
                ...(x.via !== undefined && x.last4 !== undefined ? { cardLast4: x.last4 } : {}),
                ...(x.paidWith === undefined ? {} : { paidWith: x.paidWith }),
                ...(x.provider === undefined ? {} : { provider: x.provider }),
              },
            ],
      ),
    };
    if (rid !== undefined) lastApplied.delete(rid);
    set({
      shiftTotals,
      // A paid pickup order waits on its lines as they were sold.
      pickups: s.pickups.map((p) => (p.rid === s.ticket.rid ? { ...p, items: s.ticket.items.map((x) => (x.qty > 1 ? `${String(x.qty)}× ` : '') + lineName(x)) } : p)),
      sales: [past, ...s.sales],
      lastSale: sale,
      view: 'complete',
      /*
       * Retire the ticket that was just paid for.
       *
       * It used to stay on the register, fully intact: navigating back from the
       * receipt and pressing Pay charged the same items a second time and wrote
       * a second Sale under the same order number.
       */
      ticket: freshTicket(),
      // Nothing typed for the paid ticket is left for the next one.
      codeDraft: '',
      codeRefused: null,
      cardDraft: '',
      cardAsked: null,
      cardPay: null,
      cardPayWords: null,
      splits: [],
      cash: '',
      card: 'waiting',
      splitMode: 'none',
      splitN: 0,
      splitCustom: '',
      charge: null,
      unsure: null,
      unsureWay: null,
      link: null,
      slip: EMPTY_SLIP,
      cardWay: 'reader',
      tipBefore: null,
      // The tip was this ticket's too; the next guest chooses their own.
      tip: 0,
      tipCustom: '',
      display: { step: 'order', signed: false, receipt: '', receiptTo: '' },
      /*
       * The discount belongs to the ticket that just closed, not to the
       * register. Without this a comp stayed applied after the sale finalised,
       * so every subsequent customer was rung up free until someone noticed and
       * cleared it by hand.
       */
      discount: null,
    });
  };

  /**
   * A refund's own row: where the money goes back, and no figure at all. A
   * refund of a payment a reader or a pay link took goes back through the
   * payment service (`online`): Adminium sends it, for someone who may, with
   * the reason the cashier chose.
   */
  const refundHead = (s: PosState, ticketId: RowId): SinkRow => {
    const back = refundSendsBack(s) && s.payments.refund;
    return {
      id: deviceKey(),
      ticket_id: ticketId,
      method: back ? 'online' : s.refundMethod === 'online' ? 'card' : s.refundMethod,
      ...(s.refundPayment === null ? {} : { payment_id: s.refundPayment }),
      ...(back && s.refundReason !== null ? { reason: s.refundReason } : {}),
      staff_id: staffKey(),
    };
  };
  const refundPaymentOf = (s: PosState) => (s.refundPayment === null ? undefined : s.refundSale?.payments?.find((x) => x.id === s.refundPayment));
  /**
   * The lines given back. With Inventory, each says where the thing itself
   * goes: in retail the cashier chooses (the shelf unless told otherwise); a
   * restaurant's food goes nowhere, said both ways — where to, and when that
   * was said. Neither does a thing that came back with a refund whose money
   * could not be sent.
   */
  const refundRows = (s: PosState, sale: PastSale): (SinkRow & { ticket_item_id: string })[] =>
    s.refundSel.flatMap((i) => {
      const l = sale.lines[i];
      if (l === undefined || l.rid === undefined) return [];
      const to: BackTo | null = !s.features.stock ? null : s.mode === 'retail' && l.tookBack !== true ? (s.refundGoes[i] ?? 'shelf') : 'none';
      return [
        {
          id: deviceKey(),
          ticket_item_id: l.rid,
          qty: l.qty - l.refunded,
          ...(to === null ? {} : to === 'none' ? { back_to: 'none', not_back_at: new Date().toISOString() } : { back_to: to }),
        },
      ];
    });

  /**
   * The server would not close the ticket. What was paid stays paid; the
   * ticket is read again and the screen says what is still owing — never a
   * receipt for a sale that did not close.
   */
  const notClosed = (rid: string, error: SinkError, splits: Split[]) => {
    set({ splits, card: 'waiting', cash: '', view: 'payment' });
    if (error.code !== 'STATE_MOVE_REFUSED') {
      refused(error);
      return;
    }
    if (error.details['requires'] === 'tax_rate_bp') {
      set((st) => (st.ticket.rid === rid ? { ticket: { ...st.ticket, rateless: true }, view: 'register' } : {}));
      askPartPaid(rid);
      get().showToast(t(get().noSettings ? 'till.noSettings' : 'ticket.carryStrip'), 'error');
      return;
    }
    // Read once the refused close has left the queue: what is owing is the server's to say.
    void outbox()
      .idle(rid)
      .then(() => refreshTicket(rid))
      .then(() => {
        const due = get().ticket.rid === rid ? get().ticket.server?.due : undefined;
        get().showToast(due === undefined ? t('toast.notSaved') : t('toast.stillOwing', { amount: money(due) }), 'error');
      });
  };

  /**
   * A booking changed at the till: on screen now, saved in its own queue, and
   * put back as it was if the server refuses (a full slot, a booking that
   * changed underneath).
   */
  /** A member a ticket names but this till has not seen yet (another till's, or before a reload). */
  const knowMember = (id: string | undefined) => {
    if (id === undefined || get().members[id] !== undefined) return;
    void loyalty()
      .member(id)
      .then((member) => {
        if (member !== null) set((st) => ({ members: { [member.id]: member, ...st.members } }));
      })
      .catch(() => undefined);
  };

  /** Choose a card, and read its history (what this till wrote first). */
  const pickCard = (id: string) => {
    const seq = ++cardSeq;
    set((st) => ({ giftSel: id, giftActivity: st.giftLog[id] ?? [] }));
    if (outbox().resolve(id) === undefined) return; // not saved yet: nothing to read
    void giftCards()
      .activity(id)
      .then((read) => {
        if (seq !== cardSeq) return;
        set((st) => {
          const mine = st.giftLog[id] ?? [];
          return { giftActivity: [...mine, ...read.filter((e) => !mine.some((m) => m.id === e.id))].sort((a, b) => b.at - a.at).slice(0, 20) };
        });
      })
      .catch(() => undefined);
  };

  const patchResv = (id: string, local: Partial<Reservation>, patch: SinkRow) => {
    const before = get().reservations.find((x) => x.id === id);
    if (before === undefined) return;
    set((s) => ({ reservations: s.reservations.map((x) => (x.id === id ? { ...x, ...local } : x)) }));
    void outbox().update(`resv:${id}`, 'reservations', dbKey(id), patch, {
      onRefused: (error) => {
        set((s) => ({ reservations: s.reservations.map((x) => (x.id === id ? before : x)) }));
        if (error.code.startsWith('CAPACITY_')) get().showToast(t('resv.toastFull'), 'error');
        else refused(error);
      },
    });
  };

  const points = pointsTill({
    get,
    set,
    savedTicket,
    ensureTicket,
    refreshTicket,
    addUsual: (itemId) => {
      const selection = usualChoice(itemId);
      addLine(itemId, { selection });
      return keyOf(itemId, selection, undefined, undefined, undefined);
    },
    takeOne: (lineKey) => {
      if (get().ticket.items.some((x) => x.key === lineKey)) get().dec(lineKey);
    },
    offline,
    staff: () => curStaffOf(get()).name,
  });
  const inMove = (patch: Partial<PosState['pointsMove']>) => set((st) => ({ pointsMove: { ...st.pointsMove, ...patch } }));

  return {
    theme: initialTheme(),
    themeFromHost: false,
    mode: 'restaurant',
    online: true,
    view: 'login',
    tick: 0,

    loginStep: 'pin',
    pin: '',
    pinErr: false,
    staffSel: 'sam',
    drawer: source.openingFloat(),

    cat: 'all',
    search: '',
    menuDensity: 'cozy',
    coursing: false,
    // Sold out: the items the menu says are off, then whatever is 86'd at the till.
    unavail: source.menu().filter((m) => m.available === false).map((m) => m.id),
    ticket: source.openTicket(),
    held: source.heldTickets(),

    sheetOpen: false,
    sheetId: null,
    sheetQty: 1,
    sheetSel: {},
    sheetNote: '',
    sheetSeat: 0,

    heldOpen: false,
    voidOpen: false,
    voidText: '',
    voidKey: null,
    voidOne: false,
    moveOpen: false,
    discountOpen: false,
    // The discount the open ticket's row holds: a reload must not charge full price.
    discount: worded(source.openTicket().discount),

    payMethod: 'card',
    cash: '',
    // No tip is chosen for the guest (the comp preselected 15%).
    tip: 0,
    tipCustom: '',
    card: 'waiting',
    declined: false,
    splits: source.openSplits(),
    splitMode: 'none',
    splitN: 0,
    splitCustom: '',

    payments: NO_PAYMENTS,
    readers: null,
    readerId: DEMO ? null : chosenReader(),
    cardWay: 'reader',
    charge: null,
    unsure: null,
    unsureWay: null,
    takeOff: [],
    slip: EMPTY_SLIP,
    link: null,
    tipBefore: null,
    refundReason: null,
    refundConfirm: false,
    tillSaved: false,

    lastSale: null,
    features: DEMO ? DEMO_FEATURES : NO_FEATURES,
    kds: source.kitchenOrders(),

    toast: null,

    sync: outbox().state(),
    shiftRid: source.openShiftId(),
    paying: false,

    connected: false,
    ticketBusy: false,
    figureless: false,
    access: null,
    cardsMoved: false,
    guestLook: DEMO ? { id: '1', tagline: null, accent: null, accent_dark: null, look: null } : null,
    ownCards: null,
    mustReload: false,
    reasons: null,
    codeBusy: false,
    codeAsk: null,
    codeSaid: null,
    codeDraft: '',
    codeRefused: null,
    cardDraft: '',
    cardAsked: null,
    cardPay: null,
    cardPayBusy: false,
    cardPayWords: null,
    cardSaleOpen: false,
    cardPrints: cardPrints(),
    addOnTables: {},
    cardMove: { open: false, later: false, figures: null, busy: false, moved: 0, of: 0, outcome: null, failed: false },
    stock: {},

    floor: source.tables(),
    reservations: source.reservations(),

    shiftTotals: source.shift(),
    shiftStart: source.shiftStart(),
    sales: [],
    roster: source.roster(),
    clock: source.timeClock(),
    clockedOutAt: {},
    clockInRota: null,
    noSettings: false,
    rotaMembers: null,
    rotaOld: false,
    rotaStale: false,
    clockLost: lostClockIns(),

    closeCount: 0,

    refundSale: null,
    refundSel: [],
    refundMethod: 'card',
    refundDone: null,
    refunding: false,
    refundPayment: null,
    refundGoes: {},
    refundQuote: null,
    refundQuoting: false,
    refundWords: null,

    resvDay: 0,
    resvSel: null,
    resvNewOpen: false,

    // The demo's rewards are known from the start; a hosted till reads its own at boot (main.tsx).
    rewards: DEMO ? demoRewards() : [],
    members: {},
    pointsLog: {},
    loyaltyQuery: '',
    loyaltyResults: [],
    loyaltySel: null,
    loyaltyActivity: [],
    loyaltyBusy: false,
    enrollOpen: false,
    pointsMoved: null,
    programme: null,
    guestPoints: {},
    pointsBusy: false,
    notNow: [],
    swap: { ...NO_SWAP },
    findOpen: false,
    foundQuery: '',
    found: [],
    foundBusy: false,
    picked: null,
    pickedPoints: null,
    pickedActivity: null,
    pickedBrought: null,
    pickedUnread: false,
    pointsMove: { open: false, later: false, look: null, busy: false, done: 0, of: 0, outcome: null, broke: false, after: null, back: false, unread: false },

    pickups: source.pickups(),
    pickupSheetOpen: false,
    texts: {},
    textsReady: null,
    textStandings: {},

    display: { step: 'order', signed: false, receipt: '', receiptTo: '' },
    tipPad: null,

    cards: {},
    giftSel: null,
    giftActivity: [],
    giftLog: {},
    giftBusy: false,

    // ---- display / behaviour ----
    toggleTheme: () => set((s) => ({ theme: s.theme === 'dark' ? 'light' : 'dark' })),
    setTheme: (next) => set({ theme: next }),
    /*
     * The HOST owns the theme while the till is blended into the dashboard: it
     * is the operator's dashboard setting, not this app's. `themeFromHost` is
     * what stops `App` writing it to `pos-theme` — persisting it would leave the
     * till stuck in the dashboard's theme the next time it is opened on its own.
     */
    setHostTheme: (next) => set({ theme: next, themeFromHost: true }),
    setMode: (m) =>
      set((s) => ({ mode: m, view: m === 'retail' && s.view === 'floor' ? 'register' : s.view })),
    toggleOnline: () => set((s) => ({ online: !s.online })),
    toggleDeclined: () => {
      const willDecline = !get().declined;
      set({ declined: willDecline, card: 'waiting' });
      get().showToast(t(willDecline ? 'toast.cardWillDecline' : 'toast.cardWillApprove'));
    },
    go: (v) => {
      // The tip pad belongs to the screen that opened it.
      if (get().tipPad !== null) set({ tipPad: null });
      if (v === 'login') set({ view: 'login', loginStep: 'pin', pin: '', pinErr: false });
      else if (v === 'payment') get().openPay();
      else if (v === 'move') get().openMove();
      else if (v === 'discount') get().openDiscount();
      else if (v === 'refund') get().openRefund();
      else if (v === 'shiftclose') get().openShiftClose();
      else if (v === 'loyalty') get().openLoyalty();
      else if (v === 'giftcards') get().openGiftCards();
      else if (v === 'display') set({ view: 'display', display: { ...get().display, step: 'order' } });
      else set({ view: v as View });
    },
    doTick: () => set((s) => ({ tick: s.tick + 1 })),
    showToast: (msg, kind) => {
      clearTimeout(ttTimer);
      set({ toast: { msg, kind: kind || 'default' } });
      ttTimer = setTimeout(() => set({ toast: null }), 2600);
    },

    // ---- login ----
    selStaff: (id) => set({ staffSel: id, pin: '', pinErr: false }),
    pinPush: (d) => {
      const s = get();
      if (d === 'back') {
        set({ pin: s.pin.slice(0, -1), pinErr: false });
        return;
      }
      if (d === 'clear') {
        set({ pin: '', pinErr: false });
        return;
      }
      if (s.pin.length >= 4) return;
      const np = s.pin + d;
      set({ pin: np, pinErr: false });
      if (np.length === 4) {
        const ok = np === curStaffOf(get()).pin;
        clearTimeout(ptTimer);
        if (ok) ptTimer = setTimeout(() => set({ loginStep: 'drawer', pin: '' }), 200);
        else ptTimer = setTimeout(() => set({ pin: '', pinErr: true }), 260);
      }
    },
    autofillPin: () => {
      set({ pin: curStaffOf(get()).pin });
      clearTimeout(ptTimer);
      ptTimer = setTimeout(() => set({ loginStep: 'drawer', pin: '' }), 320);
    },
    drawerAdj: (v) => set((s) => ({ drawer: Math.max(0, s.drawer + v) })),
    drawerPreset: (v) => set({ drawer: v }),
    openShift: () => {
      const rid = outbox().temp();
      const fresh = get().shiftRid === null;
      set({
        view: 'register',
        shiftRid: rid,
        // A shift opened after the last one closed starts from nothing.
        ...(fresh ? { shiftStart: Date.now(), shiftTotals: { orders: 0, gross: 0, card: 0, cash: 0, qr: 0, gift: 0, tips: 0, refunds: 0, cashRefunds: 0, comps: 0 } } : {}),
      });
      void outbox().insert(
        'shift',
        'shifts',
        { opened_by: staffKey(), started_at: new Date().toISOString(), opening_float: get().drawer },
        { temp: rid, onRefused: refused },
      );
      get().showToast(t('toast.shiftOpened', { amount: money(get().drawer) }), 'success');
    },

    // ---- register ----
    setCat: (slug) => set({ cat: slug, search: '' }),
    setSearch: (q) => set({ search: q }),
    setDensity: (d) => set({ menuDensity: d }),
    toggleCoursing: () => set((s) => ({ coursing: !s.coursing })),
    setAway: (away) => {
      set((s) => ({ ticket: { ...s.ticket, away } }));
      sendAway(get().ticket.items.filter((li) => li.giftCard === undefined && (li.away === true) !== away).map((li) => li.key), away);
    },
    setLineAway: (key, away) => sendAway([key], away),
    emptyTicket: () => {
      // Rewards on it go back to their guest first.
      if ((get().ticket.codes ?? []).some((code) => code.reward !== undefined)) void points.undoAllRewards();
      get().ticket.items.filter((x) => !x.sent).forEach(removeLine);
      forgetPrints(get().ticket.items);
      setItems([]);
    },
    // The demo dock's "Reset ticket": the flag folds, so a real till carries no seed ticket.
    resetTicket: () => {
      if (DEMO) set({ ticket: seedTicket() });
    },

    tapTile: (id) => {
      const s = get();
      const m = itemById(id);
      if (!m || s.unavail.indexOf(id) >= 0) return;
      if (groupsOf(id).length > 0) get().openSheet(id);
      else addLine(id, {});
      // Inventory counts none left: the sale still goes through, and the cashier is told.
      if (s.features.stock && s.stock[id]?.state === 'out') get().showToast(t('stock.toastOut', { name: m.name }));
    },
    scanCode: (code) => {
      const clean = code.trim();
      // What the scanner typed into the search field is not a search.
      set((st) => (st.search.includes(clean) ? { search: st.search.replace(clean, '').trim() } : {}));
      const item = source.menu().find((m) => (m.barcode ?? '').trim() === clean);
      if (item === undefined) {
        // No item's barcode: with Offers it may be a code, a voucher or a gift card.
        if (get().features.offers && get().connected) void get().applyCode(clean);
        else get().showToast(t('scan.toastUnknown', { code: clean }), 'error');
        return;
      }
      if (get().unavail.includes(item.id)) {
        get().showToast(t('scan.toastOff', { name: item.name }), 'error');
        return;
      }
      get().tapTile(item.id);
      if (groupsOf(item.id).length === 0) get().showToast(t('toast.added', { name: item.name }), 'success');
    },
    // Bump exactly one line, mirroring `dec`. A `.map` over the key would bump
    // every line that shares it, which is only safe while the no-duplicate-keys
    // invariant holds — enforce it here rather than assume it.
    inc: (k) => {
      const items = get().ticket.items.slice();
      const i = items.findIndex((x) => x.key === k);
      // A reward's line is one reward: another is spent on Loyalty, not here.
      if (i < 0 || items[i].rewardId !== undefined) return;
      items[i] = { ...items[i], qty: items[i].qty + 1 };
      setItems(items);
      saveQty(items[i]);
    },
    dec: (k) => {
      const items = get().ticket.items.slice();
      const i = items.findIndex((x) => x.key === k);
      if (i < 0) return;
      /*
       * The kitchen has made what was sent. Taking one of two sent Lattes off
       * is a void like taking the only one off: it is asked for, and kept on
       * the record. It used to lower the quantity silently.
       */
      if (items[i].sent) {
        get().openVoid(k, items[i].qty > 1);
        return;
      }
      if (items[i].qty <= 1) {
        removeLine(items[i]);
        items.splice(i, 1);
      } else {
        items[i] = { ...items[i], qty: items[i].qty - 1 };
        saveQty(items[i]);
      }
      setItems(items);
    },
    removeKey: (k) => {
      const it = get().ticket.items.find((x) => x.key === k);
      if (!it) return;
      if (it.sent) {
        get().openVoid(k);
        return;
      }
      removeLine(it);
      forgetPrints([it]);
      setItems(get().ticket.items.filter((x) => x.key !== k));
    },
    send: () => {
      const s = get();
      // A gift card load is no food: it never goes to the kitchen.
      const unsent = s.ticket.items.filter((x) => !x.sent && x.giftCard === undefined);
      if (!unsent.length) {
        get().showToast(t('toast.nothingToSend'));
        return;
      }
      /*
       * Actually put the order on the kitchen board.
       *
       * This used to flip `sent` on the lines and toast "Order sent to
       * kitchen" without touching `kds` at all — the board was seeded once at
       * startup and never grew. The seeded board happens to contain #1042, the
       * seeded ticket, so it looked wired up right until you rang in something
       * of your own and it never arrived.
       */
      const rows = unsent.map((x) => ({
        n: lineName(x),
        q: x.qty,
        m: [modLabel(x), x.note].filter(Boolean).join(' · '),
      }));
      const ticketRid = ensureTicket();
      const now = new Date().toISOString();
      for (const li of unsent) {
        if (li.rid !== undefined) void outbox().update(ticketRid, 'ticket_items', li.rid, { sent_at: now }, { onRefused: refused });
      }
      void saveTicket(ticketRid, { status: 'sent', kitchen_status: 'new', sent_at: now });
      const kds = s.kds.slice();
      const i = kds.findIndex((o) => o.number === s.ticket.number);
      if (i >= 0) {
        // A later course joins the ticket's existing card rather than opening a
        // second one, and puts it back in the queue — the new items still have
        // to be made even if the first course is already up.
        kds[i] = { ...kds[i], items: kds[i].items.concat(rows), at: Date.now(), status: 'new' };
      } else {
        kds.push({
          number: s.ticket.number,
          rid: ticketRid,
          table: s.ticket.table,
          at: Date.now(),
          status: 'new',
          items: rows,
        });
      }
      set({ ticket: { ...s.ticket, items: s.ticket.items.map((x) => (x.giftCard === undefined ? { ...x, sent: true } : x)) }, kds });
      get().showToast(t('toast.orderSent'));
    },
    hold: () => {
      const s = get();
      if (!s.ticket.items.length) {
        get().showToast(t('toast.ticketEmpty'));
        return;
      }
      const tk = s.ticket;
      void saveTicket(tk.rid, { held: true });
      const held = s.held.concat([parked(tk, s.discount)]);
      // A discount applies to the ticket on the register; it must not follow the
      // register onto the next one. It is parked with its own ticket (its row
      // keeps it), and comes back when that ticket is resumed.
      set({ held, ticket: freshTicket(), discount: null });
      get().showToast(t('toast.ticketHeld'));
    },
    resumeHeld: (n) => {
      const s = get();
      const held = s.held.slice();
      const idx = held.findIndex((x) => x.number === n);
      if (idx < 0) return;
      const h = held[idx];
      held.splice(idx, 1);
      const cur = s.ticket;
      if (cur.items.length) {
        void saveTicket(cur.rid, { held: true });
        held.push(parked(cur, s.discount));
      }
      void saveTicket(h.rid, { held: false });
      set({
        held,
        ticket: {
          number: h.number,
          rid: h.rid,
          table: h.table,
          seats: h.seats || 2,
          openedAt: h.at,
          items: h.items,
          ...awayOf(h),
          ...(h.tax === undefined ? {} : { tax: h.tax }),
          ...(h.customerId === undefined ? {} : { customerId: h.customerId }),
        },
        heldOpen: false,
        view: 'register',
        // Its own discount, as its row holds it — never the one of the ticket it replaces.
        discount: worded(h.discount),
      });
      knowMember(h.customerId);
      set({ codeAsk: null, cardPay: null, cardPayWords: null, codeDraft: '', codeRefused: null, cardDraft: '', cardAsked: null });
      get().showToast(t('toast.resumed', { table: tableName(h.table, s.mode) }));
    },

    // ---- modifier sheet ----
    openSheet: (id) => {
      /*
       * A group that must be answered starts answered, with its first option
       * that costs nothing (Medium, whole milk): the cashier changes what the
       * guest asked for rather than confirming the everyday choice.
       */
      const sheetSel: Selection = {};
      for (const group of groupsOf(id)) {
        if (group.kind !== 'radio' || group.min < 1) continue;
        const open = group.options.filter((o) => o.available);
        const pick = open.find((o) => o.delta === 0) ?? open[0];
        if (pick !== undefined) sheetSel[group.id] = [pick.id];
      }
      set({ sheetOpen: true, sheetId: id, sheetQty: 1, sheetSel, sheetNote: '', sheetSeat: 0 });
    },
    closeSheet: () => set({ sheetOpen: false }),
    sheetQtyInc: () => set((s) => ({ sheetQty: s.sheetQty + 1 })),
    sheetQtyDec: () => set((s) => ({ sheetQty: Math.max(1, s.sheetQty - 1) })),
    toggleOption: (groupId, optionId) =>
      set((s) => {
        const group = groupsOf(s.sheetId ?? '').find((g) => g.id === groupId);
        if (group === undefined) return {};
        const now = s.sheetSel[groupId] ?? [];
        let next: string[];
        if (group.kind === 'radio') {
          // A required choice is changed, never emptied.
          next = now.includes(optionId) && group.min < 1 ? [] : [optionId];
        } else if (now.includes(optionId)) {
          next = now.filter((x) => x !== optionId);
        } else {
          if (now.length >= group.max) return {};
          next = [...now, optionId];
        }
        return { sheetSel: { ...s.sheetSel, [groupId]: next } };
      }),
    setSheetNote: (n) => set({ sheetNote: n }),
    setSheetSeat: (n) => set({ sheetSeat: n }),
    sheetAdd: () => {
      const s = get();
      const m = itemById(s.sheetId || '');
      if (!m) return;
      // A group still waiting for its answer holds the line back, and is named.
      const unanswered = groupsOf(m.id).find((g) => (s.sheetSel[g.id] ?? []).length < g.min);
      if (unanswered !== undefined) {
        get().showToast(t('sheet.chooseGroup', { group: unanswered.name }), 'error');
        return;
      }
      addLine(s.sheetId as string, { qty: s.sheetQty, note: s.sheetNote, seat: s.sheetSeat, selection: s.sheetSel });
      set({ sheetOpen: false });
      get().showToast(t('toast.added', { name: m.name }), 'success');
    },

    // ---- void ----
    openVoid: (k, one = false) => set({ voidOpen: true, voidKey: k, voidOne: one, voidText: '' }),
    setVoidText: (text) => set({ voidText: text }),
    closeVoid: () => set({ voidOpen: false, voidOne: false, voidText: '' }),
    confirmVoid: () => {
      const s = get();
      if (s.voidText.trim().toUpperCase() !== 'VOID') return;
      const k = s.voidKey;
      const li = s.ticket.items.find((x) => x.key === k);
      // One unit of a sent line: the line keeps the rest, and the unit taken
      // off is written as a voided line of its own — on the record, as a whole
      // voided line is.
      if (li !== undefined && s.voidOne && li.sent && li.qty > 1 && li.rid !== undefined) {
        const ticketRid = ensureTicket();
        const now = new Date().toISOString();
        const rest = { ...li, qty: li.qty - 1 };
        saveQty(rest);
        const options = chosenOptions(li).map((o) => ({ modifier_id: itemKey(o.id), price_delta: o.delta }));
        void outbox().insert(
          ticketRid,
          'ticket_items',
          { ...lineValues(ticketRid, { ...li, qty: 1 }), sent_at: now, voided_at: now, voided_by: staffKey() },
          {
            ...(options.length === 0 ? {} : { children: [{ ref: 'ticket_item_modifiers', via: 'ticket_item_id', rows: options }] }),
            onRefused: refused,
          },
        );
        setItems(s.ticket.items.map((x) => (x.key === k ? rest : x)));
        set({ voidOpen: false, voidKey: null, voidOne: false, voidText: '' });
        get().showToast(t('toast.itemVoided'));
        return;
      }
      if (li !== undefined) removeLine(li);
      if (li !== undefined) forgetPrints([li]);
      setItems(s.ticket.items.filter((x) => x.key !== k));
      set({ voidOpen: false, voidKey: null, voidOne: false, voidText: '' });
      get().showToast(t('toast.itemVoided'));
    },

    // ---- move / discount ----
    openMove: () => set({ moveOpen: true }),
    closeMove: () => set({ moveOpen: false }),
    doMove: (label) => {
      const from = get().ticket.table;
      set((s) => ({ ticket: { ...s.ticket, table: label }, moveOpen: false }));
      occupy(from, false);
      occupy(label, true);
      void saveTicket(get().ticket.rid, { table_id: tableKey(label) });
      get().showToast(t('toast.movedTo', { table: tableName(label, get().mode) }), 'success');
    },
    doMerge: (n) => {
      const s = get();
      const h = s.held.find((x) => x.number === n);
      if (!h) {
        set({ moveOpen: false });
        return;
      }
      // Its card may have been charged: what the till knows of that goes along, or the merge would lose it.
      const from = h.rid === undefined ? undefined : outbox().resolve(h.rid);
      const here = s.ticket.rid === undefined ? undefined : outbox().resolve(s.ticket.rid);
      if (from !== undefined && here !== undefined && !moveCharge(from, here)) {
        set({ moveOpen: false });
        get().showToast(t('unsure.title'), 'error');
        return;
      }
      /*
       * Merge by line key rather than concatenating.
       *
       * A plain concat produced two rows carrying the same `key` whenever both
       * tickets held the same configuration — two "Croissant" rows, a duplicate
       * React key, and `inc()` bumping both at once so the quantity climbed in
       * twos. Identical lines are one line with the quantities added, which is
       * the same rule `addLine` already applies at the register.
       */
      // On the record: the held ticket's lines move over, and it is closed as merged.
      const into = ensureTicket();
      if (from !== undefined && here === undefined) {
        void outbox()
          .idle(into)
          .then(() => {
            const id = outbox().resolve(into);
            if (id !== undefined) moveCharge(from, id);
          });
      }
      if (h.rid !== undefined && get().charge?.rid === h.rid) set({ charge: null });
      const move = (rewards: string[]) => {
        for (const x of h.items) {
          if (x.rid !== undefined) void outbox().update(h.rid ?? into, 'ticket_items', x.rid, { ticket_id: into }, { onRefused: refused });
        }
        void saveTicket(h.rid, { status: 'void', merged_into_id: into, held: false });
        // Not put on (it is no longer good, or the connection went): it stays its guest's, and is offered again.
        if (rewards.length > 0 && h.rid !== undefined && h.customerId !== undefined) void bringRewards(rewards, h.rid, h.customerId).catch(() => get().followGuest());
      };
      if (s.features.offers && s.connected && h.rid !== undefined) void takeCodesOff(h.rid).catch(() => []).then(move);
      else move([]);
      const items = s.ticket.items.map((x) => ({ ...x }));
      h.items.forEach((x) => {
        const i = items.findIndex((y) => y.key === x.key && (y.away === true) === (x.away === true));
        if (i >= 0) items[i] = { ...items[i], qty: items[i].qty + x.qty, sent: items[i].sent && x.sent };
        else items.push({ ...x, key: freeKey(x.key, items, x.rid) });
      });
      set({
        ticket: { ...s.ticket, items },
        held: s.held.filter((x) => x.number !== n),
        moveOpen: false,
      });
      get().showToast(t('toast.merged', { table: tableName(h.table, s.mode) }), 'success');
    },
    openDiscount: () => {
      set({ discountOpen: true });
      if (get().features.offers) get().loadReasons();
    },
    closeDiscount: () => set({ discountOpen: false }),
    applyDiscount: (kind, value, label, reason) => {
      set({ discount: { kind, value, label }, discountOpen: false });
      void saveTicket(ensureTicket(), {
        discount_kind: DISCOUNT_KIND[kind],
        discount_value: value,
        discount_reason: reason ?? label,
        discount_staff_id: staffKey(),
        ...allowed(get(), kind, value),
      });
      get().showToast(t(kind === 'comp' ? 'toast.comped' : 'toast.discounted', { label }), 'success');
    },
    clearDiscount: () => {
      if (get().features.offers && get().connected) {
        // With Offers a discount is taken off by its giver, or by someone whose ceiling covers it: the server says.
        void (async () => {
          const saved = await savedTicket();
          if (saved === null) {
            get().showToast(t('offers.discountOffline'), 'error');
            return;
          }
          try {
            const reply = await saved.d.patch('tickets', saved.id, { discount_kind: null, discount_value: null, discount_reason_id: null });
            set({ discount: null, discountOpen: false });
            applyFigures(saved.rid, reply.data, foldApplied(reply.applied ?? []));
            get().showToast(t('toast.discountRemoved'));
          } catch (raw) {
            get().showToast(discountRefusal(asSinkError(raw)), 'error');
          }
        })();
        return;
      }
      set({ discount: null, discountOpen: false });
      void saveTicket(get().ticket.rid, { discount_kind: null, discount_value: null, discount_reason: null, discount_staff_id: staffKey() });
      get().showToast(t('toast.discountRemoved'));
    },

    // ---- Adminium's figures ----
    refreshTicket,
    carryOver: () => {
      const s = get();
      const tk = s.ticket;
      const old = tk.rid;
      if (old === undefined || tk.rateless !== true) return;
      // Money already taken on it cannot move with the items: a manager finishes that ticket from the dashboard.
      if (partPaidBefore(s)) {
        get().showToast(`${t('ticket.partPaid')} · ${t('ticket.partPaidHint')}`, 'error');
        return;
      }
      /*
       * A new ticket takes today's tax rate. Each line moves with its quantity
       * and price sent again — a line that only changed hands would leave the
       * new ticket's goods without it — and the old ticket is closed as merged.
       */
      const rid = outbox().temp();
      const offers = s.features.offers;
      void outbox().insert(
        rid,
        'tickets',
        {
          table_id: tableKey(tk.table),
          staff_id: staffKey(),
          shift_id: s.shiftRid,
          guests: Math.max(1, tk.seats || 1),
          status: tk.items.some((x) => x.sent) ? 'sent' : 'open',
          held: false,
          ...(tk.reservationId === undefined ? {} : { reservation_id: tk.reservationId }),
          ...(tk.customerId === undefined ? {} : { customer_id: dbKey(tk.customerId) }),
        },
        { temp: rid, onSaved: (row) => renumber(rid, row), onRefused: refused },
      );
      for (const li of tk.items) {
        if (li.rid !== undefined) void outbox().update(rid, 'ticket_items', li.rid, { ticket_id: rid, qty: li.qty, unit_price: round2(lineUnit(li)) }, { onRefused: refused });
      }
      // The till's own discount goes with it; one given through Offers is given again, by someone who may.
      if (s.discount !== null && !offers) {
        void outbox().update(rid, 'tickets', rid, { discount_kind: DISCOUNT_KIND[s.discount.kind], discount_value: s.discount.value, discount_reason: s.discount.label, discount_staff_id: staffKey(), ...allowed(s, s.discount.kind, s.discount.value) }, { onRefused: refused });
      }
      void outbox().update(rid, 'tickets', old, { status: 'void', merged_into_id: rid, held: false }, { onRefused: refused });
      const { server: _figures, rateless: _was, partPaid: _paid, codes: _codes, card: _card, ...rest } = tk;
      set((st) => ({
        ticket: { ...rest, rid, tax: source.tax() },
        discount: offers ? null : st.discount,
        kds: st.kds.map((o) => (o.rid === old ? { ...o, rid } : o)),
        pickups: st.pickups.map((p) => (p.rid === old ? { ...p, rid } : p)),
      }));
      get().showToast(t('toast.carried'), 'success');
    },

    // ---- Offers on the ticket ----
    loadReasons: () => {
      const d = desk();
      if (d === null || get().reasons !== null) return;
      void d
        .rows('offers:reasons', undefined, 400)
        .then((rows) =>
          set({
            reasons: rows
              .filter((row) => row['active'] !== false && row['active'] !== 0)
              .sort((a, b) => num(a['position']) - num(b['position']))
              .map((row) => ({ id: String(row['id']), label: nameOf(row['label']) })),
          }),
        )
        .catch(() => undefined);
    },
    previewDiscount: async (kind, value, reasonId) => {
      const saved = await savedTicket();
      if (saved === null) return { ok: false, words: t('offers.discountOffline') };
      try {
        const reply = await saved.d.dryUpdate('tickets', saved.id, { discount_kind: DISCOUNT_KIND[kind], discount_value: kind === 'comp' ? null : value, discount_reason_id: dbKey(reasonId) });
        const applied = foldApplied(reply.applied ?? []);
        const fig = figuresOfRow(reply.data, applied, true);
        if (fig === null) return { ok: false, words: t('toast.notSaved') };
        return { ok: true, discount: fig.discount, tax: fig.tax, total: fig.total, applied };
      } catch (raw) {
        return { ok: false, words: discountRefusal(asSinkError(raw), kind) };
      }
    },
    giveDiscount: async (kind, value, label, reasonId) => {
      const saved = await savedTicket();
      if (saved === null) return t('offers.discountOffline');
      try {
        const reply = await saved.d.patch('tickets', saved.id, { discount_kind: DISCOUNT_KIND[kind], discount_value: kind === 'comp' ? null : value, discount_reason_id: dbKey(reasonId) });
        set({ discount: { kind, value, label }, discountOpen: false });
        applyFigures(saved.rid, reply.data, foldApplied(reply.applied ?? []));
        get().showToast(t(kind === 'comp' ? 'toast.comped' : 'toast.discounted', { label }), 'success');
        return null;
      } catch (raw) {
        return discountRefusal(asSinkError(raw), kind);
      }
    },
    applyCode: async (raw) => {
      const typed = raw.trim();
      if (typed === '' || get().codeBusy) return;
      if (get().ticket.items.length === 0) {
        get().showToast(t('toast.addItemsFirst'));
        return;
      }
      // Said under the field, tied to it — not in a toast that is gone before it is read.
      const say = (ok: boolean, words: string) => set({ codeSaid: { ok, words } });
      set({ codeBusy: true, codeSaid: null });
      let askedOn = '';
      try {
        const saved = await savedTicket();
        // Never from the till's memory, never queued: a code needs Offers' answer.
        if (saved === null) {
          say(false, t('offers.applyOffline'));
          return;
        }
        askedOn = saved.rid;
        const cardLike = /^\s*GC-/i.test(typed);
        if (cardState(get()) === 3) {
          let found: Awaited<ReturnType<Desk['lookUp']>> | null = null;
          try {
            found = await saved.d.lookUp(typed);
          } catch (failed) {
            // Not checked — no answer, or too many at once. It is not saved as a code on a guess: it may be a card's.
            if (asSinkError(failed).kind === 'offline' || cardLike) {
              say(false, t('offers.applyOffline'));
              return;
            }
          }
          if (found !== null && found.found && found.kind === 'gift-card') {
            // A gift card is money, not a reduction: it is kept for Payment, its code in memory only.
            const balance = found.record?.['balance'];
            const last4 = found.last4 ?? typed.slice(-4);
            set((st) => (st.ticket.rid === saved.rid ? { ticket: { ...st.ticket, card: { code: typed, last4, balance: blank(balance) ? null : num(balance) } }, codeAsk: null } : {}));
            say(true, `${t('offers.kind.card')} · ${t('cards.keptAtPay')}`);
            return;
          }
        }
        // What is shaped like a gift card's code and is no card Offers knows is never saved as a ticket's code.
        if (cardLike) {
          say(false, t('cards.notValid'));
          set({ codeRefused: typed });
          return;
        }
        const reply = await saved.d.create('ticket_codes', { ticket_id: dbKey(saved.id), typed });
        // The figures read before the code was taken are no longer the ticket's: an estimate until the new ones are in.
        set((st) => ({ codeAsk: null, ...(st.ticket.rid === saved.rid ? { ticket: withoutServer(st.ticket) } : {}) }));
        const better = (reply.told ?? []).find((one) => one.note === 'better-offer-applied');
        const mine = (reply.applied ?? []).filter((one) => one.typed === true);
        const kind = reply.data['voucher_id'] !== null && reply.data['voucher_id'] !== undefined ? 'voucher' : (mine[0]?.kind ?? 'code');
        say(true, better === undefined ? `${kindWord(kind)} · ${t('code.applied', { code: typed })}` : t('code.better', { name: nameOf(better.name) }));
        await refreshTicket(saved.rid);
      } catch (raw) {
        const error = asSinkError(raw);
        if (error.reason === 'needs-customer') {
          // Asked for on the ticket itself; with a member already on it, what is missing is their email.
          if (get().ticket.rid === askedOn) set({ codeAsk: { typed, noEmail: get().ticket.customerId !== undefined, rid: askedOn } });
          return;
        }
        say(false, codeRefusal(error, typed));
        // Offers answered, and the answer was no: that text has been tried.
        if (error.kind !== 'offline') set({ codeRefused: typed });
      } finally {
        set({ codeBusy: false });
      }
    },
    removeCode: async (id) => {
      const saved = await savedTicket();
      if (saved === null) {
        get().showToast(t('offers.applyOffline'), 'error');
        return;
      }
      try {
        await saved.d.patch('ticket_codes', id, { removed_at: new Date().toISOString() });
        get().showToast(t('code.removed'));
        await refreshTicket(saved.rid);
      } catch (raw) {
        get().showToast(codeRefusal(asSinkError(raw), ''), 'error');
      }
    },
    dismissCodeAsk: () => set({ codeAsk: null }),
    clearCodeSaid: () => {
      if (get().codeSaid !== null) set({ codeSaid: null });
    },
    setCodeDraft: (typed) => set({ codeDraft: typed }),
    setCardDraft: (typed) => set({ cardDraft: typed, cardPay: null, cardPayWords: null, cardAsked: null }),
    forgetCard: () =>
      set((st) => {
        const { card: _gone, ...rest } = st.ticket;
        return { ticket: rest, cardPay: null, cardPayWords: null, cardDraft: '', cardAsked: null };
      }),

    // ---- gift cards kept by Offers ----
    quoteCard: async (raw) => {
      const code = raw.trim();
      if (code === '' || get().cardPayBusy) return;
      set({ cardPayBusy: true, cardPayWords: null, cardPay: null });
      try {
        const saved = await savedTicket();
        if (saved === null) {
          set({ cardPayWords: t('cards.offline') });
          return;
        }
        // No amount: what the card covers is Adminium's to say.
        const paymentId = deviceKey();
        const reply = await saved.d.dryCreate('payments', { id: paymentId, ticket_id: dbKey(saved.id), method: 'gift_card', card_code: code, staff_id: staffKey() });
        if (reply.payment === undefined) {
          set({ cardPayWords: t('cards.refused') });
          return;
        }
        // The ticket went elsewhere while Adminium was answering: the answer is for a ticket no longer here.
        if (get().ticket.rid !== saved.rid) return;
        set({ cardPay: { code, covers: num(reply.payment.amount), due: num(reply.payment.due), rid: saved.rid, paymentId }, cardAsked: code });
      } catch (raw2) {
        const error = asSinkError(raw2);
        // A refusal is an answer; no answer at all is not.
        set({ cardPayWords: cardRefusal(error), ...(error.kind === 'offline' ? {} : { cardAsked: code }) });
      } finally {
        set({ cardPayBusy: false });
      }
    },
    payCard: async () => {
      const quote = get().cardPay;
      if (quote === null || get().paying) return;
      // A quote is for the ticket it was asked on, and pays no other.
      if (quote.rid !== get().ticket.rid) {
        set({ cardPay: null, cardPayWords: null, cardDraft: '', cardAsked: null });
        return;
      }
      set({ paying: true, cardPayWords: null });
      let rid: string | undefined;
      try {
        const saved = await savedTicket();
        if (saved === null || saved.rid !== quote.rid) {
          set({ cardPayWords: t('cards.offline') });
          return;
        }
        rid = saved.rid;
        let row: SinkRow;
        let due: number | null;
        try {
          // The key made with the quote: pressed again after a lost reply, this is the same payment.
          const reply = await saved.d.create('payments', { id: quote.paymentId, ticket_id: dbKey(saved.id), method: 'gift_card', card_code: quote.code, staff_id: staffKey() });
          row = reply.payment === undefined ? reply.data : { ...reply.data, card_amount: reply.payment.amount };
          due = reply.payment === undefined ? null : num(reply.payment.due);
        } catch (raw) {
          // "That key is there already": the first press saved it and its reply was lost. It is read, not paid twice.
          if (asSinkError(raw).code !== 'UNIQUE_VIOLATION') throw raw;
          row = await saved.d.one('payments', quote.paymentId);
          due = null;
        }
        const took = num(row['card_amount']);
        const split: Split = {
          id: String(row['id'] ?? quote.paymentId),
          method: 'gift_card',
          amount: took,
          reference: String(row['card_last4'] ?? quote.code.slice(-4)),
          ...(blank(row['card_balance_after']) ? {} : { cardLeft: num(row['card_balance_after']) }),
        };
        const splits = get().splits.concat([split]);
        get().forgetCard();
        get().showToast(t('gift.toastApplied', { amount: money(took) }), 'success');
        // What is left is the server's word; a tip is never the card's to pay.
        if (due === null) {
          await refreshTicket(saved.rid);
          due = get().ticket.rid === saved.rid ? (get().ticket.server?.due ?? null) : null;
        }
        if (due !== null && due <= 0 && tipAmt(get()) <= 0) {
          settleTip = 0;
          set({ paying: false });
          await finalize(splits, 0);
        } else {
          set({ splits, payMethod: 'card', card: 'waiting' });
          await refreshTicket(saved.rid);
        }
      } catch (raw) {
        set({ cardPayWords: cardRefusal(asSinkError(raw)) });
        // Saved or not, what is owing is the server's to say: the ticket is read again.
        if (rid !== undefined) void refreshTicket(rid);
      } finally {
        set({ paying: false });
      }
    },
    setCardSale: (open) => set({ cardSaleOpen: open }),
    sellCard: async (amount) => {
      const d = desk();
      if (!(amount > 0)) return false;
      if (d === null || offline()) {
        get().showToast(t('cards.sellOffline'), 'error');
        return false;
      }
      try {
        // The card is made by Offers. Its whole code is in the reply once, and is dropped where the reply is read:
        // what the till keeps is the ticket that prints the card, once, after the sale is paid.
        const reply = await d.create('offers:gift_cards', { kind: 'card' });
        const id = String(reply.data['id'] ?? '');
        if (id === '') throw new Error('no card');
        const last4 = String(reply.data['label'] ?? '');
        const print = (reply.once ?? []).find((one) => one.column === 'code')?.print;
        if (print !== undefined) {
          keepCardPrint({ cardId: id, print, last4, amount: round2(amount) });
          set({ cardPrints: cardPrints() });
        }
        addCardLine(id, last4, amount);
        get().showToast(t('cards.sold', { amount: money(amount) }), 'success');
        return true;
      } catch (raw) {
        const error = asSinkError(raw);
        // Making a card is Offers' desk role's: a cashier is told who can.
        get().showToast(error.status === 403 ? t('cards.sellWho') : error.reason === 'add-on-unavailable' ? unavailableWords() : t('toast.notSaved'), 'error');
        return false;
      }
    },
    findCardToTopUp: async (raw) => {
      const code = raw.trim();
      const d = desk();
      if (code === '') return { words: t('cards.notValid') };
      if (d === null || offline()) return { words: t('cards.offline') };
      try {
        const found = await d.lookUp(code);
        if (!found.found || found.kind !== 'gift-card' || found.key === undefined) return { words: t('cards.notValid') };
        const status = String(found.record?.['status'] ?? '');
        if (status === 'void') return { words: t('cards.void') };
        if (status === 'expired') return { words: t('cards.expired') };
        const balance = found.record?.['balance'];
        return { cardId: found.key, last4: found.last4 ?? code.slice(-4), balance: blank(balance) ? null : num(balance) };
      } catch (raw2) {
        return { words: cardRefusal(asSinkError(raw2)) };
      }
    },
    topUpCard: (card, amount) => {
      if (!(amount > 0)) return false;
      if (get().ticket.items.some((x) => x.giftCard?.cardId === card.cardId)) {
        get().showToast(t('cards.onTicket'), 'error');
        return false;
      }
      addCardLine(card.cardId, card.last4, amount);
      get().showToast(t('cards.toppedUp', { amount: money(amount) }), 'success');
      return true;
    },
    cardPrintUrl: async (cardId) => {
      const d = desk();
      const entry = cardPrints().find((one) => one.cardId === cardId);
      if (entry === undefined) {
        set({ cardPrints: cardPrints() });
        get().showToast(t('cards.printGone'), 'error');
        return null;
      }
      if (d === null || offline()) {
        get().showToast(t('cards.printOffline'), 'error');
        return null;
      }
      const held = get().cardPrintHeld(cardId);
      if (held !== null) return held;
      try {
        const url = await d.cardPrintUrl(cardId, entry.print);
        /*
         * The ticket is spent, and the address prints the card once, within a
         * minute. The entry stays until a page was really opened on it
         * (`cardPrinted`): a blank page closed before the answer came must not
         * lose the one address there is — the next tap opens it.
         */
        printUrls.set(cardId, { url, until: Date.now() + PRINT_URL_MS });
        return url;
      } catch (raw) {
        const error = asSinkError(raw);
        if (error.kind === 'offline') {
          get().showToast(t('cards.printOffline'), 'error');
          return null;
        }
        // Refused: the ticket is spent, too old, or not this person's. It will not print from here again.
        printUrls.delete(cardId);
        dropCardPrint(cardId);
        set({ cardPrints: cardPrints() });
        get().showToast(t('cards.printGone'), 'error');
        return null;
      }
    },
    cardPrintHeld: (cardId) => {
      const held = printUrls.get(cardId);
      if (held === undefined) return null;
      if (held.until > Date.now()) return held.url;
      // Its minute is over and its ticket was spent on it: nothing prints this card from here now.
      printUrls.delete(cardId);
      dropCardPrint(cardId);
      set({ cardPrints: cardPrints() });
      return null;
    },
    cardPrinted: (cardId) => {
      printUrls.delete(cardId);
      dropCardPrint(cardId);
      set({ cardPrints: cardPrints() });
    },
    loadCardMove: async () => {
      const d = desk();
      if (d === null || cardState(get()) !== 2 || get().cardMove.figures !== null) return;
      try {
        const figures = cardsToMove(await d.rows('gift_cards'));
        set((st) => ({ cardMove: { ...st.cardMove, figures: { count: figures.count, cents: figures.cents } } }));
      } catch {
        /* The banner shows without its figures. */
      }
    },
    openCardMove: (open) => {
      set((st) => ({ cardMove: { ...st.cardMove, open }, ...(open ? { view: 'giftcards' as View } : {}) }));
    },
    laterCardMove: () => set((st) => ({ cardMove: { ...st.cardMove, later: true } })),
    runMove: async () => {
      const d = desk();
      if (d === null || get().cardMove.busy) return;
      set((st) => ({ cardMove: { ...st.cardMove, busy: true, failed: false, outcome: null, moved: 0, of: 0 } }));
      try {
        const outcome = await runCardMove(moveDoorOf(d), {
          voidReason: t('cards.voidReason'),
          onProgress: (moved, of) => set((st) => ({ cardMove: { ...st.cardMove, moved, of } })),
        });
        set((st) => ({ cardMove: { ...st.cardMove, busy: false, outcome }, ...(outcome.state === 'done' ? { cardsMoved: true } : {}) }));
      } catch {
        // No answer part-way: nothing is lost, and pressing again goes on from where it stopped.
        set((st) => ({ cardMove: { ...st.cardMove, busy: false, failed: true } }));
      }
    },
    loadStock: async (ids) => {
      const d = desk();
      if (d === null || !get().features.stock || ids.length === 0) return;
      try {
        const words = await d.stockWords(ids.filter((id) => /^[\w-]+$/.test(id)));
        set((st) => ({ stock: { ...st.stock, ...Object.fromEntries(words.map((word) => [word.id, { state: word.state, exact: blank(word.exact) ? null : num(word.exact) }])) } }));
      } catch {
        /* No words: the tiles show none, and the sale goes through as ever. */
      }
    },

    // ---- payment ----
    openPay: () => {
      const cur = get();
      if (!cur.ticket.items.length) {
        get().showToast(t('toast.addItemsFirst'));
        return;
      }
      // No settings, so no tax rate: Adminium closes no ticket until they are saved.
      if (cur.noSettings) {
        get().showToast(t('till.noSettings'), 'error');
        return;
      }
      // Opened before tickets kept a tax rate: Adminium will never close it. Its items move to a new one.
      if (cur.ticket.rateless === true) {
        get().showToast(t('ticket.carryStrip'), 'error');
        return;
      }
      /*
       * A code typed in the ticket's field and never applied is applied FIRST:
       * it is not dropped because Pay was pressed instead of Apply. Refused,
       * nothing moves and the field says why (pressed again with the same
       * refused text still there, Pay goes on: it was answered); taken,
       * Payment opens on the figures Adminium worked out with it. A gift card
       * typed there is kept for Payment's own tab.
       */
      const typed = cur.codeDraft.trim();
      // One Offers has already refused, left in the field unchanged, has had its answer: the cashier read why, and pays.
      if (typed !== '' && typed !== cur.codeRefused && cur.features.offers && cur.connected) {
        if (cur.codeBusy) return;
        const rid = cur.ticket.rid;
        void (async () => {
          await get().applyCode(typed);
          const now = get();
          if (now.ticket.rid !== rid && rid !== undefined) return;
          // A code for a named customer is asked for on the ticket, and tried again once it names one.
          if (now.codeAsk !== null) {
            set({ codeDraft: '' });
            return;
          }
          if (now.codeSaid === null || !now.codeSaid.ok) return;
          set({ codeDraft: '' });
          toPayment();
        })();
        return;
      }
      toPayment();
    },
    openHeld: () => set({ heldOpen: true }),     closeHeld: () => set({ heldOpen: false }),
    setMethod: (m) => {
      const cur = get();
      // The tab already open: as always, what was typed in it is cleared, and nothing else moves.
      if (m === cur.payMethod) {
        set({ cash: '', card: 'waiting' });
        return;
      }
      // A card on the reader is a payment on its way: it is taken off the reader first, never left running beside another.
      // One whose answer is overdue keeps nobody waiting: the cashier is asked, as for a charge without an answer.
      if (m !== 'card' && asksFirst(payCtx, m)) return;
      if (chargeRunning(cur.charge)) {
        get().showToast(t('reader.stillOn'), 'error');
        return;
      }
      // Leaving the QR tab closes the pay link it showed: nobody pays a ticket the till no longer waits for.
      if (cur.link !== null) void closePayLink(payCtx, true);
      set({ payMethod: m, cash: '', card: 'waiting', charge: null, slip: EMPTY_SLIP });
      alignTip();
      if (m === 'qr' && qrPanel(get()) === 'link') void openPayLink(payCtx);
    },
    setCardWay: (way) => {
      if (chargeRunning(get().charge)) return;
      if (way === 'terminal' && asksFirst(payCtx, way)) return;
      set({ cardWay: way, charge: null, slip: EMPTY_SLIP });
      alignTip();
    },
    chargeChecked: () => void chargeChecked(payCtx),
    watchCharge: () => void watchCharge(payCtx),
    payAnyway: (yes) => {
      const { unsure, unsureWay: way, charge } = get();
      set({ unsureWay: null });
      if (!yes || way === null) return;
      const go = () => {
        if (way === 'reader') void chargeReader(payCtx);
        else if (way === 'terminal' || way === 'card') get().setCardWay('terminal');
        else get().setMethod(way);
      };
      if (unsure !== null && (way === 'reader' || unsure.open !== true)) {
        if (way !== 'reader') set({ unsure: { ...unsure, anyway: true, notYet: false } });
        go();
      } else if (unsure !== null || chargeRunning(charge)) void turnAway(payCtx).then((gone) => (gone ? go() : undefined));
      else go();
    },
    cancelCharge: () => void cancelOnReader(payCtx),
    useTerminal: () => {
      if (!asksFirst(payCtx, 'terminal')) toTerminal(payCtx);
    },
    leaveCharge: () => leaveCharge(payCtx),
    takenOff: (key) => takenOff(payCtx, key),
    keepTakingOff: () => void keepTakingOff(payCtx),
    dropCharge: () => {
      if (chargeRunning(get().charge)) return;
      set({ charge: null });
    },
    setSlip: (field, value) =>
      set((st) => ({ slip: { ...st.slip, [field]: field === 'last4' ? value.replace(/\D+/g, '').slice(0, 4) : value.replace(/[^A-Za-z0-9]+/g, '').slice(0, 12) } })),
    closeLink: () => void closePayLink(payCtx),
    newLink: () => {
      set({ link: null });
      void openPayLink(payCtx);
    },
    loadReaders: async () => {
      const pd = payDesk();
      if (pd === null) return;
      try {
        set({ readers: await pd.readers() });
      } catch {
        // Kept as last read; the settings screen says when there are none.
      }
    },
    pickReader: (id) => {
      chooseReader(id);
      set({ readerId: id, tillSaved: true, cardWay: 'reader' });
    },
    setRefundReason: (reason) => set({ refundReason: reason }),
    setRefundConfirm: (open) => set({ refundConfirm: open }),
    setTip: (i) => set({ tip: i }),
    cashPush: (d) =>
      set((s) => {
        const c = s.cash;
        if (d === 'back') return { cash: c.slice(0, -1) };
        if (d === 'clear') return { cash: '' };
        if (d === '.') {
          if (c.indexOf('.') >= 0) return {};
          return { cash: (c === '' ? '0' : c) + '.' };
        }
        const nc = c + d;
        if (nc.indexOf('.') >= 0 && nc.split('.')[1].length > 2) return {};
        if (nc.replace('.', '').length > 7) return {};
        return { cash: nc };
      }),
    cashPreset: (v) => set({ cash: String(v) }),
    setSplitN: (n) => set({ splitMode: 'even', splitN: n, splitCustom: '' }),
    setSplitFraction: (f) => {
      const v = Math.round(remaining(get()) * f * 100) / 100;
      set({ splitMode: 'amount', splitCustom: String(v), splitN: 0 });
    },
    clearSplit: () => set({ splitMode: 'none', splitN: 0, splitCustom: '' }),
    onCharge: () => {
      const cur = get();
      const m = cur.payMethod;
      /*
       * A gift card typed in Payment's field and never asked comes first: no
       * other payment is taken past it. It is asked what it covers, and the
       * answer — or why it cannot pay — is shown on its own tab before any
       * money goes on. Once the cashier has that answer the choice is theirs:
       * use the card, or charge another way.
       */
      const typedCard = cardState(cur) === 3 ? cur.cardDraft.trim() : '';
      if (typedCard !== '' && (m === 'gift_card' ? cur.cardPay === null : cur.cardAsked !== typedCard)) {
        if (offline()) {
          set({ payMethod: 'gift_card', cardPayWords: t('cards.offline') });
          return;
        }
        if (m !== 'gift_card') {
          set({ payMethod: 'gift_card', cash: '', card: 'waiting' });
          get().showToast(t('cards.typedFirst'));
        }
        void get().quoteCard(typedCard);
        return;
      }
      /*
       * Nothing left to take: a reader or a pay link took the rest while this
       * till was away (a reload, another screen), or somebody wrote a payment
       * down. The payments are on the ticket already; it only closes, and no
       * payment of nothing is written for it.
       */
      if (cur.connected && cur.ticket.server !== undefined && cur.ticket.server.due <= 0.005 && remaining(cur) <= 0.005 && !cur.paying && !chargeRunning(cur.charge)) {
        // Pressed again while it closes: nothing more to do, and nothing to say.
        if (closing === 0) void closePaid(payCtx);
        return;
      }
      // The same for the demo's ticket that is on the house: there is nobody to ask.
      if (!cur.connected && cur.ticket.items.length > 0 && remaining(cur) <= 0.005 && !cur.paying) {
        void finalize(cur.splits, 0);
        return;
      }
      // The card may have been charged: no money is taken any other way before the cashier said that they know.
      if ((m !== 'card' || cardPanel(cur) !== 'reader') && asksFirst(payCtx, m === 'card' ? 'terminal' : m)) return;
      if (m === 'cash') applyCash();
      else if (m === 'card') {
        // The till's reader, a standalone terminal's slip, or the demo's animation.
        const panel = cardPanel(cur);
        if (panel === 'reader') void chargeReader(payCtx);
        else if (panel === 'terminal') void recordTerminalSlip(payCtx);
        else runCard();
      } else if (m === 'qr' && qrPanel(cur) === 'link') {
        if (cur.link === null || cur.link.phase === 'failed' || cur.link.phase === 'closed' || cur.link.phase === 'expired') get().newLink();
      }
      // A gift card kept by Offers pays what Adminium says it covers, never an amount the till names.
      else if (m === 'gift_card') void get().payCard();
      else applyQr();
    },
    newOrder: () => {
      /*
       * Number the ticket with `freshTicket()`, do not re-derive it.
       *
       * This branch used to compute `lastSale.number + 1`, which ignores the
       * held tray: ring up #1041 while #1042 is parked there and the next
       * ticket is also #1042 — two open tickets, one number, and the held tray
       * and the register disagree about which is which.
       */
      // `finalize` already retired the paid ticket and minted this one, so this
      // only has to return to the register and reset the payment scratch state.
      set({
        view: 'register',
        lastSale: null,
        splits: [],
        cash: '',
        card: 'waiting',
        tip: 0,
        tipCustom: '',
        discount: null,
      });
    },
    // To whatever printer the tablet can reach; the print stylesheet sizes it for an 80 mm roll.
    printReceipt: () => printOnly('receipt'),
    sendReceipt: async () => {
      const sale = get().lastSale;
      if (sale === null || sale.rid === undefined) return null;
      if (get().receiptPhone(sale) === null) return null;
      const rid = sale.rid;
      // The member's own number when the sale was theirs; else the booking's (`outbox.recipient.textPhone`).
      return sendText(rid, `receipt:${rid}`, 'receipt_text', {
        ticket_id: rid,
        ...(sale.customerId !== undefined ? { customer_id: dbKey(sale.customerId) } : sale.reservationId !== undefined ? { reservation_id: dbKey(sale.reservationId) } : {}),
      }, { phone: phoneOf(receiptWho(sale)!) });
    },
    emailReceipt: (raw) => {
      const s = get();
      if (!s.features['emailed-receipts']) return 'off';
      const sale = s.lastSale;
      if (sale === null || sale.rid === undefined) return 'none';
      const to = raw.trim();
      if (!isEmailAddress(to)) return 'invalid';
      /*
       * One row in the outbox, and nothing else. The address goes only there —
       * a personal column Adminium masks for anyone who does not need it — and
       * the ticket keeps no copy. Queued behind the ticket's own writes, so a
       * sale still on its way to the server is saved before its receipt is
       * asked for; offline, it waits with them.
       */
      const rid = sale.rid;
      void outbox().insert(
        rid,
        'messages',
        {
          id: deviceKey(),
          kind: 'receipt',
          status: 'queued',
          to_address: to,
          language: locale(),
          ticket_id: rid,
          ...(sale.customerId === undefined ? {} : { customer_id: dbKey(sale.customerId) }),
        },
        {
          onRefused: (error) => {
            set((st) => ({ lastSale: st.lastSale?.rid === rid ? { ...st.lastSale, emailedTo: (st.lastSale.emailedTo ?? []).filter((x) => x !== to) } : st.lastSale }));
            refused(error);
          },
        },
      );
      set((st) => ({ lastSale: st.lastSale?.rid === rid ? { ...st.lastSale, emailedTo: [...(st.lastSale.emailedTo ?? []).filter((x) => x !== to), to] } : st.lastSale }));
      get().showToast(t('complete.emailQueued', { to }), 'success');
      return 'queued';
    },

    // ---- kitchen ----
    bumpK: (n) => {
      const order = get().kds.find((o) => o.number === n);
      if (order === undefined) return;
      const next = order.status === 'new' ? 'cooking' : order.status === 'cooking' ? 'ready' : 'served';
      void saveTicket(order.rid, { kitchen_status: next });
      set((s) => {
        const k = s.kds.map((o) => ({ ...o }));
        const i = k.findIndex((o) => o.number === n);
        if (i < 0) return {};
        if (k[i].status === 'new') k[i].status = 'cooking';
        else if (k[i].status === 'cooking') k[i].status = 'ready';
        else k.splice(i, 1);
        return { kds: k };
      });
    },

    // ---- floor ----
    openTable: (tbl) => {
      const s = get();
      // Where the open ticket actually is, not the seed's pinned `current` flag.
      if (tbl.label === s.ticket.table) {
        set({ view: 'register' });
        return;
      }
      /*
       * An occupied table opens ITS ticket, not a fresh one: the ticket
       * waiting on the tray comes to the register, and the one there waits.
       */
      if (tbl.status !== 'open') {
        const own = s.held.find((h) => h.table === tbl.label);
        if (own !== undefined) get().resumeHeld(own.number);
        // Not on this till (yet): nothing to open, and no second ticket for the table.
        else get().showToast(t('toast.tableElsewhere', { table: tableName(tbl.label, s.mode) }));
        return;
      }
      const held = s.held.slice();
      const cur = s.ticket;
      if (cur.items.length) {
        void saveTicket(cur.rid, { held: true });
        held.push(parked(cur));
      }
      set({
        ticket: { number: nextNum(), table: tbl.label, seats: tbl.seats, openedAt: Date.now(), items: [] },
        held,
        view: 'register',
        discount: null,
      });
      // Seating a table opens its ticket on the record.
      ensureTicket();
      occupy(tbl.label, true);
      get().showToast(
        t(tbl.status === 'open' ? 'toast.seated' : 'toast.opened', {
          table: tableName(tbl.label, s.mode),
        }),
      );
    },

    // ---- 86 / menu ----
    toggle86: (id) => {
      const off = !get().unavail.includes(id);
      set((s) => ({ unavail: off ? [...s.unavail, id] : s.unavail.filter((x) => x !== id) }));
      void outbox().update('menu', 'menu_items', itemKey(id), { available: !off }, {
        onRefused: (error) => {
          // Put the switch back where the server has it.
          set((s) => ({ unavail: off ? s.unavail.filter((x) => x !== id) : [...s.unavail, id] }));
          refused(error);
        },
      });
      const name = itemById(id)?.name ?? id;
      get().showToast(t(off ? 'm86.toastOff' : 'm86.toastOn', { name }), off ? 'default' : 'success');
    },

    // ---- staff & time clock ----
    clockIn: (staffId) => {
      if (get().clock.some((c) => c.staffId === staffId)) return;
      // The hours are Staff rota's: this clock takes nothing new.
      if (get().clockInRota !== null) return;
      const rid = outbox().temp();
      const since = Date.now();
      set((s) => ({ clock: [...s.clock, { staffId, rid, since }] }));
      void outbox().insert('clock', 'time_clock', { staff_id: dbKey(staffId), clock_in: new Date(since).toISOString() }, {
        temp: rid,
        onRefused: (error) => {
          set((s) => ({ clock: s.clock.filter((c) => c.rid !== rid) }));
          if (error.details['requires'] !== 'rota_since') {
            refused(error);
            return;
          }
          // The hours moved into Staff rota before this one arrived. They are somebody's hours, so it stays in sight.
          const name = get().roster.find((p) => p.id === staffId)?.name ?? '';
          const clockLost = [...get().clockLost, { staffId, name, at: since, rid }];
          keepLost(clockLost);
          set({ clockLost });
          get().showToast(t('rota.lostToast', { name }), 'error');
          void get().loadRota();
        },
      });
      get().showToast(t('staff.toastIn', { name: get().roster.find((p) => p.id === staffId)?.name ?? '' }), 'success');
    },
    clockOut: (staffId) => {
      const entry = get().clock.find((c) => c.staffId === staffId);
      if (entry === undefined) return;
      const at = Date.now();
      set((s) => ({ clock: s.clock.filter((c) => c !== entry), clockedOutAt: { ...s.clockedOutAt, [staffId]: at } }));
      if (entry.rid !== undefined) {
        void outbox().update('clock', 'time_clock', entry.rid, { clock_out: new Date(at).toISOString() }, {
          onRefused: (error) => {
            // They were clocked in without a connection, and that never became a row: there is nothing to clock out of.
            if (outbox().resolve(entry.rid!) === undefined) {
              // Refused because the hours are Staff rota's: the end is as much theirs as the beginning, so it is kept with it.
              if (get().clockLost.some((one) => one.rid === entry.rid)) {
                const clockLost = get().clockLost.map((one) => (one.rid === entry.rid ? { ...one, until: at } : one));
                keepLost(clockLost);
                set({ clockLost });
              }
              return;
            }
            // Still clocked in. Unless the till has read their open row meanwhile: then they are there already.
            set((s) => (s.clock.some((one) => one.staffId === staffId) ? {} : { clock: [...s.clock, entry] }));
            refused(error);
          },
        });
      }
      get().showToast(t('staff.toastOut', { name: get().roster.find((p) => p.id === staffId)?.name ?? '' }));
    },
    loadRota: async () => {
      const d = desk();
      if (d === null) return;
      try {
        const read = await readRota(d, get().features['rota-clock']);
        set((s) => ({
          clockInRota: read.since,
          rotaMembers: read.members,
          rotaStale: s.features['rota-clock'] && read.members === null,
          roster: s.roster.map((p) => (read.links[p.id] === undefined ? p : { ...p, rotaMember: read.links[p.id] })),
          // Once the hours are elsewhere no till adds a row here, so what the server says is open is all there is.
          ...(read.since === null ? {} : { clock: read.open.filter((c) => s.roster.some((p) => p.id === c.staffId)) }),
        }));
      } catch {
        set((s) => ({ rotaStale: s.features['rota-clock'] || s.clockInRota !== null }));
      }
    },
    linkRota: async (staffId, memberId) => {
      const d = desk();
      if (d === null) return false;
      try {
        await linkTo(d, staffId, memberId);
      } catch (raw) {
        refused(asSinkError(raw));
        return false;
      }
      set((s) => ({ roster: s.roster.map((p) => (p.id === staffId ? { ...p, rotaMember: memberId } : p)) }));
      return true;
    },
    moveClock: async (where) => {
      const d = desk();
      if (d === null) return false;
      try {
        set({ clockInRota: await keepHoursIn(d, where) });
      } catch (raw) {
        const error = asSinkError(raw);
        get().showToast(error.kind === 'offline' ? t('staff.askOffline') : t(error.code === NO_SETTINGS ? 'till.noSettings' : 'toast.notSaved'), 'error');
        return false;
      }
      get().showToast(t(where === 'rota' ? 'rota.movedToast' : 'rota.backToast'), 'success');
      await get().loadRota();
      return true;
    },
    clearLost: (one) => {
      const clockLost = get().clockLost.filter((each) => each !== one);
      keepLost(clockLost);
      set({ clockLost });
    },
    askHours: async ({ clockId, from, to, reason }) => {
      const d = desk();
      const id = outbox().resolve(clockId) ?? clockId;
      if (d === null) return t('staff.askOffline');
      try {
        await d.create('clock_asks', {
          clock_id: dbKey(id),
          wants_in: new Date(from).toISOString(),
          wants_out: to === null ? null : new Date(to).toISOString(),
          reason: reason.trim() === '' ? null : reason.trim(),
        });
      } catch (raw) {
        return asSinkError(raw).kind === 'offline' ? t('staff.askOffline') : t('staff.askWrong');
      }
      get().showToast(t('staff.askSent'), 'success');
      return null;
    },
    changeTip: async (sale, tip) => {
      const by = round2(tip - sale.tip);
      if (sale.rid === undefined || by === 0) return null;
      const staff = staffKey();
      // The payment they took themselves: also where the till is worked without a name of its own.
      const own = [...sale.payments].reverse().find((x) => x.id !== undefined && x.staffId === (staff === null ? undefined : String(staff)));
      let refusal: string | null = null;
      const row = await outbox().insert(
        sale.rid,
        'tip_changes',
        {
          id: deviceKey(),
          ticket_id: sale.rid,
          amount: by,
          staff_id: staff,
          ...(own?.id === undefined ? {} : { payment_id: own.id }),
          ...(isManager(get().access) ? { by_manager: true } : {}),
        },
        {
          onRefused: (error) => {
            refusal = error.code === 'BALANCE_EXCEEDED' ? t('tipAfter.tooLittle') : error.code === 'STATE_MOVE_REFUSED' ? t('tipAfter.askManager') : t('toast.notSaved');
          },
        },
      );
      if (row === null) return refusal ?? t('toast.notSaved');
      set((st) => ({
        lastSale: st.lastSale !== null && st.lastSale.rid === sale.rid ? { ...st.lastSale, tip, total: round2(st.lastSale.total + by) } : st.lastSale,
        sales: st.sales.map((x) => (x.rid === sale.rid ? { ...x, tip } : x)),
        refundSale: st.refundSale !== null && st.refundSale.rid === sale.rid ? { ...st.refundSale, tip } : st.refundSale,
        shiftTotals: { ...st.shiftTotals, tips: round2(st.shiftTotals.tips + by) },
      }));
      get().showToast(t('tipAfter.saved', { amount: money(tip) }), 'success');
      return null;
    },
    addStaff: async ({ name, role, email }) => {
      const clean = name.trim();
      if (clean === '') return false;
      const initials = clean
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part.charAt(0).toUpperCase())
        .join('');
      const rid = outbox().temp();
      const person: Staff = { id: rid, name: clean, initials, role: role.trim(), pin: '', email: email.trim() === '' ? null : email.trim() };
      set((s) => ({ roster: [...s.roster, person] }));
      const row = await outbox().insert(
        'staff',
        'staff',
        { name: clean, initials, role: person.role === '' ? null : person.role, email: person.email, active: true },
        {
          temp: rid,
          onRefused: (error) => {
            set((s) => ({ roster: s.roster.filter((p) => p.id !== rid) }));
            refused(error);
          },
        },
      );
      if (row === null) return false;
      // The row's own key from here on, so clocking them in names it.
      const id = String(row['id'] ?? rid);
      set((s) => ({ roster: s.roster.map((p) => (p.id === rid ? { ...p, id } : p)) }));
      get().showToast(t('staff.toastAdded', { name: clean }), 'success');
      return true;
    },
    deactivateStaff: (staffId) => {
      const person = get().roster.find((p) => p.id === staffId);
      if (person === undefined) return;
      if (get().clock.some((c) => c.staffId === staffId)) get().clockOut(staffId);
      set((s) => ({ roster: s.roster.filter((p) => p.id !== staffId) }));
      void outbox().update('staff', 'staff', dbKey(staffId), { active: false }, {
        onRefused: (error) => {
          set((s) => ({ roster: [...s.roster, person] }));
          refused(error);
        },
      });
      get().showToast(t('staff.toastDeactivated', { name: person.name }));
    },

    // ---- refund ----
    openRefund: () =>
      set({ view: 'refund', refundSale: null, refundSel: [], refundDone: null, refunding: false, refundQuote: null, refundWords: null, refundGoes: {}, refundPayment: null, refundReason: null, refundConfirm: false }),
    pickRefundSale: (sale) => {
      // The payments it can go back to, a card's first (the demo, with no server, keeps its three ways).
      // With the cards moved and Offers switched off, a card is not a way back.
      const noCards = cardState(get()) === 4;
      const first = get().connected ? payOrder(sale).find((one) => !(noCards && one.method === 'gift_card')) : undefined;
      set({
        refundSale: sale,
        // Everything not already given back starts chosen, as the comp does for the last sale.
        refundSel: sale.lines.map((l, i) => (l.refunded < l.qty && l.giftCard !== true ? i : -1)).filter((i) => i >= 0),
        refundMethod: first?.method ?? (noCards && sale.method === 'gift_card' ? 'cash' : sale.method),
        refundPayment: first?.id ?? null,
        refundGoes: {},
        refundQuote: null,
        refundWords: null,
        refundDone: null,
        refundReason: null,
        refundConfirm: false,
      });
      void get().quoteRefund();
    },
    toggleRefundLine: (i) => {
      set((s) => {
        const line = s.refundSale?.lines[i];
        if (line === undefined || line.refunded >= line.qty || line.giftCard === true) return {};
        return { refundSel: s.refundSel.includes(i) ? s.refundSel.filter((x) => x !== i) : [...s.refundSel, i].sort((a, b) => a - b) };
      });
      void get().quoteRefund();
    },
    setRefundMethod: (m) => {
      set({ refundMethod: m, refundPayment: null });
      void get().quoteRefund();
    },
    setRefundPayment: (id) => {
      const payment = get().refundSale?.payments?.find((x) => x.id === id);
      if (payment === undefined) return;
      set({ refundPayment: id, refundMethod: payment.method, refundConfirm: false });
      void get().quoteRefund();
    },
    setRefundCash: () => {
      const s = get();
      const sale = s.refundSale;
      const sent = [s.refundSale?.payments?.find((x) => x.id === s.refundPayment), ...(sale === null ? [] : payOrder(sale))].find((x) => sendsBack(x?.via));
      if ((sale?.notSent ?? 0) <= 0.005 || sent === undefined) return;
      set({ refundPayment: sent.id, refundMethod: 'cash', refundReason: null, refundWords: null, refundConfirm: false });
      void get().quoteRefund();
    },
    setRefundGoes: (i, to) => {
      set((s) => ({ refundGoes: { ...s.refundGoes, [i]: to } }));
      void get().quoteRefund();
    },
    quoteRefund: async () => {
      const seq = ++quoteSeq;
      const s = get();
      const sale = s.refundSale;
      const d = desk();
      // The demo has nobody to ask: its screen shows the till's estimate.
      if (d === null || sale === null || sale.rid === undefined) return;
      if (s.refundSel.length === 0) {
        set({ refundQuote: null, refundWords: null, refundQuoting: false });
        return;
      }
      if (offline()) {
        set({ refundQuote: null, refundWords: t('refund.offline'), refundQuoting: false });
        return;
      }
      const ticketId = outbox().resolve(sale.rid);
      if (ticketId === undefined) return;
      set({ refundQuoting: true });
      try {
        const rows = refundRows(s, sale).map((row) => ({ ...row, ticket_item_id: dbKey(outbox().resolve(row.ticket_item_id) ?? row.ticket_item_id) }));
        const reply = await d.dryCreate('refunds', refundHead(s, dbKey(ticketId)), [{ ref: 'refund_items', via: 'refund_id', rows }]);
        if (seq !== quoteSeq) return;
        set({
          refundQuote: {
            amount: num(reply.data['amount']),
            tax: num(reply.data['tax']),
            // By rate, where the sale has several: Adminium's own split, with the sale's rates.
            ...((sale.rates?.length ?? 0) > 1 ? { rates: ratesOfRow(reply.data, taxOfSale(sale)) } : {}),
            payments: (reply.refund?.payments ?? []).map((one) => ({ key: String(one.key), took: num(one.took), max: num(one.max) })),
          },
          refundWords: null,
          refundQuoting: false,
        });
      } catch (raw) {
        if (seq !== quoteSeq) return;
        set({ refundQuote: null, refundWords: refundRefusal(asSinkError(raw)), refundQuoting: false });
      }
    },
    processRefund: async () => {
      const s = get();
      const sale = s.refundSale;
      if (sale === null || s.refunding || s.refundSel.length === 0) return;
      // The till's own sum: what the demo shows, and nothing a server is ever sent.
      const estimated = refundMoney(sale, s.refundSel);
      const asked = desk() !== null && sale.rid !== undefined;
      if (asked ? s.refundQuote === null : estimated.total <= 0) return;
      /*
       * Money that goes back through the payment service by itself takes two
       * steps, with a reason: chosen first, then one sentence to confirm. Cash
       * and a standalone terminal's card keep their one step.
       */
      if (refundSendsBack(s)) {
        if (!s.payments.refund) return;
        if (s.refundReason === null) {
          set({ refundWords: t('refund.reasonErr') });
          return;
        }
        if (!s.refundConfirm) {
          set({ refundConfirm: true, refundWords: null });
          return;
        }
      }
      set({ refunding: true, refundConfirm: false });
      const saleRid = sale.rid;
      const items = refundRows(s, sale);
      /*
       * Money waits for the server, as a payment does: the screen says "issued"
       * only once it is. NO amount and NO tax are sent — Adminium works the
       * refund out from the lines, and never gives back more than the payment took.
       */
      const row: SinkRow | null =
        saleRid === undefined
          ? {}
          : await outbox().insert(
              saleRid,
              'refunds',
              refundHead(s, saleRid),
              {
                ...(items.length === 0 ? {} : { children: [{ ref: 'refund_items', via: 'refund_id', rows: items }] }),
                onRefused: (error) => {
                  set({ refundWords: refundRefusal(error) });
                  get().showToast(refundRefusal(error), 'error');
                },
              },
            );
      set({ refunding: false });
      if (row === null) return;
      // The refund's figures are Adminium's answer; the estimate stands only where there is no server.
      const answered = asked && !blank(row['amount']);
      const money$ = answered
        ? { total: num(row['amount']), tax: num(row['tax']), sub: round2(num(row['amount']) - num(row['tax'])) }
        : s.refundQuote !== null
          ? { total: s.refundQuote.amount, tax: s.refundQuote.tax, sub: round2(s.refundQuote.amount - s.refundQuote.tax) }
          : estimated;
      // Money given back takes back the points it earned (never the visit).
      const memberId = sale.customerId;
      // Points are earned on what the goods came to: with the tax, where the prices contain it.
      // What a refund that could not be sent took already is not taken again.
      const owed = pointsFor(sale.taxMode === 'included' ? money$.total : money$.sub);
      const back = Math.max(0, owed - (sale.pointsAhead ?? 0));
      if (memberId !== undefined && saleRid !== undefined && back > 0 && earnedTheOldWay(s, sale)) {
        const id = deviceKey();
        void outbox().insert(
          saleRid,
          'loyalty_ledger',
          { id, customer_id: dbKey(memberId), kind: 'refund', points: -back, visit: 0, reward_id: null, ticket_id: saleRid, note: null, staff_id: staffKey() },
          { onRefused: refusedPoints },
        );
        const entry: PointsEntry = { id, kind: 'refund', points: -back, rewardId: null, note: null, at: Date.now() };
        set((st) => {
          const was = st.members[memberId];
          return {
            members: was === undefined ? st.members : { ...st.members, [memberId]: { ...was, points: was.points - back, lifetime: was.lifetime - back } },
            pointsLog: { ...st.pointsLog, [memberId]: [entry, ...(st.pointsLog[memberId] ?? [])] },
          };
        });
      }
      // A refund that could not be sent had given its points back, and this one takes them: the sum is Adminium's to say.
      if (memberId !== undefined && (sale.pointsAhead ?? 0) > 0 && get().members[memberId] !== undefined) {
        void outbox()
          .idle(saleRid ?? '')
          .then(() => loyalty().member(memberId))
          .then((member) => {
            if (member !== null) set((st) => ({ members: { ...st.members, [memberId]: member } }));
          })
          .catch(() => undefined);
      }
      // Money given back onto the gift card that paid: its history gets it back.
      // Only while the till keeps its own cards: once they are Offers', Adminium credits the card itself.
      if (cardState(s) <= 2 && s.refundMethod === 'gift_card' && sale.giftCardCode !== undefined && saleRid !== undefined) {
        const card = Object.values(get().cards).find((c) => c.code === sale.giftCardCode) ?? (await giftCards().byCode(sale.giftCardCode).catch(() => null));
        if (card !== null) {
          const id = deviceKey();
          void outbox().insert(saleRid, 'gift_card_ledger', { id, card_id: dbKey(card.id), kind: 'refund', amount: money$.total, ticket_id: saleRid, staff_id: staffKey() }, { onRefused: refusedCard });
          const entry: GiftCardEntry = { id, kind: 'refund', amount: money$.total, at: Date.now() };
          set((st) => ({
            cards: { ...st.cards, [card.id]: { ...(st.cards[card.id] ?? card), balance: round2((st.cards[card.id] ?? card).balance + money$.total) } },
            giftLog: { ...st.giftLog, [card.id]: [entry, ...(st.giftLog[card.id] ?? [])] },
          }));
        }
      }
      const count = s.refundSel.length;
      const given = new Set(s.refundSel);
      const after: PastSale = {
        ...sale,
        lines: sale.lines.map((l, i) => (given.has(i) ? { ...l, refunded: l.qty, ...(l.owed === undefined ? {} : { owed: 0 }) } : l)),
        refunded: round2(sale.refunded + money$.total),
        // What could not be sent and is given back now is no longer owed.
        ...(sale.notSent === undefined ? {} : { notSent: sale.lines.some((l, i) => given.has(i) && (l.owed ?? 0) > 0) ? round2(sale.lines.reduce((sum, l, i) => sum + (given.has(i) ? 0 : (l.owed ?? 0)), 0)) : sale.notSent }),
        ...(sale.pointsAhead === undefined ? {} : { pointsAhead: Math.max(0, sale.pointsAhead - owed) }),
      };
      set((st) => ({
        refundDone: { total: money$.total, count },
        refundSale: after,
        refundSel: [],
        refundQuote: null,
        refundWords: null,
        refundGoes: {},
        // Kept with the till's own sales, so the list shows what was given back before any read does.
        sales: st.sales.some((x) => x.number === sale.number) ? st.sales.map((x) => (x.number === sale.number ? after : x)) : [after, ...st.sales],
        shiftTotals: {
          ...st.shiftTotals,
          refunds: round2(st.shiftTotals.refunds + money$.total),
          cashRefunds: s.refundMethod === 'cash' ? round2(st.shiftTotals.cashRefunds + money$.total) : st.shiftTotals.cashRefunds,
        },
      }));
      get().showToast(t('refund.toastIssued'), 'success');
    },
    refundBack: () => {
      const s = get();
      if (s.refundSale !== null && s.refundDone === null) set({ refundSale: null, refundSel: [] });
      else set({ view: 'register', refundSale: null, refundSel: [], refundDone: null });
    },

    // ---- close shift ----
    openShiftClose: () => set({ view: 'shiftclose', closeCount: expectedDrawer(get()) }),
    closeCountAdj: (v) => set((s) => ({ closeCount: Math.max(0, round2(s.closeCount + v)) })),
    finishShift: async () => {
      const s = get();
      const expected = expectedDrawer(s);
      const counted = round2(s.closeCount);
      if (s.shiftRid !== null) {
        const row = await outbox().update('shift', 'shifts', s.shiftRid, {
          ended_at: new Date().toISOString(),
          closed_by: staffKey(),
          counted_cash: counted,
          expected_cash: expected,
          over_short: round2(counted - expected),
        }, { onRefused: refused });
        // The count is money: the shift is closed only once the server has it.
        if (row === null) return;
      }
      set({
        shiftRid: null,
        view: 'login',
        // A hosted till is signed into by the session, so the next shift starts at the float count.
        loginStep: HOSTED ? 'drawer' : 'pin',
        pin: '',
        pinErr: false,
      });
      get().showToast(t('shift.toastClosed'), 'success');
    },

    // ---- reservations ----
    resvSetDay: (i) => {
      const days = bookingDays(source.bookingRules(), Date.now(), tenantZone());
      const day = days[i];
      if (day === undefined) return;
      set({ resvDay: i, resvSel: null });
    },
    resvPick: (id) => set({ resvSel: id }),
    seatResv: (id) => {
      const s = get();
      const r = s.reservations.find((x) => x.id === id);
      if (r === undefined || r.status !== 'confirmed') return;
      const table = seatFor(r, s.floor);
      if (table === null) {
        get().showToast(t('resv.toastNoTable', { n: r.partySize }), 'error');
        return;
      }
      // Whatever was on the register waits on the tray; the party gets a fresh ticket at its table.
      const held = s.held.slice();
      const cur = s.ticket;
      if (cur.items.length) {
        void saveTicket(cur.rid, { held: true });
        held.push(parked(cur));
      }
      const tableRef = table.id ?? table.label;
      patchResv(id, { status: 'seated', tableId: tableRef }, { status: 'seated', table_id: tableKey(table.label), seated_at: new Date().toISOString() });
      set({
        held,
        ticket: { number: nextNum(), table: table.label, seats: r.partySize, openedAt: Date.now(), items: [], reservationId: id },
        view: 'register',
        mode: 'restaurant',
        discount: null,
      });
      ensureTicket();
      occupy(table.label, true);
      get().showToast(t('resv.toastSeated', { name: r.name, n: r.partySize, table: tableName(table.label, 'restaurant') }), 'success');
    },
    assignResvTable: (id, table) => {
      const r = get().reservations.find((x) => x.id === id);
      if (r === undefined) return;
      patchResv(id, { tableId: table.id ?? table.label }, { table_id: tableKey(table.label) });
      get().showToast(t('resv.toastAssigned', { name: r.name, table: tableName(table.label, 'restaurant') }), 'success');
    },
    setResvStatus: (id, status) => {
      const s = get();
      const r = s.reservations.find((x) => x.id === id);
      if (r === undefined || r.status === status) return;
      // Reinstating takes a place back: the slot must still have room.
      if (status === 'confirmed' && slotFull(s.reservations, source.bookingRules(), r.startsAt, r.partySize, r.id)) {
        get().showToast(t('resv.toastFull'), 'error');
        return;
      }
      patchResv(id, { status }, { status });
      const key = status === 'no_show' ? 'resv.toastNoShow' : status === 'cancelled' ? 'resv.toastCancelled' : 'resv.toastReinstated';
      get().showToast(t(key, { name: r.name, code: r.code ?? '' }), status === 'confirmed' ? 'success' : 'default');
    },
    saveResvNote: (id, note) => {
      const clean = note.trim();
      patchResv(id, { note: clean === '' ? null : clean }, { staff_note: clean === '' ? null : clean });
      get().showToast(t('resv.toastNoteSaved'), 'success');
    },
    createResv: ({ name, mobile, party, startsAt, note }) => {
      const s = get();
      if (name.trim() === '' || mobile.trim() === '') return false;
      // A phone booking takes the same places an online one does.
      if (slotFull(s.reservations, source.bookingRules(), startsAt, party)) {
        get().showToast(t('resv.toastFull'), 'error');
        return false;
      }
      const rid = outbox().temp();
      const staffNote = note.trim() === '' ? null : note.trim();
      const draft: Reservation = {
        id: rid,
        code: null,
        name: name.trim(),
        mobile: mobile.trim(),
        email: null,
        partySize: party,
        startsAt,
        status: 'confirmed',
        channel: 'phone',
        tableId: null,
        occasion: null,
        request: null,
        note: staffNote,
      };
      set((st) => ({ reservations: [...st.reservations, draft].sort((a, b) => a.startsAt - b.startsAt), resvSel: rid }));
      void outbox().insert(
        `resv:${rid}`,
        'reservations',
        { name: draft.name, mobile: draft.mobile, party_size: party, starts_at: new Date(startsAt).toISOString(), status: 'confirmed', channel: 'phone', staff_note: staffNote },
        {
          temp: rid,
          onSaved: (row) => {
            // Adminium gives the booking its code; the demo's memory makes one up.
            const code = typeof row['code'] === 'string' ? row['code'] : DEMO ? demoCode(get().reservations) : null;
            const real = String(row['id'] ?? rid);
            set((st) => ({
              reservations: st.reservations.map((x) => (x.id === rid ? { ...x, id: real, code } : x)),
              resvSel: st.resvSel === rid ? real : st.resvSel,
            }));
            get().showToast(t('resv.toastAdded', { code: code ?? '' }), 'success');
          },
          onRefused: (error) => {
            set((st) => ({ reservations: st.reservations.filter((x) => x.id !== rid), resvSel: null }));
            if (error.code.startsWith('CAPACITY_')) get().showToast(t('resv.toastFull'), 'error');
            else refused(error);
          },
        },
      );
      return true;
    },
    // ---- loyalty (wave 2) ----
    openLoyalty: () => {
      const s = get();
      set({ view: 'loyalty' });
      if (s.rewards.length === 0) {
        void loyalty()
          .rewards()
          .then((rewards) => set({ rewards }))
          .catch(() => undefined);
      }
      // The ticket's own member, when it has one, is who the screen opens on.
      const onTicket = s.ticket.customerId;
      if (onTicket !== undefined) {
        get().loyaltyPick(onTicket);
        return;
      }
      // The demo opens as the comp draws it: its three members, the first one chosen.
      if (DEMO && s.loyaltySel === null) {
        const members = demoMembers();
        set((st) => ({ members: { ...Object.fromEntries(members.map((m) => [m.id, m])), ...st.members } }));
        get().loyaltyPick(members[0]!.id);
      }
    },
    loyaltySearch: (query) => {
      const seq = ++searchSeq;
      set({ loyaltyQuery: query });
      const typed = query.trim();
      if (typed === '') {
        set({ loyaltyResults: [], loyaltyBusy: false });
        return;
      }
      set({ loyaltyBusy: true });
      void loyalty()
        .search(typed)
        .then((found) => {
          if (seq !== searchSeq) return;
          set((st) => {
            const members = { ...st.members };
            // What this till wrote since is newer than what the read says.
            for (const m of found) if (members[m.id] === undefined || st.pointsLog[m.id] === undefined) members[m.id] = m;
            // A member enrolled here and not yet read back is found too.
            const local = Object.values(st.members).filter((m) => !found.some((f) => f.id === m.id) && matchesMember(m, typed));
            return { members, loyaltyResults: [...found.map((m) => m.id), ...local.map((m) => m.id)], loyaltyBusy: false };
          });
        })
        .catch(() => {
          if (seq !== searchSeq) return;
          set({ loyaltyBusy: false });
          get().showToast(t('loyalty.toastSearchFailed'), 'error');
        });
    },
    loyaltyPick: (id) => {
      const seq = ++activitySeq;
      set((st) => ({ loyaltySel: id, loyaltyActivity: st.pointsLog[id] ?? [] }));
      const book = loyalty();
      void Promise.all([book.member(id), book.activity(id)])
        .then(([member, read]) => {
          if (seq !== activitySeq) return;
          set((st) => {
            const mine = st.pointsLog[id] ?? [];
            const activity = [...mine, ...read.filter((e) => !mine.some((m) => m.id === e.id))].sort((a, b) => b.at - a.at).slice(0, 20);
            // Once the server has read back everything this till wrote, its balance is the truth.
            const caughtUp = mine.every((m) => read.some((e) => e.id === m.id));
            const members = member !== null && (caughtUp || st.members[id] === undefined) ? { ...st.members, [id]: member } : st.members;
            return { loyaltyActivity: activity, members };
          });
        })
        .catch(() => undefined);
    },
    attachMember: (id) => {
      const s = get();
      const member = s.members[id];
      if (member === undefined) return;
      const was = s.ticket.customerId;
      if (was === id) return;
      // Another member's rewards do not stay on a ticket they are no longer on.
      const items = was === undefined ? s.ticket.items : s.ticket.items.filter((x) => x.rewardId === undefined);
      if (was !== undefined) s.ticket.items.filter((x) => x.rewardId !== undefined).forEach(removeLine);
      if (was !== undefined && (s.ticket.codes ?? []).some((code) => code.reward !== undefined)) void points.undoAllRewards();
      set({ ticket: { ...s.ticket, customerId: id, items } });
      void saveTicket(ensureTicket(), { customer_id: dbKey(id) });
      get().showToast(t('loyalty.toastAttached', { name: member.name }), 'success');
      // A code was waiting for a named customer: it is tried again, once the ticket names them.
      const ask = get().codeAsk;
      // Only on the ticket it was typed on: a prompt left from another ticket applies nothing here.
      if (ask !== null && ask.rid === get().ticket.rid) void get().applyCode(ask.typed);
      else if (ask !== null) set({ codeAsk: null });
    },
    detachMember: () => {
      const s = get();
      if (s.ticket.customerId === undefined) return;
      s.ticket.items.filter((x) => x.rewardId !== undefined).forEach(removeLine);
      if ((s.ticket.codes ?? []).some((code) => code.reward !== undefined)) {
        // The points go back to the guest while the ticket still names them; then they leave it.
        void points.undoAllRewards().then(() => ((get().ticket.codes ?? []).some((code) => code.reward !== undefined) ? undefined : get().detachMember()));
        return;
      }
      const { customerId: _gone, ...rest } = s.ticket;
      set({ ticket: { ...rest, items: s.ticket.items.filter((x) => x.rewardId === undefined) } });
      void saveTicket(s.ticket.rid, { customer_id: null });
      get().showToast(t('loyalty.toastDetached'));
    },
    redeemReward: (rewardId) => {
      const s = get();
      const id = s.loyaltySel;
      const member = id === null ? undefined : s.members[id];
      const reward = s.rewards.find((r) => r.id === rewardId);
      if (id === null || member === undefined || reward === undefined) return;
      const item = itemById(reward.itemId);
      if (item === undefined || s.unavail.includes(item.id)) {
        get().showToast(t('loyalty.toastItemOff', { name: reward.name }), 'error');
        return;
      }
      // Spending points puts the member on the ticket first — they are who pays for it.
      if (s.ticket.customerId !== id) get().attachMember(id);
      const now = get();
      if (pointsLeft(member, now.ticket.items, now.rewards) < reward.points) {
        get().showToast(t('loyalty.toastNotEnough', { name: reward.name }), 'error');
        return;
      }
      addLine(item.id, { selection: usualChoice(item.id), rewardId });
      get().showToast(t('loyalty.toastRedeemed', { name: reward.name }), 'success');
    },
    setEnrollOpen: (open) => set({ enrollOpen: open }),
    enroll: async ({ name, mobile, email, textsOk = false }) => {
      const cleanName = name.trim();
      const cleanMobile = mobile.trim();
      const cleanEmail = email.trim();
      if (cleanName === '' || cleanMobile.replace(/\D+/g, '').length < 6) return false;
      // One member per phone: the number already on file opens that member instead.
      const already = await loyalty()
        .search(cleanMobile)
        .catch(() => [] as Member[]);
      const digits = cleanMobile.replace(/\D+/g, '');
      const known = [...already, ...Object.values(get().members)].find((m) => (m.mobile ?? '').replace(/\D+/g, '') === digits);
      const yes = textsOk && boxFor(cleanMobile) !== 'china';
      if (known !== undefined) {
        set((st) => ({ members: { ...st.members, [known.id]: st.members[known.id] ?? known }, enrollOpen: false, loyaltyResults: [known.id] }));
        if (yes) void get().recordTextAnswer({ kind: 'customer', id: known.id }, { state: 'yes', how: 'in-person' });
        get().loyaltyPick(known.id);
        get().showToast(t('loyalty.toastAlready', { name: known.name }));
        return true;
      }
      const rid = outbox().temp();
      const member: Member = {
        id: rid,
        memberNo: null,
        name: cleanName,
        mobile: cleanMobile,
        email: cleanEmail === '' ? null : cleanEmail,
        joinedAt: Date.now(),
        points: 0,
        lifetime: 0,
        visits: 0,
      };
      set((st) => ({ members: { ...st.members, [rid]: member }, loyaltySel: rid, loyaltyActivity: [], loyaltyResults: [rid], enrollOpen: false }));
      const row = await outbox().insert(
        'customers',
        'customers',
        { name: member.name, mobile: member.mobile, email: member.email },
        {
          temp: rid,
          onRefused: (error) => {
            set((st) => {
              const { [rid]: _gone, ...members } = st.members;
              return { members, loyaltySel: st.loyaltySel === rid ? null : st.loyaltySel, loyaltyResults: st.loyaltyResults.filter((x) => x !== rid) };
            });
            refused(error);
          },
        },
      );
      if (row === null) return false;
      // The row's own key and member number from here on.
      const id = String(row['id'] ?? rid);
      const memberNo = typeof row['member_no'] === 'string' || typeof row['member_no'] === 'number' ? String(row['member_no']) : DEMO ? String(1000 + Object.keys(get().members).length) : null;
      set((st) => {
        const { [rid]: was, ...members } = st.members;
        const saved = { ...(was ?? member), id, memberNo };
        return {
          members: { ...members, [id]: saved },
          loyaltySel: st.loyaltySel === rid ? id : st.loyaltySel,
          loyaltyResults: st.loyaltyResults.map((x) => (x === rid ? id : x)),
          ticket: st.ticket.customerId === rid ? { ...st.ticket, customerId: id } : st.ticket,
        };
      });
      // Their yes, once their row is there: Adminium keeps it for that row's number, in the words the box showed.
      if (yes) void get().recordTextAnswer({ kind: 'customer', id }, { state: 'yes', how: 'in-person' });
      get().showToast(t('loyalty.toastEnrolled', { name: cleanName }), 'success');
      return true;
    },
    // ---- points kept by Offers ----
    followGuest: points.followGuest,
    sayYes: points.sayYes,
    notNowPoints: points.notNow,
    openSwap: points.openSwap,
    swapReward: points.swapReward,
    undoReward: points.undoReward,
    useReward: points.useReward,
    setFindOpen: (open) => set({ findOpen: open, found: [], foundQuery: '', foundBusy: false }),
    findGuests: points.findGuests,
    takeGuest: points.takeGuest,
    enrollGuest: points.enrollGuest,
    pickGuest: points.pickGuest,
    undoBrought: points.undoBrought,
    openPointsMove: (open) => {
      inMove({ open, outcome: null, broke: false, back: false });
      if (open) set({ view: 'loyalty' });
      if (open) void get().lookPoints();
    },
    laterPointsMove: () => inMove({ later: true }),
    /** The figures of the move's page: before it, what would come over; after it, who still waits. */
    lookPoints: async () => {
      const d = desk();
      if (d === null) return;
      const door = pointsMoveDoorOf(d);
      inMove({ unread: false });
      try {
        if (pointsState(get()) === 2) {
          // Two rows for one ticket are told apart first, so the figures are what would come over.
          if (decidesPoints(get())) await markDoubled(door).catch(() => undefined);
          inMove({ look: await lookAtPoints(door) });
        } else if (pointsState(get()) === 3) {
          // What came in the old way since goes to what waits first, so the figures are the guests'.
          if (decidesPoints(get())) await settleOldPoints(door).catch(() => undefined);
          else await keyGuests(door).catch(() => undefined);
          inMove({ after: await readAfter(door) });
        }
      } catch {
        // The page keeps what it knows; with nothing yet it says so, and asks again when pressed.
        inMove({ unread: true });
      }
    },
    movePoints: async () => {
      const d = desk();
      if (d === null || get().pointsMove.busy) return;
      // The switch is the owner's: said before anything is written.
      if (!decidesPoints(get())) {
        inMove({ outcome: { state: 'ask-owner' }, broke: false, back: false });
        return;
      }
      inMove({ busy: true, broke: false, back: false, outcome: null, done: 0, of: 0 });
      try {
        const door = pointsMoveDoorOf(d);
        const outcome = await runPointsMove(door, {
          words: { levels: { silver: t('points.level.silver'), gold: t('points.level.gold'), platinum: t('points.level.platinum') }, terms: t('points.termsText') },
          onProgress: (done, of) => inMove({ done, of }),
        });
        inMove({ busy: false, outcome });
        if (outcome.state !== 'done') return;
        const [row] = await d.rows('settings', undefined, 1);
        set({ pointsMoved: String(row?.['points_in_offers'] ?? new Date().toISOString()), programme: null, guestPoints: {} });
        inMove({ after: await readAfter(door).catch(() => null) });
      } catch {
        // No answer part-way: nothing has switched over, and pressing again goes on from here.
        inMove({ busy: false, broke: true });
        const [row] = await d.rows('settings', undefined, 1).catch(() => [] as SinkRow[]);
        // The answer that got lost may have been the switch's own.
        if (row !== undefined && !blank(row['points_in_offers'])) {
          set({ pointsMoved: String(row['points_in_offers']) });
          inMove({ broke: false });
          void get().lookPoints();
        }
      }
    },
    turnBackPoints: async () => {
      const d = desk();
      if (d === null || get().pointsMove.busy) return;
      inMove({ busy: true });
      try {
        const door = pointsMoveDoorOf(d);
        if ((await turnBack(door)) === 'back') {
          set({ pointsMoved: null, guestPoints: {} });
          inMove({ busy: false, back: true, outcome: null, after: null, look: await lookAtPoints(door).catch(() => null) });
        } else {
          inMove({ busy: false, outcome: null, after: await readAfter(door) });
          get().showToast(t('points.tooLate'), 'error');
        }
      } catch {
        inMove({ busy: false });
        get().showToast(t('toast.notSaved'), 'error');
      }
    },
    takeOverRow: async (row) => {
      const d = desk();
      if (d === null || get().pointsMove.busy) return;
      inMove({ busy: true });
      try {
        const door = pointsMoveDoorOf(d);
        const ended = await takeOver(door, row, `${t(row.why === 'refund' ? 'points.whyRefund' : 'points.whyOffline')}${row.ticket === null ? '' : ` · ${row.ticket}`}`);
        if (ended !== 'taken') get().showToast(t(ended === 'below-zero' ? 'points.belowZero' : ended === 'not-a-member' ? 'points.notMember' : 'toast.notSaved'), 'error');
        inMove({ busy: false, after: await readAfter(door) });
      } catch {
        inMove({ busy: false });
        get().showToast(t('toast.notSaved'), 'error');
      }
    },
    decideRows: async (ids, counts) => {
      const d = desk();
      if (d === null || get().pointsMove.busy || ids.length === 0) return;
      inMove({ busy: true });
      const door = pointsMoveDoorOf(d);
      const moved = pointsState(get()) >= 3;
      try {
        await decide(door, ids, counts);
        if (moved) await settleOldPoints(door);
      } catch {
        get().showToast(t('toast.notSaved'), 'error');
      }
      // Some of them may have been saved: the list is read again either way.
      if (moved) inMove({ after: await readAfter(door).catch(() => get().pointsMove.after) });
      else inMove({ look: await lookAtPoints(door).catch(() => get().pointsMove.look) });
      inMove({ busy: false });
    },
    settleLateSale: async (sale) => {
      const d = desk();
      if (d === null || get().pointsMove.busy) return;
      inMove({ busy: true });
      const door = pointsMoveDoorOf(d);
      try {
        await settleSale(door, sale);
      } catch {
        get().showToast(t('toast.notSaved'), 'error');
      }
      inMove({ after: await readAfter(door).catch(() => get().pointsMove.after) });
      inMove({ busy: false });
    },
    pointsGuests: async () => {
      const d = desk();
      if (d === null) return null;
      return pointsList(pointsMoveDoorOf(d)).catch(() => null);
    },
    // ---- gift cards (wave 2) ----
    openGiftCards: () => {
      set({ view: 'giftcards' });
      // The demo opens as the comp draws it: its card, chosen.
      if (DEMO && get().giftSel === null) {
        const [card] = demoCards();
        if (card !== undefined) {
          set((st) => ({ cards: { [card.id]: card, ...st.cards } }));
          pickCard(card.id);
        }
      }
    },
    findGiftCard: async (code) => {
      const wanted = normaliseCode(code);
      if (wanted === '') return false;
      // A card this till made or read already answers at once.
      const known = Object.values(get().cards).find((c) => c.code === wanted);
      if (known !== undefined) {
        pickCard(known.id);
        return true;
      }
      set({ giftBusy: true });
      const card = await giftCards()
        .byCode(wanted)
        .catch(() => null);
      set({ giftBusy: false });
      if (card === null) {
        get().showToast(t('gift.toastNotFound', { code: wanted }), 'error');
        return false;
      }
      set((st) => ({ cards: { ...st.cards, [card.id]: card } }));
      pickCard(card.id);
      return true;
    },
    issueGiftCard: async () => {
      // Adminium makes no card while there are no settings, and answers as if the cards had moved to Offers.
      if (get().noSettings) {
        get().showToast(t('till.noSettings'), 'error');
        return false;
      }
      const rid = outbox().temp();
      const draft: GiftCard = { id: rid, code: '', status: 'inactive', balance: 0, issuedAt: null };
      set((st) => ({ cards: { ...st.cards, [rid]: draft }, giftSel: rid, giftActivity: [] }));
      const row = await outbox().insert('gift_cards', 'gift_cards', { status: 'inactive' }, {
        temp: rid,
        onRefused: (error) => {
          set((st) => {
            const { [rid]: _gone, ...cards } = st.cards;
            return { cards, giftSel: st.giftSel === rid ? null : st.giftSel };
          });
          refusedCard(error);
        },
      });
      if (row === null) return false;
      // Adminium gives the card its code; the demo's memory makes one up.
      const code = typeof row['code'] === 'string' ? row['code'] : DEMO ? demoGiftCode() : '';
      const id = String(row['id'] ?? rid);
      set((st) => {
        const { [rid]: was, ...cards } = st.cards;
        return {
          cards: { ...cards, [id]: { ...(was ?? draft), id, code } },
          giftSel: st.giftSel === rid ? id : st.giftSel,
          ticket: { ...st.ticket, items: st.ticket.items.map((x) => (x.giftCard?.cardId === rid ? { ...x, giftCard: { ...x.giftCard, cardId: id, code } } : x)) },
        };
      });
      get().showToast(t('gift.toastIssued', { code }), 'success');
      return true;
    },
    loadGiftCard: (amount) => {
      const s = get();
      const card = s.giftSel === null ? undefined : s.cards[s.giftSel];
      if (card === undefined || card.status === 'void' || !(amount > 0)) return;
      if (card.code === '') {
        // Still being made: its code is on its way.
        get().showToast(t('gift.toastWait'));
        return;
      }
      const items = s.ticket.items.slice();
      const i = items.findIndex((x) => x.giftCard?.cardId === card.id);
      if (i >= 0) {
        // One line per card: another tap adds to it.
        const was = items[i]!;
        const next = { ...was, giftCard: { ...was.giftCard!, amount: round2(was.giftCard!.amount + amount) } };
        items[i] = next;
        set({ ticket: { ...s.ticket, items } });
        if (next.rid !== undefined) void outbox().update(ensureTicket(), 'ticket_items', next.rid, { unit_price: next.giftCard!.amount }, { onRefused: refused });
      } else {
        const li: LineItem = {
          key: `gift:${card.id}`,
          rid: outbox().temp(),
          id: '',
          qty: 1,
          selection: {},
          note: '',
          seat: 0,
          sent: false,
          giftCard: { cardId: card.id, code: card.code, amount: round2(amount) },
        };
        set({ ticket: { ...s.ticket, items: [...items, li] } });
        const ticketRid = ensureTicket();
        void outbox().insert(ticketRid, 'ticket_items', lineValues(ticketRid, li), {
          temp: li.rid,
          onRefused: (error) => {
            dropLine(li.rid);
            refusedCard(error);
          },
        });
      }
      get().showToast(t('gift.toastLoaded', { amount: money(amount), code: card.code }), 'success');
    },
    payWithGiftCard: () => {
      const s = get();
      const card = s.giftSel === null ? undefined : s.cards[s.giftSel];
      if (card === undefined || s.paying) return;
      if (!s.ticket.items.length) {
        get().showToast(t('toast.addItemsFirst'));
        return;
      }
      // This ticket's card may have been charged: Payment says so, and asks, before anything else pays.
      const saved = s.ticket.rid === undefined ? undefined : outbox().resolve(s.ticket.rid);
      if (s.connected && s.unsure?.anyway !== true && (s.unsure !== null || (saved !== undefined && keptCharge(saved) !== null && keptCharge(saved)?.checked !== true))) {
        toPayment();
        return;
      }
      if (awaitingTotal()) return;
      if (card.status !== 'active') {
        get().showToast(t('gift.toastNotActive'), 'error');
        return;
      }
      // A card cannot pay for the money being put on itself.
      if (s.ticket.items.some((x) => x.giftCard?.cardId === card.id)) {
        get().showToast(t('gift.toastSameCard'), 'error');
        return;
      }
      const rem = remaining(s);
      const amount = round2(Math.min(card.balance, rem));
      if (amount <= 0) {
        get().showToast(t(card.balance <= 0 ? 'gift.toastEmpty' : 'gift.toastNothingDue'), 'error');
        return;
      }
      const split: Split = { method: 'gift_card', amount, reference: card.code };
      const settles = rem - amount <= 0.005;
      const ticketRid = ensureTicket();
      /*
       * The card pays first: its history takes the amount off, under the
       * ticket, and only then is the payment written. A card that holds less
       * than this till thought is said before anything is paid with it.
       */
      const id = deviceKey();
      const at = Date.now();
      const onCard = (kind: 'redeem' | 'refund', key: string, by: number) =>
        outbox().insert(ticketRid, 'gift_card_ledger', { id: key, card_id: dbKey(card.id), kind, amount: by, ticket_id: ticketRid, staff_id: staffKey() }, {
          onRefused: (error) => {
            if (error.code !== 'BALANCE_EXCEEDED' || blank(error.details['balance'])) return refusedCard(error);
            const balance = num(error.details['balance']);
            set((st) => (st.cards[card.id] === undefined ? {} : { cards: { ...st.cards, [card.id]: { ...st.cards[card.id]!, balance } } }));
            get().showToast(t('gift.toastLeft', { amount: money(balance) }), 'error');
          },
        });
      set({ paying: true });
      void onCard('redeem', id, -amount).then(async (taken) => {
        if (taken === null) {
          set({ paying: false });
          return;
        }
        if (!(await savePayment(split, settles))) {
          // The payment was not taken: the card has its money back.
          void onCard('refund', deviceKey(), amount);
          return;
        }
        set((st) => {
          const was = st.cards[card.id];
          const entry: GiftCardEntry = { id, kind: 'redeem', amount: -amount, at };
          return {
            cards: was === undefined ? st.cards : { ...st.cards, [card.id]: { ...was, balance: round2(was.balance - amount) } },
            giftLog: { ...st.giftLog, [card.id]: [entry, ...(st.giftLog[card.id] ?? [])] },
            giftActivity: st.giftSel === card.id ? [entry, ...st.giftActivity] : st.giftActivity,
          };
        });
        const now = get();
        const splits = now.splits.concat([split]);
        get().showToast(t('gift.toastApplied', { amount: money(amount) }), 'success');
        if (settles) void finalize(splits, 0);
        else set({ splits, view: 'payment' });
      });
    },
    // ---- customer display (wave 2) ----
    displayTip: (choice) => {
      if (choice === 'custom') get().openTipPad();
      else set({ tip: choice, tipCustom: '' });
    },
    openTipPad: () => set({ tipPad: '' }),
    tipPadPush: (key) =>
      set((s) => {
        const c = s.tipPad ?? '';
        if (key === 'back') return { tipPad: c.slice(0, -1) };
        if (key === '.') return c.includes('.') ? {} : { tipPad: (c === '' ? '0' : c) + '.' };
        const next = c + key;
        if (next.includes('.') && next.split('.')[1]!.length > 2) return {};
        if (next.replace('.', '').length > 6) return {};
        return { tipPad: next };
      }),
    applyTipPad: () => {
      const v = round2(parseFloat(get().tipPad || '0') || 0);
      set({ tip: 'c', tipCustom: String(v), tipPad: null });
    },
    closeTipPad: () => {
      // With no pad open there is nothing to close — and nothing is written, so no screen is drawn again for it.
      if (get().tipPad !== null) set({ tipPad: null });
    },
    displayContinue: () => {
      if (!get().ticket.items.length) {
        get().showToast(t('display.toastNoItems'));
        return;
      }
      set((s) => ({ display: { ...s.display, step: 'sign' } }));
    },
    displayBack: () => set((s) => ({ display: { ...s.display, step: 'order' } })),
    // A tap is the signature: the device has no drawing surface (the comp's own box).
    displaySign: () => set((s) => ({ display: { ...s.display, signed: !s.display.signed } })),
    displayReceipt: (via) => set((s) => ({ display: { ...s.display, receipt: via } })),
    displayReceiptTo: (to) => set((s) => ({ display: { ...s.display, receiptTo: to } })),
    displayDone: () => {
      const s = get();
      const d = s.display;
      if (!d.signed) return;
      const to = d.receiptTo.trim();
      // Email and text need somewhere to send; the rest need nothing.
      // An email needs somewhere to send; a text goes to the number on file, the rest need nothing.
      if (d.receipt === 'email' && to === '') {
        get().showToast(t('display.needEmail'), 'error');
        return;
      }
      void saveTicket(ensureTicket(), {
        signed_at: new Date().toISOString(),
        receipt_via: d.receipt === '' ? null : d.receipt,
        receipt_to: d.receipt === 'email' ? to : null,
      });
      set({ display: { step: 'order', signed: false, receipt: d.receipt, receiptTo: d.receiptTo } });
      get().showToast(t('display.toastDone'), 'success');
    },

    // ---- pickup (wave 2) ----
    setPickupSheet: (open) => {
      if (open && !get().ticket.items.length) {
        get().showToast(t('toast.addItemsFirst'));
        return;
      }
      set({ pickupSheetOpen: open });
    },
    markPickup: async ({ name, mobile, channel, textsOk = false }) => {
      const cleanName = name.trim();
      const cleanMobile = mobile.trim();
      // Their yes, taken at the till or on the phone: recorded once the customer's row is there.
      const yes = textsOk && boxFor(cleanMobile) !== 'none' && boxFor(cleanMobile) !== 'china';
      const how = channel === 'phone' ? ('phone' as const) : ('in-person' as const);
      if (cleanName === '') return false;
      const s = get();
      // Who collects it is the ticket's customer: the member on it, else the one this number is, else someone new.
      let customerId = s.ticket.customerId;
      if (customerId === undefined && cleanMobile !== '') {
        const digits = cleanMobile.replace(/\D+/g, '');
        const found = await loyalty()
          .search(cleanMobile)
          .catch(() => [] as Member[]);
        const known = [...found, ...Object.values(get().members)].find((m) => (m.mobile ?? '').replace(/\D+/g, '') === digits);
        if (known !== undefined) {
          customerId = known.id;
          set((st) => ({ members: { ...st.members, [known.id]: st.members[known.id] ?? known } }));
        }
      }
      if (customerId === undefined) {
        const rid = outbox().temp();
        const person: Member = { id: rid, memberNo: null, name: cleanName, mobile: cleanMobile === '' ? null : cleanMobile, email: null, joinedAt: Date.now(), points: 0, lifetime: 0, visits: 0 };
        set((st) => ({ members: { ...st.members, [rid]: person } }));
        customerId = rid;
        void outbox().insert('customers', 'customers', { name: person.name, mobile: person.mobile, email: null }, {
          temp: rid,
          onSaved: (row) => {
            const id = String(row['id'] ?? rid);
            set((st) => {
              const { [rid]: was, ...members } = st.members;
              return {
                members: { ...members, [id]: { ...(was ?? person), id } },
                ticket: st.ticket.customerId === rid ? { ...st.ticket, customerId: id } : st.ticket,
                pickups: st.pickups.map((p) => (p.customerId === rid ? { ...p, customerId: id } : p)),
              };
            });
            if (yes) void get().recordTextAnswer({ kind: 'customer', id }, { state: 'yes', how });
          },
          onRefused: refused,
        });
      } else if (yes && samePhone(get().members[customerId]?.mobile, cleanMobile)) {
        // A customer already on file, for the number on their row: the yes is for that number only.
        void get().recordTextAnswer({ kind: 'customer', id: customerId }, { state: 'yes', how });
      }
      const now = get();
      const ticketRid = ensureTicket();
      const number = now.ticket.number;
      set((st) => ({
        ticket: { ...st.ticket, customerId, pickup: channel },
        pickupSheetOpen: false,
        pickups: [
          ...st.pickups.filter((p) => p.rid !== ticketRid),
          {
            rid: ticketRid,
            number,
            name: cleanName,
            mobile: cleanMobile === '' ? null : cleanMobile,
            customerId,
            channel,
            stage: 'queued',
            placedAt: Date.now(),
            readyAt: null,
            notifiedAt: null,
            items: [],
          },
        ],
      }));
      // The code is the ticket's number — Adminium's, so it waits for it when the ticket is new.
      const numbered = outbox().resolve(ticketRid) !== undefined;
      void saveTicket(ticketRid, { customer_id: dbKey(customerId), channel, pickup_stage: 'queued', ...(numbered ? { pickup_code: String(number) } : {}) });
      get().showToast(t('pickup.toastQueued', { n: number, name: cleanName }), 'success');
      return true;
    },
    advancePickup: (rid) => {
      const order = get().pickups.find((p) => p.rid === rid);
      if (order === undefined) return;
      const at = new Date().toISOString();
      if (order.stage === 'queued') {
        set((st) => ({ pickups: st.pickups.map((p) => (p.rid === rid ? { ...p, stage: 'making' } : p)) }));
        void saveTicket(rid, { pickup_stage: 'making' });
      } else if (order.stage === 'making') {
        set((st) => ({ pickups: st.pickups.map((p) => (p.rid === rid ? { ...p, stage: 'ready', readyAt: Date.now() } : p)) }));
        void saveTicket(rid, { pickup_stage: 'ready', ready_at: at });
        get().showToast(t('pickup.toastReady', { n: order.number }), 'success');
      } else {
        set((st) => ({ pickups: st.pickups.filter((p) => p.rid !== rid) }));
        void saveTicket(rid, { pickup_stage: 'collected' });
        get().showToast(t('pickup.toastHanded', { n: order.number }), 'success');
      }
    },
    notifyPickup: async (rid) => {
      const order = get().pickups.find((p) => p.rid === rid);
      if (order === undefined || order.stage !== 'ready') return null;
      // Whose number: the ticket's customer. The till sends nothing without one.
      const customerId = order.customerId ?? (get().ticket.rid === rid ? get().ticket.customerId : get().held.find((h) => h.rid === rid)?.customerId);
      const outcome = await sendText(rid, `pickup:${rid}`, 'pickup_ready', {
        ticket_id: rid,
        ...(customerId === undefined ? {} : { customer_id: dbKey(customerId) }),
      }, { phone: order.mobile }, customerId === undefined);
      // Told only once it really went: the card says so, and the ticket keeps when.
      if (outcome === 'sent') {
        set((st) => ({ pickups: st.pickups.map((p) => (p.rid === rid ? { ...p, notifiedAt: Date.now() } : p)) }));
        void saveTicket(rid, { notified_at: new Date().toISOString() });
        get().showToast(t('pickup.toastNotified', { name: order.name || String(order.number) }), 'success');
      }
      return outcome;
    },
    messageBooking: async (id) => {
      const r = get().reservations.find((x) => x.id === id);
      if (r === undefined) return null;
      // The number typed on the booking (`outbox.recipient.textPhone`), judged for that number.
      return sendText(`resv:${id}`, `booking:${id}`, 'table_reminder', { reservation_id: dbKey(id) }, { phone: r.mobile }, r.mobile === null || r.mobile.trim() === '');
    },
    loadTextsReady: async () => {
      const ready = await textLog().ready().catch(() => false);
      set({ textsReady: ready });
      return ready;
    },
    readStanding: async (who) => {
      const standing = await textLog().standing(personOf(who)).catch(() => null);
      set((st) => ({ textStandings: { ...st.textStandings, [whoKey(who)]: standing } }));
      return standing;
    },
    recordTextAnswer: async (who, answer) => {
      const tag = locale();
      const done = await textLog()
        .record(personOf(who), { ...answer, wording: { text: wordingOf(t('guest.textsLabel'), t('guest.textsSub'), tag), version: `v${String(TEXT_WORDING_VERSION)} ${tag}` } })
        .catch(() => false);
      if (done) void get().readStanding(who);
      return done;
    },
    receiptPhone: (sale) => {
      const s = get();
      const who = receiptWho(sale);
      if (who === null || s.textsReady !== true) return null;
      const standing = s.textStandings[whoKey(who)];
      return standing?.state === 'yes' ? (standing.masked ?? '') : null;
    },
  };

  /** The row Adminium reads a person's standing from, with the number the till holds for them (the demo decides on it). */
  function personOf(who: TextWho): TextPerson {
    return { table: who.kind === 'customer' ? 'customers' : 'reservations', row: String(outbox().resolve(who.id) ?? who.id), phone: phoneOf(who) };
  }
  function phoneOf(who: TextWho): string | null {
    const s = get();
    if (who.kind === 'customer') return s.members[who.id]?.mobile ?? s.pickups.find((p) => p.customerId === who.id)?.mobile ?? null;
    return s.reservations.find((r) => r.id === who.id)?.mobile ?? null;
  }

  /**
   * One text, start to end: the row in the outbox — queued behind what it is
   * about, so a ticket still on its way is saved first, and offline it waits
   * with them — then its result, read until it settles. A text already going,
   * gone, or unknown is never asked for again from here.
   */
  async function sendText(queue: string, about: string, kind: 'pickup_ready' | 'table_reminder' | 'receipt_text', links: SinkRow, facts: TextFacts, nobody = false): Promise<TextOutcome | null> {
    if (!maySendAgain(get().texts[about])) return null;
    const mark = (outcome: TextOutcome) => set((st) => ({ texts: { ...st.texts, [about]: outcome } }));
    // Nobody on file to text: said at once, with nothing written. A customer whose number this till has not read is Adminium's to find.
    if (nobody) {
      mark('no-number');
      return 'no-number';
    }
    mark('sending');
    const id = deviceKey();
    let refusedWrite = false;
    // No `language`: a text goes in the guest's language when Adminium knows it, else the business's — never the cashier's.
    void outbox().insert(queue, 'messages', { id, kind, status: 'queued', ...links }, {
      onRefused: (error) => {
        refusedWrite = true;
        refused(error);
      },
    });
    textLog().queued(id, facts);
    const outcome = await follow(async () => (refusedWrite ? { status: 'failed', error: null } : textLog().read(id)));
    mark(outcome);
    return outcome;
  }

  // ---- charge helpers (need get/set closure) ----
  function applyCash() {
    const s = get();
    if (s.paying || awaitingTotal()) return;
    const rem = remaining(s);
    const tend = parseFloat(s.cash || '0') || 0;
    if (tend <= 0) {
      get().showToast(t('toast.enterCash'));
      return;
    }
    const target = chargeTarget(s);
    let applied: number;
    let change: number;
    if (s.splitMode === 'none') {
      applied = Math.min(tend, rem);
      change = tend > rem ? tend - rem : 0;
    } else {
      if (tend < target - 0.005) {
        get().showToast(t('toast.underShare', { amount: money(target) }), 'error');
        return;
      }
      applied = target;
      change = tend - target;
    }
    const split: Split = { method: 'cash', amount: applied, tendered: tend, change };
    const settles = rem - applied <= 0.005;
    void savePayment(split, settles).then((ok) => {
      if (ok) settleCash(split, settles, rem, applied, change);
    });
  }
  function settleCash(split: Split, settles: boolean, rem: number, applied: number, change: number) {
    const s = get();
    const splits = s.splits.concat([split]);
    if (settles) {
      void finalize(splits, change);
    } else {
      set({ splits, cash: '', ...clearAmountSplit(s) });
      get().showToast(t('toast.paidPartial', { amount: money(applied), rem: money(rem - applied) }), 'success');
    }
  }
  /*
   * The card reader is faked with two chained timers. They outlive the screen:
   * start a charge, tap away to the register or the kitchen while it "reads",
   * and 2.3s later the sale finalised anyway and yanked the view to the
   * receipt. Each callback re-checks that the payment screen is still up and
   * still on Card before it does anything — a guard rather than a cancel,
   * because several screens navigate with `usePos.setState` directly and would
   * bypass any action-level cleanup.
   */
  function stillPaying(): boolean {
    return get().view === 'payment' && get().payMethod === 'card';
  }

  function runCard() {
    if (get().card === 'reading' || get().card === 'approved' || awaitingTotal()) return;
    set({ card: 'reading' });
    clearTimeout(ctTimer);
    ctTimer = setTimeout(() => {
      if (!stillPaying()) return;
      if (get().declined) {
        set({ card: 'declined' });
        get().showToast(t('toast.cardDeclined'), 'error');
      } else {
        set({ card: 'approved' });
        clearTimeout(ct2Timer);
        ct2Timer = setTimeout(() => {
          if (!stillPaying()) return;
          if (awaitingTotal()) {
            set({ card: 'waiting' });
            return;
          }
          const st = get();
          const rem = remaining(st);
          const amt = Math.min(chargeTarget(st), rem);
          const split: Split = { method: 'card', amount: amt };
          const settles = rem - amt <= 0.005;
          void savePayment(split, settles).then((ok) => {
            if (!ok) {
              set({ card: 'waiting' });
              return;
            }
            const now = get();
            const splits = now.splits.concat([split]);
            if (settles) void finalize(splits, 0);
            else {
              set({ splits, card: 'waiting', ...clearAmountSplit(now) });
              get().showToast(t('toast.cardSharePaid', { rem: money(rem - amt) }), 'success');
            }
          });
        }, 850);
      }
    }, 1500);
  }
  function applyQr() {
    const st = get();
    if (st.paying || awaitingTotal()) return;
    const rem = remaining(st);
    const amt = Math.min(chargeTarget(st), rem);
    const split: Split = { method: 'qr', amount: amt };
    const settles = rem - amt <= 0.005;
    void savePayment(split, settles).then((ok) => {
      if (!ok) return;
      const now = get();
      const splits = now.splits.concat([split]);
      if (settles) void finalize(splits, 0);
      else {
        set({ splits, ...clearAmountSplit(now) });
        get().showToast(t('toast.walletSharePaid', { rem: money(rem - amt) }), 'success');
      }
    });
  }
});

/*
 * THE TICKET'S FIGURES FOLLOW ITS QUEUE. While a change to the ticket on the
 * register is unsaved, Adminium's figures for it are out of date, so they are
 * dropped and the screens show the till's estimate, labelled. When the last
 * pending write of its queue is saved, the ticket is read once and the
 * server's figures are back. Offline the queue never empties, and the label
 * stays.
 */
function followTicket(): void {
  const s = usePos.getState();
  const rid = s.ticket.rid;
  const busy = rid !== undefined && outbox().pendingIn(rid) > 0;
  if (busy) {
    if (!s.ticketBusy || s.ticket.server !== undefined) usePos.setState((st) => ({ ticketBusy: true, ticket: withoutServer(st.ticket) }));
  } else if (s.ticketBusy) {
    usePos.setState({ ticketBusy: false });
    void s.refreshTicket(rid);
  }
}

// The offline chip and the sign-in notice follow the outbox, across a sink swap.
watchOutbox((sync) => {
  usePos.setState({ sync });
  followTicket();
});

/*
 * WHO THE TICKET'S GUEST IS TO OFFERS is asked whenever the ticket on the
 * register names another guest — chosen, resumed, taken for pickup, or there
 * since before the points moved — and when a connection is back.
 */
usePos.subscribe((st, was) => {
  if (pointsState(st) !== 3) return;
  const back = isOffline(was) && !isOffline(st);
  const same = pointsState(was) === 3 && st.connected === was.connected && st.ticket.customerId === was.ticket.customerId && st.ticket.rid === was.ticket.rid && !back;
  if (same || !st.connected || (st.ticket.customerId === undefined && st.ticket.pointsMember === undefined)) return;
  void st.followGuest();
});

// What was still to come off a reader when the page was closed, or the line went down, is asked for again.
usePos.subscribe((st, was) => {
  if (st.connected && (!was.connected || (isOffline(was) && !isOffline(st)))) st.keepTakingOff();
});

// Payment opened, or another ticket is on it: a charge of that ticket whose end the till has not seen is asked about.
usePos.subscribe((st, was) => {
  const moved = st.ticket.rid !== was.ticket.rid;
  if (st.unsure !== null && st.unsure.rid !== st.ticket.rid) usePos.setState({ unsure: null, unsureWay: null });
  // The charge ended while the cashier was being asked about it: there is nothing to answer any more.
  else if (st.unsureWay !== null && st.unsure === null && (st.charge === null || !chargeRunning(st.charge) || st.charge.phase === 'recording' || st.charge.phase === 'approved')) usePos.setState({ unsureWay: null });
  if (st.view === 'payment' && st.connected && (was.view !== 'payment' || moved || !was.connected)) st.watchCharge();
});

// Another ticket came to the register: its own queue is the one to follow, and its figures are read.
let followed: string | undefined;
usePos.subscribe((st, was) => {
  if (st.ticket.rid !== followed) {
    /*
     * WHAT WAS TYPED OR ASKED FOR ONE TICKET IS NOT THE NEXT ONE'S. A gift
     * card checked at Pay holds its whole code, and the answer to "what does
     * it cover" — left behind, one tap would spend that customer's card on
     * somebody else's ticket. So whichever way a ticket leaves the register
     * (paid, held, recalled, carried over, a new order), these go with it.
     */
    const left = followed;
    followed = st.ticket.rid;
    const stale: Partial<PosState> = {};
    if (st.cardPay !== null) stale.cardPay = null;
    if (st.cardPayWords !== null) stale.cardPayWords = null;
    if (st.cardAsked !== null) stale.cardAsked = null;
    if (st.codeAsk !== null) stale.codeAsk = null;
    // A ticket's first line gives it its key: that is the same ticket, and what is typed on it stays.
    if (left !== undefined) {
      if (st.cardDraft !== '') stale.cardDraft = '';
      if (st.codeDraft !== '') stale.codeDraft = '';
      if (st.codeRefused !== null) stale.codeRefused = null;
      if (st.codeSaid !== null) stale.codeSaid = null;
    }
    if (Object.keys(stale).length > 0) usePos.setState(stale);
    const busy = followed !== undefined && outbox().pendingIn(followed) > 0;
    if (busy !== st.ticketBusy) usePos.setState({ ticketBusy: busy });
    if (!busy && st.ticket.server === undefined) void st.refreshTicket(followed);
    return;
  }
  // Never Adminium's figures beside an unsaved change, whichever action wrote the ticket last.
  if (st.ticketBusy && st.ticket.server !== undefined) usePos.setState({ ticket: withoutServer(st.ticket) });
  // The ticket was put back from a fresh read of the till (another till changed it): its figures are read again.
  else if (!st.ticketBusy && st.ticket.server === undefined && was.ticket.server !== undefined && !was.ticketBusy) void st.refreshTicket(followed);
});

export { curStaffOf, pointsState, ticketBrings };
/*
 * The seed re-export that used to stand here — `SHIFT`, `STAFF`, `TABLES`
 * forwarded straight out of `data/demo.ts` — is gone. Nothing imported it any
 * more, and while it stood it was a second door into the seed that the seam
 * could not close: a connected till would have served the demo's shift totals
 * and the demo's floor plan to anybody who took this route instead.
 */
