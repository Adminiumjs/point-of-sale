/**
 * THE UPDATE OF A SHOP WHOSE GUESTS HAVE POINTS, ON EVERY ENGINE.
 *
 * The last version whose points were only the till's own (0.3.8, from its tag)
 * with guests, points, rewards, a reward on an open ticket, a paid and a
 * refunded one; then this build in its place. Three shops:
 *
 *   - without Offers: every row and every balance is as it was, and the till
 *     goes on giving its own points;
 *   - with Offers connected as the shop updates: the same, and nothing is in
 *     Offers until the owner presses the button;
 *   - with an Offers from before it kept points: the same; Offers updated
 *     later brings the button (`CONTRACT_OLD_ADD_ONS_REPO`).
 *
 * As a cashier, a manager and an owner; Adminium's own administrator only
 * installs and updates.
 */
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { addOnBundle, appBundle, ENGINES, missing, OLD_ADD_ONS_REPO, oldAddOnsHere, ok, rawTables, taggedBundle, versionAfter, type Caller, type Engine, type RawTable } from './harness';
import { standUp, upload, with0310, WORKED_OUT, type Row, type Stand } from './stand';
import { openTill, type Till } from './till';

const FROM = '0.3.8';
const why = missing() ?? (taggedBundle(FROM) === null ? `the tag v${FROM} is not in this clone` : null);
if (why !== null && process.env['ADMINIUM_REQUIRE_CONTRACT'] === '1') throw new Error(`the contract must run here, and cannot: ${why}`);
const PORT = Number(process.env['CONTRACT_PORT'] ?? 4931) + 46;
const TO = versionAfter(FROM);
const n = (value: unknown) => Number(value ?? 0);

/** What this build adds to the tables of 0.3.8. */
const NEW_TABLES = ['clock_asks', 'points_asks', 'tip_changes'];
const NEW_COLUMNS = with0310({
  customers: ['ever_kept', 'kept_at', 'points_kept', 'points_said'],
  loyalty_ledger: ['taken_at', 'taken_member', 'taken_reason'],
  refunds: ['t_points'],
  settings: ['points_in_offers'],
  tickets: ['points_due', 'points_member', 'points_total'],
});
const plain = (ref: string) => ref.replace(/^pos_/, '');

const RUNS = [
  { id: 'none', title: 'without Offers', offers: 'none', here: true, state: 1 },
  { id: 'with', title: 'with Offers connected at the update', offers: 'at-update', here: true, state: 2 },
  { id: 'old', title: 'with an Offers from before it kept points', offers: 'old', here: oldAddOnsHere(), state: 1 },
] as const;

describe.skipIf(why !== null)(`a ${FROM} shop with guests' points, updated to ${TO}${why === null ? '' : ` — skipped: ${why}`}`, () => {
  ENGINES.forEach(([engine, available]) => {
    RUNS.forEach((run, r) => {
      describe.skipIf(!available || !run.here)(`on ${engine}, ${run.title}`, () => {
        const port = PORT + r * 3;
        const database = `pos_pointsup_${run.id}_${engine}`;
        let s: Stand;
        const who = {} as Record<'cashier' | 'manager' | 'owner', Caller>;
        const item: Record<string, unknown> = {};
        const guest: Record<string, unknown> = {};
        const reward: Record<string, unknown> = {};
        const ticket: Record<string, unknown> = {};
        let before: Record<string, RawTable> = {};
        let tickets: Row[] = [];
        const customer = (name: string) => s.as(who.manager).one('customers', guest[name]);
        /** The guest picked on the Loyalty screen, read from Adminium. */
        const known = async (till: Till, name: string) => {
          const id = String(guest[name]);
          await till.calm();
          till.s().loyaltyPick(id);
          await vi.waitFor(() => expect(till.s().members[id]).toBeDefined(), 10_000);
        };
        const raw = () => rawTables(engine as Engine, port, database, 'pos_');

        beforeAll(async () => {
          s = await standUp(engine as Engine, port, database, { app: taggedBundle(FROM)!, ...(run.offers === 'old' ? { addOns: ['offers'], addOnsRepo: OLD_ADD_ONS_REPO } : {}) });
          who.cashier = await s.member('cashier', 'Maya Ortiz');
          who.manager = await s.member('manager', 'Tom Reyes');
        }, 600_000);
        afterAll(async () => {
          vi.unstubAllEnvs();
          await s?.server.stop();
        });

        it(`gives, spends and takes back points as ${FROM} does`, async () => {
          const boss = s.as(who.manager);
          const till = s.as(who.cashier);
          await boss.insert('settings', { venue_name: 'Daybreak Coffee' });
          const shelf = await boss.insert('menu_categories', { name: 'Coffee' });
          for (const [name, price] of [['Latte', 5], ['Croissant', 4], ['Beans', 60]] as const) item[name] = (await boss.insert('menu_items', { name, price, category_id: shelf['id'], available: true }))['id'];
          reward['Croissant'] = (await boss.insert('rewards', { name: 'Free croissant', points: 100, menu_item_id: item['Croissant'], active: true, position: 1 }))['id'];
          reward['Gone'] = (await boss.insert('rewards', { name: 'Old mug', points: 900, menu_item_id: item['Beans'], active: false, position: 2 }))['id'];
          for (const [name, mobile, email] of [['Dana Whitfield', '(415) 555-0132', 'dana.w@example.com'], ['Theo Lindqvist', '(415) 555-0177', null], ['Omar Nassar', '(415) 555-0141', null]] as const) guest[name] = (await till.insert('customers', { name, mobile, email }))['id'];

          const line = (id: unknown, name: string, over: Row = {}) => till.insert('ticket_items', { ticket_id: id, menu_item_id: item[name], name, qty: 1, unit_price: { Latte: 5, Croissant: 4, Beans: 60 }[name], ...over });
          const points = (name: string, kind: string, value: number, id: unknown, over: Row = {}) => till.insert('loyalty_ledger', { id: randomUUID(), customer_id: guest[name], kind, points: value, visit: kind === 'earn' ? 1 : 0, ticket_id: id, ...over });
          const sell = async (name: string, items: string[]) => {
            const id = (await till.insert('tickets', { guests: 1, status: 'open', customer_id: guest[name] }))['id'];
            const lines = [];
            for (const one of items) lines.push((await line(id, one))['id']);
            const payment = await till.insert('payments', { id: randomUUID(), ticket_id: id, method: 'cash', amount: n((await till.one('tickets', id))['total']) });
            const closed = await till.update('tickets', id, { status: 'paid', closed_at: new Date().toISOString() });
            await points(name, 'earn', Math.floor(n(closed['net'])), id);
            return { id, lines, payment: payment['id'] };
          };
          await sell('Dana Whitfield', ['Beans', 'Beans', 'Beans', 'Latte']);
          const theo = await sell('Theo Lindqvist', ['Beans', 'Beans', 'Latte']);
          // A latte of Theo's goes back, and with it what it had earned.
          await boss.insert('refunds', { id: randomUUID(), ticket_id: theo.id, method: 'cash', payment_id: theo.payment }, { refund_items: [{ id: randomUUID(), ticket_item_id: theo.lines[2], qty: 1 }] });
          await s.as(who.manager).insert('loyalty_ledger', { id: randomUUID(), customer_id: guest['Theo Lindqvist'], kind: 'adjust', points: -5, visit: 0, ticket_id: theo.id });
          ticket['paid'] = theo.id;

          // Two tickets wait on the tray: Dana's with a reward on it, Omar's without.
          ticket['reward'] = (await till.insert('tickets', { guests: 1, status: 'open', held: true, customer_id: guest['Dana Whitfield'] }))['id'];
          await line(ticket['reward'], 'Latte');
          await line(ticket['reward'], 'Croissant', { unit_price: 0, reward_id: reward['Croissant'] });
          ticket['open'] = (await till.insert('tickets', { guests: 1, status: 'open', held: true, customer_id: guest['Omar Nassar'] }))['id'];
          await line(ticket['open'], 'Latte');

          expect([n((await customer('Dana Whitfield'))['points']), n((await customer('Theo Lindqvist'))['points']), n((await customer('Omar Nassar'))['points'])]).toEqual([185, 120, 0]);
        }, 240_000);

        it('updates in place: a new table, new empty columns, and every row as it was', async () => {
          before = await raw();
          tickets = await s.rows('tickets');
          if (run.offers === 'at-update') await upload(s.staff, 'offers');
          const app = appBundle(TO);
          const staged = await s.staff.post(`/api/v1/apps/upload?expectedSha512=${encodeURIComponent(app.integrity)}`, app.buffer);
          expect([200, 201], JSON.stringify(staged.body).slice(0, 800)).toContain(staged.status);
          interface Plan {
            installable: boolean;
            checksum: string;
            problems: unknown[];
            tables: { ref: string; action: string; edits: { kind: string; column: string }[]; blocked: unknown[] }[];
          }
          const plan = ok(await s.staff.post<{ plan: Plan }>('/api/v1/apps/plan', { key: app.key, version: app.version, connectionId: s.connectionId })).plan;
          expect([plan.installable, plan.problems, plan.tables.flatMap((table) => table.blocked)]).toEqual([true, [], []]);
          expect(plan.tables.filter((table) => table.action !== 'reuse').map((table) => table.ref)).toEqual(['clock_asks', 'tip_changes', 'points_asks']);
          const added = Object.fromEntries(plan.tables.filter((table) => table.action === 'reuse' && table.edits.length > 0).map((table) => [table.ref, table.edits.filter((edit) => edit.kind === 'add-column').map((edit) => edit.column).sort()]));
          expect(added).toEqual(NEW_COLUMNS);

          const asked = { planChecksum: plan.checksum, publicAccess: true, ...(run.offers === 'at-update' ? { addOns: [{ key: 'offers', version: addOnBundle('offers').version }] } : {}) };
          // What its roles may do more is the operator's to allow: asked for by name, then said.
          const questions: string[] = [];
          const answers: Row = {};
          const send = () => s.staff.post<{ from: string; to: string; app: { rules?: { skipped: unknown[] } } }>('/api/v1/apps/pos/update', { ...asked, ...answers });
          let reply = await send();
          while (reply.status === 422 && questions.length < 3) {
            const reason = String(reply.details['reason']);
            const answer = { ROLE_GRANTS_ADDED: 'roleGrants', ROLE_TABLES_WIDER: 'roleTables' }[reason];
            expect(answer, JSON.stringify(reply.body).slice(0, 1500)).toBeDefined();
            questions.push(reason);
            answers[answer!] = true;
            reply = await send();
          }
          console.info(`[update, ${engine}, ${run.id}] the operator is asked: ${questions.join(', ')}`);
          expect(reply.status, JSON.stringify(reply.body).slice(0, 2000)).toBe(200);
          expect([reply.body.from, reply.body.to, reply.body.app.rules?.skipped ?? []]).toEqual([FROM, TO, []]);
          await s.refreshIds();

          const after = await raw();
          expect(Object.keys(after).filter((name) => !(name in before)).map(plain).sort()).toEqual(NEW_TABLES);
          for (const [name, was] of Object.entries(before)) {
            const now = after[name]!;
            const fresh = NEW_COLUMNS[plain(name)] ?? [];
            const old = (row: Record<string, string | null>) => Object.fromEntries(Object.entries(row).filter(([column]) => !fresh.includes(column)));
            expect([name, old(now.columns)]).toEqual([name, was.columns]);
            expect(now.rows.map(old), `the rows of ${name}`).toEqual(was.rows);
            // Empty, or a sum of nothing; `points_total` only repeats the ticket's own total.
            for (const row of now.rows) for (const column of fresh) if (!(WORKED_OUT[plain(name)] ?? []).includes(column)) expect([name, column, n(row[column] ?? 0)]).toEqual([name, column, column === 'points_total' ? n(row['total']) : 0]);
          }
          const same = (row: Row) => [row['number'], row['status'], n(row['total']), n(row['net']), n(row['due'])];
          expect((await s.rows('tickets')).map(same)).toEqual(tickets.map(same));
        }, 300_000);

        it('goes on giving its own points: both waiting tickets are paid, the reward stays spent', async () => {
          const till = await openTill(who.cashier);
          expect(till.points()).toBe(run.state);
          for (const [id, name, points] of [[ticket['reward'], 'Dana Whitfield', 90], [ticket['open'], 'Omar Nassar', 5]] as const) {
            const number = Number((await s.as(who.cashier).one('tickets', id))['number']);
            till.s().resumeHeld(number);
            const { id: paid } = await till.pay();
            expect(String(paid)).toBe(String(id));
            await till.saved();
            expect([name, n((await customer(name))['points'])]).toEqual([name, points]);
            till.s().newOrder();
          }
          // And a new one, with a reward taken from its own list.
          till.s().tapTile(String(item['Latte']));
          await known(till, 'Theo Lindqvist');
          till.s().redeemReward(String(reward['Croissant']));
          await till.calm();
          await till.pay();
          await till.saved();
          expect(n((await customer('Theo Lindqvist'))['points'])).toBe(25);
          const rows = await s.as(who.manager).rows('tickets');
          expect(rows.every((row) => row['points_member'] === null && row['points_due'] === null)).toBe(true);
          expect((await s.as(who.manager).rows('settings'))[0]!['points_in_offers']).toBeNull();
          expect(await s.rows('points_asks')).toEqual([]);
        }, 240_000);

        if (run.offers === 'none') return;

        if (run.offers === 'old')
          it('Offers updated later brings the way to the move, and still changes nothing', async () => {
            const { version } = await upload(s.staff, 'offers');
            const planned = ok(await s.staff.post<{ checksum?: string }>('/api/v1/add-ons/offers/update/plan', { to: version }));
            const reply = await s.staff.post('/api/v1/add-ons/offers/update', { to: version, ...(planned.checksum === undefined ? {} : { planChecksum: planned.checksum }), publicAccess: true, roleTables: true, publicWider: true });
            expect(reply.status, JSON.stringify(reply.body).slice(0, 1500)).toBe(200);
            await s.refreshIds();
            const till = await openTill(who.cashier);
            expect(till.points()).toBe(2);
            till.s().tapTile(String(item['Latte']));
            await known(till, 'Omar Nassar');
            till.s().attachMember(String(guest['Omar Nassar']));
            await till.pay();
            await till.saved();
            expect(n((await customer('Omar Nassar'))['points'])).toBe(10);
          }, 240_000);

        it('moves only when the owner presses the button, and every balance comes along', async () => {
          who.owner = await s.member('owner', 'Priya Nair', ['Offers manager']);
          const offers = s.as(who.owner);
          expect(await offers.rows('offers_points_members')).toEqual([]);
          expect(await offers.rows('offers_points_rewards')).toEqual([]);
          const was = await offers.rows('customers');
          const owner = await openTill(who.owner);
          expect(owner.points()).toBe(2);
          await owner.s().movePoints();
          expect(owner.s().pointsMove.outcome).toEqual({ state: 'done', guests: 3, points: was.reduce((sum, row) => sum + n(row['points']), 0) });
          const now = await offers.rows('customers');
          for (const row of was) {
            const moved = now.find((one) => one['id'] === row['id'])!;
            expect([row['name'], n(moved['points']), n(moved['points_kept']), n(moved['ever_kept'])]).toEqual([row['name'], n(row['points']), n(row['points']), n(row['lifetime_points'])]);
          }
          // The first yes brings them.
          const till = await openTill(who.cashier);
          expect(till.points()).toBe(3);
          till.s().tapTile(String(item['Latte']));
          await till.calm();
          await till.s().takeGuest({ customerId: String(guest['Dana Whitfield']), memberId: null, name: 'Dana Whitfield', mobile: null, email: null });
          await till.calm();
          await till.s().followGuest();
          await till.calm();
          expect(await till.s().sayYes(String(guest['Dana Whitfield'])), till.said.join(' | ')).toBe(true);
          await till.calm();
          await till.pay();
          const dana = (await offers.rows('offers_points_members')).find((row) => row['email'] === 'dana.w@example.com')!;
          expect([n(dana['balance']), n(dana['ever'])]).toEqual([95, n(was.find((row) => row['id'] === guest['Dana Whitfield'])!['lifetime_points']) + 5]);
        }, 300_000);
      });
    });
  });
});
