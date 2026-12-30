/**
 * TAKING A CARD THROUGH ADMINIUM, AND A PAY LINK, AT THE TILL.
 *
 * Three ways a card is taken, each on its own condition:
 *
 *   a card reader      paired in Adminium and chosen for this till (Till
 *                      settings). The till asks Adminium to put what is due on
 *                      the reader; Adminium drives the reader and writes the
 *                      payment into the till's `payments` table — what the
 *                      reader took, its tip beside it. The till follows the
 *                      charge every second and, once the payment is there,
 *                      goes on as after any other payment.
 *   a standalone terminal
 *                      the card is taken on the shop's own terminal, and the
 *                      cashier records it with the approval code and the last
 *                      four from the slip. Nothing is sent anywhere.
 *   the demo           today's animation (the demo build only).
 *
 * The QR tab shows the ticket's pay link while guests can pay online (the
 * server is on the internet and a payment service is live); the guest pays
 * on their phone, Adminium writes the payment, and the till sees it arrive.
 * Otherwise the QR tab marks the ticket paid by hand, as it always has.
 *
 * A reader collects its own tip, and a pay link carries what is due and no
 * tip: while either is in use the till's tip is set aside (and given back if
 * the cashier turns to another way).
 *
 * NOTHING HERE IS GIVEN UP BLIND. A charge whose answer is lost is followed
 * until Adminium says how it ended; a cancel that loses the race to the card
 * is a payment, and recorded as one. A charge that is still open when the page
 * is loaded anew, or when its ticket comes back, is shown again and followed.
 * While its end is not known the money is taken another way only after the
 * same question (below); once Cancel was pressed, nobody is kept waiting.
 *
 * WHEN NOBODY KNOWS WHETHER THE CARD WAS CHARGED (`unsure`): Adminium says so
 * when the payment service never answered. Somebody who manages payments looks
 * there and marks the charge as checked in Adminium; until then Adminium puts
 * no other charge of that ticket on a reader. The till says it, keeps it
 * through a reload, and takes the money another way only after the cashier
 * confirmed that the guest may pay twice. A payment that turns up late is the
 * ticket's payment, and closes it as any other. Once Adminium says that the
 * charge was marked as checked, the ticket is paid as usual, unasked.
 *
 * AN AMOUNT GIVEN UP COMES OFF THE READER, however long that takes. The
 * request may be lost, and an amount Adminium was never asked to take off stays
 * there, its ticket paid or not: so the request is kept on the device and
 * repeated until Adminium answers, also after the ticket was closed and after a
 * reload. Until it is off, the till says what is on the
 * reader; a card charged after all is said as money to give back.
 *
 * BEFORE ANYTHING IS OFFERED AGAIN THE TICKET IS READ: somebody may have
 * written the payment down by hand. With nothing due it closes on the payments
 * that are on it, and no payment is made up to close it.
 */
import { t } from '../i18n/ambient';
import { desk } from '../data/desk';
import { payDesk } from '../data/payDesk';
import { approvalOf, chargeKept, forgetCharge, keepCharge, keepToTakeOff, keptCharge, slipErrors, splitOf, toTakeOff, usableReaders, type ChargeView, type KeptCharge, type PayLink, type TillReader, type ToTakeOff } from '../data/payments';
import { asSinkError, type RowId, type SinkRow } from '../data/sink';
import type { PayMethod, Split } from '../data/types';
import { chargeTarget, money, remaining, round2 } from './calc';
import { outbox } from './writes';
import type { PosState } from './store';

/** Where a charge on the reader stands, as the card tab shows it. */
export type ReaderPhase = 'sending' | 'on_reader' | 'recording' | 'approved' | 'declined' | 'cancelled' | 'offline' | 'nonet' | 'busy' | 'failed';

export interface ReaderRun {
  phase: ReaderPhase;
  attemptId: string | null;
  readerId: string;
  label: string;
  /** What was asked of the card, tip apart. */
  amount: number;
  tip: number | null;
  paidWith: string | null;
  last4: string | null;
  /** The cancel came after the card was approved: the payment stands. */
  race: boolean;
  /** The payment of a charge that had been without an answer turned up. */
  late?: boolean;
  cancelling: boolean;
  /** Cancel was pressed: from then on the cashier may leave, or take the money another way. */
  givenUp?: boolean;
  /** Still open when Payment was opened again: the page was loaded anew, or another ticket was on the register meanwhile. */
  again?: boolean;
  /** The ticket it is for. */
  rid: string;
  seq: number;
}

/** A charge of the ticket on the register whose card may have been charged: nobody knows yet, or the payment is not written down. */
export interface Unsure {
  /** The ticket, as the till and as the database name it. */
  rid: string;
  id: RowId;
  reader: string;
  /** Adminium is being asked whether it was marked as checked. */
  asking: boolean;
  /** It was asked, and nobody had marked it yet. */
  notYet: boolean;
  /** The cashier confirmed taking the money another way. */
  anyway: boolean;
  /** Adminium goes on asking for the answer: nobody has to look yet. */
  open?: boolean;
  /** The card was charged, and the payment is not on the ticket. */
  taken?: boolean;
}

/** Another way to take the money: a tab, a standalone terminal on the card tab, or the reader once more. */
export type AnotherWay = PayMethod | 'terminal' | 'reader';

/** Where the ticket's pay link stands, as the QR tab shows it. */
export type LinkPhase = 'making' | 'waiting' | 'closing' | 'paid' | 'closed' | 'expired' | 'failed';

export interface LinkRun {
  phase: LinkPhase;
  link: PayLink | null;
  /** What the link asks: the ticket's balance, no tip. */
  amount: number;
  /** What arrived through it. */
  paid: number;
  rid: string;
  /** Why no link could be made, in the till's words. */
  words: string | null;
  seq: number;
}

/** What is typed from a standalone terminal's slip. */
export interface Slip {
  code: string;
  last4: string;
  /** Record was pressed: the fields say what is wrong with them. */
  tried: boolean;
  busy: boolean;
  done: { amount: number; last4: string } | null;
}

export const EMPTY_SLIP: Slip = { code: '', last4: '', tried: false, busy: false, done: null };

/** What the store lends this module: its own doors, so a payment here is saved and settled as every other. */
export interface TillPayCtx {
  get: () => PosState;
  set: (partial: Partial<PosState> | ((s: PosState) => Partial<PosState>)) => void;
  /** Save one payment the till took itself (the slip's approval code and last four in `extra`). */
  savePayment: (split: Split, settles: boolean, extra?: SinkRow) => Promise<boolean>;
  /** A payment is in: add it to the ticket's, and close the ticket when it settles it. `tipless`: no tip of the till's rides on it. */
  took: (split: Split, settles: boolean, tipless: boolean, left?: number, already?: boolean) => void;
  /** Nothing is due any more: close the ticket on the payments that are on it (`tip`: what they carry beside a reader's). */
  settle: (splits: Split[], tip: number, already: boolean) => void;
  /** Set the till's tip aside, or give it back, as the way chosen now asks. */
  alignTip: () => void;
  refreshTicket: (rid?: string) => Promise<void>;
  awaitingTotal: () => boolean;
  offline: () => boolean;
}

/** How often a charge and a pay link are asked about, and how long a result stays on screen (shortened by tests). */
export const TIMING = { poll: 1_000, linkPoll: 2_000, latePoll: 10_000, shown: 1_400, cancelWait: 30_000, cancelAnswer: 5_000, offPoll: 3_000, offLate: 60_000 };
/** How many times a payment Adminium says it took is looked for in the till's table, a poll apart. */
const RECORD_WAIT = 60;
/** The same for a charge nobody waits for any more. */
const LATE_WAIT = 8;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
let seq = 0;

// ── which way the card and QR tabs work ─────────────────────────────────────

/** The reader this till takes cards on now: chosen here, paired, and usable while payments are on (or rehearsed). */
export function tillReader(s: Pick<PosState, 'payments' | 'readers' | 'readerId' | 'connected'>): TillReader | null {
  if (!s.connected || s.readerId === null || s.readers === null) return null;
  return usableReaders(s.readers, s.payments).find((reader) => reader.id === s.readerId) ?? null;
}

/** The card tab: today's animation where there is no server (the demo), the till's reader, or a standalone terminal. */
export function cardPanel(s: Pick<PosState, 'payments' | 'readers' | 'readerId' | 'connected' | 'cardWay'>): 'demo' | 'reader' | 'terminal' {
  if (!s.connected) return 'demo';
  return tillReader(s) !== null && s.cardWay === 'reader' ? 'reader' : 'terminal';
}

/** The QR tab: the ticket's pay link while guests can pay online, else marked paid by hand as today. */
export function qrPanel(s: Pick<PosState, 'payments' | 'connected'>): 'link' | 'mark' {
  return s.connected && s.payments.online ? 'link' : 'mark';
}

/** The till's tip is set aside while a reader or a pay link takes the payment. */
export function setTipAside(ctx: Pick<TillPayCtx, 'get' | 'set'>): void {
  const s = ctx.get();
  if (s.tipBefore !== null) return;
  ctx.set({ tipBefore: { tip: s.tip, tipCustom: s.tipCustom }, tip: 'c', tipCustom: '' });
}

/** And given back when the cashier turns to another way. */
export function giveTipBack(ctx: Pick<TillPayCtx, 'get' | 'set'>): void {
  const was = ctx.get().tipBefore;
  if (was === null) return;
  ctx.set({ tipBefore: null, tip: was.tip, tipCustom: was.tipCustom });
}

/** Whether a charge is on its way: the reader holds the amount, or its payment is being read. */
export const chargeRunning = (run: ReaderRun | null): boolean =>
  run !== null && (run.phase === 'sending' || run.phase === 'on_reader' || run.phase === 'recording' || run.phase === 'approved' || ((run.phase === 'offline' || run.phase === 'nonet') && run.attemptId !== null));

/** A charge the cashier may turn away from: its answer is overdue. Any other is taken off the reader first. */
export const mayTurnAway = (run: ReaderRun | null): boolean =>
  run !== null && chargeRunning(run) && run.phase !== 'recording' && run.phase !== 'approved' && (run.givenUp === true || run.again === true || run.phase === 'offline' || run.phase === 'nonet');

/** The ticket's key on the server, once every change to it is saved. */
function savedTicket(s: PosState): { rid: string; id: RowId } | null {
  const rid = s.ticket.rid;
  if (rid === undefined || outbox().pendingIn(rid) > 0) return null;
  const id = outbox().resolve(rid);
  return id === undefined ? null : { rid, id };
}

// ── the reader ──────────────────────────────────────────────────────────────

const updateRun = (ctx: TillPayCtx, mine: number, patch: Partial<ReaderRun>) =>
  ctx.set((s) => (s.charge !== null && s.charge.seq === mine ? { charge: { ...s.charge, ...patch } } : {}));
const current = (ctx: TillPayCtx, mine: number): ReaderRun | null => {
  const run = ctx.get().charge;
  return run !== null && run.seq === mine ? run : null;
};

/** Whether the reader is off the network, read again from Adminium (and kept for the settings screen). */
async function readerOff(ctx: TillPayCtx, readerId: string): Promise<boolean> {
  const pd = payDesk();
  if (pd === null) return false;
  try {
    const readers = await pd.readers();
    ctx.set({ readers });
    return readers.find((reader) => reader.id === readerId)?.online === false;
  } catch {
    return false;
  }
}

/** Charge what is due (or this part of it) on the till's reader. */
export async function chargeReader(ctx: TillPayCtx): Promise<void> {
  const s = ctx.get();
  const pd = payDesk();
  const reader = tillReader(s);
  if (pd === null || reader === null || chargeRunning(s.charge) || s.paying) return;
  const mine = ++seq;
  const base: ReaderRun = { phase: 'sending', attemptId: null, readerId: reader.id, label: reader.label, amount: 0, tip: null, paidWith: null, last4: null, race: false, cancelling: false, rid: s.ticket.rid ?? '', seq: mine };
  if (ctx.offline()) {
    // With a charge that nobody knows the end of, no other way is offered in its place.
    if (s.unsure !== null) s.showToast(t('unsure.didNot'), 'error');
    else ctx.set({ charge: { ...base, phase: 'nonet' } });
    return;
  }
  if (ctx.awaitingTotal()) return;
  const saved = savedTicket(s);
  if (saved === null) {
    // The ticket's last change is still on its way: the charge waits for it.
    ctx.set({ charge: null });
    s.showToast(t('toast.totalComing'));
    return;
  }
  const rem = remaining(s);
  const amount = round2(Math.min(chargeTarget(s), rem));
  if (amount <= 0) return;
  const whole = amount >= rem - 0.005;
  ctx.set({ charge: { ...base, amount, rid: saved.rid } });
  // Known before it is sent: a page loaded anew in the middle must not forget that the amount may be on the reader.
  const earlier = keptCharge(saved.id);
  const first = earlier === null || earlier.checked === true;
  if (first) keepCharge(saved.id, { attemptId: null, reader: reader.label, unanswered: false });
  const notSent = () => {
    if (earlier === null) forgetCharge(saved.id);
    else if (first) keepCharge(saved.id, earlier);
  };
  // The cashier wants it on the reader now: nothing of this ticket is to come off any more.
  dropToTakeOff((one) => one.ticket === String(saved.id) && one.state === 'on');
  sending.add(String(saved.id));
  let view: ChargeView;
  try {
    view = await pd.charge(saved.id, reader.id, whole ? null : amount.toFixed(2));
  } catch (raw) {
    sending.delete(String(saved.id));
    const error = asSinkError(raw);
    const reason = error.details['reason'];
    const unsure = ctx.get().unsure;
    // Refused, so not on the reader; without a word it may be, and is asked about by its ticket.
    if (reason !== undefined) dropToTakeOff((one) => one.ticket === String(saved.id) && one.attemptId === null);
    void keepTakingOff(ctx);
    if (reason === 'reader-busy' && error.details['unanswered'] === true) {
      // An earlier charge of this ticket has no answer yet, whichever till sent it: not the one that was checked.
      if (first) forgetCharge(saved.id);
      leaveUnsure(ctx, saved, { attemptId: first ? null : earlier.attemptId, reader: reader.label }, { notYet: unsure !== null });
      return;
    }
    // More than is due: somebody paid meanwhile. The ticket says how much is left, if anything.
    if (reason === 'amount') {
      const now = await readBack(ctx, saved);
      if (now !== null) {
        if (now === 'closed') return;
        if (unsure === null) notSent();
        else if (ctx.get().unsure !== null) ctx.set({ unsure: { ...unsure, asking: false } });
        if (current(ctx, mine) !== null) ctx.set({ charge: null });
        ctx.get().showToast(t('toast.stillOwing', { amount: money(now) }), 'error');
        return;
      }
    }
    // Any other reader-busy comes after that question: nothing of this ticket is open any more. It says nothing
    // of a card that was charged already, nor of a charge that came with another ticket.
    if (unsure !== null && reason === 'reader-busy' && earlier?.taken !== true && earlier?.moved !== true) settledUnsure(ctx, saved.id);
    else if (unsure !== null) {
      // Not asked, or no answer: the card may have been charged still.
      ctx.set({ charge: null, unsure: { ...unsure, asking: false } });
      ctx.get().showToast(t('unsure.didNot'), 'error');
      return;
    }
    // Sent, and no word came back: the amount may be on the reader all the same.
    else if (reason === undefined && (error.status === 0 || error.status >= 500)) {
      if (current(ctx, mine) !== null) leaveUnsure(ctx, saved, { attemptId: null, reader: reader.label }, { open: true });
      return;
    } else notSent();
    updateRun(ctx, mine, { phase: error.status === 0 || reason === 'network-off' ? 'nonet' : reason === 'reader-busy' ? 'busy' : reason === 'reader-offline' ? 'offline' : 'failed' });
    return;
  }
  sending.delete(String(saved.id));
  // Taken by the reader: nothing else is on it.
  dropToTakeOff((one) => one.readerId === reader.id && one.attemptId === null && one.ticket !== String(saved.id));
  publishToTakeOff(ctx);
  if (current(ctx, mine) === null) {
    // The cashier turned to something else while it was being sent: known, and off the reader again if they gave it up.
    if (keptCharge(saved.id) !== null) keepCharge(saved.id, { attemptId: view.attemptId, reader: reader.label, unanswered: false });
    if (nameToTakeOff(String(saved.id), view.attemptId)) void keepTakingOff(ctx);
    return;
  }
  // Taken by Adminium: whatever was open before was looked at.
  settledUnsure(ctx, saved.id);
  keepCharge(saved.id, { attemptId: view.attemptId, reader: reader.label, unanswered: false });
  updateRun(ctx, mine, { attemptId: view.attemptId, amount: view.amount });
  if (current(ctx, mine)?.givenUp === true) void cancelReader(ctx);
  await follow(ctx, mine, view, rem);
}

/** Tickets whose charge is being sent: it gets its name from that answer. */
const sending = new Set<string>();

/** Follow a charge until Adminium says how it ended. `rem`: what was due when it was sent; null when the ticket has to say. */
async function follow(ctx: TillPayCtx, mine: number, first: ChargeView, rem: number | null): Promise<void> {
  const pd = payDesk();
  if (pd === null) return;
  let view = first;
  let unreached = false;
  for (let tick = 0; ; tick += 1) {
    const run = current(ctx, mine);
    if (run === null || run.attemptId === null) return;
    if (view.state === 'paid') return recorded(ctx, mine, view, rem);
    // The cashier's cancel was answered: taken off the reader, nothing taken.
    if (run.phase === 'cancelled') return;
    if (view.state === 'unanswered') {
      const id = outbox().resolve(run.rid);
      if (id === undefined) return;
      if (view.checked === true) {
        // Somebody looked, and may have written the payment down: the ticket is read before anything is offered.
        const due = await readBack(ctx, { rid: run.rid, id });
        if (due === 'closed' || current(ctx, mine) === null) return;
        if (due === null) return leaveUnsure(ctx, { rid: run.rid, id }, { attemptId: run.attemptId, reader: run.label });
        keepChecked(id, { attemptId: run.attemptId, reader: run.label });
        ctx.set({ charge: null });
        return void watchCharge(ctx);
      }
      return leaveUnsure(ctx, { rid: run.rid, id }, { attemptId: run.attemptId, reader: run.label });
    }
    if (view.state === 'declined' || view.state === 'cancelled' || view.state === 'failed') forget(run.rid);
    if (view.state === 'declined') return updateRun(ctx, mine, { phase: 'declined', cancelling: false });
    if (view.state === 'cancelled') return updateRun(ctx, mine, { phase: 'cancelled', cancelling: false });
    if (view.state === 'failed') {
      // Refused at the reader: off the network, or anything else.
      return updateRun(ctx, mine, { phase: (await readerOff(ctx, run.readerId)) ? 'offline' : 'failed', cancelling: false });
    }
    // Still on its way. The reader's own state is read now and then: off the network, the cashier is told.
    const off = tick % 5 === 4 ? await readerOff(ctx, run.readerId) : run.phase === 'offline';
    if (current(ctx, mine) === null) return;
    // `processing` (the card is being read) is drawn as the charge on the reader: readers seldom say it.
    updateRun(ctx, mine, { phase: unreached ? 'nonet' : off ? 'offline' : view.state === 'sending' ? 'sending' : 'on_reader' });
    await sleep(TIMING.poll);
    if (current(ctx, mine) === null) return;
    try {
      view = await pd.charged(run.attemptId);
      unreached = false;
    } catch (raw) {
      // No answer: the charge is still where it was. Followed again, never ended blind.
      unreached = asSinkError(raw).status === 0;
    }
  }
}

/** The payment of this charge in the till's table, on this ticket; asked for a few times, a poll apart. */
async function written(id: RowId, attemptId: string, times: number): Promise<SinkRow | undefined> {
  const d = desk();
  for (let i = 0; i < times && d !== null; i += 1) {
    if (i > 0) await sleep(TIMING.poll);
    try {
      const row = (await d.rows('payments', { column: 'payment_ref', op: 'eq', value: attemptId }, 1))[0];
      // On the ticket this one was merged from, it is no payment of this ticket.
      if (row !== undefined) return String(row['ticket_id']) === String(id) ? row : undefined;
    } catch {
      // asked again
    }
  }
  return undefined;
}

/** The reader took it: wait for the payment in the till's table, show it, and go on. */
async function recorded(ctx: TillPayCtx, mine: number, view: ChargeView, rem: number | null): Promise<void> {
  // What the card was, as the reader said it ("Visa ••4242"); the recorded row says the same once it is in.
  const told = view.brand !== null && view.last4 !== null ? `${view.brand} ••${view.last4}` : null;
  updateRun(ctx, mine, { phase: 'recording', amount: view.amount, tip: view.tip, last4: view.last4, paidWith: told, cancelling: false });
  const before = current(ctx, mine);
  const id = before === null ? undefined : outbox().resolve(before.rid);
  const row = id === undefined ? undefined : await written(id, view.attemptId, view.unwritten === true ? 1 : RECORD_WAIT);
  const run = current(ctx, mine);
  if (run === null) return;
  // Charged, and not on the ticket: said, and never taken for a payment of it.
  if (row === undefined && id !== undefined) return leaveUnsure(ctx, { rid: run.rid, id }, { attemptId: view.attemptId, reader: run.label }, { taken: true });
  forget(run.rid);
  if (onTicket(ctx, row)) {
    // Read back with the ticket already (a reload): it is there once.
    ctx.set({ charge: null });
    void ctx.refreshTicket(run.rid);
    return;
  }
  const tip = view.tip ?? 0;
  const paidWith = told ?? (row !== undefined && typeof row['paid_with'] === 'string' && row['paid_with'] !== '' ? row['paid_with'] : null);
  const last4 = row !== undefined && typeof row['payment_last4'] === 'string' && row['payment_last4'] !== '' ? row['payment_last4'] : view.last4;
  updateRun(ctx, mine, { phase: 'approved', paidWith, last4 });
  const split = readerSplit(row, view.amount, tip, run.label, paidWith, last4);
  const [now] = await Promise.all([rem === null && id !== undefined ? ticketNow(id) : null, sleep(TIMING.shown)]);
  // A ticket that left the register meanwhile keeps its payment; the till shows it when the ticket is back.
  if (current(ctx, mine) === null) return;
  if (ctx.get().ticket.rid !== run.rid) {
    ctx.set({ charge: null });
    return;
  }
  if (now !== null) bringPayments(ctx, now.rows, row);
  const left = rem === null ? (now?.due ?? round2(remaining(ctx.get()) - view.amount)) : round2(rem - view.amount);
  ctx.took(split, left <= 0.005, true, ...(rem === null ? [Math.max(0, left)] : []));
}

const readerSplit = (row: SinkRow | undefined, amount: number, tip: number, reader: string, paidWith: string | null, last4: string | null): Split => ({
  method: 'card',
  via: 'reader',
  amount: round2(amount + tip),
  tip,
  reader,
  ...(row?.['id'] === undefined || row['id'] === null ? {} : { id: String(row['id']) }),
  ...(last4 === null ? {} : { last4 }),
  ...(paidWith === null ? {} : { paidWith }),
});
/** Whether this payment is one of the ticket's on screen already. */
const onTicket = (ctx: TillPayCtx, row: SinkRow | undefined): boolean => row?.['id'] !== undefined && ctx.get().splits.some((split) => split.id === String(row['id']));
/** Forget the charge kept for a ticket: how it ended is known. */
const forget = (rid: string): void => {
  const id = outbox().resolve(rid);
  if (id !== undefined) forgetCharge(id);
};

/** Take the amount off the reader. A card approved first is a payment, and it is recorded. */
export async function cancelReader(ctx: TillPayCtx): Promise<void> {
  const run = ctx.get().charge;
  const pd = payDesk();
  if (pd === null || run === null || run.cancelling) return;
  if (run.phase !== 'sending' && run.phase !== 'on_reader' && run.phase !== 'offline' && run.phase !== 'nonet') return;
  if (run.givenUp !== true) {
    updateRun(ctx, run.seq, { givenUp: true });
    void tooLong(ctx, run.seq);
  }
  // Still being sent: it is taken off as soon as it has a name.
  if (run.attemptId === null) return;
  updateRun(ctx, run.seq, { cancelling: true });
  try {
    const after = await pd.cancel(run.attemptId);
    if (after.state === 'paid') updateRun(ctx, run.seq, { race: true });
    else if (after.state === 'cancelled') {
      forget(run.rid);
      updateRun(ctx, run.seq, { phase: 'cancelled', cancelling: false });
    } else updateRun(ctx, run.seq, { cancelling: false });
  } catch {
    updateRun(ctx, run.seq, { cancelling: false });
    ctx.get().showToast(t('reader.cancelLost'), 'error');
  }
}

/** Cancelled at the till, and still no answer: nobody is kept waiting. What may have happened is said, with the ways out. */
async function tooLong(ctx: TillPayCtx, mine: number): Promise<void> {
  await sleep(TIMING.cancelWait);
  const run = current(ctx, mine);
  if (run === null || !mayTurnAway(run)) return;
  const id = outbox().resolve(run.rid);
  if (id === undefined) return;
  // The request may have been lost: it goes out again until it is answered.
  giveUpOn(ctx, id, run);
  void keepTakingOff(ctx);
  leaveUnsure(ctx, { rid: run.rid, id }, { attemptId: run.attemptId, reader: run.label }, { open: true });
}

/**
 * The cashier takes the money another way while a charge is open, and said
 * that they know what that may mean: it is taken off the reader first, as far
 * as that is answered in time. Without an answer it stays on the list of what
 * is to come off. False when the card was charged after all: that is the payment.
 */
export async function turnAway(ctx: TillPayCtx): Promise<boolean> {
  const { charge: run, unsure } = ctx.get();
  if (payDesk() === null) return true;
  if (run === null) return unsure === null || unsure.open !== true ? true : turnFromBox(ctx, unsure);
  const id = outbox().resolve(run.rid);
  if (id === undefined) return false;
  updateRun(ctx, run.seq, { cancelling: true, givenUp: true });
  const after = await answeredOff(ctx, giveUpOn(ctx, id, run));
  const now = current(ctx, run.seq);
  // It ended meanwhile, or the till says already that nobody knows.
  if (now === null) {
    const box = ctx.get().unsure;
    if (box !== null && box.rid === run.rid) ctx.set({ unsure: { ...box, anyway: true, notYet: false } });
    return ctx.get().ticket.rid === run.rid && ctx.get().view === 'payment';
  }
  if (now.phase === 'recording' || now.phase === 'approved') return false;
  if (after === 'paid') {
    updateRun(ctx, run.seq, { race: true, cancelling: false });
    return false;
  }
  if (!chargeRunning(now) || after === 'off') {
    forgetCharge(id);
    ctx.set({ charge: null });
    return true;
  }
  if (after === 'checked') {
    if ((await readBack(ctx, { rid: run.rid, id })) === 'closed') return false;
    keepChecked(id, { attemptId: run.attemptId, reader: run.label });
    ctx.set({ charge: null });
    return true;
  }
  leaveUnsure(ctx, { rid: run.rid, id }, { attemptId: run.attemptId, reader: run.label }, { open: after !== 'unanswered', anyway: true });
  return true;
}

/** The same from the box that says that no answer came: the request goes out again. */
async function turnFromBox(ctx: TillPayCtx, box: Unsure): Promise<boolean> {
  const kept = keptCharge(box.id);
  ctx.set({ unsure: { ...box, asking: true, notYet: false } });
  const after = await answeredOff(ctx, giveUpOn(ctx, box.id, { attemptId: kept?.attemptId ?? null, label: box.reader, readerId: '' }, kept?.moved === true));
  const { unsure, ticket, view } = ctx.get();
  if (view !== 'payment' || ticket.rid !== box.rid) return false;
  // Its end was seen meanwhile, by the look at the ticket: with a payment on its way in, nothing else is taken.
  if (unsure === null) return ctx.get().charge === null;
  if (after === 'off') {
    settledUnsure(ctx, box.id);
    return true;
  }
  if (after === 'paid') {
    ctx.set({ unsure: { ...unsure, asking: false } });
    void watchCharge(ctx);
    return false;
  }
  if (after === 'checked') {
    // Somebody looked, and may have written the payment down: the ticket is read before anything is offered.
    ctx.set({ unsure: { ...unsure, asking: false } });
    if ((await lookAtCharge(ctx)) === 'closed' || ctx.get().view !== 'payment') return false;
    const box2 = ctx.get().unsure;
    if (box2 !== null) ctx.set({ unsure: { ...box2, anyway: true } });
    return true;
  }
  if (after === 'unanswered') {
    const still = keptCharge(box.id);
    if (still !== null) keepCharge(box.id, { ...still, unanswered: true });
  }
  ctx.set({ unsure: { ...unsure, asking: false, anyway: true, open: unsure.open === true && after !== 'unanswered' } });
  return true;
}

/** Leave Payment with a charge whose answer is overdue: it stays known, and is shown again when Payment is. */
export function leaveCharge(ctx: TillPayCtx): void {
  const run = ctx.get().charge;
  if (run === null) return;
  const id = outbox().resolve(run.rid);
  if (run.givenUp === true && id !== undefined) {
    giveUpOn(ctx, id, run);
    void keepTakingOff(ctx);
  }
  ctx.set({ charge: null, view: 'register' });
}

/** To a standalone terminal: nothing is on the reader, or the cashier was asked. */
export function toTerminal(ctx: TillPayCtx): void {
  ctx.set({ charge: null, cardWay: 'terminal' });
  giveTipBack(ctx);
}

// ── what is still to come off a reader ──

/** What became of the request: off the reader (or never on it), charged, a person's, or nothing certain yet (`on`). */
type Off = 'off' | 'paid' | 'unanswered' | 'checked' | 'on';

const publishToTakeOff = (ctx: Pick<TillPayCtx, 'set'>): void => ctx.set({ takeOff: toTakeOff() });
const patchToTakeOff = (key: string, patch: Partial<ToTakeOff>): void => keepToTakeOff(toTakeOff().map((one) => (one.key === key ? { ...one, ...patch } : one)));
const dropToTakeOff = (which: (one: ToTakeOff) => boolean): void => {
  const all = toTakeOff();
  const rest = all.filter((one) => !which(one));
  if (rest.length < all.length) keepToTakeOff(rest);
};
/** The charge given up without a name has one now. False: none of this ticket was given up. */
function nameToTakeOff(ticket: string, attemptId: string): boolean {
  const all = toTakeOff();
  const one = all.find((x) => x.ticket === ticket && x.attemptId === null);
  if (one === undefined) return false;
  keepToTakeOff(all.filter((x) => x.ticket !== ticket || x.attemptId !== attemptId).map((x) => (x.key === one.key ? { ...x, attemptId, state: 'on' as const } : x)));
  return true;
}

/** Put a charge on the list, once. `moved`: it came with a merged ticket, by which alone it could be asked about. */
function giveUpOn(ctx: TillPayCtx, id: RowId, charge: Pick<ReaderRun, 'attemptId' | 'readerId' | 'label'>, moved = false, number = ctx.get().ticket.number): string {
  const ticket = String(id);
  const all = toTakeOff();
  const there = all.find((one) => one.ticket === ticket && one.attemptId === charge.attemptId);
  if (there !== undefined) return there.key;
  const s = ctx.get();
  const readerId = charge.readerId !== '' ? charge.readerId : (s.readers?.find((one) => one.label === charge.label)?.id ?? s.readerId ?? '');
  const key = `${ticket}-${String(Date.now())}-${String(++seq)}`;
  keepToTakeOff(all.concat([{ key, ticket, number, attemptId: charge.attemptId, readerId, reader: charge.label, state: moved && charge.attemptId === null ? 'lost' : 'on', at: Date.now() }]));
  return key;
}

/** A ticket is closed while its charge is still open: its amount comes off all the same. Called before the charge is forgotten. */
export function closedWithCharge(ctx: TillPayCtx, id: RowId, number: number): void {
  const kept = keptCharge(id);
  if (kept !== null && kept.checked !== true && kept.taken !== true && !kept.unanswered) giveUpOn(ctx, id, { attemptId: kept.attemptId, label: kept.reader, readerId: '' }, kept.moved === true, number);
  if (toTakeOff().length > 0) void keepTakingOff(ctx);
}

/** The cashier saw to it: the amount is off the reader, or the money was given back. */
export function takenOff(ctx: Pick<TillPayCtx, 'set'>, key: string): void {
  dropToTakeOff((one) => one.key === key);
  publishToTakeOff(ctx);
}

/** The requests on their way, one for each. */
const asked = new Map<string, Promise<Off>>();
const OFF_ANSWER = 15_000;
/** How often a payment Adminium says it took was not in the table yet. */
const looked = new Map<string, number>();

/** Asked at once, and waited for a moment; without an answer it goes on by itself. */
async function answeredOff(ctx: TillPayCtx, key: string): Promise<Off> {
  const after = await Promise.race([askOff(ctx, key), sleep(TIMING.cancelAnswer).then(() => 'on' as const)]);
  void keepTakingOff(ctx);
  return after;
}

function askOff(ctx: TillPayCtx, key: string): Promise<Off> {
  const running = asked.get(key);
  if (running !== undefined) return running;
  const mine = takeOffOnce(ctx, key).finally(() => {
    if (asked.get(key) === mine) asked.delete(key);
  });
  asked.set(key, mine);
  return mine;
}

/** One request to take an amount off its reader, or one look at how that stands. */
async function takeOffOnce(ctx: TillPayCtx, key: string): Promise<Off> {
  const pd = payDesk();
  const one = toTakeOff().find((x) => x.key === key);
  if (one === undefined) return 'off';
  if (pd === null || one.state === 'lost' || one.state === 'charged') return 'on';
  let { attemptId } = one;
  if (attemptId === null) {
    // Its name comes with the answer to its sending.
    if (sending.has(one.ticket)) return 'on';
    try {
      // Asked for by its ticket: Adminium answers with the charge that is on its way. Had none reached it, this one is taken off like it.
      attemptId = (await pd.charge(one.ticket, one.readerId, null)).attemptId;
    } catch (raw) {
      const { details } = asSinkError(raw);
      const reason = details['reason'];
      if (reason === 'reader-busy') {
        // Another ticket's amount is on it, or a person looks after this one.
        dropToTakeOff((x) => x.key === key);
        return details['unanswered'] === true ? 'unanswered' : 'off';
      }
      // The ticket asks for nothing any more: nothing tells of this charge now but the reader itself.
      if (reason === 'amount' || reason === 'not-payable' || reason === 'reader-unknown') patchToTakeOff(key, { state: 'lost' });
      return 'on';
    }
    // The cashier has it on the reader again, and waits for it.
    if (ctx.get().charge?.attemptId === attemptId && ctx.get().charge?.givenUp !== true) return 'on';
    const kept = keptCharge(one.ticket);
    if (kept !== null && kept.attemptId === null) keepCharge(one.ticket, { ...kept, attemptId });
    if (!nameToTakeOff(one.ticket, attemptId)) keepToTakeOff(toTakeOff().concat([{ ...one, attemptId }]));
  }
  let view: ChargeView;
  try {
    view = one.sent === true ? await pd.charged(attemptId) : await pd.cancel(attemptId);
  } catch (raw) {
    if (asSinkError(raw).status !== 404) return 'on';
    // No such charge here (another shop's data on the same device).
    dropToTakeOff((x) => x.key === key);
    return 'off';
  }
  patchToTakeOff(key, { sent: true });
  if (view.state === 'paid') return paidMeanwhile({ ...one, attemptId }, view);
  if (view.state === 'unanswered' && view.checked !== true) {
    patchToTakeOff(key, { state: 'unanswered' });
    return 'unanswered';
  }
  if (view.state === 'sending' || view.state === 'on_reader' || view.state === 'processing') return 'on';
  dropToTakeOff((x) => x.key === key);
  return view.state === 'unanswered' ? 'checked' : 'off';
}

/** Charged before it came off: the ticket's payment, or money to give back once the ticket was paid another way. */
async function paidMeanwhile(one: ToTakeOff, view: ChargeView): Promise<Off> {
  patchToTakeOff(one.key, { state: 'paid' });
  const d = desk();
  if (d === null) return 'paid';
  let written: boolean;
  try {
    written = (await d.rows('payments', { column: 'payment_ref', op: 'eq', value: view.attemptId }, 1)).length > 0;
  } catch {
    return 'paid';
  }
  const times = (looked.get(one.key) ?? 0) + 1;
  looked.set(one.key, times);
  // Adminium writes a payment down only where it was due.
  if (written) dropToTakeOff((x) => x.key === one.key);
  // While the ticket still knows of its charge, it says so itself.
  else if ((view.unwritten === true || times > LATE_WAIT) && !chargeKept(view.attemptId)) patchToTakeOff(one.key, { state: 'charged', amount: round2(view.amount + (view.tip ?? 0)) });
  return 'paid';
}

let takingOff = false;
let wake: () => void = () => undefined;
/** Goes on until nothing is left to take off; called again (the till is back online, one more was given up), it asks at once. */
export async function keepTakingOff(ctx: TillPayCtx): Promise<void> {
  publishToTakeOff(ctx);
  wake();
  if (takingOff) return;
  takingOff = true;
  try {
    for (;;) {
      const open = toTakeOff().filter((one) => one.state !== 'charged' && one.state !== 'lost');
      if (open.length === 0 || payDesk() === null) return;
      const again = new Promise<void>((resolve) => (wake = resolve));
      await Promise.all(
        open.map((one) =>
          Promise.race([
            askOff(ctx, one.key),
            sleep(OFF_ANSWER).then(() => {
              // No word at all: asked anew the next time.
              asked.delete(one.key);
            }),
          ]),
        ),
      );
      publishToTakeOff(ctx);
      const soon = toTakeOff().some((one) => one.state === 'on' || one.state === 'paid');
      await Promise.race([sleep(soon ? TIMING.offPoll : TIMING.offLate), again]);
    }
  } finally {
    takingOff = false;
  }
}

// ── a charge without an answer ──────────────────────────────────────────────

/** Nobody knows whether the card was charged: said on the card tab, and kept through a reload. */
function leaveUnsure(ctx: TillPayCtx, ticket: { rid: string; id: RowId }, charge: Pick<KeptCharge, 'attemptId' | 'reader'>, how: { notYet?: boolean; open?: boolean; taken?: boolean; anyway?: boolean } = {}): void {
  const was = keptCharge(ticket.id);
  // The same charge, or one this till has no name for either: what else is known of it stays.
  const { at: _at, checked: _checked, ...same } = was !== null && was.attemptId === charge.attemptId ? was : { at: 0 };
  keepCharge(ticket.id, { ...same, attemptId: charge.attemptId, reader: charge.reader, unanswered: how.open !== true && how.taken !== true, ...(how.taken === true ? { taken: true as const } : {}) });
  if (ctx.get().ticket.rid !== ticket.rid) {
    ctx.set({ charge: null });
    return;
  }
  void closeLink(ctx, true);
  ctx.set({
    charge: null,
    unsure: { ...ticket, reader: charge.reader, asking: false, notYet: how.notYet === true, anyway: how.anyway === true, ...(how.open === true ? { open: true } : {}), ...(how.taken === true ? { taken: true } : {}) },
    payMethod: 'card',
    cardWay: 'reader',
    slip: EMPTY_SLIP,
    cash: '',
  });
  ctx.alignTip();
  void watchCharge(ctx);
}

/** A charge of this ticket is still open as far as this till knows: shown again as it was, and followed. */
async function pickUp(ctx: TillPayCtx, ticket: { rid: string; id: RowId }, kept: KeptCharge): Promise<void> {
  const pd = payDesk();
  const { attemptId } = kept;
  if (pd === null || attemptId === null) return;
  const mine = ++seq;
  const readerId = ctx.get().readers?.find((one) => one.label === kept.reader)?.id ?? '';
  void closeLink(ctx, true);
  ctx.set({
    unsure: null,
    payMethod: 'card',
    cardWay: 'reader',
    slip: EMPTY_SLIP,
    cash: '',
    charge: { phase: 'sending', attemptId, readerId, label: kept.reader, amount: 0, tip: null, paidWith: null, last4: null, race: false, cancelling: false, again: true, rid: ticket.rid, seq: mine },
  });
  ctx.alignTip();
  for (;;) {
    try {
      const view = await pd.charged(attemptId);
      if (current(ctx, mine) !== null) await follow(ctx, mine, view, null);
      return;
    } catch (raw) {
      if (current(ctx, mine) === null) return;
      // No such charge here (another shop's data on the same device): nothing to wait for.
      if (asSinkError(raw).status === 404) {
        forgetCharge(ticket.id);
        ctx.set({ charge: null });
        return;
      }
      updateRun(ctx, mine, { phase: 'nonet' });
    }
    await sleep(TIMING.poll);
    if (current(ctx, mine) === null) return;
  }
}

/** It is known now, or somebody looked: the ticket goes on as any other. */
function settledUnsure(ctx: TillPayCtx, id: RowId): void {
  forgetCharge(id);
  if (ctx.get().unsure !== null) ctx.set({ unsure: null, unsureWay: null });
}

/** Somebody marked it as checked: nothing is said or asked any more. It stays known, for a payment that turns up late. */
function keepChecked(id: RowId, charge: Pick<KeptCharge, 'attemptId' | 'reader'>): void {
  const was = keptCharge(id);
  if (was?.checked !== true) keepCharge(id, { attemptId: charge.attemptId, reader: charge.reader, unanswered: false, checked: true, ...(was?.moved === true ? { moved: true as const } : {}) });
}

/** The ticket as Adminium has it now: what is due, and every payment on it. Null: it could not be read. */
async function ticketNow(id: RowId): Promise<{ due: number; rows: SinkRow[] } | null> {
  const d = desk();
  if (d === null) return null;
  try {
    const [row, rows] = await Promise.all([d.one('tickets', id), d.rows('payments', { column: 'ticket_id', op: 'eq', value: id }, 200)]);
    const due = row['due'] === null || row['due'] === undefined || row['due'] === '' ? NaN : Number(row['due']);
    return Number.isFinite(due) ? { due: round2(due), rows } : null;
  } catch {
    return null;
  }
}

/** Payments on the ticket that this till has not on screen (another till's, one written down by hand): shown with the others. `but`: one that is still to come. */
function bringPayments(ctx: TillPayCtx, rows: SinkRow[], but?: SinkRow): Split[] {
  const missing = rows.filter((row) => !onTicket(ctx, row) && String(row['id']) !== String(but?.['id'])).map(splitOf);
  if (missing.length > 0) ctx.set((s) => ({ splits: s.splits.concat(missing) }));
  return ctx.get().splits;
}

/**
 * Read the ticket again before anything is offered on it. With nothing due it
 * closes on the payments that are on it; else what is due is on screen, and
 * answered. Null: it could not be read, or the till has moved on.
 */
async function readBack(ctx: TillPayCtx, saved: { rid: string; id: RowId }, already = true): Promise<number | 'closed' | null> {
  const now = await ticketNow(saved.id);
  const s = ctx.get();
  if (now === null || s.view !== 'payment' || s.ticket.rid !== saved.rid || s.paying || savedTicket(s) === null) return null;
  const splits = bringPayments(ctx, now.rows);
  if (now.due <= 0.005) {
    ctx.settle(splits, tipsBeside(now.rows), already);
    return 'closed';
  }
  if (s.ticket.server === undefined || Math.abs(s.ticket.server.due - now.due) > 0.004) await ctx.refreshTicket(saved.rid);
  return now.due;
}
/** The tips on payments that no reader took: a reader's own are counted with its payment. */
const tipsBeside = (rows: SinkRow[]): number => round2(rows.filter((row) => splitOf(row).via !== 'reader').reduce((sum, row) => sum + Number(row['tip'] ?? 0), 0));

/** Charge pressed with nothing left to pay: the ticket closes on the payments it holds, whoever took them. */
export async function closePaid(ctx: TillPayCtx): Promise<void> {
  const saved = savedTicket(ctx.get());
  if (saved === null) {
    ctx.get().showToast(t('toast.totalComing'));
    return;
  }
  const now = await readBack(ctx, saved, false);
  // Closed meanwhile, or closing: that is said by itself.
  if (now === null && ctx.get().view === 'payment' && savedTicket(ctx.get()) !== null) ctx.get().showToast(t('toast.notSaved'), 'error');
  else if (now !== null && now !== 'closed') ctx.get().showToast(t('toast.stillOwing', { amount: money(now) }), 'error');
}

/** Whether the cashier has to be asked before the money is taken this way; the question is then open. */
export function asksFirst(ctx: Pick<TillPayCtx, 'get' | 'set'>, way: AnotherWay): boolean {
  const { unsure, charge } = ctx.get();
  if (unsure === null ? !(mayTurnAway(charge) || (way === 'terminal' && chargeRunning(charge))) : unsure.anyway) return false;
  ctx.set({ unsureWay: way });
  return true;
}

/**
 * "It's checked": Adminium is asked. The amount goes on the reader only once
 * the earlier charge was marked. While Adminium still asks for its answer the
 * button waits for the reader again.
 */
export async function chargeChecked(ctx: TillPayCtx): Promise<void> {
  const { unsure } = ctx.get();
  if (unsure === null || unsure.asking) return;
  ctx.set({ unsure: { ...unsure, asking: true, notYet: false } });
  const seen = await lookAtCharge(ctx);
  if (seen === 'closed') return;
  const now = ctx.get().unsure;
  const kept = keptCharge(unsure.id);
  if (now !== null && now.rid === unsure.rid) {
    // Charged already, or nobody can say whether it was looked at: the cashier's word, as for any other way.
    if (now.taken === true || (kept?.moved === true && kept.attemptId === null)) {
      ctx.set({ unsure: { ...now, asking: false }, unsureWay: 'reader' });
      return;
    }
    if (now.open === true && kept !== null && kept.attemptId !== null) {
      dropToTakeOff((one) => one.ticket === String(now.id) && one.state === 'on');
      publishToTakeOff(ctx);
      return pickUp(ctx, { rid: now.rid, id: now.id }, kept);
    }
    // Adminium knows it by the ticket that was merged: it would put this one on the reader unasked.
    if (kept?.moved === true) {
      ctx.set({ unsure: { ...now, asking: false, notYet: true } });
      return;
    }
  }
  if (seen === 'checked' || now !== null) await chargeReader(ctx);
  // Not sent (the total is not in yet, the till is offline): asked again by the cashier.
  const after = ctx.get().unsure;
  if (after?.asking === true) ctx.set({ unsure: { ...after, asking: false } });
}

/** Nothing is being typed or saved: what was read may be acted on. */
const idle = (s: PosState): boolean => !s.paying && !chargeRunning(s.charge) && !s.slip.busy && s.slip.done === null;

let watching = 0;
/**
 * While Payment is open: the charge kept for its ticket is shown at once, then
 * asked about now and again. A till that was reloaded learns this way that the
 * amount is still on the reader, or that the card may have been charged; and a
 * payment that turns up late is taken.
 */
export async function watchCharge(ctx: TillPayCtx): Promise<void> {
  const mine = ++watching;
  for (;;) {
    const s = ctx.get();
    if (mine !== watching || s.view !== 'payment' || payDesk() === null) return;
    const { rid } = s.ticket;
    const id = rid === undefined ? undefined : outbox().resolve(rid);
    const kept = id === undefined ? null : keptCharge(id);
    if (rid === undefined || id === undefined || kept === null) return;
    if (s.unsure === null && kept.checked !== true && idle(s)) {
      if (kept.unanswered || kept.taken === true || kept.attemptId === null) return leaveUnsure(ctx, { rid, id }, kept, { open: !kept.unanswered && kept.taken !== true, taken: kept.taken === true });
      return pickUp(ctx, { rid, id }, kept);
    }
    const saved = savedTicket(s);
    if (saved !== null && idle(s) && s.unsure?.asking !== true) await lookAtCharge(ctx);
    await sleep(saved === null ? TIMING.poll : TIMING.latePoll);
  }
}

/** Ask once how the kept charge of the ticket on the register stands: `checked` when somebody has marked it, `closed` when the ticket is paid. */
async function lookAtCharge(ctx: TillPayCtx): Promise<'checked' | 'closed' | null> {
  const pd = payDesk();
  const d = desk();
  const saved = savedTicket(ctx.get());
  const kept = saved === null ? null : keptCharge(saved.id);
  if (pd === null || d === null || saved === null || kept === null) return null;
  /** Still this ticket, on Payment, with no money on its way: what was read may be acted on. */
  const mayAct = () => {
    const s = ctx.get();
    return s.view === 'payment' && s.ticket.rid === saved.rid && idle(s);
  };
  let view: ChargeView | null = null;
  let row: SinkRow | undefined;
  try {
    if (kept.attemptId !== null) {
      view = await pd.charged(kept.attemptId);
      if (view.state === 'paid') row = await written(saved.id, kept.attemptId, view.unwritten === true || kept.taken === true ? 1 : LATE_WAIT);
    } else if (kept.moved !== true) {
      // This till has no name for it: its payment is a reader's that was not on the ticket when the till was told.
      const rows = await d.rows('payments', { and: [{ column: 'ticket_id', op: 'eq', value: saved.id }, { column: 'payment_ref', op: 'not_null' }] });
      const { before } = kept;
      if (before === undefined) {
        const still = keptCharge(saved.id);
        if (still !== null && still.attemptId === null) keepCharge(saved.id, { ...still, before: rows.map((one) => String(one['id'])) });
      } else row = rows.find((one) => !before.includes(String(one['id'])) && String(one['payment_last4'] ?? '') !== '');
    }
  } catch (raw) {
    // No such charge here (another shop's data on the same device): nothing to wait for.
    if (asSinkError(raw).status === 404) settledUnsure(ctx, saved.id);
    return null;
  }
  if (!mayAct()) return null;
  if (row !== undefined) return arrived(ctx, saved, kept, row, view);
  const told = ctx.get().unsure;
  if (view?.state === 'paid' && told?.taken !== true) leaveUnsure(ctx, saved, kept, { taken: true });
  if (told === null && (view?.state === 'paid' || kept.checked === true)) return kept.checked === true ? 'checked' : null;
  // Somebody may have written the payment down by hand: read before anything is offered, whatever became of the charge.
  const due = await readBack(ctx, saved);
  if (due === 'closed') return 'closed';
  if (!mayAct() || due === null || view === null) return null;
  const now = ctx.get().unsure;
  if (view.state === 'unanswered') {
    if (view.checked === true) {
      keepChecked(saved.id, kept);
      if (now !== null) {
        ctx.set({ unsure: null, unsureWay: null });
        ctx.get().showToast(t('unsure.marked', { amount: money(due) }));
      }
      return 'checked';
    }
    // Adminium gave up asking: from now on somebody has to look.
    if (now === null) leaveUnsure(ctx, saved, kept);
    else if (now.open === true) {
      keepCharge(saved.id, { ...kept, unanswered: true });
      ctx.set({ unsure: { ...now, open: false } });
    }
    return null;
  }
  // "Failed" ends one that nobody was told of. Told, it stays a person's: it does not say that nothing was taken.
  if (view.state === 'cancelled' || view.state === 'declined' || (view.state === 'failed' && !kept.unanswered)) {
    settledUnsure(ctx, saved.id);
    if (now !== null) ctx.get().showToast(t('unsure.notCharged'), 'success');
  }
  return null;
}

/** The payment of the kept charge is in after all: it is the ticket's, and closes it when it settles it. */
async function arrived(ctx: TillPayCtx, saved: { rid: string; id: RowId }, kept: KeptCharge, row: SinkRow, view: ChargeView | null): Promise<'closed' | null> {
  const ticket = await ticketNow(saved.id);
  const s = ctx.get();
  if (ticket === null || s.view !== 'payment' || s.ticket.rid !== saved.rid || !idle(s)) return null;
  settledUnsure(ctx, saved.id);
  if (onTicket(ctx, row)) {
    void ctx.refreshTicket(saved.rid);
    return null;
  }
  const text = (value: unknown) => (typeof value === 'string' && value !== '' ? value : null);
  const tip = view?.tip ?? Number(row['tip'] ?? 0);
  const amount = view?.amount ?? Number(row['amount'] ?? 0);
  const last4 = text(row['payment_last4']) ?? view?.last4 ?? null;
  const paidWith = text(row['paid_with']);
  const mine = ++seq;
  void closeLink(ctx, true);
  ctx.set({
    payMethod: 'card',
    cash: '',
    slip: EMPTY_SLIP,
    charge: { phase: 'approved', attemptId: kept.attemptId, readerId: '', label: kept.reader, amount, tip, paidWith, last4, race: false, late: true, cancelling: false, rid: saved.rid, seq: mine },
  });
  await sleep(TIMING.shown);
  if (current(ctx, mine) === null) return null;
  if (ctx.get().ticket.rid !== saved.rid) {
    ctx.set({ charge: null });
    return null;
  }
  bringPayments(ctx, ticket.rows, row);
  ctx.took(readerSplit(row, amount, tip, kept.reader, paidWith, last4), ticket.due <= 0.005, true, ticket.due, true);
  return ticket.due <= 0.005 ? 'closed' : null;
}

// ── the standalone terminal ─────────────────────────────────────────────────

/** Record what the terminal took, from its slip. */
export async function recordSlip(ctx: TillPayCtx): Promise<void> {
  const s = ctx.get();
  const slip = s.slip;
  const wrong = slipErrors(slip.code, slip.last4);
  if (wrong.code || wrong.last4) {
    ctx.set({ slip: { ...slip, tried: true } });
    return;
  }
  if (s.paying || slip.busy || ctx.awaitingTotal()) return;
  const rem = remaining(s);
  const amount = round2(Math.min(chargeTarget(s), rem));
  if (amount <= 0) return;
  const last4 = slip.last4.trim();
  const split: Split = { method: 'card', via: 'terminal', amount, last4 };
  const settles = rem - amount <= 0.005;
  ctx.set({ slip: { ...slip, busy: true } });
  const ok = await ctx.savePayment(split, settles, { approval_code: approvalOf(slip.code), payment_last4: last4 });
  if (!ok) {
    ctx.set((st) => ({ slip: { ...st.slip, busy: false } }));
    return;
  }
  ctx.set({ slip: { ...EMPTY_SLIP, done: { amount, last4 } } });
  await sleep(TIMING.shown);
  ctx.took(split, settles, false);
}

// ── the pay link ────────────────────────────────────────────────────────────

const updateLink = (ctx: TillPayCtx, mine: number, patch: Partial<LinkRun>) =>
  ctx.set((s) => (s.link !== null && s.link.seq === mine ? { link: { ...s.link, ...patch } } : {}));
const linkNow = (ctx: TillPayCtx, mine: number): LinkRun | null => {
  const run = ctx.get().link;
  return run !== null && run.seq === mine ? run : null;
};

/** Show the ticket's pay link, and wait for the guest to pay it. */
export async function openLink(ctx: TillPayCtx): Promise<void> {
  const s = ctx.get();
  const pd = payDesk();
  const d = desk();
  if (pd === null || d === null || qrPanel(s) !== 'link') return;
  if (s.link !== null && (s.link.phase === 'making' || s.link.phase === 'waiting')) return;
  const mine = ++seq;
  const base: LinkRun = { phase: 'making', link: null, amount: 0, paid: 0, rid: s.ticket.rid ?? '', words: null, seq: mine };
  setTipAside(ctx);
  if (ctx.offline()) {
    ctx.set({ link: { ...base, phase: 'failed', words: t('link.offline') } });
    return;
  }
  const saved = savedTicket(ctx.get());
  if (saved === null || showsEstimateOf(ctx.get())) {
    ctx.set({ link: { ...base, phase: 'failed', words: t('toast.totalComing') } });
    if (saved !== null) void ctx.refreshTicket();
    return;
  }
  const amount = remaining(ctx.get());
  ctx.set({ link: { ...base, amount, rid: saved.rid } });
  let before: Set<string>;
  let link: PayLink;
  try {
    // What the ticket held before the link: a payment that arrives is a new one.
    before = new Set((await d.rows('payments', { column: 'ticket_id', op: 'eq', value: saved.id })).map((row) => String(row['id'])));
    link = await pd.payLink(saved.id);
  } catch (raw) {
    const error = asSinkError(raw);
    updateLink(ctx, mine, { phase: 'failed', words: error.status === 0 ? t('link.offline') : t('link.refused') });
    return;
  }
  updateLink(ctx, mine, { phase: 'waiting', link });
  for (;;) {
    await sleep(TIMING.linkPoll);
    const run = linkNow(ctx, mine);
    if (run === null || (run.phase !== 'waiting' && run.phase !== 'closing')) return;
    if (Date.now() >= link.expiresAt) return updateLink(ctx, mine, { phase: 'expired' });
    let fresh: SinkRow[];
    try {
      fresh = (await d.rows('payments', { and: [{ column: 'ticket_id', op: 'eq', value: saved.id }, { column: 'payment_ref', op: 'not_null' }] })).filter((row) => !before.has(String(row['id'])));
    } catch {
      continue;
    }
    if (fresh.length === 0) continue;
    const paid = round2(fresh.reduce((sum, row) => sum + Number(row['amount'] ?? 0), 0));
    const provider = fresh.map((row) => row['provider']).find((value): value is string => typeof value === 'string' && value !== '');
    updateLink(ctx, mine, { phase: 'paid', paid });
    await sleep(TIMING.shown);
    if (linkNow(ctx, mine) === null) return;
    if (ctx.get().ticket.rid !== run.rid) {
      ctx.set({ link: null });
      return;
    }
    const split: Split = {
      method: 'online',
      via: 'link',
      amount: paid,
      ...(fresh.length === 1 && fresh[0]!['id'] !== undefined ? { id: String(fresh[0]!['id']) } : {}),
      ...(provider === undefined ? {} : { provider }),
    };
    ctx.took(split, amount - paid <= 0.005, true);
    return;
  }
}

/** Close the pay link: nobody can pay with it any more. */
export async function closeLink(ctx: TillPayCtx, quiet = false): Promise<void> {
  const run = ctx.get().link;
  const pd = payDesk();
  if (run === null) return;
  if (run.link === null || pd === null || run.phase !== 'waiting') {
    if (quiet) ctx.set({ link: null });
    return;
  }
  if (quiet) ctx.set({ link: null });
  else updateLink(ctx, run.seq, { phase: 'closing' });
  try {
    await pd.closeLink(run.link.id);
    if (!quiet) ctx.set((s) => (s.link !== null && s.link.seq === run.seq && s.link.phase === 'closing' ? { link: { ...s.link, phase: 'closed' } } : {}));
  } catch {
    if (quiet) return;
    // Not closed: the link is still open, and the till goes on waiting for it.
    ctx.set((s) => (s.link !== null && s.link.seq === run.seq && s.link.phase === 'closing' ? { link: { ...s.link, phase: 'waiting' } } : {}));
    ctx.get().showToast(t('link.closeLost'), 'error');
  }
}

/** The till shows its own estimate (Adminium's figures are not in yet). */
const showsEstimateOf = (s: PosState): boolean => s.connected && !s.figureless && s.ticket.server === undefined;
