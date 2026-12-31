/**
 * DAYS THE BOOKS COULD NOT TAKE, AFTER THE UPDATE THAT LETS THEM, ON EVERY ENGINE.
 *
 * Up to 0.3.13 one ticket with two tax rates kept its whole day out of the
 * books, and a refund on it the day of the refund. A shop on 0.3.13 (its tag)
 * has one such day held, one that somebody entered by hand and left out, and
 * one held for a refund. This build takes its place, and
 *
 *   - the held days go by themselves, once, each rate at its own;
 *   - the day that was left out does not go: what changed of it waits for a
 *     person's yes, though corrections run by themselves;
 *   - the day that had gone stays as it went.
 */
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { openBooks, salesOf } from './booksDesk';
import { appBundle, ENGINES, missing, ok, taggedBundle, until, versionAfter, type Engine } from './harness';
import { cents, standUp, type Row, type Stand } from './stand';

const FROM = '0.3.13';
const why = missing() ?? (taggedBundle(FROM) === null ? `the tag v${FROM} is not in this clone` : null);
if (why !== null && process.env['ADMINIUM_REQUIRE_CONTRACT'] === '1') throw new Error(`the contract must run here, and cannot: ${why}`);
const PORT = Number(process.env['CONTRACT_PORT'] ?? 4931) + 210;
const TO = versionAfter(FROM);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOON = Math.floor(Date.now() / DAY) * DAY - 5 * DAY + 12 * HOUR;
type Doors = ReturnType<Stand['as']>;

describe.skipIf(why !== null)(`a ${FROM} shop with days its books could not take, updated to ${TO}${why === null ? '' : ` — skipped: ${why}`}`, () => {
  ENGINES.forEach(([engine, available]) => {
    describe.skipIf(!available)(`on ${engine}`, () => {
      const [went, held, byHand, refunded] = [NOON, NOON + DAY, NOON + 2 * DAY, NOON + 3 * DAY];
      const item: Record<string, Row> = {};
      let s: Stand;
      let cashier: Doors;
      let books: Awaited<ReturnType<typeof openBooks>>;

      beforeAll(async () => {
        s = await standUp(engine as Engine, PORT, `pos_booksup_${engine}`, { app: taggedBundle(FROM)!, now: NOON });
        cashier = s.as(await s.member('cashier', 'Maya Ortiz'));
      }, 600_000);
      afterAll(async () => {
        await s?.server.stop();
      });

      const sell = async (names: readonly string[], at: number) => {
        const id = (await cashier.insert('tickets', { guests: 1, status: 'open' }))['id'];
        for (const name of names) await cashier.insert('ticket_items', { ticket_id: id, menu_item_id: item[name]!['id'], name, qty: 1, unit_price: item[name]!['price'] });
        const payment = (await cashier.insert('payments', { id: randomUUID(), ticket_id: id, method: 'cash', amount: cents((await cashier.one('tickets', id))['due']) / 100 }))['id'];
        await cashier.update('tickets', id, { status: 'paid', closed_at: new Date(at).toISOString(), tip: 0 });
        return { id, payment };
      };

      it(`sells food and drink on one ticket on ${FROM}: such a day is held, and the day of its refund too`, async () => {
        const manager = s.as(await s.member('manager', 'Tom Reyes'));
        const owner = s.as(await s.member('owner', 'Ada Lind'));
        await owner.insert('settings', { venue_name: 'Café Morgenrot', tax_rate_bp: 1900, tax_rate_2_bp: 700 });
        const food = (await manager.insert('menu_categories', { name: 'Food', tax_class: 'rate_2' }))['id'];
        const drinks = (await manager.insert('menu_categories', { name: 'Drinks' }))['id'];
        for (const [name, price, category] of [['Stew', 13.35, food], ['Latte', 4.9, drinks]] as const) item[name] = await manager.insert('menu_items', { name, price, category_id: category, available: true });
        await sell(['Stew'], went);
        await sell(['Latte'], went);
        await s.server.setClock(held);
        const mixed = await sell(['Stew', 'Latte'], held);
        await s.server.setClock(byHand);
        await sell(['Stew', 'Latte'], byHand);
        await s.server.setClock(refunded);
        await sell(['Latte'], refunded);
        const stew = (await s.rows('ticket_items')).find((one) => String(one['ticket_id']) === String(mixed.id) && one['name'] === 'Stew')!['id'];
        await cashier.insert('refunds', { id: randomUUID(), ticket_id: mixed.id, method: 'cash', payment_id: mixed.payment, reason: 'Quality' }, { refund_items: [{ id: randomUUID(), ticket_item_id: stew, qty: 1 }] });

        await s.server.setClock(NOON + 4 * DAY);
        books = await openBooks(s, 'Acme GmbH', went);
        await until(async () => ((await books.on('sent', went)).length === 1 && (await Promise.all([held, byHand, refunded].map((day) => books.on('needs-you', day)))).every((one) => one.length === 1) ? true : undefined), 'one day to be sent and three to be held', 700_000).catch(async (error: unknown) => {
          throw new Error(`${String(error)}\n${await books.said(went, refunded)}`);
        });
        await books.leaveOut((await books.on('needs-you', byHand))[0]!.id, 'Entered by hand');
      }, 1_200_000);

      it('updates in place, and the held days go by themselves, once; the one left out waits for a yes', async () => {
        const app = appBundle(TO);
        const staged = await s.staff.post(`/api/v1/apps/upload?expectedSha512=${encodeURIComponent(app.integrity)}`, app.buffer);
        expect([200, 201], JSON.stringify(staged.body).slice(0, 800)).toContain(staged.status);
        const { plan } = ok(await s.staff.post<{ plan: { installable: boolean; checksum: string; problems: unknown[] } }>('/api/v1/apps/plan', { key: app.key, version: app.version, connectionId: s.connectionId }));
        expect([plan.installable, plan.problems]).toEqual([true, []]);
        const reply = await s.staff.post<{ from: string; to: string }>('/api/v1/apps/pos/update', { planChecksum: plan.checksum, publicAccess: true, roleTables: true });
        expect([reply.status, reply.body.from, reply.body.to], JSON.stringify(reply.body).slice(0, 2000)).toEqual([200, FROM, TO]);
        await s.refreshIds();

        await s.server.setClock(NOON + 4 * DAY + 3 * HOUR);
        await until(async () => ((await books.on('sent', held)).length > 0 && (await books.on('sent', refunded)).length > 0 && (await books.on('waiting', byHand)).length > 0 ? true : undefined), 'the held days to go by themselves', 700_000).catch(async (error: unknown) => {
          throw new Error(`${String(error)}\n${await books.said(went, refunded)}`);
        });
        // A day later nothing more has gone, and nobody is asked for anything else.
        await s.server.setClock(NOON + 5 * DAY + 3 * HOUR);
        await new Promise((resolve) => setTimeout(resolve, 45_000));
        const lists = async (day: number) => Promise.all(['sent', 'left-out', 'waiting', 'needs-you'].map(async (list) => (await books.on(list, day)).length));
        expect(await Promise.all([went, held, byHand, refunded].map(lists)), await books.said(went, refunded)).toEqual([[1, 0, 0, 0], [1, 0, 0, 0], [0, 1, 1, 0], [1, 0, 0, 0]]);

        const sales = async (day: number) => (await books.sides((await books.on('sent', day))[0]!.id)).sales;
        expect(await Promise.all([went, held, refunded].map(sales))).toEqual([
          { 'sales.1900': [490, 93], 'sales.700': [1335, 93] },
          { 'sales.1900': [490, 93], 'sales.700': [1335, 93] },
          { 'sales.1900': [490, 93], 'sales.700': [-1335, -93] },
        ]);
        const { changed } = await books.entry((await books.on('waiting', byHand))[0]!.id);
        expect([changed!.entry.reason, salesOf(changed!.after)]).toEqual(['Entered by hand', { 'sales.1900': [490, 93], 'sales.700': [1335, 93] }]);
      }, 1_200_000);
    });
  });
});
