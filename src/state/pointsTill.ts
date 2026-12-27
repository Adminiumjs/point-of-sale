/**
 * THE MEMBER ON THE TICKET, once Offers & gift cards keeps the points.
 *
 * What the register does with `memberPoints.ts`: who the ticket's guest is, the
 * question to a guest whose points wait, a reward swapped and put on the
 * ticket, and taken off again. Two rules hold all of it:
 *
 *   A SALE NEVER WAITS. Earning needs nothing but the member's key on the
 *   ticket, which goes through the till's own queue. If Offers refuses it, or
 *   cannot answer, the ticket goes on without it.
 *
 *   A POINT IS NEVER SPENT BLIND. A swap needs a connection and the guest's
 *   proof (their email, or the last three digits of their mobile), what the
 *   reward needs is checked first, and the same press sent twice is one swap.
 */
import { money, number, t } from '../i18n/ambient';
import { desk, type Desk } from '../data/desk';
import { asSinkError, type RowId, type SinkError, type SinkRow } from '../data/sink';
import type { LineItem, Member } from '../data/types';
import { itemById, lineUnit, netSub } from './calc';
import {
  brings,
  emailKey,
  heldCode,
  joinValues,
  memberActivity,
  MENU,
  pointsStateOf,
  readBrought,
  readGuest,
  readProgramme,
  rewardHurdle,
  saveAsk,
  searchGuests,
  swapValues,
  unbringValues,
  undoValues,
  voucherOf,
  type AskGuest,
  type FoundGuest,
  type GuestPoints,
  type MemberEntry,
  type PointsReward,
} from './memberPoints';
import { isManager } from './may';
import { keyGuests } from './pointsMove';
import { pointsMoveDoorOf } from './pointsMoveDoor';
import { codeRefusal } from './refusals';
import type { PosState } from './store';
import { deviceKey, outbox } from './writes';

export interface PointsTillCtx {
  get: () => PosState;
  set: (patch: Partial<PosState> | ((s: PosState) => Partial<PosState>)) => void;
  savedTicket: () => Promise<{ d: Desk; rid: string; id: RowId } | null>;
  ensureTicket: () => string;
  refreshTicket: (rid?: string) => Promise<void>;
  /** Puts one of an item on the ticket as it is usually had, and says which line it is. */
  addUsual: (itemId: string) => string;
  /** Takes one off a line. */
  takeOne: (lineKey: string) => void;
  offline: () => boolean;
  staff: () => string;
}

/** Who keeps the points now (`pointsStateOf`). */
export const pointsState = (s: Pick<PosState, 'features' | 'pointsMoved'>): 1 | 2 | 3 | 4 => pointsStateOf({ offers: s.features.points, moved: s.pointsMoved !== null });

/** What paying the ticket on the register brings its member. */
export const ticketBrings = (s: PosState): number => (s.programme === null ? 0 : brings(s.programme, netSub(s)));

/** Offers refused, or could not take, what a ticket earns: the ticket is paid without it. */
export const isPointsRefusal = (error: SinkError): boolean => error.kind === 'refused' && (error.details['ledger'] === 'points' || /^points/.test(String(error.details['posting'] ?? '')) || error.details['column'] === 'points_member' || error.field === 'points_member');

/** Points that wait are brought by the email and mobile written down beside them: those are missing, or older than the guest's own. */
const isUnread = (error: SinkError): boolean => error.code === 'STATE_MOVE_REFUSED' && error.details['requires'] === 'way';

/** Why a guest cannot join, in plain words. */
export function joinRefusal(error: SinkError): string {
  if (error.kind === 'offline') return t('points.offlineJoin');
  switch (isUnread(error) ? 'not-keyed' : error.reason) {
    case 'inactive':
      return t('points.off');
    case 'not-keyed':
      return t('points.waitsForManager');
    case 'not-valid':
      return t('points.badNumber');
    case 'not-allowed':
      return t('points.otherEmail');
    case 'over-limit':
      return t('points.tooMany');
    case 'add-on-unavailable':
      return `${t('offers.unavailable')} ${t('offers.askOwner')}`;
    default:
      return t('points.notJoined');
  }
}

/** Why a swap did not go. `not-allowed` is a proof that does not match. */
export function swapRefusal(error: SinkError): string {
  if (error.kind === 'offline') return t('points.offlineSwap');
  switch (error.reason) {
    case 'not-allowed':
      return t('points.noMatch');
    case 'empty':
      return t('points.notEnough');
    case 'inactive':
    case 'void':
    case 'expired':
    case 'unknown':
      return t('points.rewardGone');
    case 'add-on-unavailable':
      return `${t('offers.unavailable')} ${t('offers.askOwner')}`;
    default:
      return t('points.notSwapped');
  }
}

export const NO_SWAP = { open: false, first: null, words: null, wrong: false, busy: false } as const;

/** "180 points", in the reader's language. */
export const pointsWord = (n: number): string => t('points.count', { n: number(n) }, n);

/** What the units on a ticket cost, one entry each, gift cards apart. */
const unitsOf = (items: readonly LineItem[]): { itemId: string; amount: number }[] =>
  items.flatMap((li) => (li.giftCard !== undefined ? [] : Array.from({ length: li.qty }, () => ({ itemId: li.id, amount: li.rewardId === undefined ? lineUnit(li) : 0 }))));

export function pointsTill(ctx: PointsTillCtx) {
  const { get, set } = ctx;
  let followSeq = 0;
  let searchSeq = 0;
  let pickSeq = 0;
  /** A yes, or a swap, pressed and not answered yet: the same press again is sent under the same key. */
  const keys = new Map<string, string>();
  const keyFor = (what: string): string => {
    const had = keys.get(what);
    if (had !== undefined) return had;
    const made = deviceKey();
    keys.set(what, made);
    return made;
  };
  /** Lines this till put on the ticket only for a reward: they go when the reward does. */
  const addedFor = new Map<string, string>();

  const door = (): Desk | null => (ctx.offline() ? null : desk());

  const programme = async (d: Desk) => {
    const read = await readProgramme(d);
    set({ programme: read });
    return read;
  };

  const keep = (guest: GuestPoints) => set((s) => ({ guestPoints: { ...s.guestPoints, [guest.customerId]: guest } }));

  /** The member's key on the ticket, through the till's queue. Refused, the ticket is as it was: nobody is told, nothing is lost. */
  const nameOnTicket = (memberId: string | null) => {
    const tk = get().ticket;
    if (tk.rid === undefined || (tk.pointsMember ?? null) === memberId) return;
    const rid = tk.rid;
    const { pointsMember: _was, ...rest } = tk;
    set({ ticket: { ...rest, ...(memberId === null ? {} : { pointsMember: memberId }) } });
    void outbox().update(rid, 'tickets', rid, { points_member: memberId === null ? null : Number(memberId) }, {
      onRefused: () =>
        set((s) => {
          if (s.ticket.rid !== rid || s.ticket.pointsMember !== memberId) return {};
          const { pointsMember: _gone, ...left } = s.ticket;
          return { ticket: left };
        }),
    });
  };

  let keysRead = false;
  /** Whoever manages the till reads the waiting guests' emails and mobiles down once, by being there: points wait for no page to be opened. */
  const readKeys = (d: Desk) => {
    if (keysRead || !isManager(get().access) || pointsState(get()) !== 3) return;
    keysRead = true;
    void keyGuests(pointsMoveDoorOf(d)).catch(() => {
      keysRead = false;
    });
  };
  /** An ask for points that wait; a manager's own till reads what is missing and asks again. */
  const saveBring = async (d: Desk, values: SinkRow): Promise<void> => {
    try {
      await saveAsk(d, values);
    } catch (raw) {
      if (!isUnread(asSinkError(raw)) || !isManager(get().access)) throw raw;
      await keyGuests(pointsMoveDoorOf(d));
      await saveAsk(d, values);
    }
  };

  const read = async (d: Desk, customerId: RowId): Promise<{ guest: GuestPoints; row: AskGuest }> => {
    const rules = get().programme ?? (await programme(d));
    const found = await readGuest(d, customerId, rules, get().pointsMoved ?? new Date().toISOString());
    // A member already (they joined online), and points of theirs still wait here: they come along now, once.
    if (found.guest.member !== null && !found.guest.said && found.guest.before > 0 && rules.on) {
      try {
        await saveBring(d, await joinValues({ ...found.row, email: found.guest.member.email ?? found.row.email, mobile: found.guest.member.mobile ?? found.row.mobile }, false, ctx.staff(), keyFor(`bring:${String(customerId)}`)));
        return await readGuest(d, customerId, rules, get().pointsMoved ?? new Date().toISOString());
      } catch {
        /* They wait on: the next visit tries again. */
      }
    }
    return found;
  };

  /** Who the ticket's guest is to Offers; the ticket names them when they are a member. */
  const followGuest = async (): Promise<void> => {
    const s = get();
    const customerId = s.ticket.customerId;
    if (pointsState(s) !== 3) return;
    if (customerId === undefined) {
      nameOnTicket(null);
      return;
    }
    const seq = ++followSeq;
    const known = s.guestPoints[customerId];
    // Known from before, and maybe no connection now: they earn all the same.
    if (known?.member != null) {
      ctx.ensureTicket();
      nameOnTicket(known.member.id);
    }
    const d = door();
    const id = outbox().resolve(customerId);
    if (d === null || id === undefined) return;
    readKeys(d);
    try {
      const { guest } = await read(d, id);
      keep({ ...guest, customerId });
      if (seq !== followSeq || get().ticket.customerId !== customerId) return;
      ctx.ensureTicket();
      nameOnTicket(guest.member?.id ?? null);
    } catch {
      /* No answer: the strip says what is known, and the sale goes on. */
    }
  };

  /** The rewards on the ticket, taken back: their points return. Used when its member leaves the ticket. */
  const undoAll = async () => {
    for (const code of get().ticket.codes ?? []) if (code.reward !== undefined) await undoReward(code.id);
  };

  const putOnTicket = async (voucherId: string, name: string, reward: PointsReward | undefined): Promise<string | null> => {
    const thing = reward !== undefined && reward.worth === 'thing' && reward.source === MENU && (reward.what === null || reward.what === 'item') ? reward.sourceRow : null;
    if (thing !== null) {
      const s = get();
      const onTicket = unitsOf(s.ticket.items.filter((li) => li.rewardId === undefined)).filter((one) => one.itemId === thing).length;
      const rewarded = (s.ticket.codes ?? []).filter((code) => code.reward?.itemId === thing).length;
      if (onTicket <= rewarded) {
        if (itemById(thing) === undefined || s.unavail.includes(thing)) return t('loyalty.toastItemOff', { name });
        addedFor.set(voucherId, ctx.addUsual(thing));
      }
    }
    const saved = await ctx.savedTicket();
    if (saved === null) return t('points.offlineSwap');
    try {
      await saved.d.create('ticket_codes', { ticket_id: saved.id, typed: heldCode(voucherId) });
      await ctx.refreshTicket(saved.rid);
      return null;
    } catch (raw) {
      const added = addedFor.get(voucherId);
      if (added !== undefined) {
        addedFor.delete(voucherId);
        ctx.takeOne(added);
      }
      return codeRefusal(asSinkError(raw), name);
    }
  };

  const undoReward = async (codeId: string): Promise<void> => {
    const code = (get().ticket.codes ?? []).find((one) => one.id === codeId);
    const reward = code?.reward;
    const customerId = get().ticket.customerId;
    const saved = await ctx.savedTicket();
    if (code === undefined || reward === undefined) return;
    if (saved === null) {
      get().showToast(t('points.offlineSwap'), 'error');
      return;
    }
    try {
      await saved.d.patch('ticket_codes', codeId, { removed_at: new Date().toISOString() });
    } catch (raw) {
      get().showToast(codeRefusal(asSinkError(raw), reward.name), 'error');
      return;
    }
    const added = addedFor.get(reward.voucherId);
    if (added !== undefined) {
      addedFor.delete(reward.voucherId);
      ctx.takeOne(added);
    }
    const memberId = reward.memberId ?? (customerId === undefined ? undefined : get().guestPoints[customerId]?.member?.id);
    try {
      if (memberId !== undefined) {
        await saveAsk(saved.d, undoValues({ clientKey: deviceKey(), customerId: customerId === undefined ? null : (outbox().resolve(customerId) ?? null), memberId, voucherId: reward.voucherId, ticketId: saved.id, label: String(get().ticket.number), by: ctx.staff() }));
        get().showToast(t('points.undone', { name: reward.name }));
      }
    } catch {
      // Off the ticket, and still the guest's: the strip offers it again.
      get().showToast(t('points.stillTheirs', { name: reward.name }));
    }
    await ctx.refreshTicket(saved.rid);
    await followGuest();
  };

  return {
    followGuest,
    undoReward,
    undoAllRewards: undoAll,

    /** They said yes; `address`: the email they gave with it, for a guest who had none here. */
    sayYes: async (customerId: string, address = ''): Promise<boolean> => {
      const d = door();
      const id = outbox().resolve(customerId);
      if (get().pointsBusy) return false;
      if (d === null || id === undefined) {
        get().showToast(t('points.offlineJoin'), 'error');
        return false;
      }
      if (address.trim() !== '' && !/^\S+@\S+\.\S+$/.test(address.trim())) {
        get().showToast(t('points.badNumber'), 'error');
        return false;
      }
      set({ pointsBusy: true });
      try {
        const rules = get().programme ?? (await programme(d));
        const { guest, row } = await readGuest(d, id, rules, get().pointsMoved ?? new Date().toISOString());
        if (guest.member === null) {
          const given = address.trim() !== '' && emailKey(row.email) === null;
          if (given) row.email = address.trim();
          const what = `yes:${String(id)}`;
          // Past the three years, or never any: a plain yes brings nothing, and nothing is left behind for later.
          await saveBring(d, await joinValues(row, guest.said || guest.before === 0, ctx.staff(), keyFor(what)));
          keys.delete(what);
          // Taken: the address is theirs, and stands on the guest from now on. One that was refused never does.
          if (given) await d.patch('customers', id, { email: address.trim() }).catch(() => undefined);
        }
        const after = await read(d, id);
        keep({ ...after.guest, customerId });
        if (get().ticket.customerId === customerId) await followGuest();
        const name = after.row.name.split(/\s+/)[0] ?? '';
        get().showToast(guest.before > 0 ? t('points.joinedWith', { name, p: pointsWord(guest.before) }) : t('points.joined', { name }), 'success');
        return true;
      } catch (raw) {
        const error = asSinkError(raw);
        // Refused is answered: the next press is a new one. No answer at all is asked again under the same key.
        if (error.kind !== 'offline') keys.delete(`yes:${String(id)}`);
        get().showToast(joinRefusal(error), 'error');
        return false;
      } finally {
        set({ pointsBusy: false });
      }
    },

    /** Not now: the question goes from this ticket and comes back at the next visit. */
    notNow: () => {
      const { rid, customerId } = get().ticket;
      set((s) => ({ notNow: [...s.notNow, `${rid ?? ''}:${customerId ?? ''}`] }));
    },

    openSwap: (open: boolean, rewardId?: string) => {
      set({ swap: { ...NO_SWAP, open, first: rewardId ?? null } });
      const d = door();
      if (open && d !== null) void programme(d).then(() => followGuest(), () => undefined);
    },

    swapReward: async (rewardId: string, proof: string): Promise<boolean> => {
      const s = get();
      const customerId = s.ticket.customerId;
      const member = customerId === undefined ? undefined : s.guestPoints[customerId]?.member;
      const reward = s.programme?.rewards.find((one) => one.id === rewardId);
      if (s.swap.busy || customerId === undefined || member == null || reward === undefined) return false;
      const say = (words: string, wrong = false) => {
        set((st) => ({ swap: { ...st.swap, busy: false, words, wrong } }));
        return false;
      };
      if (ctx.offline()) return say(t('points.offlineSwap'));
      // What the reward needs, before a point is spent on it.
      const units = unitsOf(s.ticket.items);
      const hurdle = rewardHurdle(reward, units);
      if (hurdle === 'not-alone') return say(t('points.needsOther'));
      if (hurdle === 'min-spend') return say(t('points.needsMinimum', { amount: money(reward.minSpend) }));
      if (reward.worth === 'thing' && reward.source === MENU && reward.sourceRow !== null && (itemById(reward.sourceRow) === undefined || s.unavail.includes(reward.sourceRow)) && !units.some((one) => one.itemId === reward.sourceRow)) return say(t('loyalty.toastItemOff', { name: reward.name }));
      set((st) => ({ swap: { ...st.swap, open: true, busy: true, words: null, wrong: false } }));
      const what = `swap:${member.id}:${rewardId}:${s.ticket.rid ?? ''}`;
      try {
        const saved = await ctx.savedTicket();
        const guestId = outbox().resolve(customerId);
        if (saved === null || guestId === undefined) return say(t('points.offlineSwap'));
        // The voucher is held by the member's address, and the ticket has to be that address's. A member with a mobile alone has a voucher nobody holds, which the till's staff may use.
        const row = await saved.d.one('customers', guestId);
        const here = emailKey(row['email'] as string | null);
        const theirs = emailKey(member.email);
        if (theirs !== null && here !== null && here !== theirs) return say(t('points.otherAddress'));
        const ask = await saveAsk(saved.d, swapValues({ clientKey: keyFor(what), customerId: guestId, memberId: member.id, rewardId, proof, ticketId: saved.id, label: String(get().ticket.number), by: ctx.staff() }));
        keys.delete(what);
        if (theirs !== null && here === null) await saved.d.patch('customers', guestId, { email: member.email }).catch(() => undefined);
        const voucherId = await voucherOf(saved.d, ask['id']);
        const words = voucherId === null ? t('points.keptForLater', { name: reward.name }) : await putOnTicket(voucherId, reward.name, reward);
        set({ swap: { ...NO_SWAP } });
        await followGuest();
        const left = Math.max(0, get().guestPoints[customerId]?.member?.balance ?? member.balance - reward.points);
        if (words === null) get().showToast(t('points.swapped', { name: reward.name, p: pointsWord(left) }), 'success');
        else get().showToast(`${words} ${t('points.keptForLater', { name: reward.name })}`, 'error');
        return true;
      } catch (raw) {
        const error = asSinkError(raw);
        if (error.kind !== 'offline') keys.delete(what);
        return say(swapRefusal(error), error.reason === 'not-allowed');
      }
    },

    /** A reward they swapped earlier, put on this ticket. */
    useReward: async (voucherId: string): Promise<void> => {
      const s = get();
      const customerId = s.ticket.customerId;
      const open = customerId === undefined ? undefined : s.guestPoints[customerId]?.open.find((one) => one.voucherId === voucherId);
      if (open === undefined || s.pointsBusy) return;
      const reward = s.programme?.rewards.find((one) => one.id === open.rewardId);
      const hurdle = reward === undefined ? null : rewardHurdle(reward, unitsOf(s.ticket.items));
      if (hurdle !== null) {
        s.showToast(hurdle === 'not-alone' ? t('points.needsOther') : t('points.needsMinimum', { amount: money(reward!.minSpend) }), 'error');
        return;
      }
      set({ pointsBusy: true });
      const words = await putOnTicket(voucherId, open.name, reward);
      set({ pointsBusy: false });
      get().showToast(words ?? t('points.onTicket', { name: open.name }), words === null ? 'success' : 'error');
      await followGuest();
    },

    /** The people a name, a number, a mobile or an email finds. */
    findGuests: (query: string) => {
      const seq = ++searchSeq;
      set({ foundQuery: query, ...(query.trim() === '' ? { found: [], foundBusy: false } : { foundBusy: true }) });
      if (query.trim() === '') return;
      const d = door();
      if (d === null) {
        set({ foundBusy: false, found: null });
        return;
      }
      void searchGuests(d, query).then(
        (found) => (seq === searchSeq ? set({ found, foundBusy: false }) : undefined),
        () => (seq === searchSeq ? set({ found: null, foundBusy: false }) : undefined),
      );
    },

    /** Somebody found, put on the ticket. A member who joined online gets a row of the till's own first. */
    takeGuest: async (guest: FoundGuest): Promise<void> => {
      let id = guest.customerId;
      if (id === null) {
        const row = await outbox().insert('customers', 'customers', { name: guest.name === '' ? (guest.email ?? '') : guest.name, mobile: guest.mobile ?? '', email: guest.email }, { onRefused: () => undefined });
        if (row === null || row['id'] === undefined) {
          get().showToast(t('toast.notSaved'), 'error');
          return;
        }
        id = String(row['id']);
      }
      const member: Member = { id, memberNo: null, name: guest.name, mobile: guest.mobile, email: guest.email, joinedAt: 0, points: 0, lifetime: 0, visits: 0 };
      set((s) => ({ members: { ...s.members, [id]: { ...member, ...s.members[id] } }, findOpen: false, found: [], foundQuery: '' }));
      get().attachMember(id);
    },

    /** Somebody new, who has just said yes: a guest of the till, on this ticket, and a member. */
    enrollGuest: async (who: { name: string; mobile: string; email: string; textsOk: boolean }): Promise<boolean> => {
      const d = door();
      if (d === null) {
        get().showToast(t('points.offlineJoin'), 'error');
        return false;
      }
      const email = emailKey(who.email);
      const digits = who.mobile.replace(/\D+/g, '');
      try {
        // One row a person: whoever has this mobile or this address already is that person.
        const found = [...(digits.length >= 6 ? await searchGuests(d, digits) : []), ...(email === null ? [] : await searchGuests(d, email))].filter((one) => one.customerId !== null);
        const known = found.find((one) => (digits !== '' && (one.mobile ?? '').replace(/\D+/g, '') === digits) || (email !== null && emailKey(one.email) === email));
        let row: SinkRow | null;
        if (known !== undefined) {
          row = { id: known.customerId };
        } else row = (await d.create('customers', { name: who.name.trim(), mobile: who.mobile.trim(), email: email === null ? null : who.email.trim() })).data;
        const id = String(row['id']);
        await get().takeGuest({ customerId: id, memberId: null, name: known?.name ?? who.name.trim(), mobile: known?.mobile ?? (who.mobile.trim() === '' ? null : who.mobile.trim()), email: known?.email ?? (email === null ? null : who.email.trim()) });
        if (who.textsOk) void get().recordTextAnswer({ kind: 'customer', id }, { state: 'yes', how: 'in-person' });
        return await get().sayYes(id, who.email);
      } catch (raw) {
        get().showToast(joinRefusal(asSinkError(raw)), 'error');
        return false;
      }
    },

    /** A manager takes brought points back from the member they went to: they wait at the till again. */
    undoBrought: async (reason: string): Promise<boolean> => {
      const { picked, pickedBrought: brought, pointsBusy } = get();
      const d = door();
      if (pointsBusy || picked === null || brought === null || reason.trim() === '') return false;
      if (d === null) {
        get().showToast(t('points.offlineSwap'), 'error');
        return false;
      }
      set({ pointsBusy: true });
      try {
        await d.patch('points_asks', brought.askId, unbringValues(brought, reason));
        await keyGuests(pointsMoveDoorOf(d)).catch(() => undefined);
        get().showToast(t('points.waitAgain', { p: pointsWord(brought.points) }), 'success');
        set((s) => {
          const { [picked.customerId ?? '']: _was, ...guestPoints } = s.guestPoints;
          return { guestPoints };
        });
        get().pickGuest(picked);
        if (get().ticket.customerId === picked.customerId) await followGuest();
        return true;
      } catch (raw) {
        get().showToast(t(asSinkError(raw).reason === 'empty' ? 'points.belowZero' : 'toast.notSaved'), 'error');
        return false;
      } finally {
        set({ pointsBusy: false });
      }
    },

    /** The Loyalty screen's chosen person: their points, and what happened to them. */
    pickGuest: (guest: FoundGuest | null) => {
      const seq = ++pickSeq;
      set({ picked: guest, pickedPoints: null, pickedActivity: null, pickedUnread: false, pickedBrought: null });
      const d = door();
      if (guest === null || d === null) return;
      readKeys(d);
      void (async () => {
        const rules = await programme(d);
        let points: GuestPoints;
        if (guest.customerId !== null) points = (await readGuest(d, guest.customerId, rules, get().pointsMoved ?? new Date().toISOString())).guest;
        else {
          const [row] = await d.rows('offers:points_members', { column: 'id', op: 'eq', value: Number(guest.memberId) }, 1);
          points = {
            customerId: '',
            is: 'member',
            before: 0,
            said: true,
            open: [],
            member: { id: String(guest.memberId), name: guest.name, email: guest.email, mobile: guest.mobile, balance: Number(row?.['balance'] ?? 0), ever: Number(row?.['ever'] ?? 0), level: rules.levels.find((level) => level.id === String(row?.['level_id'] ?? ''))?.name ?? null },
          };
        }
        const activity: { entries: MemberEntry[]; ends: { points: number; on: string } | null } = points.member === null ? { entries: [], ends: null } : await memberActivity(d, points.member.id);
        const brought = points.member === null || guest.customerId === null || !isManager(get().access) ? null : await readBrought(d, guest.customerId);
        if (seq === pickSeq) set({ pickedPoints: points, pickedActivity: activity, pickedBrought: brought });
      })().catch(() => {
        if (seq === pickSeq) set({ pickedUnread: true });
      });
    },
  };
}
