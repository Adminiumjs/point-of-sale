/** THE HOURS KEPT IN STAFF ROTA: who is who, the one save that changes it, and what the till no longer writes. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import manifest from '../../manifest.json';
import { setDesk, type Desk } from '../data/desk';
import { memorySink, SinkError, type MemorySink, type SinkRow } from '../data/sink';
import type { Staff } from '../data/types';
import { NO_FEATURES } from '../features';
import { choicesFor, clockPlaceOf, likely, lostClockIns, memberIn, peopleOf, readRota } from './rotaClock';
import { usePos } from './store';
import { outbox, setSink } from './writes';

const member = (id: number, person: number, name: string, state = 'out', since: string | null = null) => ({ id, person_id: person, short_name: name, active: true, clock_state: state, since });
const person = (id: string, name: string, rotaMember: string | null = null): Staff => ({ id, name, initials: '', role: '', pin: '', rotaMember });
const MEMBERS = [member(1, 11, 'Mia K.', 'in', '2026-12-31T08:00:00Z'), member(2, 12, 'Ali'), member(3, 11, 'Mia K.', 'in', '2026-12-31T08:00:00Z'), member(4, 13, 'Ali B.')].map(memberIn);

const INITIAL = usePos.getState();
let sink: MemorySink;
let tables: Record<string, SinkRow[]>;
let patched: [string, unknown, SinkRow][];
const door = (over: Partial<Desk> = {}): Desk =>
  ({
    rows: (ref: string) => (tables[ref] === undefined ? Promise.reject(new SinkError('off', 'refused', 409, 'ADD_ON_OFF')) : Promise.resolve(tables[ref])),
    patch: (ref: string, id: unknown, values: SinkRow) => {
      patched.push([ref, id, values]);
      const row = (tables[ref] ?? []).find((one) => String(one['id']) === String(id)) ?? {};
      Object.assign(row, values);
      return Promise.resolve({ data: row });
    },
    ...over,
  }) as unknown as Desk;

const settled = async () => {
  for (let i = 0; i < 20; i += 1) {
    await outbox().idle();
    await Promise.resolve();
  }
};

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
  sink = memorySink({ firstNumber: 2001 });
  setSink(sink);
  patched = [];
  tables = {
    settings: [{ id: 1, clock_in_rota: null }],
    staff: [{ id: 1, rota_member_id: null }, { id: 2, rota_member_id: null }],
    time_clock: [{ id: 70, staff_id: 2, clock_in: '2026-12-30T09:00:00Z', clock_out: null }],
    'staff-rota:members': [member(1, 11, 'Mia K.', 'in', '2026-12-31T08:00:00Z'), { ...member(9, 19, 'Gone'), active: false }],
  };
  usePos.setState({ ...INITIAL, connected: true, features: { ...NO_FEATURES, 'rota-clock': true }, roster: [person('1', 'Mia Kowalska'), person('2', 'Ali Demir')], clock: [], clockLost: [], clockInRota: null }, true);
  setDesk(door());
});

describe('who is who', () => {
  it('somebody at two places is one person, and nobody is offered twice', () => {
    expect(peopleOf(MEMBERS).map((one) => one.name)).toEqual(['Ali', 'Ali B.', 'Mia K.']);
    const roster = [person('1', 'Mia Kowalska', '3'), person('2', 'Ali Demir')];
    expect(choicesFor('2', roster, MEMBERS).map((one) => one.name)).toEqual(['Ali', 'Ali B.']);
    expect(choicesFor('1', roster, MEMBERS)).toHaveLength(3);
  });

  it('the likely one is offered only when there is one', () => {
    expect(likely('Mia Kowalska', peopleOf(MEMBERS))?.name).toBe('Mia K.');
    expect(likely('Ali Demir', peopleOf(MEMBERS))?.name).toBe('Ali');
    expect(likely('Ali', peopleOf(MEMBERS))).toBeNull();
    expect(likely('Ümit', peopleOf(MEMBERS))).toBeNull();
    expect(likely('', peopleOf(MEMBERS))).toBeNull();
  });
});

describe('where the hours are kept', () => {
  it('nobody who has left is offered, and a Staff rota too old to say so offers everybody it names', async () => {
    expect((await readRota(door(), true)).members?.map((one) => one.name)).toEqual(['Mia K.']);
    tables['staff-rota:members'] = [{ id: 1, short_name: 'Mia K.', clock_state: 'in' }];
    expect((await readRota(door(), true)).members).toEqual([{ id: '1', person: '1', name: 'Mia K.', state: 'in', since: null }]);
  });

  it('the add-on alone changes nothing: a person does', () => {
    expect([clockPlaceOf(false, null), clockPlaceOf(true, null), clockPlaceOf(true, 'x'), clockPlaceOf(false, 'x')]).toEqual(['own', 'offer', 'rota', 'gone']);
  });

  it('Adminium refuses a new row of the till’s own clock from then on, and nothing else of it', () => {
    const table = manifest.requiredSchema.tables.find((one) => one.ref === 'time_clock') as unknown as { states: Record<string, unknown> };
    expect(table.states['create']).toEqual({ requires: { where: [{ column: 'rota_since', isNull: true }] } });
    expect(table.states['lock']).toBeUndefined();
  });

  it('only a manager and the owner may switch, link people, or turn it back', () => {
    const roles = manifest.roles as unknown as { key: string; permissions: string[]; limits?: Record<string, { writable: string[]; creatable: string[] }> }[];
    const cashier = roles.find((one) => one.key === 'cashier')!;
    expect(cashier.permissions).not.toContain('table:@settings:update');
    expect(cashier.permissions).not.toContain('table:@staff:update');
    for (const key of ['manager', 'owner']) {
      expect(roles.find((one) => one.key === key)!.limits!['settings']!.writable).toContain('clock_in_rota');
      expect(roles.find((one) => one.key === key)!.limits!['settings']!.creatable).not.toContain('clock_in_rota');
    }
  });

  it('is read whole: the moment, the people, the links, and the till’s open rows', async () => {
    const read = await readRota(door(), true);
    expect(read.members?.map((one) => [one.name, one.state])).toEqual([['Mia K.', 'in']]);
    expect(read.open).toEqual([{ staffId: '2', rid: '70', since: Date.parse('2026-12-30T09:00:00Z') }]);
    delete tables['staff-rota:members'];
    expect((await readRota(door(), true)).members).toBeNull();
  });

  it('a manager links and switches; the open row stays open and no new one is written', async () => {
    const s = usePos.getState;
    expect(await s().linkRota('1', '1')).toBe(true);
    expect(await s().moveClock('rota')).toBe(true);
    expect(patched.map(([ref, id]) => [ref, id])).toEqual([['staff', 1], ['settings', 1]]);
    expect(s().clockInRota).not.toBeNull();
    expect(s().roster[0]!.rotaMember).toBe('1');
    expect(s().clock.map((one) => one.rid)).toEqual(['70']);
    s().clockIn('1');
    await settled();
    expect(sink.calls).toEqual([]);
    expect(await s().moveClock('till')).toBe(true);
    expect(s().clockInRota).toBeNull();
    expect(patched.at(-1)![2]).toEqual({ clock_in_rota: null });
  });

  it('a shop that has saved no settings yet is told to, and no row is made for it: an empty one would charge a tax nobody chose', async () => {
    tables['settings'] = [];
    const made: string[] = [];
    setDesk(door({ create: (ref: string) => (made.push(ref), Promise.resolve({ data: { id: 5 } })) } as Partial<Desk>));
    expect(await usePos.getState().moveClock('rota')).toBe(false);
    expect([made, patched, usePos.getState().clockInRota]).toEqual([[], [], null]);
    expect(JSON.stringify(usePos.getState().toast)).toContain('Save your settings with your tax rate first');
  });

  it('without an answer nothing has changed, and the till says so', async () => {
    setDesk(door({ patch: () => Promise.reject(new SinkError('no answer', 'offline', 0, 'NETWORK')) }));
    expect(await usePos.getState().moveClock('rota')).toBe(false);
    expect(usePos.getState().clockInRota).toBeNull();
    expect(usePos.getState().toast).not.toBeNull();
  });

  it('a clock-in that came too late stays in sight until somebody has seen to it', async () => {
    sink.failNext(new SinkError('shut', 'refused', 409, 'STATE_MOVE_REFUSED', null, { requires: 'rota_since' }));
    usePos.getState().clockIn('2');
    await settled();
    const { clock, clockLost } = usePos.getState();
    expect(clock.filter((one) => one.rid !== '70')).toEqual([]);
    expect(clockLost.map((one) => one.name)).toEqual(['Ali Demir']);
    expect(localStorage.getItem('pos-clock-in-not-kept')).toContain('Ali Demir');
    usePos.getState().clearLost(clockLost[0]!);
    expect(usePos.getState().clockLost).toEqual([]);
    expect(localStorage.getItem('pos-clock-in-not-kept')).toBeNull();
  });

  it('clocked in and out without a connection: both times stay in sight, and nobody is left clocked in', async () => {
    sink.failNext(new SinkError('shut', 'refused', 409, 'STATE_MOVE_REFUSED', null, { requires: 'rota_since' }));
    usePos.getState().clockIn('1');
    const since = usePos.getState().clock[0]!.since;
    usePos.getState().clockOut('1');
    await settled();
    const { clock, clockLost, toast } = usePos.getState();
    expect(clock.filter((one) => one.staffId === '1')).toEqual([]);
    expect(clockLost.map((one) => [one.name, one.at, one.until! >= since])).toEqual([['Mia Kowalska', since, true]]);
    const kept = JSON.parse(localStorage.getItem('pos-clock-in-not-kept')!) as object[];
    expect(kept).toEqual([{ staffId: '1', name: 'Mia Kowalska', at: since, until: clockLost[0]!.until }]);
    // The sentence that names them is the last one said.
    expect(JSON.stringify(toast)).toContain('Mia Kowalska');
  });

  it('a notice from before the page was opened anew gets nobody else’s end', async () => {
    const shut = () => new SinkError('shut', 'refused', 409, 'STATE_MOVE_REFUSED', null, { requires: 'rota_since' });
    sink.failNext(shut());
    usePos.getState().clockIn('2');
    const rid = usePos.getState().clock[0]!.rid;
    await settled();
    // The page anew: what was stored is read, and the till's own keys begin again.
    setSink(sink);
    usePos.setState({ clock: [], clockLost: lostClockIns() });
    sink.failNext(shut());
    usePos.getState().clockIn('1');
    expect(usePos.getState().clock[0]!.rid).toBe(rid);
    usePos.getState().clockOut('1');
    await settled();
    expect(usePos.getState().clockLost.map((one) => [one.name, one.until !== undefined])).toEqual([['Ali Demir', false], ['Mia Kowalska', true]]);
  });

  it.each([false, true])('clocked in and saved, only the clock-out refused: they are still in, once (the open row read meanwhile: %s)', async (readMeanwhile) => {
    const s = usePos.getState;
    s().clockIn('1');
    await settled();
    const [row] = sink.calls.length === 1 ? s().clock : [];
    expect(row?.staffId).toBe('1');
    if (readMeanwhile) {
      tables['settings'] = [{ id: 1, clock_in_rota: '2026-12-31T09:00:00Z' }];
      tables['time_clock'] = [{ id: 2001, staff_id: 1, clock_in: '2026-12-31T08:00:00Z', clock_out: null }];
    }
    sink.failNext(new SinkError('no', 'refused', 422, 'VALIDATION_FAILED', null, {}));
    s().clockOut('1');
    if (readMeanwhile) usePos.setState({ clock: (await readRota(door(), true)).open });
    await settled();
    expect(s().clock.map((one) => one.staffId)).toEqual(['1']);
    expect(s().clockLost).toEqual([]);
    expect(s().toast).not.toBeNull();
    // And the next press ends it.
    s().clockOut('1');
    await settled();
    expect(s().clock).toEqual([]);
  });

  it('a clock-in refused for another reason leaves nobody clocked in after they clocked out', async () => {
    sink.failNext(new SinkError('no', 'refused', 422, 'VALIDATION_FAILED', null, {}));
    usePos.getState().clockIn('1');
    usePos.getState().clockOut('1');
    await settled();
    expect([usePos.getState().clock, usePos.getState().clockLost]).toEqual([[], []]);
  });
});
