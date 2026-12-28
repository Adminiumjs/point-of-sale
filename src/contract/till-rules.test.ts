/**
 * WHAT A TILL'S STAFF MAY WRITE, BY ROLE, ON EVERY ENGINE.
 *
 * A shop as a cashier, a manager and an owner use it, each through the doors
 * the till writes by: what a line costs, a discount by hand, a tip after the
 * ticket is paid, a gift card that pays, a closed shift, working hours, and a
 * guest's address. What a button of the till does goes on working, with who
 * did it and when; what no button does is refused by the server, or counts for
 * nothing.
 */
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { appBundle, type Caller, ENGINES, missing, ok, taggedBundle, versionAfter, type Engine } from './harness';
import { cents, FROM_0310, standUp, type Row, type Stand } from './stand';
import { openTill } from './till';

const why = missing();
if (why !== null && process.env['ADMINIUM_REQUIRE_CONTRACT'] === '1') throw new Error(`the contract must run here, and cannot: ${why}`);
const PORT = Number(process.env['CONTRACT_PORT'] ?? 4931) + 64;
type Role = 'cashier' | 'manager' | 'owner';
const FROM = '0.3.10';
const TO = versionAfter(FROM);
const ROLES = ['cashier', 'manager', 'owner'] as const;
type As = ReturnType<Stand['as']>;
const no = (reply: { status: number; code?: string | undefined; details?: Record<string, unknown> }) => [reply.status, reply.code ?? null, reply.details?.['requires'] ?? reply.details?.['column'] ?? null];
const HOUR = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();

describe.skipIf(why !== null)(`what a till's staff may write${why === null ? '' : ` — skipped: ${why}`}`, () => {
  ENGINES.forEach(([engine, available]) => {
    describe.skipIf(!available)(`on ${engine}`, () => {
      let s: Stand;
      const who = {} as Record<Role, Caller>;
      const d = {} as Record<Role, As>;
      const id: Record<string, unknown> = {};

      const open = async (as: As, over: Row = {}) => (await as.insert('tickets', { guests: 1, status: 'open', staff_id: id['maya'], shift_id: id['shift'], ...over }))['id'];
      const line = (as: As, ticket: unknown, values: Row, options?: Row[]) => as.insert('ticket_items', { ticket_id: ticket, qty: 1, ...values }, options === undefined ? undefined : { ticket_item_modifiers: options });
      const pay = async (as: As, ticket: unknown, over: Row = {}) => as.insert('payments', { id: randomUUID(), ticket_id: ticket, method: 'cash', amount: (await as.one('tickets', ticket))['due'], ...over });
      const close = (as: As, ticket: unknown, tip = 0) => as.patch('tickets', ticket, { status: 'paid', closed_at: new Date().toISOString(), tip });
      const of = async (ticket: unknown, ...columns: string[]) => {
        const row = await d.owner.one('tickets', ticket);
        return columns.map((column) => cents(row[column] ?? 0));
      };

      beforeAll(async () => {
        s = await standUp(engine as Engine, PORT, `pos_rules_${engine}`);
        who.cashier = await s.member('cashier', 'Maya Ortiz');
        who.manager = await s.member('manager', 'Tom Reyes');
        who.owner = await s.member('owner', 'Priya Nair');
        for (const role of ROLES) d[role] = s.as(who[role]);
        await d.manager.insert('settings', { venue_name: 'Daybreak Coffee', tax_rate_bp: 1000 });
        const shelf = (await d.manager.insert('menu_categories', { name: 'Kitchen' }))['id'];
        id['steak'] = (await d.manager.insert('menu_items', { name: 'Steak', price: 30, category_id: shelf, available: true }))['id'];
        id['water'] = (await d.manager.insert('menu_items', { name: 'Water', price: 2, category_id: shelf, available: true }))['id'];
        const group = (await d.manager.insert('modifier_groups', { item_id: id['steak'], name: 'Side', kind: 'check', min: 0, max: 3 }))['id'];
        id['sauce'] = (await d.manager.insert('modifiers', { group_id: group, name: 'Sauce', price_delta: 1.5 }))['id'];
        id['plain'] = (await d.manager.insert('modifiers', { group_id: group, name: 'No side', price_delta: -4 }))['id'];
        id['maya'] = (await d.manager.insert('staff', { name: 'Maya Ortiz', active: true }))['id'];
        id['sam'] = (await d.manager.insert('staff', { name: 'Sam Lee', active: true }))['id'];
        id['shift'] = (await d.cashier.insert('shifts', { opened_by: id['maya'], staff: 'Maya Ortiz', started_at: ago(4), opening_float: 100 }))['id'];
      }, 600_000);
      afterAll(async () => {
        await s?.server.stop();
      });

      it('a line costs what the menu says, with its extras, whatever is typed', async () => {
        const ticket = await open(d.cashier);
        const cheap = await line(d.cashier, ticket, { menu_item_id: id['steak'], name: 'Steak', unit_price: 0.5 });
        expect([cents(cheap['price']), cents(cheap['unit_price'])]).toEqual([3000, 50]);
        await line(d.cashier, ticket, { menu_item_id: id['steak'], name: 'Steak', unit_price: 27.5 }, [{ modifier_id: id['sauce'], price_delta: -99 }, { modifier_id: id['plain'], price_delta: -4 }]);
        expect(await of(ticket, 'subtotal', 'tax', 'total')).toEqual([5750, 575, 6325]);
        // Typed again, or another thing put in its place: it costs what that thing costs.
        await d.cashier.update('ticket_items', cheap['id'], { unit_price: 0.01 });
        expect(await of(ticket, 'subtotal')).toEqual([5750]);
        await d.cashier.update('ticket_items', cheap['id'], { menu_item_id: id['water'] });
        expect(await of(ticket, 'subtotal')).toEqual([2950]);
        await d.cashier.update('ticket_items', cheap['id'], { menu_item_id: id['steak'], qty: 2 });
        expect(await of(ticket, 'subtotal')).toEqual([8750]);
        for (const values of [{ set_price: 1 }, { price: 1 }, { menu_price: 1 }]) expect((await d.cashier.patch('ticket_items', cheap['id'], values)).status).toBeGreaterThanOrEqual(400);
        expect((await d.cashier.patch('ticket_items', cheap['id'], { qty: -1 })).status).toBeGreaterThanOrEqual(400);
        expect((await d.cashier.post('ticket_items', { ticket_id: ticket, menu_item_id: id['steak'], name: 'Steak', set_price: 1 })).status).toBeGreaterThanOrEqual(400);
        expect(await of(ticket, 'subtotal')).toEqual([8750]);
      }, 120_000);

      it('a line of nothing the shop sells is refused, and a manager gives another price under their name', async () => {
        const ticket = await open(d.cashier);
        expect(no(await d.cashier.post('ticket_items', { ticket_id: ticket, name: 'Something', unit_price: 1 }))).toEqual([403, 'COLUMN_FORBIDDEN', 'name']);
        const nameless = await line(d.cashier, ticket, { unit_price: -20 });
        expect(cents(nameless['price'])).toBe(0);
        const steak = await line(d.manager, ticket, { menu_item_id: id['steak'], name: 'Steak' });
        const lower = await d.manager.update('ticket_items', steak['id'], { set_price: 12 });
        expect([cents(lower['price']), lower['set_price_by']]).toEqual([1200, 'Tom Reyes']);
        expect(await of(ticket, 'subtotal')).toEqual([1200]);
        const open_ = await d.manager.insert('ticket_items', { ticket_id: ticket, name: 'A corkage', set_price: 8, qty: 1 });
        expect(cents(open_['price'])).toBe(800);
        await pay(d.cashier, ticket);
        expect((await close(d.cashier, ticket)).status).toBe(200);
      }, 120_000);

      it('a price that changes while a ticket is open changes nothing on its lines', async () => {
        const ticket = await open(d.cashier);
        await line(d.cashier, ticket, { menu_item_id: id['water'], name: 'Water', unit_price: 2 });
        await d.manager.update('menu_items', id['water'], { price: 3 });
        const lineOf = (await d.cashier.rows('ticket_items', '')).find((row) => row['ticket_id'] === ticket)!;
        await d.cashier.update('ticket_items', lineOf['id'], { qty: 2, sent_at: new Date().toISOString() });
        expect(await of(ticket, 'subtotal')).toEqual([400]);
        // A till that has not heard yet: the line costs what the menu says now, before any money is taken.
        const late = await line(d.cashier, ticket, { menu_item_id: id['water'], name: 'Water', unit_price: 2 });
        expect(cents(late['price'])).toBe(300);
        await d.manager.update('menu_items', id['water'], { price: 2 });
      }, 120_000);

      it('a discount by hand goes as far as the owner says, and further with a manager', async () => {
        const ticket = await open(d.cashier);
        await line(d.cashier, ticket, { menu_item_id: id['steak'], name: 'Steak', qty: 2 });
        // No limit set: as before.
        const given = await d.cashier.update('tickets', ticket, { discount_kind: 'comp', discount_value: null, discount_reason: 'Damaged', discount_staff_id: id['maya'] });
        expect([cents(given['own_discount']), given['discounted_by'], given['discount_staff_id'], given['discounted_at'] !== null]).toEqual([6000, 'Maya Ortiz', id['maya'], true]);

        const settings = (await d.owner.rows('settings'))[0]!['id'];
        for (const role of ['cashier', 'manager'] as const) expect([role, (await d[role].patch('settings', settings, { discount_max: 90 })).status]).toEqual([role, 403]);
        await d.owner.update('settings', settings, { discount_max: 20 });
        const next = await open(d.cashier);
        await line(d.cashier, next, { menu_item_id: id['steak'], name: 'Steak', qty: 2 });
        for (const [values, off] of [
          [{ discount_kind: 'percent', discount_value: 15 }, 900],
          [{ discount_kind: 'percent', discount_value: 50 }, 1200],
          [{ discount_kind: 'amount', discount_value: 5 }, 500],
          [{ discount_kind: 'amount', discount_value: 55 }, 1200],
          [{ discount_kind: 'comp', discount_value: null }, 1200],
        ] as const) {
          await d.cashier.update('tickets', next, values);
          expect([values, (await of(next, 'own_discount'))[0]]).toEqual([values, off]);
        }
        expect((await d.cashier.patch('tickets', next, { discount_allowed: 100 })).status).toBe(403);
        expect((await d.cashier.patch('tickets', next, { discount_limit: 100 })).status).toBeGreaterThanOrEqual(400);
        expect((await d.cashier.patch('tickets', next, { discount_kind: 'amount', discount_value: -50 })).status).toBeGreaterThanOrEqual(400);
        const more = await d.manager.update('tickets', next, { discount_kind: 'percent', discount_value: 50, discount_allowed: 50, discount_staff_id: id['sam'] });
        expect([cents(more['own_discount']), more['discounted_by']]).toEqual([3000, 'Tom Reyes']);
        await d.owner.update('settings', settings, { discount_max: null });
      }, 120_000);

      it('a tip is entered after payment by whoever took the ticket, until the shift is closed; then by a manager', async () => {
        const sold = async (over: Row = {}, paid: Row = {}) => {
          const ticket = await open(d.cashier, over);
          await line(d.cashier, ticket, { menu_item_id: id['water'], name: 'Water', qty: 5 });
          const payment = (await pay(d.cashier, ticket, { method: 'card', staff_id: id['maya'], ...paid }))['id'];
          expect((await close(d.cashier, ticket, 1)).status).toBe(200);
          return { ticket, payment };
        };
        const shift = (await d.cashier.insert('shifts', { opened_by: id['maya'], started_at: ago(1), opening_float: 0 }))['id'];
        const { ticket, payment } = await sold({ shift_id: shift });
        expect(await of(ticket, 'tip', 'tip_now', 'charged')).toEqual([100, 100, 1200]);
        expect((await d.cashier.patch('tickets', ticket, { tip: 50 })).status).toBeGreaterThanOrEqual(400);
        const tip = (as: As, values: Row) => as.post('tip_changes', { id: randomUUID(), ticket_id: ticket, ...values });
        const late = await tip(d.cashier, { payment_id: payment, amount: 4, staff_id: id['maya'] });
        expect([late.status, late.body?.data?.['written_by']]).toEqual([201, 'Maya Ortiz']);
        expect(await of(ticket, 'tip', 'tip_now', 'charged', 'due')).toEqual([100, 500, 1600, 0]);
        // Too much: put right by a line of its own, never below nothing.
        expect((await tip(d.cashier, { amount: -2, staff_id: id['maya'] })).status).toBe(201);
        expect(no(await tip(d.cashier, { amount: -9, staff_id: id['maya'] }))[1]).toBe('BALANCE_EXCEEDED');
        expect(await of(ticket, 'tip_now')).toEqual([300]);
        // Somebody who had nothing to do with it.
        expect(no(await tip(d.cashier, { amount: 1, staff_id: id['sam'] }))).toEqual([409, 'STATE_MOVE_REFUSED', 'fits']);
        expect(no(await tip(d.cashier, { amount: 1 }))).toEqual([409, 'STATE_MOVE_REFUSED', 'fits']);
        expect((await tip(d.cashier, { amount: 1, staff_id: id['sam'], by_manager: true })).status).toBe(403);
        // Nor on a ticket that is open, nor with another ticket's payment.
        const other = await sold({ shift_id: shift }, { staff_id: id['sam'] });
        expect(no(await tip(d.cashier, { amount: 1, payment_id: other.payment, staff_id: id['sam'] }))).toEqual([409, 'STATE_MOVE_REFUSED', 'fits']);
        expect((await d.cashier.post('tip_changes', { id: randomUUID(), ticket_id: other.ticket, payment_id: other.payment, amount: 1, staff_id: id['sam'] })).status).toBe(201);
        // A till worked without names takes over a ticket somebody opened: the payment is its own.
        const taken = await sold({ shift_id: shift }, { staff_id: null });
        expect((await d.cashier.post('tip_changes', { id: randomUUID(), ticket_id: taken.ticket, payment_id: taken.payment, amount: 1 })).status).toBe(201);
        const still = await open(d.cashier);
        expect((await d.cashier.post('tip_changes', { id: randomUUID(), ticket_id: still, amount: 1, staff_id: id['maya'] })).status).toBe(409);

        await d.cashier.update('shifts', shift, { ended_at: new Date().toISOString(), counted_cash: 0, expected_cash: 0, over_short: 0, closed_by: id['maya'] });
        expect(no(await tip(d.cashier, { amount: 1, staff_id: id['maya'] }))).toEqual([409, 'STATE_MOVE_REFUSED', 'fits']);
        expect((await tip(d.manager, { amount: 1, staff_id: id['maya'], by_manager: true })).status).toBe(201);
        expect(await of(ticket, 'tip_now', 'charged')).toEqual([400, 1500]);
        const row = (await d.manager.rows('tip_changes'))[0]!;
        for (const role of ROLES) expect([role, (await d[role].patch('tip_changes', row['id'], { amount: 50 })).status]).toEqual([role, 403]);
      }, 120_000);

      it('a gift card pays only what came off it', async () => {
        const card = (await d.cashier.insert('gift_cards', { status: 'inactive' }))['id'];
        const sale = await open(d.cashier);
        expect((await d.cashier.post('ticket_items', { ticket_id: sale, name: 'Gift card', gift_card_id: card, unit_price: 40, qty: 1 })).status).toBe(201);
        await pay(d.cashier, sale);
        expect((await close(d.cashier, sale)).status).toBe(200);
        const put = (values: Row) => d.cashier.post('gift_card_ledger', { id: randomUUID(), card_id: card, ...values });
        expect((await put({ kind: 'issue', amount: 40, ticket_id: sale })).status).toBe(201);
        await d.cashier.update('gift_cards', card, { status: 'active', issued_at: new Date().toISOString() });

        const ticket = await open(d.cashier);
        await line(d.cashier, ticket, { menu_item_id: id['water'], name: 'Water', qty: 5 });
        await pay(d.cashier, ticket, { method: 'gift_card', reference: 'GC-NOBODY' });
        expect(no(await close(d.cashier, ticket))).toEqual([409, 'STATE_MOVE_REFUSED', 'card_gap']);
        expect((await put({ kind: 'redeem', amount: -11, ticket_id: ticket })).status).toBe(201);
        expect((await close(d.cashier, ticket)).status).toBe(200);
        expect(cents((await d.cashier.one('gift_cards', card))['balance'])).toBe(2900);
        const bad = await open(d.cashier);
        await line(d.cashier, bad, { menu_item_id: id['water'], name: 'Water' });
        expect((await d.cashier.post('payments', { id: randomUUID(), ticket_id: bad, method: 'cash', amount: -5 })).status).toBeGreaterThanOrEqual(400);
      }, 120_000);

      it('a closed shift is a manager’s to change, and says who changed it', async () => {
        const shift = (await d.cashier.insert('shifts', { opened_by: id['maya'], started_at: ago(2), opening_float: 100 }))['id'];
        await d.cashier.update('shifts', shift, { ended_at: new Date().toISOString(), counted_cash: 90, expected_cash: 100, over_short: -10, closed_by: id['maya'] });
        for (const values of [{ over_short: 0, expected_cash: 90 }, { ended_at: null }]) expect((await d.cashier.patch('shifts', shift, values)).status).toBeGreaterThanOrEqual(403);
        expect(cents((await d.owner.one('shifts', shift))['over_short'])).toBe(-1000);
        const right = await d.manager.update('shifts', shift, { counted_cash: 95, over_short: -5 });
        expect([cents(right['over_short']), right['changed_by']]).toEqual([-500, 'Tom Reyes']);
      }, 120_000);

      it('hours: staff stamp their own way, ask for a correction, and a manager confirms it', async () => {
        const entry = await d.cashier.insert('time_clock', { staff_id: id['maya'], clock_in: new Date().toISOString() });
        expect([Number(entry['to_check']), entry['written_by']]).toEqual([0, 'Maya Ortiz']);
        expect((await d.cashier.patch('time_clock', entry['id'], { clock_in: ago(8) })).status).toBe(403);
        // A till that was offline, or somebody who made it up: it stands, and is shown.
        const early = await d.cashier.insert('time_clock', { staff_id: id['sam'], clock_in: ago(3) });
        expect(Number(early['to_check'])).toBe(1);
        const out = await d.cashier.update('time_clock', entry['id'], { clock_out: new Date().toISOString() });
        expect([Number(out['to_check']), Number(out['ended'])]).toEqual([0, 1]);
        for (const values of [{ clock_out: ago(-3) }, { clock_out: null }]) expect((await d.cashier.patch('time_clock', entry['id'], values)).status).toBeGreaterThanOrEqual(403);

        const wants = { clock_id: entry['id'], wants_in: ago(6), wants_out: ago(1), reason: 'Forgot to clock in' };
        const asked = await d.cashier.post('clock_asks', wants);
        expect([asked.status, asked.body?.data?.['staff_id'], asked.body?.data?.['written_by']]).toEqual([201, id['maya'], 'Maya Ortiz']);
        expect(no(await d.cashier.post('clock_asks', { ...wants, wants_out: ago(7) }))).toEqual([409, 'STATE_MOVE_REFUSED', 'fits']);
        const ask = asked.body?.data?.['id'];
        expect((await d.cashier.patch('clock_asks', ask, { state: 'confirmed' })).status).toBe(403);
        const yes = await d.manager.patch('clock_asks', ask, { state: 'confirmed' });
        expect([yes.status, yes.body?.data?.['decided_by']]).toEqual([200, 'Tom Reyes']);
        const now = await d.owner.one('time_clock', entry['id']);
        expect([Math.round(Number(now['hours']) * 100), Number(now['to_check'])]).toEqual([500, 0]);
        expect((await d.manager.patch('clock_asks', ask, { state: 'refused' })).status).toBe(409);

        // One time alone is wrong, somebody is still at work, or nobody clocked them out: each is put right by the same yes.
        const minutes = async (row: unknown) => {
          const { clock_in: from, clock_out: to } = await d.owner.one('time_clock', row);
          return [from, to].map((at) => (at === null ? null : Math.round((Date.now() - Date.parse(String(at))) / 60_000)));
        };
        const put = async (row: unknown, times: Record<string, unknown>) => {
          const { id: one } = await d.cashier.insert('clock_asks', { clock_id: row, reason: 'Forgot', ...times });
          const said = await who.manager.post(`/api/v1/data/${s.connectionId}/${encodeURIComponent(s.ids['clock_asks']!)}/${String(one)}/actions/confirm`, { from: 'asked' });
          expect(said.status, JSON.stringify(said.body)).toBe(200);
          return minutes(row);
        };
        const held = await d.owner.one('time_clock', entry['id']);
        expect(await put(entry['id'], { wants_in: held['clock_in'], wants_out: ago(2) })).toEqual([360, 120]);
        expect(await put(early['id'], { wants_in: ago(4) })).toEqual([240, null]);
        expect(await put(early['id'], { wants_in: ago(4), wants_out: ago(1) })).toEqual([240, 60]);
        const left = await d.cashier.insert('time_clock', { staff_id: id['sam'], clock_in: new Date().toISOString() });
        const since = (await d.owner.one('time_clock', left['id']))['clock_in'];
        expect((await put(left['id'], { wants_in: since, wants_out: new Date().toISOString() }))[1]).toBe(0);
      }, 120_000);

      it('a cashier fills in a guest’s missing email and changes none', async () => {
        const guest = await d.cashier.insert('customers', { name: 'Rich', mobile: '(415) 555-0102', email: null });
        const filled = await d.cashier.update('customers', guest['id'], { email: 'rich@example.com' });
        expect(filled['email']).toBe('rich@example.com');
        expect((await d.cashier.patch('customers', guest['id'], { email: 'maya@example.com' })).status).toBe(403);
        expect((await d.cashier.patch('customers', guest['id'], { mobile: '(415) 555-0199' })).status).toBe(403);
        const known = await d.cashier.insert('customers', { name: 'Ann', mobile: '(415) 555-0103', email: 'ann@example.com' });
        expect((await d.cashier.patch('customers', known['id'], { email: 'maya@example.com' })).status).toBe(403);
        const right = await d.manager.update('customers', guest['id'], { email: 'richard@example.com' });
        expect([right['email'], right['reach_by']]).toEqual(['richard@example.com', 'Tom Reyes']);
      }, 120_000);

      it('the till itself: a changed price, a limit, a card that holds less, a tip afterwards, hours', async () => {
        const settings = (await d.owner.rows('settings'))[0]!['id'];
        await d.owner.update('settings', settings, { discount_max: 20 });
        const till = await openTill(who.cashier);
        // The menu changes under a till that has read it.
        await d.manager.update('menu_items', id['water'], { price: 2.5 });
        till.s().tapTile(String(id['water']));
        await till.calm();
        expect([till.s().ticket.items[0]!.price, till.s().ticket.server?.subtotal]).toEqual([2.5, 2.5]);
        expect(till.said.at(-1)).toContain('price has changed');
        till.s().applyDiscount('pct', 50, '50 %');
        await till.calm();
        expect(till.s().ticket.server?.discount).toBe(0.5);
        const manager = s.as(who.manager);
        const row = till.key(till.s().ticket.rid!);
        expect(await manager.update('tickets', row, { discount_allowed: 50 })).toMatchObject({ discounted_by: 'Tom Reyes' });
        await till.s().refreshTicket();
        expect(till.s().ticket.server?.discount).toBe(1.25);

        // A card this till believes to be full.
        const card = (await d.cashier.rows('gift_cards')).find((one) => cents(one['balance']) === 2900)!;
        const known = { id: String(card['id']), code: String(card['code']), status: 'active' as const, balance: 500, issuedAt: 0 };
        till.usePos.setState({ cards: { [known.id]: known as never }, giftSel: known.id });
        for (let i = 0; i < 30; i += 1) till.s().tapTile(String(id['water']));
        await till.calm();
        till.s().openPay();
        till.s().payWithGiftCard();
        await vi.waitFor(() => expect(till.said.at(-1)).toContain('29'), 20_000);
        expect((await d.owner.rows('payments')).filter((one) => String(one['ticket_id']) === String(row))).toEqual([]);

        const { id: paid } = await till.pay();
        expect(String(paid)).toBe(String(row));
        const sale = till.s().lastSale!;
        expect(await till.s().changeTip({ rid: sale.rid, number: sale.number, tip: sale.tip, payments: [] }, 7.5)).toBeNull();
        expect(cents((await d.owner.one('tickets', paid))['tip_now'])).toBe(750);
        expect((await till.past.today()).find((one) => one.rid === String(paid))).toMatchObject({ tip: 7.5 });
        // Read again, the shift's tips have it too.
        expect((await openTill(who.cashier)).s().shiftTotals.tips).toBeCloseTo(till.s().shiftTotals.tips, 2);

        const entry = await d.cashier.insert('time_clock', { staff_id: id['sam'], clock_in: new Date().toISOString() });
        expect(await till.s().askHours({ clockId: String(entry['id']), from: Date.now() - HOUR, to: null, reason: 'Late' })).toBeNull();
        expect((await d.manager.rows('clock_asks')).at(-1)).toMatchObject({ clock_id: entry['id'], state: 'asked', reason: 'Late' });
        expect(till.refusals.filter((one) => !one.includes('BALANCE_EXCEEDED'))).toEqual([]);
        await d.owner.update('settings', settings, { discount_max: null });
      }, 240_000);

      it('a menu item that was sold stays, and what was sold keeps its price', async () => {
        const gone = (await d.manager.insert('menu_items', { name: 'Seasonal', price: 9, available: true }))['id'];
        const ticket = await open(d.cashier);
        const sold = await line(d.cashier, ticket, { menu_item_id: gone, name: 'Seasonal', unit_price: 9 });
        await pay(d.cashier, ticket);
        expect((await close(d.cashier, ticket)).status).toBe(200);
        const removed = await who.owner.send('DELETE', `${s.data('menu_items')}/${String(gone)}`);
        expect(removed.status).toBe(409);
        await d.manager.update('menu_items', gone, { price: 4, available: false });
        expect(cents((await d.owner.one('ticket_items', sold['id']))['price'])).toBe(900);
        expect(await of(ticket, 'subtotal', 'total')).toEqual([900, 990]);
      }, 60_000);
    });
  });
});

const tagHere = missing() === null && taggedBundle(FROM) !== null;
if (missing() === null && !tagHere && process.env['ADMINIUM_REQUIRE_CONTRACT'] === '1' && process.env['CI'] !== undefined) throw new Error(`the tag v${FROM} is not in this clone`);

describe.skipIf(!tagHere)(`a ${FROM} shop, updated to ${TO} in the middle of a shift${tagHere ? '' : ` — skipped: the tag v${FROM} is not here`}`, () => {
  ENGINES.forEach(([engine, available]) => {
    it.skipIf(!available)(`keeps every ticket to the cent, and the shift goes on, on ${engine}`, async () => {
      const s = await standUp(engine as Engine, PORT + 3, `pos_rulesup_${engine}`, { app: taggedBundle(FROM)!, sample: true });
      try {
        const who = { cashier: await s.member('cashier', 'Maya Ortiz'), manager: await s.member('manager', 'Tom Reyes') };
        const d = { cashier: s.as(who.cashier), manager: s.as(who.manager) };
        const staff = (await d.manager.insert('staff', { name: 'Maya Ortiz', active: true }))['id'];
        for (const open of await d.manager.rows('shifts')) if (open['ended_at'] === null) await d.manager.update('shifts', open['id'], { ended_at: new Date().toISOString() });
        const shift = (await d.cashier.insert('shifts', { opened_by: staff, started_at: ago(3), opening_float: 100 }))['id'];
        const item = (await d.manager.insert('menu_items', { name: 'Stew', price: 12, available: true }))['id'];
        const group = (await d.manager.insert('modifier_groups', { item_id: item, name: 'Side', kind: 'check', min: 0, max: 2 }))['id'];
        const side = (await d.manager.insert('modifiers', { group_id: group, name: 'Bread', price_delta: 1.5 }))['id'];
        const clock = (await d.cashier.insert('time_clock', { staff_id: staff, clock_in: ago(3) }))['id'];
        const ticket = async (discount: Row = {}) => {
          const made = (await d.cashier.insert('tickets', { guests: 1, status: 'open', staff_id: staff, shift_id: shift, ...discount }))['id'];
          await d.cashier.insert('ticket_items', { ticket_id: made, menu_item_id: item, name: 'Stew', unit_price: 13.5, qty: 2 }, { ticket_item_modifiers: [{ modifier_id: side, price_delta: 1.5 }] });
          return made;
        };
        const waiting = await ticket({ discount_kind: 'percent', discount_value: 50 });
        const half = await ticket();
        await d.cashier.insert('payments', { id: randomUUID(), ticket_id: half, method: 'cash', amount: 5, staff_id: staff });
        const paid = await ticket();
        await d.cashier.insert('payments', { id: randomUUID(), ticket_id: paid, method: 'card', amount: (await d.cashier.one('tickets', paid))['due'], tip: 2, staff_id: staff });
        await d.cashier.update('tickets', paid, { status: 'paid', closed_at: new Date().toISOString(), tip: 2 });
        // From here the menu says something else: nothing that was rung up may follow it.
        await d.manager.update('menu_items', item, { price: 20 });

        const plain = ['tickets', 'ticket_items', 'ticket_item_modifiers', 'payments', 'refunds', 'refund_items', 'shifts', 'time_clock', 'customers', 'gift_cards', 'gift_card_ledger', 'loyalty_ledger', 'settings'];
        const before = Object.fromEntries(await Promise.all(plain.map(async (ref) => [ref, await s.rows(ref)] as const)));
        expect(before['tickets']!.length).toBeGreaterThan(30);

        const app = appBundle(TO);
        const staged = await s.staff.post(`/api/v1/apps/upload?expectedSha512=${encodeURIComponent(app.integrity)}`, app.buffer);
        expect([200, 201], JSON.stringify(staged.body).slice(0, 800)).toContain(staged.status);
        const plan = ok(await s.staff.post<{ plan: { checksum: string; installable: boolean; problems: unknown[] } }>('/api/v1/apps/plan', { key: app.key, version: app.version, connectionId: s.connectionId })).plan;
        expect([plan.installable, plan.problems]).toEqual([true, []]);
        const reply = await s.staff.post<{ app: { rules?: { skipped: unknown[] } } }>('/api/v1/apps/pos/update', { planChecksum: plan.checksum, publicAccess: true, roleGrants: true, roleTables: true });
        expect(reply.status, JSON.stringify(reply.body).slice(0, 2000)).toBe(200);
        expect(reply.body.app.rules?.skipped ?? []).toEqual([]);
        await s.refreshIds();

        for (const ref of plain) {
          const now = new Map((await s.rows(ref)).map((row) => [String(row['id']), row]));
          for (const was of before[ref]!) {
            const row = now.get(String(was['id']))!;
            expect([ref, was['id'], Object.fromEntries(Object.keys(was).map((key) => [key, row[key]]))]).toEqual([ref, was['id'], was]);
          }
        }
        // What is new says what was: the price that was charged, the tip that was given, nobody's hours in doubt.
        for (const row of await s.rows('ticket_items')) expect([row['id'], cents(row['price'])]).toEqual([row['id'], cents(row['unit_price'])]);
        for (const row of await s.rows('tickets')) expect([row['number'], cents(row['tip_now'] ?? 0), cents(row['card_gap'] ?? 0), row['discounted_by']]).toEqual([row['number'], cents(row['tip'] ?? 0), 0, null]);
        for (const row of await s.rows('time_clock')) expect([row['id'], Number(row['to_check'] ?? 0)]).toEqual([row['id'], 0]);
        expect(Object.keys(FROM_0310)).toContain('tickets');

        // The shift goes on, on a till that still runs the version before: it sends its prices, and they stand.
        await d.cashier.update('tickets', waiting, { discount_kind: 'percent', discount_value: 10, discount_reason: '10% off' });
        await d.cashier.insert('ticket_items', { ticket_id: waiting, menu_item_id: item, name: 'Stew', unit_price: 20, qty: 1 });
        for (const id of [waiting, half]) {
          const row = await d.cashier.one('tickets', id);
          expect([cents(row['subtotal']), cents(row['own_discount'])]).toEqual(id === waiting ? [4700, 470] : [2700, 0]);
          await d.cashier.insert('payments', { id: randomUUID(), ticket_id: id, method: 'cash', amount: row['due'], tip: 1, tendered: 60, change: 0, staff_id: staff });
          expect((await d.cashier.patch('tickets', id, { status: 'paid', closed_at: new Date().toISOString(), tip: 1 })).status).toBe(200);
        }
        // The late tip of a ticket from before, the shift closed as ever, and the hours.
        expect((await d.cashier.post('tip_changes', { id: randomUUID(), ticket_id: paid, amount: 3, staff_id: staff })).status).toBe(201);
        expect(cents((await d.cashier.one('tickets', paid))['tip_now'])).toBe(500);
        await d.cashier.update('time_clock', clock, { clock_out: new Date().toISOString() });
        await d.cashier.update('shifts', shift, { ended_at: new Date().toISOString(), counted_cash: 150, expected_cash: 150, over_short: 0, closed_by: staff });
        expect((await d.cashier.patch('shifts', shift, { over_short: -5 })).status).toBeGreaterThanOrEqual(403);
      } finally {
        await s.server.stop();
      }
    }, 900_000);
  });
});
