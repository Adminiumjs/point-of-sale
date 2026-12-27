import { describe, expect, it } from 'vitest';

import { SinkError, type SinkRow } from '../data/sink';
import { beforeUntil, brings, findMember, heldCode, levelAbove, mobileKey, pointsStateOf, readGuest, rewardHurdle, saveAsk, searchGuests, voucherTyped, type PointsDoor, type PointsReward, type Programme } from './memberPoints';
import { isPointsRefusal, joinRefusal, swapRefusal } from './pointsTill';
import { t } from '../i18n/ambient';

const programme: Programme = { on: true, by: 'money', each: 1, from: 0, months: 36, terms: 'Terms', levels: [{ id: '1', name: 'Silver', from: 0 }, { id: '2', name: 'Gold', from: 1000 }], rewards: [] };
const reward = (over: Partial<PointsReward> = {}): PointsReward => ({ id: '1', name: 'Croissant', points: 180, worth: 'thing', value: null, what: 'item', source: 'pos:menu_items', sourceRow: '7', minSpend: 0, notAlone: true, days: 30, ...over });

/** Tables that ignore a condition's detail but the equal and like ones: enough to follow one guest. */
function door(tables: Record<string, SinkRow[]>, refuse?: SinkError): PointsDoor & { made: SinkRow[] } {
  const match = (row: SinkRow, w: { column?: string; op?: string; value?: unknown; and?: never[]; or?: never[] } | undefined): boolean => {
    if (w === undefined) return true;
    if (w.and !== undefined) return w.and.every((one) => match(row, one));
    if (w.or !== undefined) return w.or.some((one) => match(row, one));
    const value = String(row[w.column!] ?? '').toLowerCase();
    const wanted = String(w.value ?? '').toLowerCase();
    if (w.op === 'ilike') return value.includes(wanted.replace(/%/g, ''));
    if (w.op === 'in') return (w.value as unknown[]).map(String).includes(String(row[w.column!]));
    return value === wanted;
  };
  const made: SinkRow[] = [];
  return {
    made,
    rows: (ref: string, where: unknown) => Promise.resolve((tables[ref] ?? []).filter((row) => match(row, where as never))),
    one: (ref: string, id: unknown) => Promise.resolve((tables[ref] ?? []).find((row) => String(row['id']) === String(id)) ?? {}),
    create: (_ref: string, values: SinkRow) => {
      if (refuse !== undefined) return Promise.reject(refuse);
      made.push(values);
      return Promise.resolve({ data: { id: 1, ...values } });
    },
  } as never;
}

describe('where the points live', () => {
  it('own, own with Offers there, in Offers, in Offers and it is off', () => {
    expect([pointsStateOf({ offers: false, moved: false }), pointsStateOf({ offers: true, moved: false }), pointsStateOf({ offers: true, moved: true }), pointsStateOf({ offers: false, moved: true })]).toEqual([1, 2, 3, 4]);
  });
  it('old points are offered for three years after the move', () => {
    expect(beforeUntil('2027-03-01T09:00:00Z').getFullYear()).toBe(2030);
  });
});

describe('numbers and sums', () => {
  it('spells a mobile the one way Offers takes', () => {
    expect(mobileKey('(415) 555-0132')).toBe('4155550132');
    expect(mobileKey('+49 171 555 0132')).toBe('+491715550132');
    expect(mobileKey('0049 171 5550132')).toBe('+491715550132');
    expect([mobileKey('12345'), mobileKey(''), mobileKey(null)]).toEqual([null, null, null]);
  });
  it('estimates what a ticket brings: whole points, the smallest amount, by visit, and none while points are off', () => {
    expect([brings(programme, 17.8), brings({ ...programme, from: 20 }, 17.8), brings({ ...programme, by: 'order', each: 10 }, 3), brings({ ...programme, on: false }, 17.8), brings(programme, 0)]).toEqual([17, 0, 10, 0, 0]);
  });
  it('knows the level above, and none at the top', () => {
    expect(levelAbove(programme, 750)).toEqual({ name: 'Gold', need: 250, pct: 75 });
    expect(levelAbove(programme, 1000)).toBeNull();
  });
  it('checks what a reward needs before a point is spent', () => {
    expect(rewardHurdle(reward(), [{ itemId: '7', amount: 3.8 }])).toBe('not-alone');
    expect(rewardHurdle(reward(), [{ itemId: '7', amount: 3.8 }, { itemId: '7', amount: 3.8 }])).toBeNull();
    expect(rewardHurdle(reward({ notAlone: false }), [])).toBeNull();
    expect(rewardHurdle(reward({ minSpend: 20 }), [{ itemId: '9', amount: 12 }])).toBe('min-spend');
  });
  it('types a held voucher by its number, never its code', () => {
    expect(voucherTyped(heldCode('12'))).toBe('12');
    expect(voucherTyped('CROIS-7F2K')).toBeNull();
  });
});

describe('who a guest is', () => {
  const members = [
    { id: 4, name: 'Dana', email: 'dana@example.com', mobile: '4155550132', state: 'active', balance: 50, ever: 1200, level_id: 2 },
    { id: 5, name: 'Dana old', email: 'old@example.com', mobile: null, state: 'left', merged_into: 4, balance: 0 },
    { id: 6, name: 'Gone', email: 'gone@example.com', mobile: null, state: 'left', merged_into: null, balance: 0 },
    { id: 7, name: '', email: 'erased@example.com', mobile: null, state: 'active', forgotten: 1, balance: 9 },
  ];
  const find = (email: string | null, mobile: string | null = null) => findMember(door({ 'offers:points_members': members }), { email, mobile }, programme.levels);
  it('is found by address, then by number, and a joined pair is the one who stands', async () => {
    expect(await find('Dana@Example.com')).toMatchObject({ id: '4', balance: 50, level: 'Gold' });
    expect(await find(null, '(415) 555-0132')).toMatchObject({ id: '4' });
    expect(await find('old@example.com')).toMatchObject({ id: '4' });
  });
  it('one who left, or was erased, is nobody', async () => {
    expect(await find('gone@example.com')).toBeNull();
    expect(await find('erased@example.com')).toBeNull();
  });
  it('waits with old points until three years have passed', async () => {
    const tables = { customers: [{ id: 2, name: 'Theo', mobile: '4155550177', email: null, points_kept: 214, points_said: 0 }] };
    const read = (now: string) => readGuest(door(tables), 2, programme, '2027-03-01T09:00:00Z', new Date(now));
    expect((await read('2027-06-01T00:00:00Z')).guest).toMatchObject({ is: 'old', before: 214 });
    expect((await read('2030-03-02T00:00:00Z')).guest).toMatchObject({ is: 'guest', before: 0 });
  });
  it('the search lists one person once, and never everybody', async () => {
    const tables = {
      customers: [{ id: 2, name: 'Dana W', mobile: '(415) 555-0132', email: 'dana@example.com', member_no: '1001' }],
      'offers:points_members': members,
    };
    expect((await searchGuests(door(tables), 'dana')).map((one) => [one.customerId, one.memberId])).toEqual([['2', null]]);
    expect((await searchGuests(door(tables), '555-0132')).map((one) => one.customerId)).toEqual(['2']);
    expect(await searchGuests(door(tables), 'd')).toEqual([]);
    expect(await searchGuests(door(tables), '41')).toEqual([]);
  });
  it('a whole mobile number is never asked for as a member’s number: no key is that large', async () => {
    const asked: string[] = [];
    const through = door({ customers: [], 'offers:points_members': members });
    const listening = { ...through, rows: (async (...of: Parameters<PointsDoor['rows']>) => {
      asked.push(JSON.stringify(of[1] ?? null));
      return through.rows(...of);
    }) as PointsDoor['rows'] };
    await searchGuests(listening, '(415) 555-0155');
    expect(asked.join()).not.toContain('"id"');
    asked.length = 0;
    await searchGuests(listening, '10042');
    expect(asked.join()).toContain('{"column":"id","op":"eq","value":42}');
  });
});

describe('an ask is saved once', () => {
  const taken = new SinkError('taken', 'refused', 409, 'UNIQUE_VIOLATION');
  it('sent again after a lost answer, the first one is the answer', async () => {
    const d = door({ points_asks: [{ id: 3, client_key: 'k1', kind: 'swap' }] }, taken);
    expect(await saveAsk(d, { client_key: 'k1', kind: 'swap' })).toMatchObject({ id: 3 });
  });
  it('a yes another till saved a moment ago is this guest’s yes; anything else taken is refused', async () => {
    const d = door({ points_asks: [{ id: 3, client_key: 'other', kind: 'bring', state: 'kept', customer_id: 2 }] }, taken);
    expect(await saveAsk(d, { client_key: 'k2', kind: 'bring', customer_id: 2 })).toMatchObject({ id: 3 });
    await expect(saveAsk(d, { client_key: 'k2', kind: 'join', customer_id: 2 })).rejects.toBe(taken);
  });
});

describe('what a refusal says', () => {
  const refused = (details: Record<string, unknown>, code = 'POSTING_REFUSED') => new SinkError('no', 'refused', 422, code, null, details as never);
  it('a wrong number, too few points, and no connection each have their own words', () => {
    expect(swapRefusal(refused({ reason: 'not-allowed', ledger: 'points' }))).toBe(t('points.noMatch'));
    expect(swapRefusal(refused({ reason: 'empty', ledger: 'points' }))).toBe(t('points.notEnough'));
    expect(swapRefusal(new SinkError('gone', 'offline', 0, 'NETWORK'))).toBe(t('points.offlineSwap'));
    expect(joinRefusal(new SinkError('gone', 'offline', 0, 'NETWORK'))).toBe(t('points.offlineJoin'));
  });
  it('only a refusal about points lets a sale close without them', () => {
    expect(isPointsRefusal(refused({ ledger: 'points', reason: 'add-on-unavailable' }))).toBe(true);
    expect(isPointsRefusal(refused({ posting: 'points' }))).toBe(true);
    expect(isPointsRefusal(refused({ ledger: 'stock' }))).toBe(false);
    expect(isPointsRefusal(new SinkError('gone', 'offline', 0, 'NETWORK'))).toBe(false);
  });
});
