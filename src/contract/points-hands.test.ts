/**
 * WHOSE HANDS A GUEST'S POINTS ARE IN, BY ROLE, ON EVERY ENGINE.
 *
 * Two shops.
 *
 * A new one, step by step as a cashier, a manager and an owner: which rows of
 * the till's own history each may write before the points move and after it;
 * what the move takes along; to whom waiting points go, whatever is typed; who
 * takes them back from a wrong person; and the same for money on the till's own
 * gift cards.
 *
 * And one still on the version before (`FROM`, from its tag), which moved its
 * points or did not, with rows nobody sold anything for: updated, nothing is
 * taken from anybody, and the owner sees each such row with who wrote it.
 */
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { addOnBundle, appBundle, Caller, ENGINES, missing, ok, taggedBundle, versionAfter, type Engine } from './harness';
import { importRows, standUp, type Row, type Stand } from './stand';
import { openTill, type Till } from './till';

const why = missing();
if (why !== null && process.env['ADMINIUM_REQUIRE_CONTRACT'] === '1') throw new Error(`the contract must run here, and cannot: ${why}`);
const PORT = Number(process.env['CONTRACT_PORT'] ?? 4931) + 58;
const FROM = '0.3.9';
const TO = versionAfter(FROM);
const n = (value: unknown) => Number(value ?? 0);
type Role = 'cashier' | 'manager' | 'owner';
type As = ReturnType<Stand['as']>;
type Doors = Record<Role, As>;

const points = (as: As, guest: unknown, values: Row) => as.post('loyalty_ledger', { id: randomUUID(), customer_id: guest, ...values });
const ask = (as: As, values: Row) => as.post('points_asks', { client_key: randomUUID().replace(/-/g, ''), by: 'Till', ...values });
/** The refusal a till reads: its status, its code, and what it turned on. */
const no = (reply: { status: number; code?: string | undefined; details?: Record<string, unknown> }) => [reply.status, reply.code ?? null, reply.details?.['requires'] ?? reply.details?.['column'] ?? null];

/** A ticket, its lines and its cash, saved as the till saves them. */
async function sell(as: As, guest: unknown, lines: Row[], over: Row = {}) {
  const id = (await as.insert('tickets', { guests: 1, status: 'open', customer_id: guest, ...over }))['id'];
  const made = [];
  for (const line of lines) made.push((await as.insert('ticket_items', { ticket_id: id, qty: 1, ...line }))['id']);
  const payment = await as.insert('payments', { id: randomUUID(), ticket_id: id, method: 'cash', amount: (await as.one('tickets', id))['due'] });
  await as.update('tickets', id, { status: 'paid', closed_at: new Date().toISOString() });
  return { id, lines: made, payment: payment['id'] };
}
const memberBy = async (as: As, column: 'email' | 'mobile', value: string) => (await as.rows('offers_points_members')).find((row) => row[column] === value);

describe.skipIf(why !== null)(`a guest's points and who may write them${why === null ? '' : ` — skipped: ${why}`}`, () => {
  ENGINES.forEach(([engine, available]) => {
    describe.skipIf(!available)(`in a new shop, on ${engine}`, () => {
      let s: Stand;
      const who = {} as Record<Role, Caller>;
      const d = {} as Doors;
      const guest: Record<string, unknown> = {};
      let beans: unknown;
      let sold: { id: unknown; lines: unknown[]; payment: unknown };
      const customer = (name: string) => d.owner.one('customers', guest[name]);

      beforeAll(async () => {
        s = await standUp(engine as Engine, PORT, `pos_hands_${engine}`, { addOns: ['offers'] });
        who.cashier = await s.member('cashier', 'Maya Ortiz');
        who.manager = await s.member('manager', 'Tom Reyes');
        who.owner = await s.member('owner', 'Priya Nair', ['Offers manager']);
        for (const role of ['cashier', 'manager', 'owner'] as const) d[role] = s.as(who[role]);
        await d.manager.insert('settings', { venue_name: 'Daybreak Coffee', tax_rate_bp: 0 });
        const shelf = await d.manager.insert('menu_categories', { name: 'Coffee' });
        beans = (await d.manager.insert('menu_items', { name: 'Beans', price: 60, category_id: shelf['id'], available: true }))['id'];
        for (const [name, mobile, email] of [
          ['Rich', '(415) 555-0102', 'Rich@example.com'],
          ['Late', '+1 415 555 0103', null],
          ['Sock', '(415) 555-0105', 'sock@example.com'],
        ] as const)
          guest[name] = (await d.cashier.insert('customers', { name, mobile, email }))['id'];
      }, 600_000);
      afterAll(async () => {
        vi.unstubAllEnvs();
        await s?.server.stop();
      });

      it('a cashier gives points for a paid ticket of that guest, once, and never by hand', async () => {
        for (const kind of ['earn', 'redeem', 'refund']) expect([kind, no(await points(d.cashier, guest['Sock'], { kind, points: kind === 'earn' ? 100_000 : -1, visit: 0 }))]).toEqual([kind, [409, 'STATE_MOVE_REFUSED', 'fits']]);
        expect((await points(d.cashier, guest['Sock'], { kind: 'adjust', points: 5000 })).status).toBe(403);
        // Said to be counted, or somebody else's, in the same breath.
        expect((await points(d.cashier, guest['Sock'], { kind: 'earn', points: 10, review: 'allowed' })).status).toBe(403);
        expect((await points(d.cashier, guest['Sock'], { kind: 'earn', points: 10, written_by: 'Tom Reyes' })).status).toBeGreaterThanOrEqual(400);

        const open = (await d.cashier.insert('tickets', { guests: 1, status: 'open', customer_id: guest['Rich'] }))['id'];
        await d.cashier.insert('ticket_items', { ticket_id: open, menu_item_id: beans, name: 'Beans', qty: 1 });
        expect(no(await points(d.cashier, guest['Rich'], { kind: 'earn', points: 60, visit: 1, ticket_id: open }))).toEqual([409, 'STATE_MOVE_REFUSED', 'fits']);

        sold = await sell(d.cashier, guest['Rich'], [{ menu_item_id: beans, name: 'Beans' }]);
        expect(no(await points(d.cashier, guest['Rich'], { kind: 'earn', points: 61, visit: 1, ticket_id: sold.id }))).toEqual([409, 'STATE_MOVE_REFUSED', 'fits']);
        expect(no(await points(d.cashier, guest['Sock'], { kind: 'earn', points: 60, visit: 1, ticket_id: sold.id }))).toEqual([409, 'STATE_MOVE_REFUSED', 'fits']);
        const earned = await points(d.cashier, guest['Rich'], { kind: 'earn', visit: 1, ticket_id: sold.id });
        expect([earned.status, n(earned.body?.data?.['points']), earned.body?.data?.['written_by']]).toEqual([201, 60, 'Maya Ortiz']);
        expect(no(await points(d.cashier, guest['Rich'], { kind: 'earn', visit: 1, ticket_id: sold.id }))).toEqual([409, 'BALANCE_EXCEEDED', 'points_open']);
        expect(n((await customer('Rich'))['points'])).toBe(60);
        expect(n((await customer('Sock'))['points'])).toBe(0);
      }, 120_000);

      it('a manager writes by hand under their own name, and nobody changes or strikes a row', async () => {
        const row = await points(d.manager, guest['Rich'], { kind: 'adjust', points: 700, note: 'From the old card' });
        expect([row.status, row.body?.data?.['written_by'], n(row.body?.data?.['counts'])]).toEqual([201, 'Tom Reyes', 1]);
        for (const role of ['cashier', 'manager', 'owner'] as const) {
          expect([role, (await d[role].patch('loyalty_ledger', row.body?.data?.['id'], { points: 9000 })).status]).toEqual([role, 403]);
          expect([role, (await who[role].send('DELETE', `${s.data('loyalty_ledger')}/${String(row.body?.data?.['id'])}`)).status]).toEqual([role, 403]);
        }
        for (const role of ['cashier', 'manager'] as const) expect((await d[role].patch('loyalty_ledger', row.body?.data?.['id'], { taken_member: 1, taken_at: new Date().toISOString(), taken_reason: 'x' })).status).toBe(403);
      }, 120_000);

      it('what waits and the switch are written by the owner alone', async () => {
        const settings = (await d.owner.rows('settings'))[0]!;
        for (const role of ['cashier', 'manager'] as const) {
          for (const values of [{ points_kept: 88_000 }, { ever_kept: 88_000 }, { kept_late: 88_000 }]) expect([role, (await d[role].patch('customers', guest['Sock'], values)).status]).toEqual([role, 403]);
          for (const values of [{ points_in_offers: new Date().toISOString() }, { points_checked: true }]) expect([role, (await d[role].patch('settings', settings['id'], values)).status]).toEqual([role, 403]);
          expect([role, (await who[role].send('DELETE', `${s.data('settings')}/${String(settings['id'])}`)).status]).toEqual([role, 403]);
          expect([role, (await d[role].post('customers', { name: 'New', mobile: '(415) 555-0177', points_kept: 5 })).status]).toEqual([role, 403]);
        }
      }, 120_000);

      it('a key with the cashier’s role is held as the cashier is, and what a file brings in counts for nothing until the owner says so', async () => {
        const roles = ok(await s.staff.get<{ roles: { id: string; name: string }[] }>('/api/v1/roles')).roles;
        for (const role of ['cashier', 'manager'] as const) {
          const made = ok(await s.staff.post<{ key: string }>('/api/v1/api-keys', { name: `A ${role}’s key`, roleId: roles.find((one) => one.name === `POS ${role}`)!.id }), 201);
          const key = s.as(new Caller(s.server.base, { authorization: `Bearer ${made.key}` }));
          expect([role, no(await points(key, guest['Sock'], { kind: 'earn', points: 100_000, visit: 1 }))]).toEqual([role, [409, 'STATE_MOVE_REFUSED', 'fits']]);
          expect([role, (await key.patch('customers', guest['Sock'], { points_kept: 88_000 })).status]).toEqual([role, 403]);
          if (role === 'cashier') expect((await points(key, guest['Sock'], { kind: 'adjust', points: 5000 })).status).toBe(403);
        }
        // No role of the till's may bring a file in; whoever may do everything can.
        const lines = [{ id: randomUUID(), customer_id: guest['Sock'], kind: 'earn', points: 5000, visit: 0, at: new Date().toISOString() }];
        for (const role of ['cashier', 'manager', 'owner'] as const) expect([role, (await importRows(who[role], s.connectionId, s.ids['loyalty_ledger']!, lines)).status]).toEqual([role, 403]);
        const brought = await importRows(s.staff, s.connectionId, s.ids['loyalty_ledger']!, lines);
        expect([brought.status, brought.text]).toEqual([201, expect.stringContaining('succeeded')]);
        const row = (await d.owner.rows('loyalty_ledger')).find((one) => String(one['id']) === lines[0]!.id);
        if (row !== undefined) expect([n(row['counts']), row['review']]).toEqual([0, 'new']);
        expect(n((await customer('Sock'))['points_good'])).toBe(0);
      }, 120_000);

      it('the move takes the rows that count along, and closes the till’s own history for everybody', async () => {
        const manager = await openTill(who.manager);
        await manager.s().movePoints();
        expect(manager.s().pointsMove.outcome).toEqual({ state: 'ask-owner' });
        const owner = await openTill(who.owner);
        await owner.s().lookPoints();
        expect(owner.s().pointsMove.look).toMatchObject({ withPoints: 1, points: 760 });
        // Brought in by a file: on the owner's list, and not among what moves.
        expect(owner.s().pointsMove.look!.doubts.map((row) => [row.name, row.points, row.why])).toEqual([['Sock', 5000, 'no-ticket']]);
        await owner.s().movePoints();
        expect(owner.s().pointsMove.outcome).toEqual({ state: 'done', guests: 1, points: 760 });
        const later = await sell(d.cashier, guest['Late'], [{ menu_item_id: beans, name: 'Beans' }]);
        for (const role of ['cashier', 'manager', 'owner'] as const) {
          expect([role, no(await points(d[role], guest['Late'], { kind: 'earn', visit: 1, ticket_id: later.id }))]).toEqual([role, [409, 'STATE_MOVE_REFUSED', 'setting']]);
          if (role !== 'cashier') expect([role, no(await points(d[role], guest['Late'], { kind: 'adjust', points: 9000 }))]).toEqual([role, [409, 'STATE_MOVE_REFUSED', 'setting']]);
        }
        await owner.s().lookPoints();
        expect([(await customer('Late'))['points_kept'], n((await customer('Late'))['visits'])]).toEqual([null, 1]);
      }, 180_000);

      it('points that wait go to the guest’s own email and mobile, whatever is typed, and a cashier cannot change those meanwhile', async () => {
        expect((await d.cashier.patch('customers', guest['Rich'], { email: 'friend@example.com' })).status).toBe(403);
        // Not even with a member made for the friend first.
        expect((await ask(d.cashier, { kind: 'join', customer_id: guest['Rich'], name: 'Friend', email: 'friend@example.com', mobile: '4155550999' })).status).toBe(201);
        expect((await ask(d.cashier, { kind: 'bring', customer_id: guest['Rich'], name: 'Friend', email: 'friend@example.com', mobile: '4155550999' })).status).toBe(201);
        expect(n((await memberBy(d.owner, 'email', 'friend@example.com'))!['balance'])).toBe(0);
        const rich = (await memberBy(d.owner, 'email', 'rich@example.com'))!;
        expect([n(rich['balance']), rich['mobile']]).toEqual([760, '4155550102']);
        expect((await ask(d.cashier, { kind: 'bring', customer_id: guest['Rich'], name: 'Rich' })).status).toBeGreaterThanOrEqual(400);
      }, 120_000);

      it('a manager takes them back from a wrong person, with a reason, and both names stay in the history', async () => {
        const brought = (await d.manager.rows('points_asks')).find((row) => row['kind'] === 'bring')!;
        const rich = (await memberBy(d.owner, 'email', 'rich@example.com'))!;
        expect((await d.cashier.patch('points_asks', brought['id'], { state: 'undone', undone_member: rich['id'], undone_reason: 'x' })).status).toBe(403);
        // Without a reason: Offers asks for one, and so does the till.
        expect([409, 422]).toContain((await d.manager.patch('points_asks', brought['id'], { state: 'undone', undone_member: rich['id'] })).status);
        expect((await d.manager.one('points_asks', brought['id']))['state']).not.toBe('undone');

        const manager = await openTill(who.manager);
        manager.s().pickGuest({ customerId: String(guest['Rich']), memberId: null, name: 'Rich', mobile: null, email: null });
        await vi.waitFor(() => expect(manager.s().pickedBrought).toMatchObject({ points: 760, by: 'Till', signedIn: 'Maya Ortiz' }), 20_000);
        expect(await manager.s().undoBrought('It was another Rich'), manager.said.join(' | ')).toBe(true);
        expect(n((await memberBy(d.owner, 'email', 'rich@example.com'))!['balance'])).toBe(0);
        expect(await d.manager.one('points_asks', brought['id'])).toMatchObject({ state: 'undone', written_by: 'Maya Ortiz', undone_by: 'Tom Reyes', undone_reason: 'It was another Rich' });
        // Once: the same undo sent again takes nothing more.
        expect((await d.manager.patch('points_asks', brought['id'], { state: 'undone', undone_member: rich['id'], undone_reason: 'again' })).status).toBeGreaterThanOrEqual(400);
        expect(n((await customer('Rich'))['waits'])).toBe(1);

        // The right address put in by the manager; the cashier asks again and the points go there.
        await d.manager.update('customers', guest['Rich'], { email: 'rich.b@example.com', mobile: '(415) 555-0188' });
        const till = await openTill(who.cashier);
        expect(await till.s().sayYes(String(guest['Rich']))).toBe(false);
        expect(till.said.at(-1)).toContain('A manager has to sign in at the till once');
        const again = await openTill(who.manager);
        again.s().pickGuest({ customerId: String(guest['Rich']), memberId: null, name: 'Rich', mobile: null, email: null });
        await vi.waitFor(async () => expect((await customer('Rich'))['has']).toBe(3), 20_000);
        expect(await till.s().sayYes(String(guest['Rich'])), till.said.join(' | ')).toBe(true);
        expect(n((await memberBy(d.owner, 'email', 'rich.b@example.com'))!['balance'])).toBe(760);
      }, 180_000);

      it('money goes on a card of the till’s own for a sale or a refund, once, and by hand only from a manager', async () => {
        const card = (await d.cashier.insert('gift_cards', { status: 'inactive' }))['id'];
        const put = (as: As, values: Row) => as.post('gift_card_ledger', { id: randomUUID(), card_id: card, ...values });
        expect(no(await put(d.cashier, { kind: 'issue', amount: 500 }))).toEqual([409, 'STATE_MOVE_REFUSED', 'fits']);
        expect((await put(d.cashier, { kind: 'adjust', amount: 500 })).status).toBe(403);
        const sale = await sell(d.cashier, null, [{ name: 'Gift card', unit_price: 25, gift_card_id: card }]);
        expect(no(await put(d.cashier, { kind: 'issue', amount: 26, ticket_id: sale.id }))).toEqual([409, 'BALANCE_EXCEEDED', 'cards_open']);
        expect((await put(d.cashier, { kind: 'issue', amount: 25, ticket_id: sale.id })).status).toBe(201);
        expect(no(await put(d.cashier, { kind: 'reload', amount: 25, ticket_id: sale.id }))).toEqual([409, 'BALANCE_EXCEEDED', 'cards_open']);
        // A purchase, and its refund back onto the card.
        const open = (await d.cashier.insert('tickets', { guests: 1, status: 'open' }))['id'];
        const line = (await d.cashier.insert('ticket_items', { ticket_id: open, menu_item_id: beans, name: 'Beans', qty: 1 }))['id'];
        expect((await put(d.cashier, { kind: 'redeem', amount: -20, ticket_id: open })).status).toBe(201);
        const [onCard] = [await d.cashier.insert('payments', { id: randomUUID(), ticket_id: open, method: 'gift_card', amount: 20 }), await d.cashier.insert('payments', { id: randomUUID(), ticket_id: open, method: 'cash', amount: 40 })];
        await d.cashier.update('tickets', open, { status: 'paid', closed_at: new Date().toISOString() });
        expect(no(await put(d.cashier, { kind: 'refund', amount: 20, ticket_id: open }))).toEqual([409, 'BALANCE_EXCEEDED', 'cards_back_open']);
        void line;
        void onCard;
        expect((await put(d.manager, { kind: 'adjust', amount: 5 })).status).toBe(201);
        expect(n((await d.manager.one('gift_cards', card))['balance'])).toBe(10);
      }, 120_000);

      it('a cashier marks a dish as sold out, and does not set its price', async () => {
        expect((await d.cashier.patch('menu_items', beans, { price: 1 })).status).toBe(403);
        expect((await d.cashier.patch('menu_items', beans, { available: false })).status).toBe(200);
        expect((await d.cashier.patch('menu_items', beans, { available: true })).status).toBe(200);
      }, 60_000);
    });
  });
});

const tagHere = missing() === null && taggedBundle(FROM) !== null;
if (missing() === null && !tagHere && process.env['ADMINIUM_REQUIRE_CONTRACT'] === '1' && process.env['CI'] !== undefined) throw new Error(`the tag v${FROM} is not in this clone`);

describe.skipIf(!tagHere)(`a ${FROM} shop with rows nobody sold anything for, updated to ${TO}${tagHere ? '' : ` — skipped: the tag v${FROM} is not here`}`, () => {
  ENGINES.forEach(([engine, available]) => {
    ([['moved', true], ['kept', false]] as const).forEach(([id, moved], r) => {
      describe.skipIf(!available)(`on ${engine}, its points ${moved ? 'moved before the update' : 'still in the till'}`, () => {
        let s: Stand;
        const who = {} as Record<Role, Caller>;
        const d = {} as Doors;
        const guest: Record<string, unknown> = {};
        const customer = (name: string) => d.manager.one('customers', guest[name]);
        const figures = async () => Object.fromEntries(await Promise.all(Object.keys(guest).map(async (name) => [name, await customer(name).then((row) => [n(row['points']), n(row['lifetime_points']), n(row['visits']), row['points_kept'] === null ? null : n(row['points_kept'])])] as const)));
        let before: Awaited<ReturnType<typeof figures>>;
        let ledger: Row[];
        let asks: Row[];
        let owner: Till;

        beforeAll(async () => {
          s = await standUp(engine as Engine, PORT + 3 + r * 3, `pos_handsup_${id}_${engine}`, { app: taggedBundle(FROM)!, addOns: ['offers'] });
          who.cashier = await s.member('cashier', 'Maya Ortiz');
          who.manager = await s.member('manager', 'Tom Reyes');
          for (const role of ['cashier', 'manager'] as const) d[role] = s.as(who[role]);
        }, 600_000);
        afterAll(async () => {
          vi.unstubAllEnvs();
          await s?.server.stop();
        });

        it(`${FROM} let a cashier write them, and counted them`, async () => {
          await d.manager.insert('settings', { venue_name: 'Daybreak Coffee', tax_rate_bp: 0 });
          const shelf = await d.manager.insert('menu_categories', { name: 'Coffee' });
          const beans = (await d.manager.insert('menu_items', { name: 'Beans', price: 60, category_id: shelf['id'], available: true }))['id'];
          for (const [name, mobile, email] of [
            ['Dana', '(415) 555-0132', 'Dana.W@example.com'],
            ['Theo', '(415) 555-0177', null],
            ['Omar', '+1 (415) 555-0141', 'omar@example.com'],
            ['Grace', '(415) 555-0190', 'grace@example.com'],
          ] as const)
            guest[name] = (await d.cashier.insert('customers', { name, mobile, email }))['id'];
          for (const name of ['Dana', 'Theo', 'Omar', 'Grace']) {
            const sale = await sell(d.cashier, guest[name], [{ menu_item_id: beans, name: 'Beans' }]);
            ok(await points(d.cashier, guest[name], { kind: 'earn', points: 60, visit: 1, ticket_id: sale.id }), 201);
            // The same ticket's points a second time.
            if (name === 'Grace') ok(await points(d.cashier, guest[name], { kind: 'earn', points: 60, visit: 0, ticket_id: sale.id, at: new Date(Date.now() + 5000).toISOString() }), 201);
          }
          ok(await points(d.cashier, guest['Theo'], { kind: 'earn', points: 5000, visit: 1 }), 201);
          ok(await points(d.manager, guest['Omar'], { kind: 'adjust', points: 700, note: 'From the old card' }), 201);
          if (!moved) return;
          // The move, as that version wrote it, by whoever could press the button then.
          const boss = s.as(await s.member('manager', 'Priya Nair', ['Offers manager']));
          for (const row of await boss.rows('customers')) await boss.update('customers', row['id'], { points_kept: n(row['points']), ever_kept: n(row['lifetime_points']) });
          const offers = (await boss.rows('offers_settings'))[0]!;
          await boss.update('offers_settings', offers['id'], { points_by: 'money', points_each: 1, points_from: 0, points_months: 36, points_terms: 'Terms', points_terms_version: '1' });
          await boss.update('offers_settings', offers['id'], { points_state: 'on' });
          await boss.update('settings', (await boss.rows('settings'))[0]!['id'], { points_in_offers: new Date().toISOString() });
          // Dana has said yes; the others have not been asked.
          ok(await ask(d.cashier, { kind: 'bring', customer_id: guest['Dana'], name: 'Dana', email: 'dana.w@example.com', mobile: '4155550132' }), 201);
        }, 240_000);

        it('updated, every row, every balance and everything that waits is as it was', async () => {
          before = await figures();
          expect(before).toEqual({ Dana: [60, 60, 1, moved ? 60 : null], Theo: [5060, 5060, 2, moved ? 5060 : null], Omar: [760, 760, 1, moved ? 760 : null], Grace: [120, 120, 1, moved ? 120 : null] });
          ledger = await s.rows('loyalty_ledger');
          asks = await s.rows('points_asks');
          const app = appBundle(TO);
          const staged = await s.staff.post(`/api/v1/apps/upload?expectedSha512=${encodeURIComponent(app.integrity)}`, app.buffer);
          expect([200, 201], JSON.stringify(staged.body).slice(0, 800)).toContain(staged.status);
          const plan = ok(await s.staff.post<{ plan: { checksum: string; installable: boolean; problems: unknown[] } }>('/api/v1/apps/plan', { key: app.key, version: app.version, connectionId: s.connectionId })).plan;
          expect([plan.installable, plan.problems]).toEqual([true, []]);
          const reply = await s.staff.post<{ app: { rules?: { skipped: unknown[] } } }>('/api/v1/apps/pos/update', { planChecksum: plan.checksum, publicAccess: true, roleGrants: true, roleTables: true });
          expect(reply.status, JSON.stringify(reply.body).slice(0, 2000)).toBe(200);
          expect(reply.body.app.rules?.skipped ?? []).toEqual([]);
          await s.refreshIds();
          expect(await figures()).toEqual(before);
          const old = (was: Row[], now: Row[]) => was.map((row) => ({ ...row, ...Object.fromEntries(Object.keys(row).map((key) => [key, now.find((one) => one['id'] === row['id'])?.[key]])) }));
          expect(old(ledger, await s.rows('loyalty_ledger'))).toEqual(ledger);
          expect(old(asks, await s.rows('points_asks'))).toEqual(asks);
          expect(addOnBundle('offers').version).toBeDefined();
          // Somebody who already works here gets no more than they had: the owner's role is given by hand.
          who.owner = await s.member('owner', 'Olga Owner', ['Offers manager']);
          d.owner = s.as(who.owner);
          expect((await points(d.cashier, guest['Theo'], { kind: 'earn', points: 5000, visit: 1 })).status).toBe(409);
          expect((await d.manager.patch('customers', guest['Theo'], { points_kept: 1 })).status).toBe(403);
        }, 300_000);

        if (moved)
          it('points that wait are asked for again once a manager has signed in at a till', async () => {
            const till = await openTill(who.cashier);
            expect(till.points()).toBe(3);
            expect(await till.s().sayYes(String(guest['Omar']))).toBe(false);
            expect(till.said.at(-1)).toContain('A manager has to sign in at the till once');
            const manager = await openTill(who.manager);
            manager.s().pickGuest({ customerId: String(guest['Omar']), memberId: null, name: 'Omar', mobile: null, email: null });
            await vi.waitFor(async () => expect((await customer('Omar'))['has']).toBe(3), 20_000);
            expect((await customer('Dana'))['keys']).toBeNull();
            expect((await figures())['Theo']![3]).toBe(5060);
            expect((await ask(d.cashier, { kind: 'bring', customer_id: guest['Omar'], name: 'Friend', email: 'friend@example.com', mobile: '4155550999' })).status).toBe(201);
            expect(await memberBy(d.owner, 'email', 'friend@example.com')).toBeUndefined();
            expect(await memberBy(d.owner, 'email', 'omar@example.com')).toMatchObject({ mobile: '+14155550141', balance: 760 });
          }, 180_000);

        it('the owner sees each such row with who wrote it and when, and nothing has moved by itself', async () => {
          owner = await openTill(who.owner);
          await owner.s().lookPoints();
          const doubts = moved ? owner.s().pointsMove.after!.doubts : owner.s().pointsMove.look!.doubts;
          expect(doubts.map((row) => [row.name, row.points, row.why, row.by, row.said]).sort()).toEqual([['Omar', 700, 'by-hand', 'Tom Reyes', moved], ['Theo', 5000, 'no-ticket', 'Maya Ortiz', false], ['Grace', 60, 'twice', 'Maya Ortiz', false]].sort());
          expect(Math.abs(Date.now() - Date.parse(doubts[0]!.at))).toBeLessThan(3_600_000);
          if (moved) {
            expect(owner.s().pointsMove.after).toMatchObject({ counted: true, sales: [], late: [] });
            expect(await figures()).toEqual(before);
          } else expect(owner.s().pointsMove.look).toMatchObject({ withPoints: 4, points: 60 * 4 });
        }, 180_000);

        it('their word is what counts: a row left out leaves what waits, a row counted stays or joins it', async () => {
          const rowOf = (name: string) => (moved ? owner.s().pointsMove.after!.doubts : owner.s().pointsMove.look!.doubts).find((row) => row.name === name)!;
          await owner.s().decideRows([rowOf('Theo').id], false);
          await owner.s().decideRows([rowOf('Omar').id], true);
          if (moved) {
            await owner.s().decideRows([rowOf('Grace').id], false);
            expect(owner.s().pointsMove.after).toMatchObject({ doubts: [], late: [] });
          } else {
            // Moved with a row nobody has decided on: it stays behind, and stays on the list.
            await owner.s().movePoints();
            expect(owner.s().pointsMove.outcome).toEqual({ state: 'done', guests: 4, points: 60 + 60 + 760 + 60 });
            const twice = owner.s().pointsMove.after!;
            expect([twice.counted, twice.doubts.map((row) => [row.name, row.why, row.by])]).toEqual([false, [['Grace', 'twice', 'Maya Ortiz']]]);
          }
          const now = await figures();
          expect([now['Dana']![3], now['Theo']![3], now['Omar']![3], now['Grace']![3]]).toEqual([60, 60, 760, 60]);
          // The history itself says what it said, and who decided.
          expect(now['Theo']!.slice(0, 3)).toEqual(before['Theo']!.slice(0, 3));
          expect((await s.rows('loyalty_ledger')).filter((row) => row['review'] !== 'new').map((row) => [row['review'], row['seen_by']]).sort()).toEqual([['allowed', 'Olga Owner'], ['left-out', 'Olga Owner'], ...(moved ? [['left-out', 'Olga Owner']] : [])]);
        }, 180_000);
      });
    });
  });
});
