/** The move of the till's own points into Offers, over a small shop kept in memory. */
import { describe, expect, it } from 'vitest';

import type { SinkRow } from '../data/sink';
import { MoveRefused } from './move';
import { decide, keyGuests, lookAtPoints, readAfter, runPointsMove, settlePoints, settleSale, takeOver, turnBack, type PointsMoveDoor } from './pointsMove';

const words = { levels: { silver: 'Silver', gold: 'Gold', platinum: 'Platinum' }, terms: 'Terms' };
const NOW = new Date('2027-03-01T09:00:00Z');

function shop(over: Record<string, SinkRow[]> = {}) {
  const tables: Record<string, SinkRow[]> = {
    settings: [{ id: 1, points_in_offers: null }],
    'offers:settings': [{ id: 1, points_state: 'off', points_months: 36, points_terms: null }],
    'offers:points_levels': [],
    'offers:points_rewards': [],
    'offers:points_members': [],
    customers: [
      { id: 1, name: 'Dana', email: 'dana@example.com', mobile: '4155550132', member_no: '1001', points_good: 1083, ever_good: 1490, points_kept: null, ever_kept: null, points_said: 0 },
      { id: 2, name: 'Theo', email: null, mobile: '4155550177', member_no: '1002', points_good: 214, ever_good: 214, points_kept: null, ever_kept: null, points_said: 0 },
      { id: 3, name: 'Omar', email: null, mobile: '4155550141', member_no: '1003', points_good: 0, ever_good: 0, points_kept: null, ever_kept: null, points_said: 0 },
    ],
    rewards: [
      { id: 1, name: 'Free latte', points: 250, menu_item_id: 7, active: 1, position: 2 },
      { id: 2, name: 'Pumpkin loaf', points: 180, menu_item_id: 8, active: 1, position: 1 },
      { id: 3, name: 'Old one', points: 10, menu_item_id: 7, active: 0, position: 3 },
    ],
    menu_items: [
      { id: 7, name: 'Latte', available: 1 },
      { id: 8, name: 'Pumpkin loaf', available: 0 },
    ],
    tickets: [],
    ticket_items: [],
    refunds: [],
    loyalty_ledger: [],
    points_asks: [],
    ...over,
  };
  const wrote: string[] = [];
  const fail = { patch: undefined as ((table: string, values: SinkRow) => void) | undefined };
  const match = (row: SinkRow, where: never): boolean => {
    const w = where as { column?: string; op?: string; value?: unknown; and?: never[]; or?: never[] } | undefined;
    if (w === undefined) return true;
    if (w.and !== undefined) return w.and.every((one) => match(row, one));
    if (w.or !== undefined) return w.or.some((one) => match(row, one));
    const value = row[w.column!] ?? null;
    if (w.op === 'not_null') return value !== null;
    if (w.op === 'is_null') return value === null;
    if (w.op === 'in') return (w.value as unknown[]).map(String).includes(String(value));
    if (w.op === 'lt') return value !== null && (value as never) < (w.value as never);
    if (w.op === 'gt') return value !== null && (value as never) > (w.value as never);
    return String(value).toLowerCase() === String(w.value).toLowerCase();
  };
  /** What Adminium works out by itself: what counts, and whether a guest's email and mobile are read. */
  const worked = () => {
    for (const row of tables['loyalty_ledger']!) {
      const was = Number(row['counts'] ?? 1);
      row['counts'] = row['review'] === 'left-out' || (row['doubled'] === true && row['review'] !== 'allowed') ? 0 : row['review'] === 'allowed' ? 1 : was;
      row['review'] ??= 'new';
      const guest = tables['customers']!.find((one) => one['id'] === row['customer_id'])!;
      const by = (Number(row['counts']) - was) * Number(row['points']);
      Object.assign(guest, { points_good: Number(guest['points_good']) + by, ever_good: Number(guest['ever_good']) + by });
    }
    for (const row of tables['customers']!) {
      row['has'] = row['keyed_at'] == null ? null : row['keys'];
      row['waits'] = Number(row['points_kept'] ?? 0) > 0 && Number(row['points_said']) === 0 ? 1 : 0;
    }
  };
  worked();
  const door: PointsMoveDoor = {
    writtenBy: async (_table, id) => ({ by: id === 90 ? 'Maya' : null, at: '2027-01-05T08:00:00.000Z' }),
    rows: (table, where) => Promise.resolve(tables[table]!.filter((row) => match(row, where as never)).map((row) => ({ ...row }))),
    patch: async (table, id, values) => {
      fail.patch?.(table, values);
      wrote.push(`${table}:${Object.keys(values).join('+')}`);
      Object.assign(tables[table]!.find((row) => String(row['id']) === String(id))!, values, ...(table === 'customers' ? [{ kept_at: NOW.toISOString() }] : []));
      worked();
    },
    create: async (table, values) => {
      wrote.push(`${table}:new`);
      tables[table]!.push({ id: tables[table]!.length + 1, ...values });
    },
  };
  return { door, tables, wrote, fail, worked, run: () => runPointsMove(door, { words, now: () => NOW }) };
}

describe('the look before', () => {
  it('counts guests and points, and names the rewards that are gone from the menu', async () => {
    const { door, wrote } = shop();
    expect(await lookAtPoints(door)).toMatchObject({ guests: 3, withPoints: 2, points: 1297, running: false, rewards: [{ name: 'Pumpkin loaf', gone: true }, { name: 'Free latte', gone: false }] });
    expect(wrote).toEqual([]);
  });
});

describe('the move', () => {
  it('sets Offers up as the till was, writes every sum down, and only then switches', async () => {
    const { run, tables, wrote } = shop();
    expect(await run()).toEqual({ state: 'done', guests: 2, points: 1297 });
    expect(tables['customers']!.map((row) => [row['points_kept'], row['ever_kept']])).toEqual([[1083, 1490], [214, 214], [null, null]]);
    expect(tables['offers:points_levels']!.map((row) => [row['name'], row['from_points']])).toEqual([['Silver', 0], ['Gold', 1000], ['Platinum', 2500]]);
    expect(tables['offers:points_rewards']!.map((row) => [row['name'], row['active'], row['not_alone']])).toEqual([['Pumpkin loaf', false, true], ['Free latte', true, true]]);
    expect(tables['offers:settings']![0]).toMatchObject({ points_state: 'on', points_each: 1, points_months: 36, points_terms: 'Terms', points_terms_version: '2027-03-01' });
    expect(wrote.at(-1)).toBe('settings:points_in_offers+points_checked');
    expect(wrote.filter((one) => one.includes('points_in_offers'))).toHaveLength(1);
    // Beside the points: the email and the mobile they may be brought to, as Offers spells them.
    expect(tables['customers']!.map((row) => [row['email_key'] ?? null, row['mobile_key'] ?? null, row['keys'] ?? null])).toEqual([['dana@example.com', '4155550132', 3], [null, '4155550177', 2], [null, null, null]]);
  });

  it('is held up by a reward on an open ticket, and not by a struck one or a paid ticket', async () => {
    const line = (ticket: number, voided: string | null) => ({ id: ticket, ticket_id: ticket, reward_id: 1, voided_at: voided });
    const held = shop({ tickets: [{ id: 5, number: '1005', status: 'open' }], ticket_items: [line(5, null)] });
    expect(await held.run()).toEqual({ state: 'blocked', tickets: ['1005'] });
    expect(held.wrote).toEqual([]);
    expect(await shop({ tickets: [{ id: 5, number: '1005', status: 'open' }], ticket_items: [line(5, '2027-02-28')] }).run()).toMatchObject({ state: 'done' });
    expect(await shop({ tickets: [{ id: 5, number: '1005', status: 'paid' }], ticket_items: [line(5, null)] }).run()).toMatchObject({ state: 'done' });
  });

  it('is the owner’s: whoever may not change Offers is told, and nothing is written', async () => {
    const { run, fail, wrote } = shop();
    fail.patch = (table) => {
      if (table === 'offers:settings') throw new MoveRefused(403, 'FORBIDDEN');
    };
    expect(await run()).toEqual({ state: 'ask-owner' });
    expect(wrote).toEqual([]);
    // Somebody who may change Offers and not the till's own switch: the till's manager.
    fail.patch = (table) => {
      if (table === 'settings') throw new MoveRefused(403, 'COLUMN_FORBIDDEN');
    };
    expect(await run()).toEqual({ state: 'ask-owner' });
    expect(wrote.filter((one) => !one.startsWith('offers:settings'))).toEqual([]);
  });

  it('stopped half-way switches nothing over, and pressed again goes on without a second level or reward', async () => {
    const { run, fail, tables } = shop();
    let left = 1;
    fail.patch = (table) => {
      if (table === 'customers' && left-- <= 0) throw new Error('offline');
    };
    await expect(run()).rejects.toThrow('offline');
    expect(tables['settings']![0]!['points_in_offers']).toBeNull();
    fail.patch = undefined;
    // A sale the till made in between counts.
    tables['customers']![1]!['points_good'] = 224;
    tables['customers']![1]!['ever_good'] = 224;
    expect(await run()).toEqual({ state: 'done', guests: 2, points: 1307 });
    expect(tables['offers:points_levels']).toHaveLength(3);
    expect(tables['offers:points_rewards']).toHaveLength(2);
  });

  it('says so when the tills sell on faster than the sums can be compared', async () => {
    const { run, fail, tables } = shop();
    fail.patch = (table) => {
      if (table === 'customers') tables['customers']![0]!['points_good'] = Number(tables['customers']![0]!['points_good']) + 1;
    };
    expect(await run()).toEqual({ state: 'busy' });
    expect(tables['settings']![0]!['points_in_offers']).toBeNull();
  });

  it('leaves a programme the owner already runs as it is, and stops while one is being ended', async () => {
    const running = shop({ 'offers:settings': [{ id: 1, points_state: 'on', points_each: 5, points_months: 12, points_terms: 'Mine', points_terms_version: '1' }], 'offers:points_levels': [{ id: 1, name: 'Fan', from_points: 0 }] });
    expect(await running.run()).toMatchObject({ state: 'done' });
    expect(running.tables['offers:settings']![0]).toMatchObject({ points_each: 5, points_months: 12, points_terms: 'Mine' });
    expect(running.tables['offers:points_levels']).toHaveLength(1);
    expect(running.tables['offers:points_rewards']).toHaveLength(2);
    const ending = shop({ 'offers:settings': [{ id: 1, points_state: 'ending' }] });
    expect(await ending.run()).toEqual({ state: 'ending' });
    expect(ending.wrote).toEqual([]);
  });
});

describe('after the switch', () => {
  const moved = async (over: Record<string, SinkRow[]> = {}) => {
    const made = shop(over);
    await made.run();
    return made;
  };
  const row = (id: number, customer: number, points: number, ticket: number, kind = 'earn') => ({ id, customer_id: customer, kind, points, ticket_id: ticket, at: '2027-03-02T10:00:00Z', taken_at: null });

  it('an old row of a guest still waiting joins what waits; one Offers already gave does not', async () => {
    const { door, tables } = await moved();
    tables['tickets']!.push({ id: 9, number: '5179', points_member: null }, { id: 10, number: '5180', points_member: 4 });
    tables['loyalty_ledger']!.push(row(1, 2, 9, 9), row(2, 2, 14, 10));
    Object.assign(tables['customers']![1]!, { points_good: 214 + 9 + 14, ever_good: 214 + 9 + 14 });
    await settlePoints(door);
    expect(tables['customers']![1]).toMatchObject({ points_kept: 223, ever_kept: 223 });
  });

  it('an old row of a guest who said yes is listed, with why, and taken over once', async () => {
    const { door, tables, worked } = await moved();
    tables['customers']![0]!['points_said'] = 1;
    tables['offers:points_members']!.push({ id: 4, email: 'dana@example.com', state: 'active', balance: 1083 });
    tables['points_asks']!.push({ id: 1, kind: 'bring', customer_id: 1 });
    tables['tickets']!.push({ id: 9, number: '5179', points_member: null }, { id: 11, number: '5011', points_member: null });
    tables['loyalty_ledger']!.push(row(1, 1, 9, 9), row(2, 1, -12, 11, 'adjust'), { ...row(3, 1, 50, 9), at: '2027-02-01T10:00:00Z' });
    worked();
    const after = (await readAfter(door))!;
    expect(after).toMatchObject({ guests: 2, points: 1297, yes: 1, brought: 1083, canTurnBack: false });
    expect(after.waiting).toEqual([{ id: '2', name: 'Theo', mobile: '4155550177', points: 214 }]);
    expect(after.late.map((one) => [one.points, one.ticket, one.why])).toEqual([[9, '5179', 'offline'], [-12, '5011', 'refund']]);
    expect(await takeOver(door, after.late[0]!, 'A till that was offline', NOW)).toBe('taken');
    expect(tables['loyalty_ledger']![0]).toMatchObject({ taken_member: 4, taken_reason: 'A till that was offline' });
    expect((await readAfter(door))!.late).toHaveLength(1);
    expect(await takeOver(door, { id: '2', customerId: '3' }, 'x', NOW)).toBe('not-a-member');
  });

  const forged = (over: SinkRow = {}): SinkRow => ({ id: 90, customer_id: 2, kind: 'earn', points: 5000, ticket_id: null, at: '2027-02-01T10:00:00Z', counts: 0, review: 'new', ...over });

  it('a row with no ticket behind it is listed with who wrote it, and comes over only when the owner says so', async () => {
    const { door, tables, run } = shop({ loyalty_ledger: [forged()] });
    expect((await lookAtPoints(door)).doubts).toEqual([{ id: '90', at: '2027-01-05T08:00:00.000Z', customerId: '2', name: 'Theo', ticket: null, points: 5000, why: 'no-ticket', by: 'Maya', said: false }]);
    expect(await run()).toEqual({ state: 'done', guests: 2, points: 1297 });
    expect((await readAfter(door))!).toMatchObject({ counted: false, doubts: [{ id: '90' }] });
    await decide(door, ['90'], false);
    await settlePoints(door);
    expect(tables['customers']![1]!['points_kept']).toBe(214);
    expect((await readAfter(door))!.doubts).toEqual([]);
    const other = await moved({ loyalty_ledger: [forged()] });
    await decide(other.door, ['90'], true);
    await settlePoints(other.door);
    expect(other.tables['customers']![1]!['points_kept']).toBe(5214);
  });

  it('where an earlier version moved everything, nothing is taken until the owner leaves the row out', async () => {
    const { door, tables, worked } = shop({ settings: [{ id: 1, points_in_offers: NOW.toISOString(), points_checked: null }], loyalty_ledger: [forged()] });
    Object.assign(tables['customers']![1]!, { points_kept: 5214, ever_kept: 5214 });
    Object.assign(tables['customers']![0]!, { points_kept: 1083, ever_kept: 1490 });
    worked();
    await settlePoints(door);
    // The email and mobile are read, the points stay.
    expect(tables['customers']![1]).toMatchObject({ points_kept: 5214, keys: 2, mobile_key: '4155550177' });
    expect((await readAfter(door))!.counted).toBe(true);
    await decide(door, ['90'], false);
    await settlePoints(door);
    expect(tables['customers']![1]!['points_kept']).toBe(214);
    expect(tables['customers']![0]!['points_kept']).toBe(1083);
  });

  it('a second row for one paid ticket is the owner’s to look at', async () => {
    const { door, tables } = await moved({ tickets: [{ id: 9, number: '5179', points_worth: 60, points_open: -60 }], loyalty_ledger: [{ ...row(1, 2, 60, 9), counts: 1 }, { ...row(2, 2, 60, 9), counts: 1, at: '2027-03-02T10:00:05Z' }] });
    expect(tables['loyalty_ledger']!.map((one) => one['counts'])).toEqual([1, 0]);
    expect((await readAfter(door))!.doubts).toMatchObject([{ id: '2', why: 'twice', ticket: '5179' }]);
    expect(tables['customers']![1]!['points_kept']).toBe(154);
  });

  it('a sale and a refund the closed history could not take are settled once, a waiting guest’s in what waits', async () => {
    const { door, tables } = await moved({ tickets: [{ id: 9, number: '5179', customer_id: 2, closed_at: '2027-02-28T20:00:00Z', visit_since: 1, points_worth: 30, points_member: null, points_seen_at: null, points_given: 0 }, { id: 11, number: '5011', customer_id: 2, points_given: 40, points_member: null }], refunds: [{ id: 1, ticket_id: 11, amount: 11, tax: 1, refunded_at: '2027-03-02T10:00:00Z' }] });
    const { sales } = (await readAfter(door))!;
    expect(sales.map((one) => [one.ticket, one.why, one.points, one.said])).toEqual([['5179', 'offline', 30, false], ['5011', 'refund', -10, false]]);
    for (const sale of sales) await settleSale(door, sale, NOW);
    expect(tables['customers']![1]!['points_kept']).toBe(234);
    expect((await readAfter(door))!.sales).toEqual([]);
    // A second refund of the same ticket is a new one, and never more than the ticket gave.
    // One that was never sent takes none.
    tables['refunds']!.push({ id: 3, ticket_id: 11, amount: 12, tax: 0, refund_state: 'not-sent', refunded_at: '2027-03-02T12:00:00Z' });
    expect((await readAfter(door))?.sales.filter((one) => one.why === 'refund')).toEqual([]);
    tables['refunds']!.push({ id: 2, ticket_id: 11, amount: 90, tax: 0, refunded_at: '2027-03-03T10:00:00Z' });
    expect((await readAfter(door))!.sales.map((one) => one.points)).toEqual([-30]);
  });

  it('a guest whose row changed while points waited is read again', async () => {
    const { door, tables, worked } = await moved();
    Object.assign(tables['customers']![1]!, { mobile: '+1 415 555 0199', keyed_at: null });
    worked();
    await keyGuests(door, NOW);
    expect(tables['customers']![1]).toMatchObject({ mobile_key: '+14155550199', keys: 2, points_kept: 214 });
  });

  it('is turned back until the first yes, and not in the moment of one', async () => {
    const early = await moved();
    expect(await turnBack(early.door)).toBe('back');
    expect(early.tables['settings']![0]!['points_in_offers']).toBeNull();
    expect(early.tables['offers:settings']![0]!['points_state']).toBe('off');
    const late = await moved({ points_asks: [{ id: 1, kind: 'bring', customer_id: 1 }] });
    expect(await turnBack(late.door)).toBe('too-late');
    const race = await moved();
    race.fail.patch = () => {
      if (race.tables['points_asks']!.length === 0) race.tables['points_asks']!.push({ id: 1, kind: 'bring', customer_id: 1 });
    };
    expect(await turnBack(race.door)).toBe('too-late');
    expect(race.tables['settings']![0]!['points_in_offers']).toBe(NOW.toISOString());
  });
});
