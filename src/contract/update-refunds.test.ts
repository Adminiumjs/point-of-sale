/**
 * THE UPDATE THAT HOLDS REFUNDS TO WHAT WAS SOLD, WITH OLD REFUNDS IN THE DATA, ON EVERY ENGINE.
 *
 * A shop on 0.3.12 (its tag) with refunds of every kind it allowed: a part of
 * a ticket, one that names no payment, one larger than its sale, money of a
 * gift card, one that could not be sent. This build takes its place, and
 *
 *   - every row that was there is the same, byte for byte;
 *   - an old refund can still be edited where it could be;
 *   - what is left of a ticket goes back to the cent, and nothing twice;
 *   - the items of the refund that was not sent go back as they did before;
 *   - where a gift card's line had gone back, the rest still goes back for its price;
 *   - nobody of the shop's roles takes a refund away any more;
 *   - a refund that was on its way at the update is stamped by Adminium when
 *     the payment service answers, whatever the new rules would say to it.
 */
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { appBundle, ENGINES, missing, ok, rawTables, taggedBundle, until, versionAfter, type Caller, type Engine } from './harness';
import { stampAs } from './service';
import { cents, FROM_0313, FROM_0314, FROM_0316, FROM_0317, standUp, type Row, type Stand } from './stand';

const FROM = '0.3.12';
const why = missing() ?? (taggedBundle(FROM) === null ? `the tag v${FROM} is not in this clone` : null);
if (why !== null && process.env['ADMINIUM_REQUIRE_CONTRACT'] === '1') throw new Error(`the contract must run here, and cannot: ${why}`);
const PORT = Number(process.env['CONTRACT_PORT'] ?? 4931) + 150;
const TO = versionAfter(FROM);
type Doors = ReturnType<Stand['as']>;

describe.skipIf(why !== null)(`a ${FROM} shop with refunds updated to ${TO}${why === null ? '' : ` — skipped: ${why}`}`, () => {
  ENGINES.forEach(([engine, available]) => {
    [false, true].forEach((offers, r) => {
      describe.skipIf(!available)(`on ${engine}${offers ? ', with Offers & gift cards' : ''}`, () => {
        const port = PORT + r * 4;
        const database = `pos_backup_${String(r)}_${engine}`;
        let s: Stand;
        let cashier: Doors;
        let manager: Doors;
        let atDesk: Caller;
        const item: Record<string, Row> = {};
        interface Sale {
          id: unknown;
          payment: unknown;
          total: number;
          tax: number;
          line: (name: string) => unknown;
        }
        const sold: Record<string, Sale> = {};
        const old: Record<string, Row> = {};
        let member: unknown;

        beforeAll(async () => {
          s = await standUp(engine as Engine, port, database, { app: taggedBundle(FROM)!, addOns: [offers ? 'offers' : 'invoices'], reader: true });
          cashier = s.as(await s.member('cashier', 'Maya Ortiz'));
          atDesk = await s.member('manager', 'Tom Reyes');
          manager = s.as(atDesk);
        }, 600_000);
        afterAll(async () => {
          await s?.server.stop();
        });

        const sell = async (lines: readonly [string, number][], more: readonly Row[] = [], of: Row = {}): Promise<Sale> => {
          const id = (await cashier.insert('tickets', { guests: 1, status: 'open', ...of }))['id'];
          for (const [name, qty] of lines) await cashier.insert('ticket_items', { ticket_id: id, menu_item_id: item[name]!['id'], name, qty, unit_price: item[name]!['price'] });
          for (const row of more) await cashier.insert('ticket_items', { ticket_id: id, qty: 1, ...row });
          const payment = (await cashier.insert('payments', { id: randomUUID(), ticket_id: id, method: 'cash', amount: cents((await cashier.one('tickets', id))['due']) / 100 }))['id'];
          const row = await cashier.update('tickets', id, { status: 'paid', closed_at: new Date().toISOString(), tip: 0 });
          const rows = (await s.rows('ticket_items')).filter((one) => String(one['ticket_id']) === String(id));
          return { id, payment, total: cents(row['total']), tax: cents(row['tax']), line: (name) => rows.find((one) => one['name'] === name)!['id'] };
        };
        const points = async () => { const row = await s.one('customers', member); return [Number(row['points']), Number(row['lifetime_points'])]; };
        const back = (as: Doors, sale: Sale, payment: unknown, lines: readonly [string, number][], method = 'cash') =>
          as.post(
            'refunds',
            { id: randomUUID(), ticket_id: sale.id, method, reason: 'wrong-item', ...(payment === null ? {} : { payment_id: payment }) },
            { refund_items: lines.map(([name, qty]) => ({ id: randomUUID(), ticket_item_id: sale.line(name), qty })) },
          );
        const made = (reply: Awaited<ReturnType<typeof back>>): Row => {
          expect(reply.status, JSON.stringify(reply.body).slice(0, 600)).toBe(201);
          return reply.body.data;
        };
        const refused = (reply: Awaited<ReturnType<typeof back>>) => expect([400, 409, 422], JSON.stringify(reply.body).slice(0, 600)).toContain(reply.status);
        const both = (rows: readonly Row[]) => (['amount', 'tax'] as const).map((what) => rows.reduce((sum, row) => sum + cents(row[what]), 0));

        it(`trades and refunds on ${FROM}`, async () => {
          await manager.insert('settings', { venue_name: 'Daybreak Coffee', tax_rate_bp: 825 });
          const food = (await manager.insert('menu_categories', { name: 'Food' }))['id'];
          for (const [name, price] of [['Stew', 13.35], ['Croissant', 3.8], ['Latte', 4.95]] as const) item[name] = await manager.insert('menu_items', { name, price, category_id: food, available: true });
          sold['part'] = await sell([['Stew', 1], ['Croissant', 3], ['Latte', 1]]);
          old['part'] = made(await back(cashier, sold['part'], sold['part'].payment, [['Croissant', 2]]));
          sold['unnamed'] = await sell([['Stew', 1], ['Latte', 1]]);
          old['unnamed'] = made(await back(cashier, sold['unnamed'], null, [['Latte', 1]]));
          const card = (await (offers ? s : cashier).insert(offers ? 'offers_gift_cards' : 'gift_cards', offers ? { kind: 'card' } : { status: 'inactive' }))['id'];
          sold['card'] = await sell([['Latte', 2]], [{ name: 'Gift card', unit_price: 25, ...(offers ? { card_id: card } : { gift_card_id: card }) }]);
          old['card'] = made(await back(cashier, sold['card'], sold['card'].payment, [['Gift card', 1]]));
          if (!offers) {
            sold['over'] = await sell([['Stew', 1], ['Latte', 1]]);
            old['over'] = made(await back(cashier, sold['over'], null, [['Latte', 3]]));
          }
          // A member's sale: 23 points, 13 of them taken by the refund that never left.
          member = (await cashier.insert('customers', { name: 'Dana Whitfield', mobile: '(415) 555-0132' }))['id'];
          sold['lost'] = await sell([['Stew', 1], ['Latte', 2]], [], { customer_id: member });
          for (const [kind, points, visit] of [['earn', 23, 1], ['refund', -13, 0]] as const) await cashier.insert('loyalty_ledger', { id: randomUUID(), customer_id: member, ticket_id: sold['lost'].id, kind, points, visit });
          const lost = made(await back(manager, sold['lost'], sold['lost'].payment, [['Stew', 1]], 'online'));
          await until(async () => ((await s.one('refunds', lost['id']))['refund_state'] === 'not-sent' ? true : undefined), 'the refund to be stamped', 120_000);
          old['lost'] = await s.one('refunds', lost['id']);
          expect(await points()).toEqual([10, 10]);

          // Refunds to the card, on their way at the update, that the new rules would refuse: each is the manager's, and the service has not answered.
          const paidIn = await sell([['Stew', 3]]);
          const loaded = [{ name: 'Gift card', unit_price: 25, ...(offers ? { card_id: card } : { gift_card_id: card }) }];
          const wrong: [string, Sale, unknown, [string, number][]][] = [
            ['way-unnamed', await sell([['Stew', 1]]), null, [['Stew', 1]]],
            ['way-card', await sell([['Latte', 1]], loaded), undefined, [['Gift card', 1]]],
            ...(offers ? [] : ([['way-other', await sell([['Stew', 1]]), paidIn.payment, [['Stew', 1]]], ['way-over', await sell([['Latte', 1]]), null, [['Latte', 3]]]] as [string, Sale, unknown, [string, number][]][])),
          ];
          for (const [name, sale, payment, lines] of wrong) {
            const row = made(await back(manager, sale, payment === undefined ? sale.payment : payment, lines, 'online'));
            await until(async () => ((await s.one('refunds', row['id']))['refund_state'] === 'not-sent' ? true : undefined), 'the refund to be stamped', 120_000);
            await stampAs(s, row['id'], 'pending');
            sold[name] = sale;
            old[name] = await s.one('refunds', row['id']);
            expect(old[name]['refund_state']).toBe('pending');
          }
        }, 600_000);

        it('updates in place: columns only, and every row as it was', async () => {
          const raw = () => rawTables(engine as Engine, port, database, 'pos_');
          const before = await raw();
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
          expect(plan.tables.flatMap((table) => table.edits.filter((edit) => edit.kind !== 'add-column').map((edit) => [table.ref, edit.kind, edit.column]))).toEqual([]);
          const reply = await s.staff.post<{ from: string; to: string; app: { rules?: { skipped: unknown[] } } }>('/api/v1/apps/pos/update', { planChecksum: plan.checksum, publicAccess: true, roleTables: true });
          expect(reply.status, JSON.stringify(reply.body).slice(0, 2000)).toBe(200);
          expect([reply.body.from, reply.body.to, reply.body.app.rules?.skipped ?? []]).toEqual([FROM, TO, []]);
          await s.refreshIds();
          const after = await raw();
          expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort());
          for (const [name, was] of Object.entries(before)) {
            const fresh = [FROM_0313, FROM_0314, FROM_0316, FROM_0317].flatMap((list) => list[name.replace(/^pos_/, '')] ?? []);
            // The member's points are the one thing the update puts right (below).
            const righted = name === 'pos_customers' ? ['points', 'lifetime_points', 'points_good', 'ever_good'] : [];
            const kept = (row: Record<string, string | null>) => Object.fromEntries(Object.entries(row).filter(([column]) => !fresh.includes(column) && !righted.includes(column)));
            const now = after[name]!;
            expect([name, Object.keys(now.columns).filter((column) => !(column in was.columns)).sort()]).toEqual([name, [...fresh].sort()]);
            expect(now.rows.map(kept), `the rows of ${name}`).toEqual(was.rows.map(kept));
          }
          expect(await points()).toEqual([23, 23]);
          const ticket = async (name: string) => s.one('tickets', sold[name]!.id);
          expect([cents((await ticket('part'))['tax_back']), Number((await ticket('lost'))['unsent_qty'])]).toEqual([cents(old['part']!['tax']), 1]);
          const line = async (name: string, of: string) => { const row = await s.one('ticket_items', sold[name]!.line(of)); return [Number(row['returned']), Number(row['again'])]; };
          expect([await line('part', 'Croissant'), await line('part', 'Stew'), await line('lost', 'Stew')]).toEqual([[2, 0], [0, 0], [1, 0]]);
          if (!offers) expect([await line('over', 'Latte'), Number((await ticket('over'))['again_left'])]).toEqual([[3, 2], -2]);
        }, 300_000);

        it('a refund on its way at the update is stamped when the service answers, though the new rules would refuse it', async () => {
          const way = Object.entries(old).filter(([name]) => name.startsWith('way-'));
          expect(way.length).toBe(offers ? 2 : 4);
          for (const [name, row] of way) {
            for (const [state, stamp] of [['succeeded', 'done'], ['failed', 'not-sent']] as const) {
              await stampAs(s, row['id'], state);
              const now = await s.one('refunds', row['id']);
              expect([name, now['refund_state'], cents(now['amount']), cents(now['tax'])]).toEqual([name, stamp, cents(row['amount']), cents(row['tax'])]);
            }
            expect([name, cents((await s.one('tickets', sold[name]!.id))['amount_back'])]).toEqual([name, 0]);
          }
        }, 240_000);

        it('what is left goes back to the cent, and nothing twice', async () => {
          const part = sold['part']!;
          refused(await back(cashier, part, part.payment, [['Croissant', 2]]));
          const rest = [made(await back(cashier, part, part.payment, [['Stew', 1]])), made(await back(cashier, part, part.payment, [['Croissant', 1], ['Latte', 1]]))];
          expect(both([old['part']!, ...rest])).toEqual([part.total, part.tax]);
          for (const name of ['Stew', 'Croissant', 'Latte']) refused(await back(manager, part, part.payment, [[name, 1]]));

          const unnamed = sold['unnamed']!;
          refused(await back(cashier, unnamed, null, [['Stew', 1]]));
          refused(await back(cashier, unnamed, unnamed.payment, [['Latte', 1]]));
          expect(both([old['unnamed']!, made(await back(cashier, unnamed, unnamed.payment, [['Stew', 1]]))])).toEqual([unnamed.total, unnamed.tax]);

          const card = sold['card']!;
          refused(await back(cashier, card, card.payment, [['Gift card', 1]]));
          // The card's money went back before the update: each latte still goes back for its own price, never for nothing.
          expect(cents(made(await back(cashier, card, card.payment, [['Latte', 1]]))['amount'])).toBe(536);
          const second = await back(cashier, card, card.payment, [['Latte', 1]]);
          // Without Offers the card's money went back with a tax on top, so that much is missing on the payment now.
          if (offers) expect(cents(made(second)['amount'])).toBe(536);
          else refused(second);
          if (!offers) {
            const over = sold['over']!;
            refused(await back(cashier, over, over.payment, [['Latte', 1]]));
          }
        }, 240_000);

        it('the items of the refund that was not sent go back as they did before', async () => {
          const lost = sold['lost']!;
          const latte = made(await back(cashier, lost, lost.payment, [['Latte', 2]]));
          const again = await back(cashier, lost, lost.payment, [['Stew', 1]]);
          expect(both([latte, made(again)])).toEqual([lost.total, lost.tax]);
          refused(await back(manager, lost, lost.payment, [['Stew', 1]]));
          refused(await back(manager, lost, lost.payment, [['Latte', 1]]));
        }, 120_000);

        it('the manager takes no refund away any more, nor an item of one', async () => {
          const row = old['part']!;
          const line = (await s.rows('refund_items')).find((one) => String(one['refund_id']) === String(row['id']))!;
          for (const [ref, id] of [['refund_items', line['id']], ['refunds', row['id']]] as const) expect((await atDesk.send('DELETE', `${s.data(ref)}/${String(id)}?confirm=true`)).status).toBe(403);
          expect(cents((await s.one('refunds', row['id']))['amount'])).toBe(cents(row['amount']));
        }, 60_000);

        // Last, so that nothing above is right only because an old row was written again.
        it('an old refund can be edited where it could be, and its figures stand', async () => {
          for (const [name, row] of Object.entries(old)) {
            await cashier.update('refunds', row['id'], { reason: 'quality' });
            const now = await s.one('refunds', row['id']);
            expect([name, cents(now['amount']), cents(now['tax']), cents(now['net_1']), cents(now['tax_1'])]).toEqual([name, cents(row['amount']), cents(row['tax']), cents(row['net_1']), cents(row['tax_1'])]);
          }
        }, 120_000);
      });
    });
  });
});
