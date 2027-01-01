/**
 * THE UPDATE THAT BRINGS TAX BY RATE, IN THE MIDDLE OF A SHIFT, ON EVERY ENGINE.
 *
 * A shop on 0.3.11 (its tag) with a shift open: a ticket paid with a discount
 * and partly given back, one with a gift card on it, one paid in part, one
 * left open with a discount. This build takes its place, and
 *
 *   - every row that was there is the same, byte for byte;
 *   - net and tax by rate are worked out for all of it, and add up to what
 *     each ticket and each refund said before: all at the first rate;
 *   - when the owner then fills in a second rate, nothing old moves: the open
 *     tickets are paid at the figures they carried, and what is left of the
 *     partly refunded one goes back to the cent.
 *
 * Twice: plainly, and with Offers & gift cards taking off the reductions.
 */
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { appBundle, ENGINES, missing, ok, rawTables, taggedBundle, versionAfter, type Engine, type RawTable } from './harness';
import { cents, FROM_0312, FROM_0313, FROM_0314, FROM_0316, FROM_0317, standUp, type Row, type Stand } from './stand';

const FROM = '0.3.11';
const why = missing() ?? (taggedBundle(FROM) === null ? `the tag v${FROM} is not in this clone` : null);
if (why !== null && process.env['ADMINIUM_REQUIRE_CONTRACT'] === '1') throw new Error(`the contract must run here, and cannot: ${why}`);
const PORT = Number(process.env['CONTRACT_PORT'] ?? 4931) + 90;
const TO = versionAfter(FROM);
const plain = (ref: string) => ref.replace(/^pos_/, '');
type Doors = ReturnType<Stand['as']>;
const rates = (row: Row, what: string) => [1, 2, 3].map((no) => cents(row[`${what}_${String(no)}`] ?? 0));

describe.skipIf(why !== null)(`a ${FROM} shop updated to ${TO} during a shift${why === null ? '' : ` — skipped: ${why}`}`, () => {
  ENGINES.forEach(([engine, available]) => {
    [false, true].forEach((offers, r) => {
      describe.skipIf(!available)(`on ${engine}${offers ? ', with Offers & gift cards' : ''}`, () => {
        const port = PORT + r * 3;
        const database = `pos_taxup_${String(r)}_${engine}`;
        let s: Stand;
        let cashier: Doors;
        let manager: Doors;
        let settings: unknown;
        let food: unknown;
        const item: Record<string, Row> = {};
        const ticket: Record<string, unknown> = {};
        let tickets: Row[] = [];
        let refunds: Row[] = [];
        let before: Record<string, RawTable> = {};
        const raw = () => rawTables(engine as Engine, port, database, 'pos_');
        const linesOf = async (id: unknown) => (await s.rows('ticket_items')).filter((row) => String(row['ticket_id']) === String(id));
        const pay = (id: unknown, amount: number, tip = 0) => cashier.insert('payments', { id: randomUUID(), ticket_id: id, method: 'cash', amount, tip });
        const settle = async (id: unknown) => {
          await pay(id, cents((await cashier.one('tickets', id))['due']) / 100);
          return cashier.update('tickets', id, { status: 'paid', closed_at: new Date().toISOString(), tip: 0 });
        };
        const paymentOf = async (id: unknown) => (await s.rows('payments')).find((row) => String(row['ticket_id']) === String(id))!['id'];
        const giveBack = async (id: unknown, line: unknown, qty: number) => cashier.insert('refunds', { id: randomUUID(), ticket_id: id, method: 'cash', payment_id: await paymentOf(id), reason: 'Quality' }, { refund_items: [{ id: randomUUID(), ticket_item_id: line, qty }] });

        beforeAll(async () => {
          s = await standUp(engine as Engine, port, database, { app: taggedBundle(FROM)!, ...(offers ? { addOns: ['offers'] } : {}) });
          cashier = s.as(await s.member('cashier', 'Maya Ortiz'));
          manager = s.as(await s.member('manager', 'Tom Reyes'));
        }, 600_000);
        afterAll(async () => {
          await s?.server.stop();
        });

        it(`trades on ${FROM}`, async () => {
          settings = (await manager.insert('settings', { venue_name: 'Daybreak Coffee', tax_rate_bp: 825 }))['id'];
          food = (await manager.insert('menu_categories', { name: 'Food' }))['id'];
          for (const [name, price] of [['Stew', 13.35], ['Croissant', 3.8], ['Latte', 4.95]] as const) item[name] = await manager.insert('menu_items', { name, price, category_id: food, available: true });
          if (offers) {
            const offer = await s.insert('offers_offers', { name: 'Morning', public_name: { 'en-US': 'Morning 15 %' }, gives: 'percent', value: '15', trigger: 'automatic', applies_to: 'lines', starts_on: '2026-01-01' });
            await s.insert('offers_offer_targets', { offer_id: offer['id'], kind: 'item', source_table: 'pos:menu_items', source_row: String(item['Croissant']!['id']), label: 'Croissant' });
            await s.update('offers_offers', offer['id'], { status: 'active' });
          }
          const staff = (await manager.insert('staff', { name: 'Maya Ortiz', active: true }))['id'];
          const shift = (await cashier.insert('shifts', { opened_by: staff, started_at: new Date().toISOString(), opening_float: 100 }))['id'];
          const open = async (lines: [string, number][], over: Row = {}) => {
            const id = (await cashier.insert('tickets', { guests: 1, status: 'open', staff_id: staff, shift_id: shift, ...over }))['id'];
            for (const [name, qty] of lines) await cashier.insert('ticket_items', { ticket_id: id, menu_item_id: item[name]!['id'], name, qty, unit_price: item[name]!['price'] });
            return id;
          };
          const less = offers ? {} : { discount_kind: 'percent', discount_value: 7.5 };
          ticket['partly'] = await open([['Stew', 2], ['Croissant', 3], ['Latte', 1]], less);
          await settle(ticket['partly']);
          await giveBack(ticket['partly'], (await linesOf(ticket['partly']))[1]!['id'], 2);
          const card = (await cashier.insert('gift_cards', { status: 'inactive' }))['id'];
          ticket['card'] = await open([['Latte', 1]]);
          await cashier.insert('ticket_items', { ticket_id: ticket['card'], gift_card_id: card, name: 'Gift card', qty: 1, unit_price: 25 });
          await settle(ticket['card']);
          ticket['half'] = await open([['Stew', 1], ['Croissant', 1]]);
          await pay(ticket['half'], 5);
          ticket['open'] = await open([['Croissant', 2], ['Latte', 3]], less);
          tickets = await s.rows('tickets');
          refunds = await s.rows('refunds');
          expect([tickets.length, refunds.length]).toEqual([4, 1]);
        }, 240_000);

        it('updates in place: columns only, every row as it was, and tax by rate worked out for all of it', async () => {
          before = await raw();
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
          expect(plan.tables.filter((table) => table.action !== 'reuse').map((table) => table.ref)).toEqual([]);
          expect(plan.tables.flatMap((table) => table.edits.filter((edit) => edit.kind !== 'add-column').map((edit) => [table.ref, edit.kind, edit.column]))).toEqual([]);
          const questions: string[] = [];
          const answers: Row = {};
          const send = () => s.staff.post<{ from: string; to: string; app: { rules?: { skipped: unknown[] } } }>('/api/v1/apps/pos/update', { planChecksum: plan.checksum, publicAccess: true, ...answers });
          let reply = await send();
          while (reply.status === 422 && questions.length < 3) {
            const reason = String(reply.details['reason']);
            const answer = { ROLE_GRANTS_ADDED: 'roleGrants', ROLE_TABLES_WIDER: 'roleTables' }[reason];
            expect(answer, JSON.stringify(reply.body).slice(0, 1500)).toBeDefined();
            questions.push(reason);
            answers[answer!] = true;
            reply = await send();
          }
          console.info(`[update, ${engine}, ${String(offers)}] the operator is asked: ${questions.join(', ') || 'nothing'}`);
          expect(reply.status, JSON.stringify(reply.body).slice(0, 2000)).toBe(200);
          expect([reply.body.from, reply.body.to, reply.body.app.rules?.skipped ?? []]).toEqual([FROM, TO, []]);
          await s.refreshIds();

          const after = await raw();
          expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort());
          for (const [name, was] of Object.entries(before)) {
            const now = after[name]!;
            const fresh = [...(FROM_0312[plain(name)] ?? []), ...(FROM_0313[plain(name)] ?? []), ...(FROM_0314[plain(name)] ?? []), ...(FROM_0316[plain(name)] ?? []), ...(FROM_0317[plain(name)] ?? [])];
            const old = (row: Record<string, string | null>) => Object.fromEntries(Object.entries(row).filter(([column]) => !fresh.includes(column)));
            expect([name, old(now.columns), Object.keys(now.columns).filter((column) => !(column in was.columns)).sort()]).toEqual([name, was.columns, [...fresh].sort()]);
            expect(now.rows.map(old), `the rows of ${name}`).toEqual(was.rows);
          }
          for (const row of await s.rows('tickets')) {
            expect([row['number'], rates(row, 'net'), rates(row, 'tax')]).toEqual([row['number'], [cents(row['net']), 0, 0], [cents(row['tax']), 0, 0]]);
            expect([row['number'], ...[1, 2, 3].map((no) => Number(row[`books_rate_${String(no)}`]))]).toEqual([row['number'], 8.25, 0, 0]);
          }
          for (const row of await s.rows('refunds')) {
            const was = refunds.find((one) => one['id'] === row['id'])!;
            expect([cents(row['amount']), cents(row['tax']), rates(row, 'net'), rates(row, 'tax')]).toEqual([cents(was['amount']), cents(was['tax']), [cents(was['amount']) - cents(was['tax']), 0, 0], [cents(was['tax']), 0, 0]]);
          }
          expect((await s.rows('ticket_items')).map((row) => (row['tax_rate'] == null ? null : Number(row['tax_rate']))).filter((rate) => rate !== 8.25)).toEqual([null]);
          const [set] = await s.rows('settings');
          expect([set!['tax_rate_2_bp'], set!['tax_rate_3_bp'], set!['tax_mode']]).toEqual([null, null, 'added']);
        }, 300_000);

        it('a second rate filled in afterwards moves nothing old: the open tickets are paid at what they carried, the rest of the refund is exact', async () => {
          await manager.update('settings', settings, { tax_rate_2_bp: 300 });
          await manager.update('menu_categories', food, { tax_class: 'rate_2' });
          const was = (id: unknown) => tickets.find((row) => row['id'] === id)!;
          for (const name of ['half', 'open'] as const) {
            const paid = await settle(ticket[name]);
            expect([name, cents(paid['total']), cents(paid['tax']), rates(paid, 'tax')]).toEqual([name, cents(was(ticket[name])['total']), cents(was(ticket[name])['tax']), [cents(was(ticket[name])['tax']), 0, 0]]);
          }
          const all = was(ticket['partly']);
          let back = cents(refunds[0]!['amount']);
          let tax = cents(refunds[0]!['tax']);
          const lines = await linesOf(ticket['partly']);
          for (const [at, qty] of [[0, 2], [1, 1], [2, 1]] as const) {
            const refund = await giveBack(ticket['partly'], lines[at]!['id'], qty);
            expect([rates(refund, 'net'), rates(refund, 'tax')]).toEqual([[cents(refund['amount']) - cents(refund['tax']), 0, 0], [cents(refund['tax']), 0, 0]]);
            back += cents(refund['amount']);
            tax += cents(refund['tax']);
          }
          // The one from before rounded its own cents; what comes after makes up for it: all of it is back, to the cent.
          expect([back, tax]).toEqual([cents(all['total']), cents(all['tax'])]);
          // A new ticket is taxed by the new rate.
          const id = (await cashier.insert('tickets', { guests: 1, status: 'open' }))['id'];
          await cashier.insert('ticket_items', { ticket_id: id, menu_item_id: item['Stew']!['id'], name: 'Stew', qty: 1, unit_price: 13.35 });
          expect(rates(await cashier.one('tickets', id), 'tax')).toEqual([0, 40, 0]);
        }, 240_000);
      });
    });
  });
});
