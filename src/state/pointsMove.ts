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
 *   3. KEEP     every guest's balance is written down beside it, as what waits;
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
 * Old rows that arrive after the switch (a till that was offline, one still
 * on the version before, a refund on a ticket from before) count in what waits
 * while the guest has not answered. After their yes the owner takes them over
 * one by one. A row whose ticket has already earned in Offers is never counted.
 */
import type { SinkRow } from '../data/sink';
import type { ListCondition } from '../data/snapshotPort';
import { MoveRefused } from './move';
import { TIERS, type Tier } from './points';
import { BEFORE_MONTHS, findMember, MENU } from './memberPoints';

export type PointsMoveTable = 'tickets' | 'ticket_items' | 'settings' | 'customers' | 'loyalty_ledger' | 'rewards' | 'menu_items' | 'points_asks' | 'offers:settings' | 'offers:points_levels' | 'offers:points_rewards' | 'offers:points_members';

export interface PointsMoveDoor {
  rows(table: PointsMoveTable, where?: ListCondition): Promise<SinkRow[]>;
  patch(table: PointsMoveTable, id: unknown, values: SinkRow): Promise<void>;
  create(table: PointsMoveTable, values: SinkRow): Promise<void>;
}

export type PointsMoveOutcome =
  | { state: 'done'; guests: number; points: number }
  /** Open or held tickets carry a reward bought with the till's own points. */
  | { state: 'blocked'; tickets: string[] }
  /** Not somebody who may change Offers' settings: nothing was written. */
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

/** What waits for each guest: what the till's own history leaves them, never below nothing. */
function waiting(customers: readonly SinkRow[], twice: ReadonlyMap<string, { points: number; ever: number }>): { id: unknown; kept: number; ever: number; differs: boolean }[] {
  return customers.flatMap((row) => {
    const left = twice.get(String(row['id'])) ?? { points: 0, ever: 0 };
    const kept = Math.max(0, num(row['points']) - left.points);
    const ever = Math.max(kept, num(row['lifetime_points']) - left.ever);
    // A guest who never had a point has nothing to write down.
    if (kept === 0 && ever === 0 && empty(row['points_kept'])) return [];
    return [{ id: row['id'], kept, ever, differs: empty(row['points_kept']) || num(row['points_kept']) !== kept || num(row['ever_kept']) !== ever }];
  });
}

/** Rows written the old way on a ticket whose member Offers already gave the points: a till still on the version before. */
async function givenTwice(door: PointsMoveDoor): Promise<{ rows: Set<string>; by: Map<string, { points: number; ever: number }> }> {
  const inOffers = new Set((await door.rows('tickets', { column: 'points_member', op: 'not_null' } as ListCondition)).map((ticket) => String(ticket['id'])));
  const rows = new Set<string>();
  const by = new Map<string, { points: number; ever: number }>();
  if (inOffers.size === 0) return { rows, by };
  for (const row of await door.rows('loyalty_ledger', { column: 'ticket_id', op: 'not_null' } as ListCondition)) {
    // A reward bought the old way stays bought.
    if (!inOffers.has(String(row['ticket_id'])) || row['kind'] === 'redeem' || num(row['points']) === 0) continue;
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

/** What the first page shows: read only, nothing written. */
export async function lookAtPoints(door: PointsMoveDoor): Promise<PointsLook> {
  const [customers, rewards, items, settings] = await Promise.all([door.rows('customers'), door.rows('rewards'), door.rows('menu_items'), door.rows('offers:settings')]);
  const have = customers.filter((row) => num(row['points']) > 0);
  return {
    guests: customers.length,
    withPoints: have.length,
    points: have.reduce((sum, row) => sum + num(row['points']), 0),
    rewards: rewards
      .filter((row) => yes(row['active']))
      .sort((a, b) => num(a['position']) - num(b['position']))
      .map((row) => {
        const item = items.find((one) => String(one['id']) === String(row['menu_item_id']));
        return { id: String(row['id']), name: String(row['name'] ?? ''), points: num(row['points']), itemId: String(row['menu_item_id'] ?? ''), gone: item === undefined || !yes(item['available']) };
      }),
    running: settings[0]?.['points_state'] === 'on',
  };
}

/** Every guest with points, for the list the owner may keep. */
export async function pointsList(door: PointsMoveDoor): Promise<{ number: string; name: string; mobile: string; email: string; points: number; ever: number }[]> {
  return (await door.rows('customers'))
    .filter((row) => num(row['points']) > 0)
    .map((row) => ({ number: String(row['member_no'] ?? ''), name: String(row['name'] ?? ''), mobile: String(row['mobile'] ?? ''), email: String(row['email'] ?? ''), points: num(row['points']), ever: num(row['lifetime_points']) }));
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
  for (const reward of (await lookAtPoints(door)).rewards) {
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
      await settlePoints(door);
      return totals(await door.rows('customers'));
    }
    if (offers['points_state'] === 'ending') return { state: 'ending' };

    // 1. CHECK
    const blocked = await ticketsWithRewards(door);
    if (blocked.length > 0) return { state: 'blocked', tickets: blocked };

    // Whoever may not change Offers' settings is told so before anything is written.
    try {
      await door.patch('offers:settings', offers['id'], { points_months: offers['points_months'] ?? BEFORE_MONTHS });
    } catch (error) {
      if (isRefusal(error, 403, 404)) return { state: 'ask-owner' };
      throw error;
    }

    // 2. SET UP
    await setUpOffers(door, offers, options.words, now().toISOString().slice(0, 10));

    // 3. KEEP, 4. COMPARE — until one read finds every sum as it is written down.
    for (let round = 0; ; round += 1) {
      const all = waiting(await door.rows('customers'), new Map());
      const differing = all.filter((one) => one.differs);
      options.onProgress?.(all.length - differing.length, all.length);
      if (differing.length === 0) break;
      if (round === ROUNDS) return { state: 'busy' };
      let done = all.length - differing.length;
      await sideBySide(differing, async (one) => {
        await door.patch('customers', one.id, { points_kept: one.kept, ever_kept: one.ever });
        done += 1;
        options.onProgress?.(done, all.length);
      });
    }

    // 5. SWITCH
    await door.patch('settings', settings['id'], { points_in_offers: now().toISOString() });
    switched = true;

    // 6. SETTLE
    await settlePoints(door).catch((error: unknown) => {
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

/** Adds what was written the old way since the switch to what waits, for guests who have not answered. Safe at any time. */
export async function settlePoints(door: PointsMoveDoor): Promise<void> {
  // Read again after each round: a row written while the sums were being saved is in the next one.
  for (let round = 0; round < ROUNDS; round += 1) {
    const customers = (await door.rows('customers')).filter((row) => num(row['points_said']) === 0);
    const { by } = await givenTwice(door);
    const differing = waiting(customers, by).filter((one) => one.differs);
    if (differing.length === 0) return;
    let refused = 0;
    await sideBySide(differing, async (one) => {
      try {
        await door.patch('customers', one.id, { points_kept: one.kept, ever_kept: one.ever });
      } catch (error) {
        // Their yes came in between: what arrived late is taken over from the list.
        if (!(error instanceof MoveRefused)) throw error;
        refused += 1;
      }
    });
    if (refused === differing.length) return;
  }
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
  /** Nobody has said yes yet: the move can be turned back. */
  canTurnBack: boolean;
}

export async function readAfter(door: PointsMoveDoor): Promise<PointsAfter | null> {
  const movedAt = (await door.rows('settings'))[0]?.['points_in_offers'];
  if (empty(movedAt)) return null;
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
      return guest !== undefined && num(row['points']) !== 0 && !twice.has(String(row['id'])) && (empty(guest['points_kept']) || time(row['at']) > time(guest['kept_at']));
    });
    const ids = [...new Set(rows.map((row) => row['ticket_id']).filter((id) => !empty(id)))];
    const numbers = new Map<string, string>();
    for (let at = 0; at < ids.length; at += 100) for (const ticket of await door.rows('tickets', { column: 'id', op: 'in', value: ids.slice(at, at + 100) } as ListCondition)) numbers.set(String(ticket['id']), String(ticket['number'] ?? ''));
    for (const row of rows.sort((a, b) => time(a['at']) - time(b['at']))) {
      late.push({ id: String(row['id']), at: String(row['at']), customerId: String(row['customer_id']), name: String(said.get(String(row['customer_id']))?.['name'] ?? ''), ticket: numbers.get(String(row['ticket_id'])) ?? null, why: num(row['points']) < 0 && row['kind'] === 'adjust' ? 'refund' : 'offline', points: num(row['points']) });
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
