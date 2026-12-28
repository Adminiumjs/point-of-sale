import { beforeEach, describe, expect, it } from 'vitest';

import { demoGroupId } from '../data/demo';
import { memorySink } from '../data/sink';
import { applyFrame } from './live';
import { usePos } from './store';
import { outbox, setSink } from './writes';

const INITIAL = usePos.getState();
const s = () => usePos.getState();
const settled = async () => {
  for (let i = 0; i < 20; i += 1) {
    await outbox().idle();
    await Promise.resolve();
  }
};

beforeEach(() => {
  setSink(memorySink());
  usePos.setState(INITIAL, true);
  usePos.setState({
    ticket: { number: 1, table: null, seats: 2, openedAt: 0, items: [] },
    held: [],
    kds: [],
    floor: [
      { id: '41', zone: 'Window', label: 'W2', seats: 2, status: 'open' },
      { id: '42', zone: 'Patio', label: 'P1', seats: 4, status: 'open' },
    ],
  });
});

describe('what another till changes, this one shows', () => {
  it('parks another till’s new ticket, fills in its lines, and sends it to the kitchen', () => {
    applyFrame({ table: 'tickets', kind: 'record.create', id: '70', row: { id: 70, number: '1050', table_id: 42, status: 'open', kitchen_status: 'new', guests: 4 } });
    expect(s().held).toMatchObject([{ number: 1050, rid: '70', table: 'P1', items: [] }]);
    expect(s().floor.find((t) => t.label === 'P1')!.status).toBe('occupied');
    applyFrame({ table: 'ticket_items', kind: 'record.create', id: '80', row: { id: 80, ticket_id: 70, menu_item_id: 'croissant', qty: 2, notes: null, seat: 1, sent_at: null } });
    expect(s().held[0]!.items).toMatchObject([{ rid: '80', id: 'croissant', qty: 2 }]);
    applyFrame({ table: 'tickets', kind: 'record.update', id: '70', row: { id: 70, number: '1050', table_id: 42, status: 'sent', kitchen_status: 'new', sent_at: new Date().toISOString() } });
    expect(s().kds).toMatchObject([{ number: 1050, rid: '70', status: 'new', items: [{ n: 'Croissant', q: 2 }] }]);
    applyFrame({ table: 'tickets', kind: 'record.update', id: '70', row: { id: 70, status: 'sent', kitchen_status: 'ready', table_id: 42 } });
    expect(s().kds[0]!.status).toBe('ready');
    applyFrame({ table: 'tickets', kind: 'record.update', id: '70', row: { id: 70, status: 'paid', table_id: 42 } });
    expect(s().held).toEqual([]);
    expect(s().kds).toEqual([]);
    expect(s().floor.find((t) => t.label === 'P1')!.status).toBe('open');
  });

  it('gives another till’s ticket with no table no table of this till’s', () => {
    usePos.setState({ ticket: { number: 1, table: 'W2', seats: 2, openedAt: 0, items: [] } });
    applyFrame({ table: 'tickets', kind: 'record.create', id: '71', row: { id: 71, number: '1051', table_id: null, status: 'sent', kitchen_status: 'new', sent_at: new Date().toISOString() } });
    expect(s().kds).toMatchObject([{ number: 1051, table: null }]);
  });

  it('takes a voided or removed line off the ticket', () => {
    applyFrame({ table: 'tickets', kind: 'record.create', id: '70', row: { id: 70, status: 'open', table_id: null } });
    applyFrame({ table: 'ticket_items', kind: 'record.create', id: '80', row: { id: 80, ticket_id: 70, menu_item_id: 'croissant', qty: 1 } });
    applyFrame({ table: 'ticket_items', kind: 'record.create', id: '81', row: { id: 81, ticket_id: 70, menu_item_id: 'banana', qty: 1 } });
    applyFrame({ table: 'ticket_items', kind: 'record.update', id: '80', row: { id: 80, ticket_id: 70, voided_at: '2026-09-23T10:00:00Z' } });
    applyFrame({ table: 'ticket_items', kind: 'record.delete', id: '81', row: null });
    expect(s().held[0]!.items).toEqual([]);
  });

  it('shows a line another till sent out of the door as that, at the rate its row says, and sends a change of it', async () => {
    applyFrame({ table: 'tickets', kind: 'record.create', id: '70', row: { id: 70, number: '1050', table_id: null, status: 'open' } });
    applyFrame({ table: 'ticket_items', kind: 'record.create', id: '80', row: { id: 80, ticket_id: 70, menu_item_id: 'croissant', qty: 1, takeaway: true, rate_no: 2 } });
    expect(s().held[0]!.items[0]).toMatchObject({ away: true, rateNo: 2 });
    // Taken up here, all of it goes out; told to stay, Adminium hears it.
    const sink = memorySink();
    setSink(sink);
    s().resumeHeld(1050);
    expect(s().ticket.away).toBe(true);
    s().setAway(false);
    await settled();
    expect(sink.calls.at(-1)).toMatchObject({ op: 'update', ref: 'ticket_items', values: { takeaway: false } });
    // The other way round, from the other till, on the ticket that is open here.
    expect(s().ticket.items[0]!.away).toBeUndefined();
    applyFrame({ table: 'ticket_items', kind: 'record.update', id: '80', row: { id: 80, ticket_id: 70, qty: 1, takeaway: true, rate_no: 2 } });
    expect(s().ticket.items[0]).toMatchObject({ away: true, rateNo: 2 });
    applyFrame({ table: 'ticket_items', kind: 'record.update', id: '80', row: { id: 80, ticket_id: 70, qty: 1, takeaway: false, rate_no: 1 } });
    expect(s().ticket.items[0]).toMatchObject({ rateNo: 1 });
    expect(s().ticket.items[0]!.away).toBeUndefined();
  });

  it('a late frame does not undo “to take away” pressed here and not saved yet', async () => {
    const inner = memorySink();
    let answer!: () => void;
    const gate = new Promise<void>((resolve) => (answer = resolve));
    setSink({ ...inner, update: async (ref, id, patch) => (await gate, inner.update(ref, id, patch)) });
    s().tapTile('croissant');
    await settled();
    const line = String(outbox().resolve(s().ticket.items[0]!.rid!));
    const ticket = String(outbox().resolve(s().ticket.rid!));
    s().setLineAway(s().ticket.items[0]!.key, true);
    // The echo of the line as it was rung up, only now.
    applyFrame({ table: 'ticket_items', kind: 'record.create', id: line, row: { id: line, ticket_id: ticket, menu_item_id: 'croissant', qty: 1, takeaway: false, rate_no: 1 } });
    expect(s().ticket.items[0]!.away).toBe(true);
    // Nor its rate, which was the one for here.
    expect(s().ticket.items[0]!.rateNo).toBeUndefined();
    answer();
    await settled();
    expect(s().ticket.items[0]!.away).toBe(true);
  });

  it('knows its own lines when the server announces them, instead of adding them twice', async () => {
    s().tapTile('croissant');
    await settled();
    const ticketKey = String(outbox().resolve(s().ticket.rid!));
    const lineKey = String(outbox().resolve(s().ticket.items[0]!.rid!));
    applyFrame({ table: 'tickets', kind: 'record.create', id: ticketKey, row: { id: ticketKey, status: 'open', table_id: null } });
    applyFrame({ table: 'ticket_items', kind: 'record.create', id: lineKey, row: { id: lineKey, ticket_id: ticketKey, menu_item_id: 'croissant', qty: 1 } });
    applyFrame({ table: 'ticket_items', kind: 'record.update', id: lineKey, row: { id: lineKey, ticket_id: ticketKey, qty: 3 } });
    expect(s().held).toEqual([]);
    expect(s().ticket.items).toHaveLength(1);
    expect(s().ticket.items[0]!.qty).toBe(3);
  });

  it('knows its own line and ticket even when the server announces them before it answers', async () => {
    // The stream is quicker than the reply: the till still knows both by temporary keys.
    const inner = memorySink();
    let answer!: () => void;
    const gate = new Promise<void>((resolve) => (answer = resolve));
    setSink({ ...inner, insert: async (ref, values, children) => (await gate, inner.insert(ref, values, children)) });
    s().tapTile('croissant');
    await Promise.resolve();
    applyFrame({ table: 'tickets', kind: 'record.create', id: '1', row: { id: 1, status: 'open', table_id: null } });
    applyFrame({ table: 'ticket_items', kind: 'record.create', id: '1', row: { id: 1, ticket_id: 1, menu_item_id: 'croissant', qty: 1 } });
    expect(s().ticket.items).toHaveLength(1);
    expect(s().held).toEqual([]);
    answer();
    await settled();
    // Matched by key once answered: still one line, and no ticket parked as another till's.
    expect(s().ticket.items).toHaveLength(1);
    expect(s().held).toEqual([]);
  });

  it('two taps on a tile leave two on the ticket: an echo that waited is never applied after a newer one', async () => {
    // As a browser on a built Adminium saw it: the insert's echo beats its answer, the change's echo does not.
    const inner = memorySink();
    let answer!: () => void;
    let answerChange!: () => void;
    const gate = new Promise<void>((resolve) => (answer = resolve));
    const changeGate = new Promise<void>((resolve) => (answerChange = resolve));
    setSink({
      ...inner,
      insert: async (ref, values, children) => (await gate, inner.insert(ref, values, children)),
      update: async (ref, id, patch) => (await changeGate, inner.update(ref, id, patch)),
    });
    s().tapTile('croissant');
    await Promise.resolve();
    applyFrame({ table: 'ticket_items', kind: 'record.create', id: '1', row: { id: 1, ticket_id: 1, menu_item_id: 'croissant', qty: 1 } });
    s().tapTile('croissant');
    expect(s().ticket.items[0]!.qty).toBe(2);
    // The inserts are answered; the change to two is sent, and its echo arrives before its answer — while the older echo still waits.
    answer();
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
    applyFrame({ table: 'ticket_items', kind: 'record.update', id: '1', row: { id: 1, ticket_id: 1, menu_item_id: 'croissant', qty: 2 } });
    answerChange();
    await settled();
    expect(s().ticket.items).toHaveLength(1);
    expect(s().ticket.items[0]!.qty).toBe(2);
  });

  it('knows its own phone booking when the server announces it before it answers', async () => {
    // The booking showed twice: the till's draft under its temporary key, and the echo under the real one.
    const inner = memorySink();
    let answer!: () => void;
    const gate = new Promise<void>((resolve) => (answer = resolve));
    setSink({ ...inner, insert: async (ref, values, children) => (await gate, inner.insert(ref, values, children)) });
    usePos.setState({ reservations: [] });
    const startsAt = Date.now() + 86_400_000;
    expect(s().createResv({ name: 'Wu family', mobile: '+15550100', party: 4, startsAt, note: '' })).toBe(true);
    await Promise.resolve();
    applyFrame({ table: 'reservations', kind: 'record.create', id: '1', row: { id: 1, name: null, party_size: 4, starts_at: new Date(startsAt).toISOString(), status: 'confirmed', channel: 'phone' } });
    expect(s().reservations).toHaveLength(1);
    answer();
    await settled();
    expect(s().reservations.map((r) => [r.id, r.name])).toEqual([['1', 'Wu family']]);
  });

  it('fills in a line’s options as they arrive, and the kitchen reads them', () => {
    applyFrame({ table: 'tickets', kind: 'record.create', id: '70', row: { id: 70, status: 'sent', kitchen_status: 'new', table_id: 41, sent_at: new Date().toISOString() } });
    applyFrame({ table: 'ticket_items', kind: 'record.create', id: '80', row: { id: 80, ticket_id: 70, menu_item_id: 'latte', qty: 1, sent_at: new Date().toISOString() } });
    applyFrame({ table: 'ticket_item_modifiers', kind: 'record.create', id: '90', row: { id: 90, ticket_item_id: 80, modifier_id: 'latte:size:l', price_delta: '0.70' } });
    applyFrame({ table: 'ticket_item_modifiers', kind: 'record.create', id: '91', row: { id: 91, ticket_item_id: 80, modifier_id: 'latte:milk:oat', price_delta: '0.60' } });
    applyFrame({ table: 'ticket_item_modifiers', kind: 'record.create', id: '92', row: { id: 92, ticket_item_id: 80, modifier_id: 'latte:extras:vanilla', price_delta: '0.50' } });
    // Announced twice (an echo, a reconnect): still one of each.
    applyFrame({ table: 'ticket_item_modifiers', kind: 'record.create', id: '92', row: { id: 92, ticket_item_id: 80, modifier_id: 'latte:extras:vanilla', price_delta: '0.50' } });
    expect(s().held[0]!.items[0]!.selection).toEqual({
      [demoGroupId('latte', 'size')]: ['latte:size:l'],
      [demoGroupId('latte', 'milk')]: ['latte:milk:oat'],
      [demoGroupId('latte', 'extras')]: ['latte:extras:vanilla'],
    });
    expect(s().kds[0]!.items[0]!.m).toBe('Large · Oat milk · Vanilla');
    // A delete frame may carry no row: the option is still found and taken off.
    applyFrame({ table: 'ticket_item_modifiers', kind: 'record.delete', id: '92', row: null });
    expect(s().held[0]!.items[0]!.selection[demoGroupId('latte', 'extras')]).toBeUndefined();
    expect(s().kds[0]!.items[0]!.m).toBe('Large · Oat milk');
  });

  it('an option for a line this till does not hold changes nothing', () => {
    const before = s();
    applyFrame({ table: 'ticket_item_modifiers', kind: 'record.create', id: '93', row: { id: 93, ticket_item_id: 999, modifier_id: 'latte:size:l' } });
    expect(s().ticket).toBe(before.ticket);
    expect(s().held).toBe(before.held);
  });

  it('adds a guest’s booking, and reads it again for the name the stream masks', async () => {
    applyFrame(
      { table: 'reservations', kind: 'record.create', id: '99', row: { id: 99, name: null, mobile: null, party_size: 4, starts_at: '2026-09-23T19:00:00Z', status: 'confirmed', channel: 'online' } },
      {
        fetchReservation: async (id) => ({ id, code: 'MR-AB12', name: 'Ada', mobile: '+1 415 555 0100', email: null, partySize: 4, startsAt: Date.parse('2026-09-23T19:00:00Z'), status: 'confirmed', channel: 'online', tableId: null, occasion: null, request: null, note: null }),
      },
    );
    expect(s().reservations.find((r) => r.id === '99')).toMatchObject({ partySize: 4, name: '' });
    await Promise.resolve();
    await Promise.resolve();
    expect(s().reservations.find((r) => r.id === '99')).toMatchObject({ name: 'Ada', code: 'MR-AB12' });
    applyFrame({ table: 'reservations', kind: 'record.delete', id: '99', row: null });
    expect(s().reservations.find((r) => r.id === '99')).toBeUndefined();
  });


  it('asks for the menu again when an item it has never read is announced, or one it has is gone', () => {
    // A till opened while the sample menu was still being added stayed empty until it was reloaded.
    let asked = 0;
    const deps = { menuChanged: () => (asked += 1) };
    applyFrame({ table: 'menu_items', kind: 'record.create', id: 'new-dish', row: { id: 'new-dish', name: 'Shakshuka' } }, deps);
    expect(asked).toBe(1);
    // One it already shows, announced again (its own echo, a reconnect): nothing to read.
    applyFrame({ table: 'menu_items', kind: 'record.create', id: 'croissant', row: { id: 'croissant' } }, deps);
    expect(asked).toBe(1);
    applyFrame({ table: 'menu_items', kind: 'record.delete', id: 'croissant', row: null }, deps);
    expect(asked).toBe(2);
    // A change to an item it shows is applied in place, as before.
    applyFrame({ table: 'menu_items', kind: 'record.update', id: 'croissant', row: { id: 'croissant', available: false } }, deps);
    expect(asked).toBe(2);
  });
  it('marks an item sold out, and back on sale', () => {
    applyFrame({ table: 'menu_items', kind: 'record.update', id: 'croissant', row: { id: 'croissant', available: false } });
    expect(s().unavail).toContain('croissant');
    applyFrame({ table: 'menu_items', kind: 'record.update', id: 'croissant', row: { id: 'croissant', available: 1 } });
    expect(s().unavail).not.toContain('croissant');
  });
});
