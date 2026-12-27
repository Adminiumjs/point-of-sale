/**
 * THE GUESTS' POINTS, ONCE OFFERS & GIFT CARDS KEEPS THEM.
 *
 * The till's own points are two columns and a history (`state/points.ts`).
 * After the owner has moved them, Offers keeps a member's balance, their level
 * and the rewards, and the till only asks: who is this guest, may they join,
 * swap this reward, undo it. Every request is a row of `points_asks`, saved
 * with the cashier's own rights; Offers answers by taking it or refusing it.
 *
 * What a sale earns and what a refund takes back is not asked for here at all:
 * the ticket names its member (`tickets.points_member`) and Adminium does the
 * rest when it is paid. So a sale never waits for points.
 *
 * Nothing here holds state. It speaks through a `PointsDoor`, which the till's
 * desk and the contract's callers both are.
 */
import type { ListCondition } from '../data/snapshotPort';
import type { RowId, SinkRow } from '../data/sink';

/** The calls these need: the till's `Desk` has them all. */
export interface PointsDoor {
  rows(ref: string, where?: ListCondition, max?: number): Promise<SinkRow[]>;
  one(ref: string, id: RowId): Promise<SinkRow>;
  create(ref: string, values: SinkRow): Promise<{ data: SinkRow }>;
}

/**
 * Who keeps the points.
 *
 *   1  the till, as ever: Offers is not attached, or keeps no points;
 *   2  the till still, and Offers could: managers are shown the way to the move;
 *   3  Offers: the owner has moved them (`settings.points_in_offers`);
 *   4  moved, and Offers is switched off: nobody gives points until it is back.
 *      The till's own do not come back by themselves: half the guests' points
 *      would be in neither place.
 */
export const pointsStateOf = (c: { offers: boolean; moved: boolean }): 1 | 2 | 3 | 4 => (c.moved ? (c.offers ? 3 : 4) : c.offers ? 2 : 1);

export interface PointsLevel {
  id: string;
  name: string;
  from: number;
}
export interface PointsReward {
  id: string;
  name: string;
  points: number;
  worth: 'amount' | 'thing';
  /** What it takes off, for an amount. */
  value: number | null;
  /** For a thing: an item, a category… and which. */
  what: string | null;
  source: string | null;
  sourceRow: string | null;
  minSpend: number;
  notAlone: boolean;
  days: number;
}
export interface Programme {
  on: boolean;
  by: 'money' | 'order';
  each: number;
  from: number;
  months: number;
  terms: string | null;
  levels: PointsLevel[];
  rewards: PointsReward[];
}
export interface PointsMember {
  id: string;
  name: string;
  email: string | null;
  mobile: string | null;
  balance: number;
  ever: number;
  level: string | null;
}
/** A reward the member already swapped points for and has not used. */
export interface OpenReward {
  voucherId: string;
  name: string;
  last4: string;
  /** The last day it is good, as `YYYY-MM-DD`; null for one without an end. */
  until: string | null;
  rewardId: string | null;
}
/** What the till knows of one guest's points. */
export interface GuestPoints {
  customerId: string;
  /** `member`; `old`: points from the till's own time wait for their yes; `guest`: neither. */
  is: 'member' | 'old' | 'guest';
  member: PointsMember | null;
  /** The points that wait, for `old`. */
  before: number;
  /** They have said yes once at this till: their old points were brought then, or there were none. */
  said: boolean;
  open: OpenReward[];
}
/** A guest, as the till's own `customers` row has them. */
export interface AskGuest {
  id: RowId;
  name: string;
  email: string | null;
  mobile: string | null;
  memberNo: string | null;
}

export const ASKS = 'pos:points_asks';
export const MENU = 'pos:menu_items';
/** Points from the till's own time are offered for three years after the move. */
export const BEFORE_MONTHS = 36;

const text = (value: unknown): string | null => (value === null || value === undefined || value === '' ? null : String(value));
const num = (value: unknown): number => (value === null || value === undefined || value === '' ? 0 : Number(value));
const yes = (value: unknown): boolean => value === true || value === 1 || value === '1' || value === 'true';
const key = (value: unknown): RowId => (typeof value === 'number' ? value : /^\d+$/.test(String(value)) ? Number(value) : String(value));
const eq = (column: string, value: unknown): ListCondition => ({ column, op: 'eq', value }) as ListCondition;

/**
 * A mobile in the one spelling Offers takes: digits, a leading + when the
 * number has its country (00 is one). Null for what is no number.
 */
export function mobileKey(typed: string | null | undefined): string | null {
  const trimmed = (typed ?? '').trim();
  const digits = trimmed.replace(/\D+/g, '');
  if (digits.length < 6) return null;
  if (trimmed.startsWith('+')) return digits.length > 15 ? null : `+${digits}`;
  if (digits.startsWith('00')) return digits.length - 2 < 6 || digits.length - 2 > 15 ? null : `+${digits.slice(2)}`;
  return digits.length > 15 ? null : digits;
}
/** An address as Offers compares it. */
export const emailKey = (typed: string | null | undefined): string | null => {
  const clean = (typed ?? '').trim().toLowerCase();
  return clean === '' ? null : clean;
};

/** The last day the till's own points are still offered. */
export function beforeUntil(movedAt: string): Date {
  const until = new Date(movedAt);
  until.setMonth(until.getMonth() + BEFORE_MONTHS);
  return until;
}

export async function readProgramme(door: PointsDoor): Promise<Programme> {
  const [settings, levels, rewards] = await Promise.all([door.rows('offers:settings', undefined, 1), door.rows('offers:points_levels', undefined, 200), door.rows('offers:points_rewards', undefined, 400)]);
  const row = settings[0] ?? {};
  return {
    on: row['points_state'] === 'on',
    by: row['points_by'] === 'order' ? 'order' : 'money',
    each: num(row['points_each'] ?? 1),
    from: num(row['points_from']),
    months: num(row['points_months'] ?? 36),
    terms: text(row['points_terms']),
    levels: levels.map((level) => ({ id: String(level['id']), name: String(level['name'] ?? ''), from: num(level['from_points']) })).sort((a, b) => a.from - b.from),
    rewards: rewards
      .filter((reward) => yes(reward['active']))
      .sort((a, b) => num(a['position']) - num(b['position']) || num(a['points']) - num(b['points']))
      .map((reward) => ({
        id: String(reward['id']),
        name: String(reward['name'] ?? ''),
        points: num(reward['points']),
        worth: reward['worth'] === 'thing' ? ('thing' as const) : ('amount' as const),
        value: text(reward['value']) === null ? null : num(reward['value']),
        what: text(reward['what']),
        source: text(reward['source_table']),
        sourceRow: text(reward['source_row']),
        minSpend: num(reward['min_spend']),
        notAlone: yes(reward['not_alone']),
        days: num(reward['valid_days'] ?? 30),
      })),
  };
}

/** What paying this ticket brings: the till's estimate of Offers' own sum, for the line under the member's name. */
export function brings(programme: Programme, net: number): number {
  if (!programme.on || net <= 0 || net < programme.from) return 0;
  return Math.max(0, Math.floor((programme.by === 'order' ? programme.each : net * programme.each) + 1e-9));
}

/** The level above, how far off it is, and how far along (0–100); null at the top, or with no levels. */
export function levelAbove(programme: Programme, ever: number): { name: string; need: number; pct: number } | null {
  const next = programme.levels.find((level) => level.from > ever);
  return next === undefined ? null : { name: next.name, need: next.from - ever, pct: Math.min(100, Math.floor((Math.max(0, ever) / next.from) * 100)) };
}

const memberOf = (row: SinkRow, levels: readonly PointsLevel[]): PointsMember => ({
  id: String(row['id']),
  name: String(row['name'] ?? ''),
  email: text(row['email']),
  mobile: text(row['mobile']),
  balance: num(row['balance']),
  ever: num(row['ever']),
  level: levels.find((level) => level.id === String(row['level_id'] ?? ''))?.name ?? null,
});

/** Follows a member joined into another to the one who stands for them now. */
async function standing(door: PointsDoor, row: SinkRow | undefined): Promise<SinkRow | null> {
  let at = row;
  for (let step = 0; at !== undefined && step < 5; step += 1) {
    if (yes(at['forgotten'])) return null;
    if (at['state'] !== 'left') return at;
    const into = text(at['merged_into']);
    if (into === null || into === String(at['id'])) return null;
    at = (await door.rows('offers:points_members', eq('id', key(into)), 1))[0];
  }
  return null;
}

/**
 * The member a guest is: the one their own yes made, then the one with their
 * address, then the one with their number. A member erased, or who left, is
 * nobody.
 */
export async function findMember(door: PointsDoor, guest: Pick<AskGuest, 'email' | 'mobile'> & { id?: RowId | null }, levels: readonly PointsLevel[] = []): Promise<PointsMember | null> {
  if (guest.id !== undefined && guest.id !== null) {
    const asks = (await door.rows('points_asks', { and: [eq('customer_id', key(guest.id)), { column: 'kind', op: 'in', value: ['bring', 'join'] }] } as ListCondition, 200)).filter((ask) => ask['state'] !== 'undone').sort((a, b) => num(b['id']) - num(a['id']));
    for (const ask of asks.slice(0, 5)) {
      const made = await standing(door, (await door.rows('offers:points_members', { and: [eq('old_table', ASKS), eq('old_row', String(ask['id']))] } as ListCondition, 1))[0]);
      if (made !== null) return memberOf(made, levels);
    }
  }
  const email = emailKey(guest.email);
  const mobile = mobileKey(guest.mobile);
  for (const [column, value] of [
    ['email', email],
    ['mobile', mobile],
  ] as const) {
    if (value === null) continue;
    for (const row of await door.rows('offers:points_members', eq(column, value), 20)) {
      const found = await standing(door, row);
      if (found !== null) return memberOf(found, levels);
    }
  }
  return null;
}

/** The rewards a member holds and has not used, the one that ends first at the top. */
export async function openRewards(door: PointsDoor, memberId: string, today = new Date().toISOString().slice(0, 10)): Promise<OpenReward[]> {
  const rows = await door.rows('offers:vouchers', { and: [eq('points_member_id', key(memberId)), eq('status', 'issued')] } as ListCondition, 200);
  return rows
    .map((row) => ({ voucherId: String(row['id']), name: String(row['public_name'] ?? ''), last4: String(row['code_last4'] ?? ''), until: text(row['expires_on'])?.slice(0, 10) ?? null, rewardId: text(row['points_reward_id']) }))
    .filter((one) => one.until === null || one.until >= today)
    .sort((a, b) => (a.until ?? '9').localeCompare(b.until ?? '9'));
}

/** Everything the till shows of one guest's points, read now. */
export async function readGuest(door: PointsDoor, customerId: RowId, programme: Programme, movedAt: string, now = new Date()): Promise<{ guest: GuestPoints; row: AskGuest }> {
  const row = (await door.rows('customers', eq('id', key(customerId)), 1))[0] ?? {};
  const ask: AskGuest = { id: key(customerId), name: String(row['name'] ?? ''), email: text(row['email']), mobile: text(row['mobile']), memberNo: text(row['member_no']) };
  const said = num(row['points_said']) > 0;
  const before = said || beforeUntil(movedAt) < now ? 0 : Math.max(0, num(row['points_kept']));
  const member = await findMember(door, ask, programme.levels);
  const open = member === null ? [] : await openRewards(door, member.id);
  return { row: ask, guest: { customerId: String(customerId), is: member !== null ? 'member' : before > 0 ? 'old' : 'guest', member, before, said, open } };
}

/**
 * The guest said yes: they are a member from now on, and the points they had
 * in the till come along, once. `key` is made with the first press and sent
 * again with a second, so a lost answer never asks twice.
 */
export async function joinValues(guest: AskGuest, said: boolean, by: string, clientKey: string): Promise<SinkRow> {
  return {
    client_key: clientKey,
    // `bring` goes once for a guest, whatever is pressed: the points of the till's own time cannot come twice.
    kind: said ? 'join' : 'bring',
    customer_id: guest.id,
    name: guest.name === '' ? null : guest.name.slice(0, 80),
    email: emailKey(guest.email),
    mobile: mobileKey(guest.mobile),
    old_number: guest.memberNo,
    by: by.slice(0, 120),
  };
}

export interface SwapAsk {
  clientKey: string;
  customerId: RowId | null;
  memberId: string;
  rewardId: string;
  /** Their email, or the last three digits of their mobile. */
  proof: string;
  ticketId: RowId | null;
  label: string | null;
  by: string;
}
export const swapValues = (ask: SwapAsk): SinkRow => ({
  client_key: ask.clientKey,
  kind: 'swap',
  customer_id: ask.customerId === null ? null : key(ask.customerId),
  member_id: key(ask.memberId),
  reward_id: key(ask.rewardId),
  proof: ask.proof.trim(),
  ticket_id: ask.ticketId === null ? null : key(ask.ticketId),
  label: ask.label,
  by: ask.by.slice(0, 120),
});
export const undoValues = (ask: { clientKey: string; customerId: RowId | null; memberId: string; voucherId: string; ticketId: RowId | null; label: string | null; by: string }): SinkRow => ({
  client_key: ask.clientKey,
  kind: 'undo',
  customer_id: ask.customerId === null ? null : key(ask.customerId),
  member_id: key(ask.memberId),
  voucher_id: key(ask.voucherId),
  ticket_id: ask.ticketId === null ? null : key(ask.ticketId),
  label: ask.label,
  by: ask.by.slice(0, 120),
});

const taken = (raw: unknown): boolean => (raw as { code?: unknown } | null)?.code === 'UNIQUE_VIOLATION';

/**
 * Saves an ask once. Sent again under the same key after a lost answer, "that
 * key is taken" means the first one was saved: its row is the answer.
 */
export async function saveAsk(door: PointsDoor, values: SinkRow): Promise<SinkRow> {
  try {
    return (await door.create('points_asks', values)).data;
  } catch (raw) {
    if (!taken(raw)) throw raw;
    const mine = (await door.rows('points_asks', eq('client_key', values['client_key']), 1))[0];
    if (mine !== undefined) return mine;
    // Another till brought this guest's points a moment ago: they said yes there, and that is what was asked.
    if (values['kind'] === 'bring') {
      const theirs = (await door.rows('points_asks', { and: [eq('customer_id', values['customer_id']), eq('kind', 'bring'), eq('state', 'kept')] } as ListCondition, 1))[0];
      if (theirs !== undefined) return theirs;
    }
    throw raw;
  }
}

/** Points from the till's own time that a guest brought, who asked for it, and the member who has them now. */
export interface Brought {
  askId: string;
  points: number;
  /** Who stood at the till, and whose sign-in it was. */
  by: string | null;
  signedIn: string | null;
  at: string | null;
  memberId: string;
}
export async function readBrought(door: PointsDoor, customerId: RowId): Promise<Brought | null> {
  const [ask] = await door.rows('points_asks', { and: [eq('customer_id', key(customerId)), eq('kind', 'bring'), eq('state', 'kept')] } as ListCondition, 1);
  if (ask === undefined || num(ask['kept']) <= 0) return null;
  const [entry] = await door.rows('offers:points_entries', { and: [eq('source_table', ASKS), eq('source_row', String(ask['id']))] } as ListCondition, 1);
  if (entry === undefined) return null;
  return { askId: String(ask['id']), points: num(ask['kept']), by: text(ask['by']), signedIn: text(ask['written_by']), at: text(ask['at']), memberId: String(entry['member_id']) };
}
/** Takes brought points back from the member they went to: they wait at the till again, for the right one. */
export const unbringValues = (brought: Brought, reason: string): SinkRow => ({ state: 'undone', undone_member: key(brought.memberId), undone_reason: reason.trim().slice(0, 200) });

/** The voucher a swap made. */
export async function voucherOf(door: PointsDoor, askId: unknown): Promise<string | null> {
  const entries = await door.rows('offers:points_entries', { and: [eq('source_table', ASKS), eq('source_row', String(askId))] } as ListCondition, 20);
  const made = entries.find((entry) => entry['kind'] === 'swap' && text(entry['voucher_id']) !== null);
  return made === undefined ? null : String(made['voucher_id']);
}

/** What a voucher held by the ticket's own customer is typed as: its number, never its code. */
export const heldCode = (voucherId: string): string => `held:${voucherId}`;
export const voucherTyped = (typed: string): string | null => /^held:(\w+)$/.exec(typed)?.[1] ?? null;

/** Why this reward cannot go on a ticket with these goods, before a point is spent on it. */
export function rewardHurdle(reward: PointsReward, goods: { itemId: string; amount: number }[]): 'not-alone' | 'min-spend' | null {
  const own = reward.worth === 'thing' && reward.source === MENU ? reward.sourceRow : null;
  // The free one is none of what is paid for.
  let skipped = false;
  const others = goods.filter((line) => {
    if (own === null || skipped || line.itemId !== own) return true;
    skipped = true;
    return false;
  });
  const paid = others.reduce((sum, line) => sum + line.amount, 0);
  if (reward.notAlone && paid <= 0) return 'not-alone';
  if (reward.minSpend > 0 && goods.reduce((sum, line) => sum + line.amount, 0) < reward.minSpend) return 'min-spend';
  return null;
}

/** Somebody the search found: a guest of the till, or a member who only joined online. */
export interface FoundGuest {
  customerId: string | null;
  memberId: string | null;
  name: string;
  mobile: string | null;
  email: string | null;
}

const literal = (typed: string): string => typed.replace(/[%_\\]/g, '');
const digitsOf = (typed: string | null): string => (typed ?? '').replace(/\D+/g, '');

/** Guests and members by name, number, mobile or email. Three letters or digits at least: nobody lists them all. */
export async function searchGuests(door: PointsDoor, typed: string): Promise<FoundGuest[]> {
  const query = typed.trim();
  const digits = /[\p{L}@]/u.test(query) ? '' : digitsOf(query);
  if (digits === '' ? query.length < 2 : digits.length < 3) return [];
  const like = (column: string, value: string): ListCondition => ({ column, op: 'ilike', value: `%${literal(value)}%` }) as ListCondition;
  // A number is kept as it was typed, so only its last four digits are sure to stand side by side; the rest is checked here.
  const tail = digits.slice(-4);
  const guestsWhere = digits === '' ? { or: [like('name', query), like('email', query)] } : { or: [eq('member_no', digits), like('mobile', tail)] };
  // A whole mobile number is no member's: past what a key can be, PostgreSQL refuses the question itself.
  const asId = Number(digits) - 10000;
  const cardId = asId > 0 && asId <= 2147483647 ? asId : null;
  const membersWhere = digits === '' ? { or: [like('name', query), like('email', query)] } : { or: [...(cardId === null ? [] : [eq('id', cardId)]), like('mobile', tail)] };
  const [guests, members] = await Promise.all([door.rows('customers', guestsWhere as ListCondition, 200), door.rows('offers:points_members', { and: [eq('state', 'active'), membersWhere] } as ListCondition, 200)]);
  const out: FoundGuest[] = [];
  for (const row of guests) {
    if (digits !== '' && digitsOf(text(row['member_no'])) !== digits && !digitsOf(text(row['mobile'])).includes(digits)) continue;
    out.push({ customerId: String(row['id']), memberId: null, name: String(row['name'] ?? ''), mobile: text(row['mobile']), email: text(row['email']) });
  }
  for (const row of members) {
    if (yes(row['forgotten'])) continue;
    if (digits !== '' && String(10000 + num(row['id'])) !== digits && !digitsOf(text(row['mobile'])).includes(digits)) continue;
    const email = emailKey(text(row['email']));
    const mobile = mobileKey(text(row['mobile']));
    // One person, once: the till's own row of them is the one a ticket can carry.
    const own =
      out.some((one) => one.customerId !== null && ((email !== null && emailKey(one.email) === email) || (mobile !== null && mobileKey(one.mobile) === mobile))) ||
      (email !== null && (await door.rows('customers', { column: 'email', op: 'ilike', value: literal(email) } as ListCondition, 1)).some((one) => out.some((there) => there.customerId === String(one['id']))));
    if (!own) out.push({ customerId: null, memberId: String(row['id']), name: String(row['name'] ?? ''), mobile: text(row['mobile']), email: text(row['email']) });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name)).slice(0, 50);
}

/** One line of a member's history in Offers. */
export interface MemberEntry {
  id: string;
  kind: string;
  points: number;
  label: string | null;
  at: string;
}
/** The latest of it, newest first, and the next points to end. */
export async function memberActivity(door: PointsDoor, memberId: string): Promise<{ entries: MemberEntry[]; ends: { points: number; on: string } | null }> {
  const [entries, lots] = await Promise.all([
    door.rows('offers:points_entries', eq('member_id', key(memberId)), 1000),
    door.rows('offers:points_lots', { and: [eq('member_id', key(memberId)), eq('state', 'open')] } as ListCondition, 200),
  ]);
  const next = lots.filter((lot) => num(lot['points_left']) > 0 && text(lot['ends_on']) !== null).sort((a, b) => String(a['ends_on']).localeCompare(String(b['ends_on'])))[0];
  return {
    entries: entries
      .filter((entry) => num(entry['points']) !== 0)
      .sort((a, b) => num(b['id']) - num(a['id']))
      .slice(0, 20)
      .map((entry) => ({ id: String(entry['id']), kind: String(entry['kind'] ?? ''), points: num(entry['points']), label: text(entry['source_label']), at: String(entry['at'] ?? '') })),
    ends: next === undefined ? null : { points: num(next['points_left']), on: String(next['ends_on']).slice(0, 10) },
  };
}
