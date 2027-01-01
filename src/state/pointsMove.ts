/**
 * MOVING THE TILL'S OWN POINTS INTO OFFERS & GIFT CARDS — one button.
 *
 * What moves is what guests may still spend, and nothing else. Nobody becomes
 * a member by it: each guest is asked at their next visit, and their points
 * come along with their yes.
 *
 *   1. CHECK    no open or held ticket carries a reward bought with old points;
 *   2. SET UP   the till's levels and rewards are made in Offers and its points
 *               are switched on. A programme the owner already runs there stays
 *               as it is; only rewards it does not have are added;
 *   3. KEEP     every guest's points are written down beside them, as what waits,
 *               with the email and mobile their row has now: they are brought
 *               to that email and that mobile and to no other;
 *   4. COMPARE  read again: what is written down is what the history says, for
 *               every guest, or it is written again;
 *   5. SWITCH   one save (`settings.points_in_offers`). Until then the till
 *               gives its own points as ever; from then on Offers does;
 *   6. SETTLE   what another till wrote the old way in that moment is added to
 *               what waits.
 *
 * Every step is an ordinary save of the owner's, and each says only what
 * should be there: stopping anywhere loses nothing and pressing again goes on.
 *
 * WHAT COUNTS. A row of the old history counts when a paid ticket of that guest
 * stands behind it, or when it was written by hand by somebody Adminium knows
 * may do that (`loyalty_ledger.counts`, worked out by Adminium). Every other
 * row is shown to the owner with who wrote it and when, and is theirs to
 * decide: it never becomes points by itself.
 *
 * A shop that moved with an earlier version (`settings.points_checked` is not
 * set) had every row counted. Nothing is taken from anybody there: a guest with
 * such a row keeps what waits as it is until the owner has decided on it.
 *
 * From the switch on Adminium refuses any new row of the old history. What
 * still comes in from before it (a till that was offline, a refund on a ticket
 * from before) is listed for the owner. A row whose ticket has already earned
 * in Offers is never counted.
 */
import type { SinkRow } from '../data/sink';
import type { ListCondition } from '../data/snapshotPort';
import { MoveRefused } from './move';
import { pointsFor, TIERS, type Tier } from './points';
import { BEFORE_MONTHS, emailKey, findMember, MENU, mobileKey } from './memberPoints';

export type PointsMoveTable = 'tickets' | 'refunds' | 'ticket_items' | 'settings' | 'customers' | 'loyalty_ledger' | 'rewards' | 'menu_items' | 'points_asks' | 'offers:settings' | 'offers:points_levels' | 'offers:points_rewards' | 'offers:points_members';

export interface PointsMoveDoor {
  rows(table: PointsMoveTable, where?: ListCondition): Promise<SinkRow[]>;
  patch(table: PointsMoveTable, id: unknown, values: SinkRow): Promise<void>;
  create(table: PointsMoveTable, values: SinkRow): Promise<void>;
  /** Who wrote a row and when, from Adminium's own history; null when it does not say. */
  writtenBy(table: PointsMoveTable, id: unknown): Promise<{ by: string | null; at: string } | null>;
}

export type PointsMoveOutcome =
  | { state: 'done'; guests: number; points: number }
  /** Open or held tickets carry a reward bought with the till's own points. */
  | { state: 'blocked'; tickets: string[] }
  /** Not somebody who may move the points: nothing has moved. */
  | { state: 'ask-owner' }
  /** The points in Offers are being ended there: nothing was written. */
  | { state: 'ending' }
  /** The till sold on faster than the sums could be compared: nothing has switched over. */
  | { state: 'busy' }
  | { state: 'refused'; code: string; reason: string | null };

export interface PointsMoveWords {
  levels: Record<Tier, string>;
  /** What a guest agrees to, in the shop's language. */
  terms: string;
}

export interface PointsLook {
  guests: number;
  withPoints: number;
  points: number;
  rewards: { id: string; name: string; points: number; itemId: string; gone: boolean }[];
  /** Offers' own programme runs already: its settings stay. */
  running: boolean;
  /** Rows no paid ticket stands behind: they do not come over until the owner says so. */
  doubts: DoubtRow[];
}

/** A row of the old history that does not count by itself. */
export interface DoubtRow {
  id: string;
  at: string;
  customerId: string;
  name: string;
  ticket: string | null;
  points: number;
  why: 'by-hand' | 'no-ticket' | 'ticket' | 'twice';
  /** Who wrote it, as Adminium's history has it. */
  by: string | null;
  /** The guest has brought their points already: what is wrong is put right in Offers. */
  said: boolean;
}

const num = (value: unknown): number => (value === null || value === undefined || value === '' ? 0 : Number(value));
const empty = (value: unknown): boolean => value === null || value === undefined || value === '';
const yes = (value: unknown): boolean => value === true || value === 1 || value === '1' || value === 'true';
const time = (value: unknown): number => {
  const at = Date.parse(String(value ?? ''));
  return Number.isNaN(at) ? 0 : at;
};
const key = (value: unknown): string | number => (/^\d+$/.test(String(value)) ? Number(value) : String(value));
const isRefusal = (error: unknown, ...status: number[]): boolean => error instanceof MoveRefused && status.includes(error.status);
/** The guests written at once: enough to be quick, few enough to leave the tills their turn. */
const SIDE_BY_SIDE = 4;
const ROUNDS = 6;

/** Points nobody has decided on yet: written down, and not counted. */
const isDoubt = (row: SinkRow): boolean => num(row['counts']) === 0 && num(row['points']) > 0 && (empty(row['review']) || row['review'] === 'new');
const doubtsWhere = { and: [{ column: 'counts', op: 'eq', value: 0 }, { column: 'review', op: 'eq', value: 'new' }] } as ListCondition;

/** What a guest's row has to be reached by, in the spelling Offers compares. Written beside the points that wait. */
export function keysOf(row: SinkRow, now: Date): SinkRow {
  const email = emailKey(empty(row['email']) ? null : String(row['email']));
  const mobile = mobileKey(empty(row['mobile']) ? null : String(row['mobile']));
  // As old as what was read: an email changed in between leaves these keys behind, and they are read again.
  return { email_key: email, mobile_key: mobile, keys: (email === null ? 0 : 1) + (mobile === null ? 0 : 2), keyed_at: new Date(empty(row['reach_at']) ? now.getTime() : time(row['reach_at']) + 1000).toISOString() };
}

interface Waits {
  id: unknown;
  values: SinkRow;
  differs: boolean;
}
/** What waits for each guest: what the counted rows of the till's own history leave them, never below nothing. */
function waiting(customers: readonly SinkRow[], twice: ReadonlyMap<string, { points: number; ever: number }>, now: Date, leaveAlone: ReadonlySet<string> = new Set()): Waits[] {
  return customers.flatMap((row) => {
    const left = twice.get(String(row['id'])) ?? { points: 0, ever: 0 };
    const own = num(row['kept_late']);
    const alone = leaveAlone.has(String(row['id']));
    const kept = alone ? num(row['points_kept']) : Math.max(0, num(row['points_good']) - left.points + own);
    const ever = alone ? num(row['ever_kept']) : Math.max(kept, num(row['ever_good']) - left.ever + own);
    // A guest who never had a point has nothing to write down.
    if (kept === 0 && ever === 0 && empty(row['points_kept'])) return [];
    const same = !empty(row['points_kept']) && num(row['points_kept']) === kept && num(row['ever_kept']) === ever;
    const keyed = kept === 0 || !empty(row['has']);
    return [{ id: row['id'], values: { ...(same ? {} : { points_kept: kept, ever_kept: ever }), ...(keyed ? {} : keysOf(row, now)) }, differs: !same || !keyed }];
  });
}

/**
 * Two rows for one paid ticket, from before Adminium refused the second: the
 * first ones count up to what the ticket is worth, the rest is the owner's to look at.
 */
export async function markDoubled(door: PointsMoveDoor): Promise<void> {
  for (const ticket of await door.rows('tickets', { column: 'points_open', op: 'lt', value: 0 } as ListCondition)) {
    let left = num(ticket['points_worth']);
    const rows = (await door.rows('loyalty_ledger', { and: [{ column: 'ticket_id', op: 'eq', value: ticket['id'] }, { column: 'kind', op: 'eq', value: 'earn' }] } as ListCondition)).filter((row) => num(row['points']) > 0);
    for (const row of rows.sort((a, b) => time(a['at']) - time(b['at']))) {
      const fits = num(row['points']) <= left;
      if (fits) left -= num(row['points']);
      else if (!yes(row['doubled']) && isTouchable(row)) await door.patch('loyalty_ledger', row['id'], { doubled: true });
    }
  }
}
const isTouchable = (row: SinkRow): boolean => empty(row['review']) || row['review'] === 'new';

/** The most rows shown at once: the next ones come up when these are decided. */
const DOUBTS_MAX = 300;

/** The rows that wait for the owner's word, the largest first, with who wrote each. */
export async function readDoubts(door: PointsMoveDoor, customers: readonly SinkRow[]): Promise<DoubtRow[]> {
  const rows = (await door.rows('loyalty_ledger', doubtsWhere)).filter(isDoubt).sort((a, b) => num(b['points']) - num(a['points'])).slice(0, DOUBTS_MAX);
  if (rows.length === 0) return [];
  const guests = new Map(customers.map((row) => [String(row['id']), row] as const));
  const numbers = await ticketNumbers(door, rows);
  const out = rows.map((row): DoubtRow => {
    const guest = guests.get(String(row['customer_id']));
    return {
      id: String(row['id']),
      at: String(row['at']),
      customerId: String(row['customer_id']),
      name: String(guest?.['name'] ?? ''),
      ticket: numbers.get(String(row['ticket_id'])) ?? null,
      points: num(row['points']),
      why: yes(row['doubled']) ? 'twice' : row['kind'] === 'adjust' ? 'by-hand' : empty(row['ticket_id']) ? 'no-ticket' : 'ticket',
      by: empty(row['written_by']) ? null : String(row['written_by']),
      said: num(guest?.['points_said']) > 0,
    };
  });
  await sideBySide(out, async (one) => {
    const wrote = await door.writtenBy('loyalty_ledger', key(one.id)).catch(() => null);
    if (wrote === null) return;
    one.by = wrote.by ?? one.by;
    // When it was written, as Adminium knows it: the row's own date is typed.
    one.at = wrote.at;
  });
  return out;
}

async function ticketNumbers(door: PointsMoveDoor, rows: readonly SinkRow[]): Promise<Map<string, string>> {
  const ids = [...new Set(rows.map((row) => row['ticket_id']).filter((id) => !empty(id)))];
  const numbers = new Map<string, string>();
  for (let at = 0; at < ids.length; at += 100) for (const ticket of await door.rows('tickets', { column: 'id', op: 'in', value: ids.slice(at, at + 100) } as ListCondition)) numbers.set(String(ticket['id']), String(ticket['number'] ?? ''));
  return numbers;
}

/** The owner's word on rows that do not count by themselves. */
export async function decide(door: PointsMoveDoor, ids: readonly string[], counts: boolean): Promise<number> {
  let done = 0;
  await sideBySide(ids, async (id) => {
    await door.patch('loyalty_ledger', key(id), { review: counts ? 'allowed' : 'left-out' });
    done += 1;
  });
  return done;
}

/** Rows written the old way on a ticket whose member Offers already gave the points: a till still on the version before. */
async function givenTwice(door: PointsMoveDoor): Promise<{ rows: Set<string>; by: Map<string, { points: number; ever: number }> }> {
  const inOffers = new Set((await door.rows('tickets', { column: 'points_member', op: 'not_null' } as ListCondition)).map((ticket) => String(ticket['id'])));
  const rows = new Set<string>();
  const by = new Map<string, { points: number; ever: number }>();
  if (inOffers.size === 0) return { rows, by };
  for (const row of await door.rows('loyalty_ledger', { column: 'ticket_id', op: 'not_null' } as ListCondition)) {
    // A reward bought the old way stays bought.
    if (!inOffers.has(String(row['ticket_id'])) || row['kind'] === 'redeem' || num(row['points']) === 0 || num(row['counts']) === 0) continue;
    rows.add(String(row['id']));
    const was = by.get(String(row['customer_id'])) ?? { points: 0, ever: 0 };
    by.set(String(row['customer_id']), { points: was.points + num(row['points']), ever: was.ever + num(row['points']) });
  }
  return { rows, by };
}

async function sideBySide<T>(all: readonly T[], run: (one: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(SIDE_BY_SIDE, all.length) }, async () => {
      while (next < all.length) await run(all[next++]!);
    }),
  );
}

async function tillRewards(door: PointsMoveDoor): Promise<PointsLook['rewards']> {
  const [rewards, items] = await Promise.all([door.rows('rewards'), door.rows('menu_items')]);
  return rewards
    .filter((row) => yes(row['active']))
    .sort((a, b) => num(a['position']) - num(b['position']))
    .map((row) => {
      const item = items.find((one) => String(one['id']) === String(row['menu_item_id']));
      return { id: String(row['id']), name: String(row['name'] ?? ''), points: num(row['points']), itemId: String(row['menu_item_id'] ?? ''), gone: item === undefined || !yes(item['available']) };
    });
}

/** The points of a guest that count. */
const goodOf = (row: SinkRow): number => num(row['points_good']) + num(row['kept_late']);

/** What the first page shows: read only, nothing written. */
export async function lookAtPoints(door: PointsMoveDoor): Promise<PointsLook> {
  const [customers, settings] = await Promise.all([door.rows('customers'), door.rows('offers:settings')]);
  const have = customers.filter((row) => goodOf(row) > 0);
  return {
    doubts: await readDoubts(door, customers),
    guests: customers.length,
    withPoints: have.length,
    points: have.reduce((sum, row) => sum + goodOf(row), 0),
    rewards: await tillRewards(door),
    running: settings[0]?.['points_state'] === 'on',
  };
}

/** Every guest with points, for the list the owner may keep. */
export async function pointsList(door: PointsMoveDoor): Promise<{ number: string; name: string; mobile: string; email: string; points: number; ever: number }[]> {
  return (await door.rows('customers'))
    .filter((row) => goodOf(row) > 0)
    .map((row) => ({ number: String(row['member_no'] ?? ''), name: String(row['name'] ?? ''), mobile: String(row['mobile'] ?? ''), email: String(row['email'] ?? ''), points: goodOf(row), ever: Math.max(goodOf(row), num(row['ever_good'])) }));
}

/** Open or held tickets with a reward line that is not voided. */
export async function ticketsWithRewards(door: PointsMoveDoor): Promise<string[]> {
  const lines = (await door.rows('ticket_items', { column: 'reward_id', op: 'not_null' } as ListCondition)).filter((line) => empty(line['voided_at']));
  if (lines.length === 0) return [];
  const on = new Set(lines.map((line) => String(line['ticket_id'])));
  const open = await door.rows('tickets', { column: 'status', op: 'in', value: ['open', 'sent'] } as ListCondition);
  return open.filter((ticket) => on.has(String(ticket['id']))).map((ticket) => String(ticket['number'] ?? ticket['id']));
}

async function setUpOffers(door: PointsMoveDoor, offers: SinkRow, words: PointsMoveWords, version: string): Promise<void> {
  const running = offers['points_state'] === 'on';
  if (!running && (await door.rows('offers:points_levels')).length === 0) {
    for (const step of TIERS) await door.create('offers:points_levels', { name: words.levels[step.tier], from_points: step.from });
  }
  const there = await door.rows('offers:points_rewards');
  let position = there.reduce((most, row) => Math.max(most, num(row['position'])), 0);
  for (const reward of await tillRewards(door)) {
    if (there.some((row) => row['source_table'] === MENU && String(row['source_row']) === reward.itemId && num(row['points']) === reward.points)) continue;
    position += 1;
    await door.create('offers:points_rewards', { name: reward.name, points: reward.points, worth: 'thing', what: 'item', source_table: MENU, source_row: reward.itemId, not_alone: true, active: !reward.gone, position });
  }
  // The till's own rule: one point for each whole unit of money, from the first one on.
  if (!running) {
    await door.patch('offers:settings', offers['id'], { points_by: 'money', points_each: 1, points_from: 0, points_months: BEFORE_MONTHS, ...(empty(offers['points_terms']) || empty(offers['points_terms_version']) ? { points_terms: words.terms, points_terms_version: version } : {}) });
    await door.patch('offers:settings', offers['id'], { points_state: 'on' });
  }
}

export async function runPointsMove(door: PointsMoveDoor, options: { words: PointsMoveWords; now?: () => Date; onProgress?: (done: number, of: number) => void }): Promise<PointsMoveOutcome> {
  const now = options.now ?? (() => new Date());
  let switched = false;
  try {
    const settings = (await door.rows('settings'))[0];
    const offers = (await door.rows('offers:settings'))[0];
    if (settings === undefined || offers === undefined) return { state: 'refused', code: 'NO_SETTINGS', reason: null };
    if (!empty(settings['points_in_offers'])) {
      await settlePoints(door, now());
      return totals(await door.rows('customers'));
    }
    if (offers['points_state'] === 'ending') return { state: 'ending' };

    // 1. CHECK
    const blocked = await ticketsWithRewards(door);
    if (blocked.length > 0) return { state: 'blocked', tickets: blocked };

    // Whoever may not change Offers' settings, or the till's own switch, is told so before anything moves.
    try {
      await door.patch('offers:settings', offers['id'], { points_months: offers['points_months'] ?? BEFORE_MONTHS });
      // Said beside the switch: from this move on only counted rows came over.
      await door.patch('settings', settings['id'], { points_checked: true });
    } catch (error) {
      if (isRefusal(error, 403, 404)) return { state: 'ask-owner' };
      throw error;
    }

    // 2. SET UP
    await setUpOffers(door, offers, options.words, now().toISOString().slice(0, 10));

    await markDoubled(door);

    // 3. KEEP, 4. COMPARE — until one read finds every sum as it is written down.
    for (let round = 0; ; round += 1) {
      const all = waiting(await door.rows('customers'), new Map(), now());
      const differing = all.filter((one) => one.differs);
      options.onProgress?.(all.length - differing.length, all.length);
      if (differing.length === 0) break;
      if (round === ROUNDS) return { state: 'busy' };
      let done = all.length - differing.length;
      await sideBySide(differing, async (one) => {
        await door.patch('customers', one.id, one.values);
        done += 1;
        options.onProgress?.(done, all.length);
      });
    }

    // 5. SWITCH
    await door.patch('settings', settings['id'], { points_in_offers: now().toISOString(), points_checked: true });
    switched = true;

    // 6. SETTLE
    await settlePoints(door, now()).catch((error: unknown) => {
      // The switch stands: what is left is settled the next time the page opens.
      if (!switched) throw error;
    });
    return totals(await door.rows('customers'));
  } catch (error) {
    if (error instanceof MoveRefused) return { state: 'refused', code: error.code, reason: error.reason };
    throw error;
  }
}

const totals = (customers: readonly SinkRow[]): PointsMoveOutcome => {
  const kept = customers.filter((row) => num(row['points_kept']) > 0);
  return { state: 'done', guests: kept.length, points: kept.reduce((sum, row) => sum + num(row['points_kept']), 0) };
};

/**
 * Brings what waits in line with the rows that count, for guests who have not
 * answered. Safe at any time. Where the shop moved with an earlier version, a
 * guest with a row nobody has decided on is left exactly as they are.
 */
export async function settlePoints(door: PointsMoveDoor, now = new Date()): Promise<void> {
  await markDoubled(door);
  const checked = yes((await door.rows('settings'))[0]?.['points_checked']);
  // Read again after each round: a row written while the sums were being saved is in the next one.
  for (let round = 0; round < ROUNDS; round += 1) {
    const customers = (await door.rows('customers')).filter((row) => num(row['points_said']) === 0);
    const { by } = await givenTwice(door);
    const alone = checked ? new Set<string>() : new Set((await door.rows('loyalty_ledger', doubtsWhere)).filter(isDoubt).map((row) => String(row['customer_id'])));
    const differing = waiting(customers, by, now, alone).filter((one) => one.differs);
    if (differing.length === 0) return;
    let refused = 0;
    await sideBySide(differing, async (one) => {
      try {
        await door.patch('customers', one.id, one.values);
      } catch (error) {
        // Their yes came in between: what arrived late is taken over from the list.
        if (!(error instanceof MoveRefused)) throw error;
        refused += 1;
      }
    });
    if (refused === differing.length) return;
  }
}

/**
 * Writes down again what the waiting guests are reached by, where it is missing
 * or older than their row. A manager may do this too: it moves no point.
 */
export async function keyGuests(door: PointsMoveDoor, now = new Date()): Promise<void> {
  const waits = await door.rows('customers', { and: [{ column: 'waits', op: 'eq', value: 1 }, { column: 'has', op: 'is_null' }] } as ListCondition);
  await sideBySide(waits, async (row) => {
    await door.patch('customers', row['id'], keysOf(row, now)).catch((error: unknown) => {
      if (!(error instanceof MoveRefused)) throw error;
    });
  });
}

/** Points of a ticket from before the move that the old history could not take any more. */
export interface LateSale {
  ticketId: string;
  ticket: string | null;
  at: string;
  customerId: string;
  name: string;
  why: 'offline' | 'refund';
  points: number;
  /** The guest has brought their points: these are given or taken by hand in Offers. */
  said: boolean;
}

/** Sales paid before the move that arrived after it, or on a till that had not heard of it, and refunds since on sales that earned the old way. */
async function readLateSales(door: PointsMoveDoor, movedAt: string, guests: ReadonlyMap<string, SinkRow>): Promise<LateSale[]> {
  const out: LateSale[] = [];
  const one = (ticket: SinkRow, at: unknown, why: LateSale['why'], points: number) => {
    const guest = guests.get(String(ticket['customer_id']));
    if (guest === undefined || points === 0) return;
    out.push({ ticketId: String(ticket['id']), ticket: empty(ticket['number']) ? null : String(ticket['number']), at: String(at), customerId: String(ticket['customer_id']), name: String(guest['name'] ?? ''), why, points, said: num(guest['points_said']) > 0 });
  };
  for (const ticket of await door.rows('tickets', { and: [{ column: 'visit_since', op: 'eq', value: 1 }, { or: [{ column: 'closed_at', op: 'lt', value: movedAt }, { column: 'points_missed', op: 'eq', value: 1 }] }, { column: 'points_seen_at', op: 'is_null' }] } as ListCondition)) {
    if (empty(ticket['points_member'])) one(ticket, ticket['closed_at'], 'offline', num(ticket['points_worth']));
  }
  const refunds = await door.rows('refunds', { column: 'refunded_at', op: 'gt', value: movedAt } as ListCondition);
  const back = new Map<string, { points: number; at: string }>();
  for (const refund of refunds) {
    // Money that was never sent takes no points.
    if (refund['refund_state'] === 'not-sent') continue;
    const was = back.get(String(refund['ticket_id'])) ?? { points: 0, at: '' };
    back.set(String(refund['ticket_id']), { points: was.points + pointsFor(num(refund['amount']) - num(refund['tax'])), at: String(refund['refunded_at']) });
  }
  const ids = [...back.keys()].map(key);
  for (let at = 0; at < ids.length; at += 100) {
    for (const ticket of await door.rows('tickets', { column: 'id', op: 'in', value: ids.slice(at, at + 100) } as ListCondition)) {
      const took = back.get(String(ticket['id']))!;
      if (!empty(ticket['points_member']) || num(ticket['points_given']) <= 0) continue;
      // The version before wrote the row itself: what it took back is not taken twice.
      const written = (await door.rows('loyalty_ledger', { and: [{ column: 'ticket_id', op: 'eq', value: ticket['id'] }, { column: 'at', op: 'gt', value: movedAt }] } as ListCondition)).filter((row) => num(row['points']) < 0 && row['kind'] !== 'redeem').reduce((sum, row) => sum - num(row['points']), 0);
      const owed = Math.min(num(ticket['points_given']), took.points) - written - num(ticket['points_back']);
      if (owed > 0) one(ticket, took.at, 'refund', -owed);
    }
  }
  return out.sort((a, b) => time(a.at) - time(b.at));
}

/** One late sale or refund settled: a waiting guest's points are put right; a member's were, by hand in Offers. */
export async function settleSale(door: PointsMoveDoor, sale: LateSale, now = new Date()): Promise<void> {
  const [guest] = await door.rows('customers', { column: 'id', op: 'eq', value: key(sale.customerId) } as ListCondition);
  const [ticket] = await door.rows('tickets', { column: 'id', op: 'eq', value: key(sale.ticketId) } as ListCondition);
  if (guest === undefined || ticket === undefined) return;
  // The ticket is marked first: broken off here, points are missing and never there twice.
  await door.patch('tickets', ticket['id'], sale.why === 'offline' ? { points_seen_at: now.toISOString() } : { points_back: num(ticket['points_back']) - sale.points });
  if (num(guest['points_said']) > 0) return;
  await door.patch('customers', guest['id'], { kept_late: num(guest['kept_late']) + sale.points });
  await settlePoints(door, now);
}

export interface LateRow {
  id: string;
  at: string;
  customerId: string;
  name: string;
  ticket: string | null;
  why: 'offline' | 'refund';
  points: number;
}
export interface PointsAfter {
  movedAt: string;
  guests: number;
  points: number;
  waiting: { id: string; name: string; mobile: string | null; points: number }[];
  yes: number;
  brought: number;
  /** Old rows of guests who had already answered: they count nowhere until taken over. */
  late: LateRow[];
  /** Rows no paid ticket stands behind, for the owner to decide. */
  doubts: DoubtRow[];
  /** The move was made by a version that counted such rows: they are in the sums until the owner leaves them out. */
  counted: boolean;
  sales: LateSale[];
  /** Nobody has said yes yet: the move can be turned back. */
  canTurnBack: boolean;
}

export async function readAfter(door: PointsMoveDoor): Promise<PointsAfter | null> {
  const settings = (await door.rows('settings'))[0];
  const movedAt = settings?.['points_in_offers'];
  if (empty(movedAt)) return null;
  const checked = yes(settings?.['points_checked']);
  const customers = await door.rows('customers');
  const kept = customers.filter((row) => num(row['points_kept']) > 0);
  const said = new Map(customers.filter((row) => num(row['points_said']) > 0).map((row) => [String(row['id']), row] as const));
  const waits = kept.filter((row) => !said.has(String(row['id'])));
  const brought = kept.filter((row) => said.has(String(row['id'])));
  const { rows: twice } = await givenTwice(door);
  const late: LateRow[] = [];
  if (said.size > 0) {
    // A row counts as late when it was written after its guest's sum was: that sum is all that came along.
    const rows = (await door.rows('loyalty_ledger', { column: 'taken_at', op: 'is_null' } as ListCondition)).filter((row) => {
      const guest = said.get(String(row['customer_id']));
      if (guest === undefined || num(row['points']) === 0 || num(row['counts']) === 0 || twice.has(String(row['id']))) return false;
      // One the owner has just said counts was not in the sum either, unless the version before had put it there.
      return empty(guest['points_kept']) || time(row['at']) > time(guest['kept_at']) || (checked && row['review'] === 'allowed' && time(row['seen_at']) > time(guest['kept_at']));
    });
    const numbers = await ticketNumbers(door, rows);
    for (const row of rows.sort((a, b) => time(a['at']) - time(b['at']))) {
      late.push({ id: String(row['id']), at: String(row['at']), customerId: String(row['customer_id']), name: String(said.get(String(row['customer_id']))?.['name'] ?? ''), ticket: numbers.get(String(row['ticket_id'])) ?? null, why: num(row['points']) < 0 && row['kind'] !== 'redeem' ? 'refund' : 'offline', points: num(row['points']) });
    }
  }
  const sum = (rows: readonly SinkRow[]) => rows.reduce((total, row) => total + num(row['points_kept']), 0);
  return {
    movedAt: String(movedAt),
    guests: kept.length,
    points: sum(kept),
    waiting: waits.map((row) => ({ id: String(row['id']), name: String(row['name'] ?? ''), mobile: empty(row['mobile']) ? null : String(row['mobile']), points: num(row['points_kept']) })).sort((a, b) => b.points - a.points),
    yes: brought.length,
    brought: sum(brought),
    late,
    doubts: await readDoubts(door, customers),
    counted: !checked,
    sales: await readLateSales(door, String(movedAt), new Map(customers.map((row) => [String(row['id']), row] as const))),
    canTurnBack: said.size === 0 && (await door.rows('points_asks')).length === 0,
  };
}

/** Undoes the switch, as long as nobody has said yes: the till's own history was never touched. */
export async function turnBack(door: PointsMoveDoor): Promise<'back' | 'too-late'> {
  if ((await door.rows('points_asks')).length > 0) return 'too-late';
  const settings = (await door.rows('settings'))[0];
  if (settings === undefined) return 'too-late';
  await door.patch('settings', settings['id'], { points_in_offers: null });
  // A guest who said yes in that very moment has their points in Offers: the switch stands.
  if ((await door.rows('points_asks')).length > 0) {
    await door.patch('settings', settings['id'], { points_in_offers: settings['points_in_offers'] });
    return 'too-late';
  }
  // With no member there either, the points it switched on give nothing: they go off again, rewards and levels kept.
  const offers = (await door.rows('offers:settings'))[0];
  if (offers?.['points_state'] === 'on' && (await door.rows('offers:points_members')).length === 0) await door.patch('offers:settings', offers['id'], { points_state: 'off' }).catch(() => undefined);
  return 'back';
}

/** One old row given to the member its guest is now. */
export async function takeOver(door: PointsMoveDoor, row: Pick<LateRow, 'id' | 'customerId'>, reason: string, now = new Date()): Promise<'taken' | 'not-a-member' | 'below-zero' | 'refused'> {
  const guest = (await door.rows('customers', { column: 'id', op: 'eq', value: key(row.customerId) } as ListCondition))[0];
  if (guest === undefined) return 'not-a-member';
  const reader = { rows: (ref: string, where?: ListCondition) => door.rows(ref as PointsMoveTable, where), one: () => Promise.resolve({}), create: () => Promise.reject(new Error('read only')) };
  const member = await findMember(reader, { id: key(row.customerId), email: empty(guest['email']) ? null : String(guest['email']), mobile: empty(guest['mobile']) ? null : String(guest['mobile']) });
  if (member === null) return 'not-a-member';
  try {
    await door.patch('loyalty_ledger', key(row.id), { taken_at: now.toISOString(), taken_member: key(member.id), taken_reason: reason.slice(0, 200) });
    return 'taken';
  } catch (error) {
    if (error instanceof MoveRefused) return error.reason === 'empty' ? 'below-zero' : 'refused';
    throw error;
  }
}
