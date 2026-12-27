/**
 * GUESTS' POINTS, FROM AN EMPTY SHOP'S FIRST DAY TO OFFERS AND BACK, ON EVERY ENGINE.
 *
 * Every step is the till's own code (`openTill`: the store, its outbox and its
 * desk) in a session that holds only the till's roles — a cashier, a manager,
 * and an owner, who holds the till's owner role and Offers' manager role. No step
 * after the install is an admin's, but for switching Offers off at the end.
 *
 *   1. an empty shop, Offers connected: the till gives and spends its own points;
 *   2. the move: held up by an open ticket with a reward, refused to a manager
 *      who may not change Offers, stopped half-way, gone on with, turned back,
 *      run again; every balance comes over;
 *   3. a guest says yes and is a member with their points; a wrong number
 *      spends nothing; a swap, its undo, a sale, a refund;
 *   4. two tills ask the same guest; a till still on the version before pays a
 *      ticket that names a member; a till offline during the switch; its rows
 *      taken over once;
 *   5. Offers disconnected: sales go on, and nothing is given; connected
 *      again, everybody has what they had.
 */
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { ENGINES, missing, ok, type Caller, type Engine } from './harness';
import { standUp, upload, type Row, type Stand } from './stand';
import { openTill, type Till } from './till';

const why = missing();
if (why !== null && process.env['ADMINIUM_REQUIRE_CONTRACT'] === '1') throw new Error(`the contract must run here, and cannot: ${why}`);
const PORT = Number(process.env['CONTRACT_PORT'] ?? 4931) + 40;
const n = (value: unknown) => Number(value ?? 0);

describe.skipIf(why !== null)(`guests' points, in the till and in Offers${why === null ? '' : ` — skipped: ${why}`}`, () => {
  ENGINES.forEach(([engine, available]) => {
    describe.skipIf(!available)(`on ${engine}`, () => {
      let s: Stand;
      const who = {} as Record<'cashier' | 'manager' | 'owner', Caller>;
      let as: ReturnType<Stand['as']>;
      let till: Till;
      const item: Record<string, string> = {};
      const guest: Record<string, string> = {};

      beforeAll(async () => {
        s = await standUp(engine as Engine, PORT, `pos_points_${engine}`, { addOns: ['offers'] });
        who.cashier = await s.member('cashier', 'Maya Ortiz');
        who.manager = await s.member('manager', 'Tom Reyes');
        who.owner = await s.member('owner', 'Priya Nair', ['Offers manager']);
        as = s.as(who.owner);
      }, 600_000);
      afterAll(async () => {
        vi.unstubAllEnvs();
        await s?.server.stop();
      });

      const customer = async (name: string) => as.one('customers', guest[name]);
      const memberOf = async (name: string) => {
        const row = await customer(name);
        return (await as.rows('offers_points_members')).find((one) => (row['email'] !== null && String(one['email']).toLowerCase() === String(row['email']).toLowerCase()) || (one['mobile'] !== null && String(one['mobile']) === String(row['mobile']).replace(/\D+/g, '')));
      };
      const entries = async (member: unknown) => (await as.rows('offers_points_entries')).filter((row) => String(row['member_id']) === String(member));
      /** A ticket with these items and this guest on it, everything saved. */
      const ring = async (t: Till, items: string[], name?: string) => {
        for (const one of items) t.s().tapTile(item[one]!);
        await t.calm();
        if (name !== undefined) {
          await t.s().takeGuest({ customerId: guest[name]!, memberId: null, name, mobile: null, email: null });
          await t.calm();
          await t.s().followGuest();
          await t.calm();
        }
      };
      const newGuest = async (t: Till, name: string, mobile: string, email = '') => {
        expect(await t.s().enroll({ name, mobile, email }), `${name}: ${String(t.s().toast?.msg)}`).toBe(true);
        guest[name] = t.s().loyaltySel!;
      };

      // ── an empty shop's first day ──────────────────────────────────────────

      it('an owner sets the shop up, and a cashier enrols guests, sells and gives the till’s own points', async () => {
        await as.insert('settings', { venue_name: 'Daybreak Coffee' });
        const shelf = await as.insert('menu_categories', { name: 'Coffee' });
        for (const [name, price] of [['Latte', 5], ['Croissant', 4], ['Beans', 60]] as const) item[name] = String((await as.insert('menu_items', { name, price, category_id: shelf['id'], available: true }))['id']);
        await as.insert('rewards', { name: 'Free croissant', points: 100, menu_item_id: item['Croissant'], active: true, position: 1 });
        await as.insert('rewards', { name: 'Free latte', points: 250, menu_item_id: item['Latte'], active: true, position: 2 });

        till = await openTill(who.cashier);
        // Offers is connected and nothing has moved: the till keeps its own points, and a cashier is shown no move.
        expect(till.points()).toBe(2);
        const { seesPointsMove } = await import('../state/store');
        expect(seesPointsMove(till.s())).toBe(false);
        await newGuest(till, 'Dana Whitfield', '(415) 555-0132', 'Dana.W@example.com');
        await newGuest(till, 'Theo Lindqvist', '(415) 555-0177');
        await newGuest(till, 'Grace Weber', '(415) 555-0190', 'grace@example.com');
        await newGuest(till, 'Omar Nassar', '(415) 555-0141');
        for (const [name, items] of [['Dana Whitfield', ['Beans', 'Beans', 'Beans', 'Beans', 'Beans', 'Latte']], ['Theo Lindqvist', ['Beans', 'Beans']], ['Grace Weber', ['Beans', 'Croissant']]] as const) {
          till.s().newOrder();
          for (const one of items) till.s().tapTile(item[one]!);
          till.s().attachMember(guest[name]!);
          await till.calm();
          const { sale } = await till.pay();
          expect(sale.member?.name).toBe(name);
          await till.saved();
        }
        expect((await customer('Dana Whitfield'))['points']).toSatisfy((x: unknown) => n(x) === 305);
        expect(n((await customer('Theo Lindqvist'))['points'])).toBe(120);
        expect(n((await customer('Grace Weber'))['points'])).toBe(64);
        // Nothing of it is Offers'.
        expect(await as.rows('offers_points_members')).toEqual([]);
        expect((await as.rows('tickets')).every((ticket) => ticket['points_member'] === null && ticket['points_due'] === null)).toBe(true);
      }, 240_000);

      it('a reward bought with the till’s own points is spent as ever', async () => {
        till.s().newOrder();
        till.s().tapTile(item['Latte']!);
        till.s().loyaltyPick(guest['Dana Whitfield']!);
        await till.s().openLoyalty();
        till.usePos.setState({ loyaltySel: guest['Dana Whitfield']! });
        await till.calm();
        till.s().redeemReward(till.s().rewards.find((r) => r.name === 'Free croissant')!.id);
        await till.calm();
        await till.pay();
        await till.saved();
        // 305 − 100 + 5 for the latte.
        expect(n((await customer('Dana Whitfield'))['points'])).toBe(210);
      }, 90_000);

      // ── the move ───────────────────────────────────────────────────────────

      it('the move waits for an open ticket with a reward on it, and is not a plain manager’s to run', async () => {
        till.s().newOrder();
        till.s().tapTile(item['Beans']!);
        till.usePos.setState({ loyaltySel: guest['Theo Lindqvist']! });
        till.s().redeemReward(till.s().rewards.find((r) => r.name === 'Free croissant')!.id);
        await till.calm();
        const number = (await as.one('tickets', till.key(till.s().ticket.rid!)))['number'];
        const cashierTill = till;

        const owner = await openTill(who.owner);
        await owner.s().movePoints();
        expect(owner.s().pointsMove.outcome).toEqual({ state: 'blocked', tickets: [String(number)] });
        expect(owner.points()).toBe(2);
        cashierTill.s().detachMember();
        await cashierTill.calm();

        const manager = await openTill(who.manager);
        await manager.s().movePoints();
        expect(manager.s().pointsMove.outcome).toEqual({ state: 'ask-owner' });
        // Nothing was written by either.
        expect(await as.rows('offers_points_levels')).toEqual([]);
        expect((await as.rows('customers')).every((row) => row['points_kept'] === null)).toBe(true);
        expect((await as.rows('settings'))[0]!['points_in_offers']).toBeNull();
      }, 120_000);

      it('stops half-way with nothing switched over, goes on, is turned back, and runs again', async () => {
        const owner = await openTill(who.owner);
        await owner.s().lookPoints();
        expect(owner.s().pointsMove.look).toMatchObject({ guests: 4, withPoints: 3, points: 210 + 120 + 64, running: false });
        // The cable comes out after the first sum is written.
        const stop = owner.usePos.subscribe((state) => {
          if (state.pointsMove.done >= 1) owner.line.up = false;
        });
        await owner.s().movePoints();
        stop();
        expect(owner.s().pointsMove).toMatchObject({ broke: true, busy: false });
        owner.line.up = true;
        expect((await as.rows('settings'))[0]!['points_in_offers']).toBeNull();

        await owner.s().movePoints();
        expect(owner.s().pointsMove.outcome).toEqual({ state: 'done', guests: 3, points: 394 });
        expect(owner.points()).toBe(3);
        for (const row of await as.rows('customers')) expect([row['name'], n(row['points_kept'])]).toEqual([row['name'], n(row['points'])]);
        expect((await as.rows('offers_points_levels')).map((row) => n(row['from_points'])).sort((a, b) => a - b)).toEqual([0, 1000, 2500]);
        expect((await as.rows('offers_points_rewards')).map((row) => [row['name'], n(row['points']), row['source_row']]).sort()).toEqual([['Free croissant', 100, item['Croissant']], ['Free latte', 250, item['Latte']]]);
        expect((await as.rows('offers_settings'))[0]!['points_state']).toBe('on');
        expect(await as.rows('offers_points_members')).toEqual([]);

        await owner.s().turnBackPoints();
        expect([owner.points(), owner.s().pointsMove.back]).toEqual([2, true]);
        expect((await as.rows('offers_settings'))[0]!['points_state']).toBe('off');
        await owner.s().movePoints();
        expect(owner.s().pointsMove.outcome).toMatchObject({ state: 'done', guests: 3, points: 394 });
        // Pressed twice makes nothing twice.
        expect(await as.rows('offers_points_levels')).toHaveLength(3);
        expect(await as.rows('offers_points_rewards')).toHaveLength(2);
      }, 180_000);

      // ── a guest at the till ────────────────────────────────────────────────

      it('asks a guest whose points wait; a sale without an answer goes on; a yes brings them', async () => {
        till = await openTill(who.cashier);
        expect(till.points()).toBe(3);
        await ring(till, ['Latte'], 'Dana Whitfield');
        expect(till.s().guestPoints[guest['Dana Whitfield']!]).toMatchObject({ is: 'old', before: 210, member: null });
        // Paid without an answer: nothing in Offers, and the visit is kept.
        const { sale } = await till.pay();
        expect(sale.member).toBeUndefined();
        expect(await as.rows('offers_points_members')).toEqual([]);

        till.s().newOrder();
        await ring(till, ['Latte'], 'Dana Whitfield');
        expect(await till.s().sayYes(guest['Dana Whitfield']!), String(till.s().toast?.msg)).toBe(true);
        await till.calm();
        const member = (await memberOf('Dana Whitfield'))!;
        expect([n(member['balance']), n(member['ever'])]).toEqual([210, 310]);
        expect(till.s().ticket.pointsMember).toBe(String(member['id']));
        await till.saved();
        const paid = await till.pay();
        expect(paid.sale.member).toMatchObject({ earned: 5 });
        expect(n((await memberOf('Dana Whitfield'))!['balance'])).toBe(215);
        // The till's own history is closed: nothing is written there, and the visit is counted from the ticket.
        expect((await as.rows('loyalty_ledger')).filter((row) => String(row['ticket_id']) === String(paid.id))).toEqual([]);
        const dana = await customer('Dana Whitfield');
        expect([n(dana['visits_before']), n(dana['visits_since']), n(dana['visits'])]).toEqual([2, 2, 4]);
      }, 120_000);

      it('spends nothing on a wrong number; a swap puts the reward on the ticket, and Undo gives the points back', async () => {
        till.s().newOrder();
        await ring(till, ['Latte'], 'Dana Whitfield');
        till.s().openSwap(true);
        await till.calm();
        const reward = till.s().programme!.rewards.find((one) => one.name === 'Free croissant')!;
        expect(await till.s().swapReward(reward.id, '999')).toBe(false);
        expect(till.s().swap.wrong).toBe(true);
        expect(n((await memberOf('Dana Whitfield'))!['balance'])).toBe(215);

        expect(await till.s().swapReward(reward.id, '132'), String(till.s().swap.words)).toBe(true);
        await till.calm();
        expect(n((await memberOf('Dana Whitfield'))!['balance'])).toBe(115);
        // The croissant joined the ticket for it, and is free.
        expect(till.s().ticket.items.map((li) => li.id).sort()).toEqual([item['Latte'], item['Croissant']].sort());
        const [code] = till.s().ticket.codes!;
        expect(code).toMatchObject({ reward: { name: 'Free croissant', amount: 4 } });
        expect(till.s().ticket.server).toMatchObject({ discount: 4 });

        await till.s().undoReward(code!.id);
        await till.calm();
        expect(n((await memberOf('Dana Whitfield'))!['balance'])).toBe(215);
        expect(till.s().ticket.items.map((li) => li.id)).toEqual([item['Latte']]);
        expect(till.s().ticket.codes ?? []).toEqual([]);

        expect(await till.s().swapReward(reward.id, '132'), String(till.s().swap.words)).toBe(true);
        await till.calm();
        const { id } = await till.pay();
        // 215 − 100 + 5 for the latte that was paid for.
        expect(n((await memberOf('Dana Whitfield'))!['balance'])).toBe(120);
        expect(n((await as.one('tickets', id))['net'])).toBe(5);
      }, 150_000);

      it('a ticket paid in parts with a tip earns once, for the goods alone; one emptied gives its reward back', async () => {
        const start = n((await memberOf('Dana Whitfield'))!['balance']);
        till.s().newOrder();
        await ring(till, ['Beans'], 'Dana Whitfield');
        till.s().openPay();
        till.s().setTip(20);
        till.s().setSplitN(2);
        for (const last of [false, true]) {
          await till.calm();
          till.s().setMethod('cash');
          till.s().cashPreset(500);
          const paid = till.s().splits.length;
          till.s().onCharge();
          await vi.waitFor(() => expect(last ? till.s().view : till.s().splits.length > paid, till.said.slice(-3).join(' | ')).toBe(last ? 'complete' : true), 20_000);
        }
        await till.saved();
        expect(n((await memberOf('Dana Whitfield'))!['balance'])).toBe(start + 60);

        till.s().newOrder();
        await ring(till, ['Latte'], 'Dana Whitfield');
        const reward = till.s().programme!.rewards.find((one) => one.name === 'Free croissant')!;
        expect(await till.s().swapReward(reward.id, '132')).toBe(true);
        await till.calm();
        expect(n((await memberOf('Dana Whitfield'))!['balance'])).toBe(start - 40);
        till.s().emptyTicket();
        await vi.waitFor(async () => expect(n((await memberOf('Dana Whitfield'))!['balance'])).toBe(start + 60), 20_000);
      }, 150_000);

      it('a reward comes along when its ticket is joined to another', async () => {
        const start = n((await memberOf('Dana Whitfield'))!['balance']);
        till.s().newOrder();
        await ring(till, ['Latte'], 'Dana Whitfield');
        const reward = till.s().programme!.rewards.find((one) => one.name === 'Free croissant')!;
        expect(await till.s().swapReward(reward.id, '132')).toBe(true);
        await till.calm();
        const held = till.s().ticket.number;
        till.s().hold();
        await till.calm();
        till.s().newOrder();
        await ring(till, ['Beans']);
        till.s().doMerge(held);
        await till.calm();
        await vi.waitFor(() => expect(till.s().ticket.codes?.length).toBe(1), 20_000);
        await till.calm();
        const { id } = await till.pay();
        const paid = await as.one('tickets', id);
        // Beans and latte are paid, the croissant is the reward's; the points are for what was paid.
        expect([n(paid['net']), n(paid['discount'])]).toEqual([65, 4]);
        expect(n((await memberOf('Dana Whitfield'))!['balance'])).toBe(start - 100 + 65);
      }, 150_000);

      it('a refund takes back what the refunded part earned, from a manager’s till', async () => {
        const start = n((await memberOf('Dana Whitfield'))!['balance']);
        const manager = await openTill(who.manager);
        await ring(manager, ['Beans', 'Latte'], 'Dana Whitfield');
        await manager.pay();
        expect(n((await memberOf('Dana Whitfield'))!['balance'])).toBe(start + 65);
        manager.s().openRefund();
        manager.s().pickRefundSale(manager.s().sales[0]!);
        manager.s().toggleRefundLine(1);
        await vi.waitFor(() => expect(manager.s().refundQuote).not.toBeNull(), 10_000);
        await manager.s().quoteRefund();
        await manager.s().processRefund();
        await manager.saved();
        expect(manager.s().refundWords).toBeNull();
        await vi.waitFor(async () => expect(n((await memberOf('Dana Whitfield'))!['balance'])).toBe(start + 5), 10_000);
        const member = (await memberOf('Dana Whitfield'))!;
        expect((await entries(member['id'])).filter((row) => row['kind'] === 'return').map((row) => n(row['points']))).toEqual([-60]);
      }, 120_000);

      it('enrols somebody new with a mobile alone, who earns from this ticket', async () => {
        till = await openTill(who.cashier);
        await ring(till, ['Beans']);
        expect(await till.s().enrollGuest({ name: 'Nadia Halim', mobile: '(415) 555-0155', email: '', textsOk: false }), `${String(till.s().toast?.msg)}\n${till.refusals.slice(-3).join('\n')}`).toBe(true);
        await till.calm();
        guest['Nadia Halim'] = till.s().ticket.customerId!;
        await till.pay();
        expect(n((await memberOf('Nadia Halim'))!['balance'])).toBe(60);
        // The same number again is the same person: no second row, no second member.
        till.s().newOrder();
        await ring(till, ['Latte']);
        await till.s().enrollGuest({ name: 'Nadia H.', mobile: '415 555 0155', email: '', textsOk: false });
        expect(till.s().ticket.customerId).toBe(guest['Nadia Halim']);
        till.s().emptyTicket();
        expect((await as.rows('customers')).filter((row) => String(row['name']).startsWith('Nadia'))).toHaveLength(1);
      }, 120_000);

      it('a member with no email swaps by the last digits of their mobile; the reward stands on their ticket, and Undo gives the points back', async () => {
        await ring(till, ['Beans'], 'Nadia Halim');
        await till.pay();
        till.s().newOrder();
        await ring(till, ['Latte'], 'Nadia Halim');
        const cheap = till.s().programme!.rewards.find((one) => one.name === 'Free croissant')!;
        expect(n((await memberOf('Nadia Halim'))!['balance'])).toBe(120);
        expect(await till.s().swapReward(cheap.id, '999')).toBe(false);
        expect(till.s().swap.wrong).toBe(true);
        expect(await till.s().swapReward(cheap.id, '155'), String(till.s().swap.words)).toBe(true);
        await till.calm();
        const [code] = till.s().ticket.codes!;
        expect(code).toMatchObject({ reward: { name: 'Free croissant', amount: 4 } });
        expect(till.s().ticket.server).toMatchObject({ discount: 4 });
        expect(n((await memberOf('Nadia Halim'))!['balance'])).toBe(20);
        await till.s().undoReward(code!.id);
        await till.calm();
        expect(n((await memberOf('Nadia Halim'))!['balance'])).toBe(120);
        expect(till.s().ticket.codes ?? []).toEqual([]);

        // Swapped again and paid: the croissant is free, and only the latte earns.
        expect(await till.s().swapReward(cheap.id, '155'), String(till.s().swap.words)).toBe(true);
        await till.calm();
        const { id } = await till.pay();
        const sold = await as.one('tickets', id);
        expect([n(sold['net']), n(sold['discount'])]).toEqual([5, 4]);
        expect(n((await memberOf('Nadia Halim'))!['balance'])).toBe(25);
        till.s().newOrder();
        // An old guest gives an address with the yes: their points come, and can be swapped from then on.
        await ring(till, ['Latte'], 'Omar Nassar');
        expect(await till.s().sayYes(guest['Omar Nassar']!, 'not an address')).toBe(false);
        expect(await till.s().sayYes(guest['Omar Nassar']!, 'omar@example.com')).toBe(true);
        expect((await as.one('customers', guest['Omar Nassar']))['email']).toBe('omar@example.com');
        expect((await memberOf('Omar Nassar'))!['email']).toBe('omar@example.com');
        till.s().emptyTicket();
      }, 120_000);

      // ── two tills, an old one, and one that was offline ────────────────────

      it('two tills ask the same guest at once: their points come along once', async () => {
        const other = await openTill(who.manager);
        till = await openTill(who.cashier);
        await ring(till, ['Latte'], 'Theo Lindqvist');
        await ring(other, ['Latte'], 'Theo Lindqvist');
        await Promise.all([till.s().sayYes(guest['Theo Lindqvist']!), other.s().sayYes(guest['Theo Lindqvist']!)]);
        await till.calm();
        await other.calm();
        const member = (await memberOf('Theo Lindqvist'))!;
        expect(n(member['balance'])).toBe(120);
        expect(till.key(till.s().ticket.rid!)).not.toBe(other.key(other.s().ticket.rid!));
        await till.pay();
        await other.pay();
        expect(n((await memberOf('Theo Lindqvist'))!['balance'])).toBe(130);
      }, 120_000);

      it('a refund on a ticket from before the move is listed for the owner, who says when it is done in Offers', async () => {
        const manager = await openTill(who.manager);
        const old = (await as.rows('tickets')).filter((row) => String(row['customer_id']) === guest['Theo Lindqvist']).sort((a, b) => n(a['id']) - n(b['id']))[0]!;
        const first = (await manager.past.find(String(old['number'])))[0]!;
        manager.s().openRefund();
        manager.s().pickRefundSale(first);
        await vi.waitFor(() => expect(manager.s().refundQuote).not.toBeNull(), 10_000);
        await manager.s().processRefund();
        await manager.saved();
        expect(manager.s().refundWords).toBeNull();
        const was = n((await memberOf('Theo Lindqvist'))!['balance']);
        const owner = await openTill(who.owner);
        await owner.s().lookPoints();
        const { sales } = owner.s().pointsMove.after!;
        expect(sales.map((row) => [row.name, row.points, row.why, row.said])).toEqual([['Theo Lindqvist', -120, 'refund', true]]);
        await owner.s().settleLateSale(sales[0]!);
        expect(owner.s().pointsMove.after!.sales).toEqual([]);
        // Their points are Offers' now: nothing here changes them.
        expect(n((await memberOf('Theo Lindqvist'))!['balance'])).toBe(was);
      }, 120_000);

      it('a till still on the version before pays a ticket a new till had named: the points are given once', async () => {
        till.s().newOrder();
        await ring(till, ['Latte'], 'Dana Whitfield');
        await till.saved();
        const id = till.key(till.s().ticket.rid!)!;
        const was = n((await memberOf('Dana Whitfield'))!['balance']);
        // What 0.3.8 sends: the payment, the close, and its own earn row.
        const old = s.as(who.cashier);
        const ticket = await old.one('tickets', id);
        await old.insert('payments', { id: randomUUID(), ticket_id: id, method: 'cash', amount: n(ticket['total']) });
        await old.update('tickets', id, { status: 'paid', closed_at: new Date().toISOString() });
        expect((await old.post('loyalty_ledger', { id: randomUUID(), customer_id: guest['Dana Whitfield'], kind: 'earn', points: 5, visit: 1, ticket_id: id, at: new Date().toISOString() })).status).toBe(409);
        expect(n((await memberOf('Dana Whitfield'))!['balance'])).toBe(was + 5);
        const owner = await openTill(who.owner);
        await owner.s().lookPoints();
        expect([owner.s().pointsMove.after!.late, owner.s().pointsMove.after!.sales]).toEqual([[], []]);
      }, 120_000);

      it('a till that was offline during the switch loses no ticket: what it could not give is listed once, for the owner', async () => {
        const offline = await openTill(who.cashier);
        // As it stood before the switch: it has not heard of it.
        offline.usePos.setState({ pointsMoved: null });
        offline.line.up = false;
        const before = (await as.rows('tickets')).length;
        offline.s().tapTile(item['Beans']!);
        offline.usePos.setState((st) => ({ members: { ...st.members, [guest['Dana Whitfield']!]: { id: guest['Dana Whitfield']!, memberNo: null, name: 'Dana Whitfield', mobile: null, email: null, joinedAt: 0, points: 0, lifetime: 0, visits: 0 } } }));
        offline.s().attachMember(guest['Dana Whitfield']!);
        await new Promise((resolve) => setTimeout(resolve, 400));
        offline.line.up = true;
        await offline.calm('the queue to go', 60_000);
        const was = n((await memberOf('Dana Whitfield'))!['balance']);
        await offline.pay();
        expect((await as.rows('tickets')).length).toBe(before + 1);
        expect(n((await memberOf('Dana Whitfield'))!['balance'])).toBe(was);

        const owner = await openTill(who.owner);
        await owner.s().lookPoints();
        const { sales } = owner.s().pointsMove.after!;
        expect(sales.map((row) => [row.name, row.points, row.why, row.said])).toEqual([['Dana Whitfield', 60, 'offline', true]]);
        await owner.s().settleLateSale(sales[0]!);
        expect(owner.s().pointsMove.after!.sales).toEqual([]);
      }, 180_000);

      it('a sale of a guest still waiting joins what waits when the owner says so, and comes along with the rest', async () => {
        const old = s.as(who.cashier);
        const ticket = await old.insert('tickets', { guests: 1, status: 'open', customer_id: guest['Grace Weber'] });
        await old.insert('ticket_items', { ticket_id: ticket['id'], menu_item_id: item['Beans'], name: 'Beans', qty: 1, unit_price: 60 });
        await old.insert('payments', { id: randomUUID(), ticket_id: ticket['id'], method: 'cash', amount: n((await old.one('tickets', ticket['id']))['total']) });
        // Paid while the till was offline, before the move; it arrives only now.
        await old.update('tickets', ticket['id'], { status: 'paid', closed_at: new Date(Date.parse(String((await as.rows('settings'))[0]!['points_in_offers'])) - 60_000).toISOString() });
        const owner = await openTill(who.owner);
        await owner.s().lookPoints();
        const { sales } = owner.s().pointsMove.after!;
        expect(sales.map((row) => [row.name, row.points, row.why, row.said])).toEqual([['Grace Weber', 60, 'offline', false]]);
        expect(n((await customer('Grace Weber'))['points_kept'])).toBe(64);
        await owner.s().settleLateSale(sales[0]!);
        expect(n((await customer('Grace Weber'))['points_kept'])).toBe(124);
        // Turned back is no longer possible: somebody has said yes.
        await owner.s().turnBackPoints();
        expect(owner.points()).toBe(3);
        till = await openTill(who.cashier);
        await ring(till, ['Latte'], 'Grace Weber');
        expect(await till.s().sayYes(guest['Grace Weber']!)).toBe(true);
        expect(n((await memberOf('Grace Weber'))!['balance'])).toBe(124);
      }, 120_000);

      it('no till role writes what waits, moves the switch or gives points by hand', async () => {
        const cashier = s.as(who.cashier);
        const settings = (await as.rows('settings'))[0]!;
        expect((await cashier.patch('settings', settings['id'], { points_in_offers: null })).status).toBe(403);
        for (const caller of [who.cashier, who.manager]) for (const values of [{ points_kept: 5000 }, { kept_late: 5000 }]) expect((await s.as(caller).patch('customers', guest['Omar Nassar'], values)).status).toBe(403);
        expect((await s.as(who.manager).patch('settings', settings['id'], { points_in_offers: null })).status).toBe(403);
        const member = (await memberOf('Dana Whitfield'))!;
        for (const caller of [who.cashier, who.manager]) expect((await s.as(caller).post('offers_points_entries', { member_id: member['id'], kind: 'adjust', points: 500 })).status).toBeGreaterThanOrEqual(400);
        expect((await cashier.patch('offers_points_members', member['id'], { balance: 9999 })).status).toBeGreaterThanOrEqual(400);
      }, 60_000);

      // ── Offers disconnected ────────────────────────────────────────────────

      it('with Offers disconnected sales go on — a ticket that named a member too — and nothing is given', async () => {
        till.s().newOrder();
        await ring(till, ['Latte'], 'Dana Whitfield');
        await till.saved();
        expect(till.s().ticket.pointsMember).toBeDefined();
        const other = await openTill(who.cashier);
        await ring(other, ['Latte'], 'Dana Whitfield');
        await other.saved();
        // Switched off first, as Adminium asks. While it is only switched off, a member's ticket takes a line and is paid.
        ok(await s.staff.patch('/api/v1/add-ons/offers', { attachedTo: 'pos', enabled: false }));
        other.s().tapTile(item['Latte']!);
        await other.saved();
        const off = await other.pay();
        expect((await as.one('tickets', off.id))['status']).toBe('paid');
        const gone = await s.staff.send('DELETE', '/api/v1/add-ons/offers');
        expect(gone.status, JSON.stringify(gone.body).slice(0, 800)).toBe(200);
        // The till that had the member on its ticket closes it all the same.
        const { id } = await till.pay();
        expect((await as.one('tickets', id))['status']).toBe('paid');
        const later = await openTill(who.cashier);
        expect(later.points()).toBe(4);
        later.s().tapTile(item['Latte']!);
        later.usePos.setState((st) => ({ members: { ...st.members, [guest['Omar Nassar']!]: { id: guest['Omar Nassar']!, memberNo: null, name: 'Omar Nassar', mobile: null, email: null, joinedAt: 0, points: 0, lifetime: 0, visits: 0 } } }));
        later.s().attachMember(guest['Omar Nassar']!);
        await later.calm();
        const next = await later.pay();
        expect((await as.one('tickets', next.id))['status']).toBe('paid');
        expect(n((await customer('Omar Nassar'))['points'])).toBe(0);
      }, 180_000);

      it('connected again, everybody has the points they had, and earns on', async () => {
        const { version } = await upload(s.staff, 'offers');
        const back = await s.staff.post('/api/v1/add-ons', { key: 'offers', version, attachTo: ['pos'], connectionId: s.connectionId });
        expect(back.status, JSON.stringify(back.body).slice(0, 1200)).toBe(200);
        await s.refreshIds();
        const owns = s.as(s.staff);
        const dana = async () => (await owns.rows('offers_points_members')).find((row) => row['email'] !== null && String(row['email']).toLowerCase() === 'dana.w@example.com')!;
        const was = n((await dana())['balance']);
        const again = await openTill(who.cashier);
        expect(again.points()).toBe(3);
        await ring(again, ['Latte'], 'Dana Whitfield');
        await again.pay();
        expect(n((await dana())['balance'])).toBe(was + 5);
      }, 180_000);
    });
  });
});
