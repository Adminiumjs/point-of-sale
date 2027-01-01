/**
 * A CARD REFUND THAT COULD NOT BE SENT, AND THE CASH GIVEN INSTEAD, AT THE TILL, ON EVERY ENGINE.
 *
 * A mug and a tote bag, paid on the card reader by a guest with points. The
 * mug goes back to the card: it is on the shelf again, and its points are
 * taken. Then the payment service says that the money could not be sent. The
 * till finds the sale with the mug still to refund and gives both back in
 * cash, and
 *
 *   - the guest gets the whole of what was paid;
 *   - the mug is on the shelf once, and nobody is asked where it goes;
 *   - the guest has the points again as soon as the money could not be sent,
 *     and they are taken once.
 *
 * Every step at the till is its own code (`openTill`). The till keeps the
 * points itself here, with Offers & gift cards and without.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { ENGINES, missing, ok, until, type Caller, type Engine } from './harness';
import { pairReader, stampAs, tap, till as doorsOf } from './service';
import { cents, standUp, type Row, type Stand } from './stand';
import { openTill } from './till';

const why = missing();
if (why !== null && process.env['ADMINIUM_REQUIRE_CONTRACT'] === '1') throw new Error(`the contract must run here, and cannot: ${why}`);
const PORT = Number(process.env['CONTRACT_PORT'] ?? 4931) + 230;

describe.skipIf(why !== null)(`cash for a refund that could not be sent${why === null ? '' : ` — skipped: ${why}`}`, () => {
  ENGINES.forEach(([engine, available]) => {
    [false, true].forEach((offers, r) => {
      describe.skipIf(!available)(`on ${engine}${offers ? ', with Offers & gift cards' : ''}`, () => {
        let s: Stand;
        let manager: Caller;
        const item: Record<string, Row> = {};
        let point: Row;

        beforeAll(async () => {
          s = await standUp(engine as Engine, PORT + r * 5, `pos_again_${String(r)}_${engine}`, { addOns: ['inventory', ...(offers ? ['offers'] : [])], addOnSamples: ['inventory'], reader: true });
          await s.insert('settings', { venue_name: 'Daybreak Goods', tax_rate_bp: 825 });
          const shelf = await s.insert('menu_categories', { name: 'Homeware' });
          for (const [name, price] of [['Mug', 14], ['Tote bag', 18]] as const) item[name] = await s.insert('menu_items', { name, price, category_id: shelf['id'], available: true });
          point = (await s.rows('inventory_stock_points')).find((one) => Number(one['available']) >= 8 && Number(one['available']) <= 60)!;
          ok(await s.staff.post(s.data('inventory_links'), { values: { source_table: 'pos:menu_items', source_row: String(item['Mug']!['id']), kind: 'item', item_id: point['item_id'], qty: '1', place_id: point['place_id'] } }), 201);
          manager = await s.member('manager', 'Priya Nair');
        }, 600_000);
        afterAll(async () => {
          vi.unstubAllEnvs();
          await s?.server.stop();
        });

        it('the money goes back once, the mug is on the shelf once, and the points are taken once', async () => {
          const doors = await doorsOf(manager);
          const reader = await pairReader(s, doors.pay);
          const till = await openTill(manager);
          till.usePos.setState({ mode: 'retail', payments: doors.config.payments as never });
          expect(till.s().features.stock).toBe(true);
          expect(till.s().payments.refund).toBe(true);
          const stock = async () => Number((await s.rows('inventory_stock_points')).find((one) => one['id'] === point['id'])!['on_hand']);
          const before = await stock();

          // Sold and paid on the reader: the guest earns 32 points.
          const as = s.as(manager);
          const guest = (await as.insert('customers', { name: 'Dana Whitfield', mobile: '(415) 555-0132' }))['id'];
          // Rung up by the payment manager who is rehearsing: a sample row, where a test payment may land.
          const id = (await s.insert('tickets', { guests: 1, status: 'open', customer_id: guest }))['id'];
          for (const name of ['Mug', 'Tote bag']) await s.insert('ticket_items', { ticket_id: id, menu_item_id: item[name]!['id'], name, qty: 1, unit_price: item[name]!['price'] });
          const { attemptId } = await doors.pay.charge(id as never, reader.id, null);
          await tap(s.server.reader, 'succeeds');
          await until(async () => (await s.rows('payments')).find((one) => one['payment_ref'] === attemptId), 'the payment in the till’s table', 60_000);
          const paid = await as.update('tickets', id, { status: 'paid', closed_at: new Date().toISOString(), tip: 0 });
          await as.insert('loyalty_ledger', { customer_id: guest, kind: 'earn', visit: 1, ticket_id: id });
          const points = async () => Number((await s.one('customers', guest))['points']);
          expect([await stock(), await points()]).toEqual([before - 1, 32]);

          const find = async () => (await till.past.find(String(paid['number'])))[0]!;
          const quoted = async () => until(async () => (till.s().refundQuoting ? undefined : (till.s().refundQuote ?? undefined)), 'the refund’s figures', 30_000).catch((error: unknown) => {
            throw new Error(`${String(error)}; ${String(till.s().refundWords)}\n${till.refusals.slice(-3).join('\n')}`);
          });
          const refunds = async () => (await s.rows('refunds')).filter((row) => String(row['ticket_id']) === String(id));

          // The mug alone, back to the card.
          till.s().openRefund();
          till.s().pickRefundSale(await find());
          till.s().toggleRefundLine(1);
          await quoted();
          till.s().setRefundReason('wrong-item');
          await till.s().processRefund();
          expect(till.s().refundConfirm).toBe(true);
          await till.s().processRefund();
          await till.saved();
          expect(till.s().refundWords).toBeNull();
          const [first] = await refunds();
          expect(first!['method']).toBe('online');
          await until(async () => ((await s.one('refunds', first!['id']))['refund_state'] === 'done' ? true : undefined), 'the refund to be stamped', 120_000);
          expect([await stock(), await points()]).toEqual([before, 18]);

          // The card is closed: the service could not send it after all.
          await stampAs(s, first!['id'], 'failed');
          const again = await find();
          expect([again.refunded, again.notSent, again.pointsAhead, again.lines.map((one) => [one.refunded, one.tookBack === true])]).toEqual([0, cents(first!['amount']) / 100, 14, [[0, true], [0, false]]]);

          // A refund that was never sent keeps nobody's points, whether or not anybody gives the money back another way.
          const earned = async () => Number((await s.one('customers', guest))['lifetime_points']);
          expect([await points(), await earned()]).toEqual([32, 32]);
          till.s().loyaltyPick(String(guest));
          await vi.waitFor(() => expect(till.s().members[String(guest)]?.points).toBe(32), 10_000);

          // Both in cash.
          till.s().openRefund();
          till.s().pickRefundSale(again);
          till.s().setRefundCash();
          await quoted();
          await till.s().processRefund();
          await till.saved();
          expect([till.s().refundWords, till.s().refundConfirm]).toEqual([null, false]);
          const second = (await refunds()).find((row) => row['id'] !== first!['id'])!;
          expect([second['method'], cents(second['amount']), cents(second['tax'])]).toEqual(['cash', cents(paid['total']), cents(paid['tax'])]);
          expect([await stock(), await points(), await earned()]).toEqual([before, 0, 0]);
          await vi.waitFor(() => expect(till.s().members[String(guest)]?.points).toBe(0), 10_000);
          const done = await find();
          expect([done.refunded, done.lines.map((one) => one.refunded)]).toEqual([Number(paid['total']), [1, 1]]);
          // Nothing is owed any more, and the day's report counts what was given back, once.
          expect(done.notSent).toBe(0);
          expect((await till.past.taxes(Date.now() - 3_600_000)).refunds).toBe(Number(paid['total']));
        }, 420_000);
      });
    });
  });
});
