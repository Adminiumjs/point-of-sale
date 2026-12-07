/**
 * The Guests pages' own store: book a table, and "Manage my booking".
 *
 * Separate from the till's (`state/store.ts`) on purpose — that one reads the
 * data source when it loads, and a customer surface has no data source, only
 * the public API. Nothing here imports the till.
 *
 * Every write goes to Adminium through the port and waits for its answer: a
 * booking is "booked" only once it has a code, a change only once the server
 * re-checked the slot, a cancellation only once it was inside the window.
 */
import { create } from 'zustand';

import type { BookingDay } from '../state/bookings';
import { bookingDays } from '../state/bookings';
import { venueDay, venueStamp, venueTime } from '../data/venueTime';
import { isMainlandChina } from '../state/texts';
import { servedLook } from '../app/looks';
import type { BalanceDoor } from './balance';
import { NO_LEGAL, type LegalPage, type LegalTexts } from './legal';
import { GuestError, type GuestBooking, type GuestErrorKind, type GuestRules, type GuestVenue, type GuestsPort, type Slot } from './api';

/** `balance` is a gift card's balance (`/gift-card`): Offers & gift cards' page, on this side. */
export type GuestView = 'book' | 'manage' | 'balance';
export type BookStep = 'when' | 'details' | 'done';
export type ManageStep = 'find' | 'booking' | 'when' | 'changed' | 'cancelled';

/** What a guest is shown about a failure: the kind, and when a lockout lifts. */
export interface GuestNotice {
  kind: GuestErrorKind;
  /** A millisecond stamp, for a lockout. */
  until?: number;
}

export interface GuestsState {
  view: GuestView;
  port: GuestsPort | null;
  venue: GuestVenue | null;
  /** The café's legal texts, read with the venue (none until then, and on any failure). */
  legal: LegalTexts | null;
  /** The legal page open over the current page (`legal/<page>`), or none. */
  legalPage: LegalPage | null;
  rules: GuestRules | null;
  /** The first read failed: the page says so and offers to try again. */
  loadFailed: boolean;
  toast: string | null;
  /** The door a gift card's balance is read through; null without Offers & gift cards — the page is then not found. */
  balance: BalanceDoor | null;
  /** The token of the email's link (`/gift-card#<token>`), in memory until it is read once. */
  cardToken: string | null;

  // shared by Book and Change: the party, the day, the time, and the day's slots
  party: number;
  day: number;
  time: string;
  slots: Slot[] | null;
  slotsFor: string;

  // book
  bookStep: BookStep;
  name: string;
  mobile: string;
  email: string;
  occasion: string;
  request: string;
  /** The box for texts: unticked until the guest ticks it, and never needed to book. */
  textsOk: boolean;
  /** Whether texts can go at all: the box is drawn only while they can. */
  textsReady: boolean;
  saving: boolean;
  bookError: GuestNotice | null;
  booked: (GuestBooking & { email: string | null; mobile: string }) | null;

  // manage
  manageStep: ManageStep;
  code: string;
  findMobile: string;
  finding: boolean;
  findError: GuestNotice | null;
  booking: GuestBooking | null;
  manageError: GuestNotice | null;
  cancelOpen: boolean;

  start: (port: GuestsPort) => Promise<void>;
  setView: (view: GuestView) => void;
  /** Open one of the café's legal pages over the current page; `null` closes it, back where the guest was. */
  openLegal: (page: LegalPage | null) => void;
  showToast: (msg: string) => void;
  days: () => BookingDay[];
  /** When the chosen day and time are, on the venue's clock. */
  chosenStamp: () => number | null;

  setParty: (n: number) => void;
  setDay: (i: number) => void;
  /** Pick a time: a full one is refused, with a word to say so. */
  pickTime: (time: string, fullMessage: string) => void;
  loadSlots: () => Promise<void>;
  setField: (field: 'name' | 'mobile' | 'email' | 'occasion' | 'request' | 'code' | 'findMobile', value: string) => void;
  setTextsOk: (on: boolean) => void;
  bookNext: () => void;
  bookBack: () => void;
  submitBooking: () => Promise<void>;
  bookReset: () => void;

  openManage: (code?: string) => void;
  manageThis: () => Promise<void>;
  find: () => Promise<void>;
  startChange: () => void;
  keep: () => void;
  confirmChange: () => Promise<void>;
  setCancelOpen: (open: boolean) => void;
  confirmCancel: () => Promise<void>;
  /** Done / Book again: back to a fresh booking page. */
  done: () => void;
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;
/** Where the page's own navigation goes besides this store (the demo's till, the URL). */
let navigated: (view: GuestView) => void = () => {};
export function onGuestsNavigate(listener: (view: GuestView) => void): void {
  navigated = listener;
}

const fresh = {
  party: 2,
  day: 0,
  time: '',
  slots: null,
  slotsFor: '',
  bookStep: 'when' as BookStep,
  name: '',
  mobile: '',
  email: '',
  occasion: '',
  request: '',
  textsOk: false,
  saving: false,
  bookError: null,
  booked: null,
};
const freshManage = {
  manageStep: 'find' as ManageStep,
  findMobile: '',
  finding: false,
  findError: null,
  booking: null,
  manageError: null,
  cancelOpen: false,
};

const noticeOf = (error: unknown): GuestNotice => {
  const kind = error instanceof GuestError ? error.kind : 'network';
  const retry = error instanceof GuestError ? error.retryAfter : null;
  return kind === 'locked' ? { kind, until: Date.now() + (retry ?? 15 * 60) * 1000 } : { kind };
};

export const useGuests = create<GuestsState>()((set, get) => {
  const days = () => bookingDays(get().rules === null ? null : { ...get().rules!, coversPerSlot: 0 }, Date.now(), get().port?.timeZone());
  const dayOf = (at: number): number => Math.max(0, days().findIndex((d) => d.day === venueDay(at, get().port?.timeZone())));
  const timeOf = (at: number): string => venueTime(at, get().port?.timeZone());

  return {
    view: 'book',
    port: null,
    textsReady: false,
    venue: null,
    legal: null,
    legalPage: null,
    rules: null,
    loadFailed: false,
    toast: null,
    balance: null,
    cardToken: null,
    ...fresh,
    code: '',
    ...freshManage,

    start: async (port) => {
      set({ port, loadFailed: false });
      try {
        const [venue, rules, textsReady, legal] = await Promise.all([port.venue(), port.rules(), port.textsReady().catch(() => false), port.legal().catch(() => NO_LEGAL)]);
        // A served look (a preview or throwaway server's, plan 86 K2) stands in for the saved choice, in memory only;
        // a preview tab's unsaved look is drawn over this venue in turn (`app/lookPreview.ts`), so it wins over both.
        const served = servedLook();
        set({ venue: served === null ? venue : { ...venue, look: served }, rules, textsReady, legal, party: Math.min(2, Math.max(1, rules.maxParty)) });
        await get().loadSlots();
      } catch {
        set({ loadFailed: true });
      }
    },
    setView: (view) => {
      if (get().legalPage !== null) set({ legalPage: null });
      if (get().view === view) return;
      set({ view });
      navigated(view);
    },
    openLegal: (page) => set({ legalPage: page }),
    showToast: (msg) => {
      clearTimeout(toastTimer);
      set({ toast: msg });
      toastTimer = setTimeout(() => set({ toast: null }), 2600);
    },
    days,
    chosenStamp: () => {
      const s = get();
      const d = days()[s.day];
      return d === undefined || s.time === '' ? null : venueStamp(d.day, s.time, s.port?.timeZone());
    },

    // A new party or a new day can make the chosen time full: it is cleared.
    setParty: (n) => {
      set({ party: n, time: '', bookError: null, manageError: null });
      void get().loadSlots();
    },
    setDay: (i) => {
      set({ day: i, time: '', bookError: null, manageError: null });
      void get().loadSlots();
    },
    pickTime: (time, fullMessage) => {
      const slot = get().slots?.find((x) => x.time === time);
      if (slot?.state === 'full') {
        get().showToast(fullMessage);
        return;
      }
      set({ time, bookError: null, manageError: null });
    },
    loadSlots: async () => {
      const s = get();
      const d = days()[s.day];
      if (s.port === null || d === undefined) return;
      const key = `${d.day}|${String(s.party)}`;
      set({ slotsFor: key });
      try {
        const slots = await s.port.availability(d.day, s.party);
        if (get().slotsFor === key) set({ slots });
      } catch {
        if (get().slotsFor === key) set({ slots: [] });
      }
    },
    setField: (field, value) => set({ [field]: value } as Partial<GuestsState>),
    setTextsOk: (on) => set({ textsOk: on }),
    bookNext: () => {
      if (get().time === '') return;
      set({ bookStep: 'details', bookError: null });
    },
    bookBack: () => set({ bookStep: 'when', bookError: null }),
    submitBooking: async () => {
      const s = get();
      const at = s.chosenStamp();
      if (s.port === null || at === null || s.saving || s.name.trim() === '' || s.mobile.trim() === '') return;
      set({ saving: true, bookError: null });
      try {
        const email = s.email.trim() === '' ? null : s.email.trim();
        const booking = await s.port.book({
          startsAt: at,
          party: s.party,
          name: s.name.trim(),
          mobile: s.mobile.trim(),
          email,
          occasion: s.occasion === '' ? null : s.occasion,
          request: s.request.trim() === '' ? null : s.request.trim(),
          // No texts go to mainland China: the box is off there, whatever it said before the number was typed.
          textsOk: s.textsReady && s.textsOk && !isMainlandChina(s.mobile),
        });
        set({ booked: { ...booking, email, mobile: s.mobile.trim() }, bookStep: 'done', saving: false });
      } catch (error) {
        const notice = noticeOf(error);
        // The time filled up meanwhile: back to the times, fresh.
        set({ saving: false, bookError: notice, ...(notice.kind === 'full' ? { bookStep: 'when' as BookStep, time: '' } : {}) });
        if (notice.kind === 'full') void get().loadSlots();
      }
    },
    bookReset: () => {
      set({ ...fresh, party: Math.min(2, Math.max(1, get().rules?.maxParty ?? 2)) });
      void get().loadSlots();
    },

    openManage: (code) => {
      set({ ...freshManage, code: code ?? get().code });
      get().setView('manage');
    },
    // "Manage this booking" right after booking: claimed with the code and mobile just entered.
    manageThis: async () => {
      const b = get().booked;
      if (b === null) return;
      set({ ...freshManage, code: b.code, findMobile: b.mobile });
      get().setView('manage');
      await get().find();
    },
    find: async () => {
      const s = get();
      if (s.port === null || s.finding || s.code.trim() === '' || s.findMobile.trim() === '') return;
      if (s.findError?.kind === 'locked' && (s.findError.until ?? 0) > Date.now()) return;
      set({ finding: true, findError: null });
      try {
        const booking = await s.port.find(s.code.trim(), s.findMobile.trim());
        set({ booking, finding: false, manageStep: 'booking', manageError: null });
      } catch (error) {
        set({ finding: false, findError: noticeOf(error) });
      }
    },
    startChange: () => {
      const b = get().booking;
      if (b === null) return;
      set({ manageStep: 'when', party: b.partySize, day: dayOf(b.startsAt), time: timeOf(b.startsAt), manageError: null });
      void get().loadSlots();
    },
    keep: () => set({ manageStep: 'booking', manageError: null }),
    confirmChange: async () => {
      const s = get();
      const at = s.chosenStamp();
      if (s.port === null || s.booking === null || at === null || s.saving) return;
      set({ saving: true, manageError: null });
      try {
        const booking = await s.port.change(s.booking.id, { startsAt: at, party: s.party });
        set({ booking, saving: false, manageStep: 'changed' });
      } catch (error) {
        const notice = noticeOf(error);
        set({ saving: false, manageError: notice });
        if (notice.kind === 'full') {
          set({ time: '' });
          void get().loadSlots();
        }
        // The session ran out: back to Find, the code kept.
        if (notice.kind === 'expired') set({ manageStep: 'find', booking: null, findError: notice });
      }
    },
    setCancelOpen: (open) => set({ cancelOpen: open }),
    confirmCancel: async () => {
      const s = get();
      if (s.port === null || s.booking === null || s.saving) return;
      set({ saving: true, manageError: null });
      try {
        const booking = await s.port.cancel(s.booking.id);
        set({ booking, saving: false, cancelOpen: false, manageStep: 'cancelled' });
      } catch (error) {
        const notice = noticeOf(error);
        set({ saving: false, cancelOpen: false, manageError: notice });
        if (notice.kind === 'expired') set({ manageStep: 'find', booking: null, findError: notice });
      }
    },
    done: () => {
      set({ ...freshManage, code: '' });
      get().bookReset();
      get().setView('book');
    },
  };
});
