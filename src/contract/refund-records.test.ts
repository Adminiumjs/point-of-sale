/**
 * MONEY THAT WENT BACK IS WRITTEN DOWN, WHATEVER THE RULES FOR A REFUND SAY, ON EVERY ENGINE.
 *
 * The rules hold what people at the till ask for, before any money moves. What
 * Adminium writes by itself afterwards tells of money that has moved already,
 * and is never refused:
 *
 *   - given back in cash, then at the payment service too: the payment says so;
 *   - given back in cash, then asked online at the till: refused before
 *     anything is sent;
 *   - given back at the payment service, then asked online at the till: the
 *     service has nothing left, and the row says it was not sent;
 *   - a refund on its way is done, and one that was done comes back (a closed
 *     card), also when the rest has gone back in cash.
 *
 * With and without Offers & gift cards. The card is taken on the demo reader;
 * the service's later word is `service.ts`.
 */
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { TillReader } from '../data/payments';
import type { RowId } from '../data/sink';
import { ENGINES, missing, until, type Engine } from './harness';
import { givenBackAtService, keptRefunds, pairReader, stampAs, tap, till } from './service';
import { cents, onMenu, standUp, type Row, type Stand } from './stand';

const why = missing();
if (why !== null && process.env['ADMINIUM_REQUIRE_CONTRACT'] === '1') throw new Error(`the contract must run here, and cannot: ${why}`);
const PORT = Number(process.env['CONTRACT_PORT'] ?? 4931) + 170;
type Doors = ReturnType<Stand['as']>;
/**
 * Adminium up to 0.4.24 does not write a refund made at the service to the
 * payment of a CLOSED ticket: the ticket's own lock on its payments holds
 * Adminium too. `CONTRACT_SERVICE_REFUNDS=1` asks for it to be written, for an
 * Adminium that does. Without it, that lock is the one refusal allowed: a rule
 * for refunds is never the reason.
 */
const LANDS = process.env['CONTRACT_SERVICE_REFUNDS'] === '1';
const CLOSED = /pos_payments rows can change only while their pos_tickets is open or sent\./;

describe.skipIf(why !== null)(`what Adminium writes of money given back${why === null ? '' : ` — skipped: ${why}`}`, () => {
  ENGINES.forEach(([engine, available]) => {
    [false, true].forEach((offers, r) => {
      describe.skipIf(!available)(`on ${engine}${offers ? ', with Offers & gift cards' : ''}`, () => {
        let s: Stand;
        let cashier: Doors;
        let manager: Doors;
        let pay: Awaited<ReturnType<typeof till>>['pay'];
        let reader: TillReader;

        beforeAll(async () => {
          s = await standUp(engine as Engine, PORT + r * 5, `pos_record_${String(r)}_${engine}`, { addOns: [offers ? 'offers' : 'invoices'], reader: true });
          await s.insert('settings', { venue_name: 'Daybreak Coffee', tax_rate_bp: 825 });
          const atTill = await s.member('cashier', 'Sam Okafor');
          cashier = s.as(atTill);
          manager = s.as(await s.member('manager', 'Priya Nair'));
          pay = (await till(atTill)).pay;
          reader = await pairReader(s, pay);
        }, 600_000);
        afterAll(async () => {
          await s?.server.stop();
        });

        /** Two flat whites and a croissant, 13.86, paid by card on the reader. */
        const sold = async () => {
          const id = (await s.insert('tickets', { guests: 1, status: 'open' }))['id'];
          for (const [name, price, qty] of [['Flat White', 4.5, 2], ['Croissant', 3.8, 1]] as const) await s.insert('ticket_items', { ticket_id: id, menu_item_id: await onMenu(s, name, price), name, qty, unit_price: price });
          const { attemptId } = await pay.charge(id as RowId, reader.id, null);
          await tap(s.server.reader, 'succeeds');
          const payment = await until(async () => (await s.rows('payments')).find((one) => one['payment_ref'] === attemptId), 'the payment in the till’s table', 60_000);
          await cashier.update('tickets', id, { status: 'paid', closed_at: new Date().toISOString(), tip: 0 });
          const lines = (await s.rows('ticket_items')).filter((one) => String(one['ticket_id']) === String(id));
          const back = (as: Doors, method: 'cash' | 'online', names: readonly string[]) =>
            as.post(
              'refunds',
              { id: randomUUID(), ticket_id: id, method, reason: 'wrong-item', payment_id: payment['id'] },
              { refund_items: lines.filter((one) => names.includes(String(one['name']))).map((one) => ({ id: randomUUID(), ticket_item_id: one['id'], qty: one['qty'] })) },
            );
          return { id, attemptId, payment: payment['id'], back };
        };
        const ALL = ['Flat White', 'Croissant'];
        const made = (reply: Awaited<ReturnType<Doors['post']>>): Row => {
          expect(reply.status, JSON.stringify(reply.body).slice(0, 600)).toBe(201);
          return (reply.body as { data: Row }).data;
        };
        const state = async (id: unknown) => (await s.one('refunds', id))['refund_state'];
        const stamped = (id: unknown) => until(async () => { const now = await state(id); return now === null || now === 'asked' ? undefined : now; }, 'the refund to be stamped', 120_000);
        /** The service gives money back past the till, and Adminium writes it to the payment: how much is written there now. */
        const atService = async (sale: { attemptId: unknown; payment: unknown }, amount: number) => {
          const { kept, refused } = await givenBackAtService(s, sale.attemptId, (amount / 100).toFixed(2));
          if (!LANDS && refused !== null) {
            expect(refused).toMatch(CLOSED);
            return 0;
          }
          expect([refused, kept['state'], kept['problem_code'], kept['applied_at'] === null], JSON.stringify(keptRefunds(s, sale.attemptId))).toEqual([null, 'succeeded', null, false]);
          expect(await elsewhere(sale.payment), JSON.stringify(keptRefunds(s, sale.attemptId))).toBe(amount);
          return amount;
        };
        const elsewhere = async (payment: unknown) => cents((await s.one('payments', payment))['refunded_elsewhere']);

        it('given back in cash, then online at the till: refused, and nothing is sent; then at the service itself: written down', async () => {
          const sale = await sold();
          expect(cents(made(await sale.back(cashier, 'cash', ALL))['amount'])).toBe(1386);
          const online = await sale.back(manager, 'online', ALL);
          expect([400, 409, 422], JSON.stringify(online.body).slice(0, 600)).toContain(online.status);
          expect(keptRefunds(s, sale.attemptId)).toEqual([]);

          await atService(sale, 1386);
          // The till's own refund stands beside it, as it was.
          expect([cents((await s.one('payments', sale.payment))['refunded']), cents((await s.one('tickets', sale.id))['amount_back'])]).toEqual([1386, 1386]);
        }, 240_000);

        it('given back at the service, then online at the till: the row says it was not sent, and the payment says what went back', async () => {
          const sale = await sold();
          const written = await atService(sale, 1386);
          const row = made(await sale.back(manager, 'online', ALL));
          expect(await stamped(row['id'])).toBe('not-sent');
          expect([cents((await s.one('payments', sale.payment))['refunded']), cents((await s.one('tickets', sale.id))['amount_back']), await elsewhere(sale.payment)]).toEqual([0, 0, written]);
        }, 240_000);

        it('a refund on its way is done, and comes back later: each is stamped, also when the rest went back in cash and the service gave more', async () => {
          const sale = await sold();
          const row = made(await sale.back(manager, 'online', ['Croissant']));
          // 4.11, or 4.12 where Offers & gift cards shares out the cents: with the rest it is 13.86 either way.
          const croissant = cents(row['amount']);
          const rest = 1386 - croissant;
          expect(await stamped(row['id'])).toBe('done');
          await stampAs(s, row['id'], 'pending');
          expect(await state(row['id'])).toBe('pending');
          made(await sale.back(cashier, 'cash', ['Flat White']));
          await stampAs(s, row['id'], 'succeeded');
          expect([await state(row['id']), cents((await s.one('tickets', sale.id))['amount_back'])]).toEqual(['done', 1386]);
          await atService(sale, rest);
          await stampAs(s, row['id'], 'failed');
          expect([await state(row['id']), cents((await s.one('tickets', sale.id))['amount_back'])]).toEqual(['not-sent', rest]);
          const again = await sale.back(cashier, 'cash', ['Croissant']);
          // With Offers & gift cards, Adminium still counts the pieces of the refund that was not sent.
          if (offers) expect(again.status).toBe(409);
          else expect(cents(made(again)['amount'])).toBe(croissant);
        }, 300_000);
      });
    });
  });
});
