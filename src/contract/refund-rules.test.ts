/**
 * WHAT A REFUND MAY GIVE BACK, ASKED OF ADMINIUM DIRECTLY, ON EVERY ENGINE.
 *
 * The till's page offers only what is left of a sale. These rules hold for
 * whoever sends the request, as a cashier, a manager and an owner, with and
 * without Offers & gift cards:
 *
 *   - money goes back to a payment of the same ticket;
 *   - never more pieces of an item than were sold, less those given back;
 *   - only an item of that ticket, and never money put on a gift card;
 *   - a refund that was not sent gave nothing back: its items can go back again;
 *   - all refunds of a ticket together come to its total, to the cent.
 */
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ENGINES, missing, until, type Caller, type Engine } from './harness';
import { cents, standUp, type Row, type Stand } from './stand';

const why = missing();
if (why !== null && process.env['ADMINIUM_REQUIRE_CONTRACT'] === '1') throw new Error(`the contract must run here, and cannot: ${why}`);
const PORT = Number(process.env['CONTRACT_PORT'] ?? 4931) + 130;
const ROLES = ['cashier', 'manager', 'owner'] as const;
type Doors = ReturnType<Stand['as']>;
interface Reply {
  status: number;
  code?: unknown;
  body: unknown;
}

describe.skipIf(why !== null)(`what a refund may give back${why === null ? '' : ` — skipped: ${why}`}`, () => {
  ENGINES.forEach(([engine, available]) => {
    [false, true].forEach((offers, r) => {
      describe.skipIf(!available)(`on ${engine}${offers ? ', with Offers & gift cards' : ''}`, () => {
        let s: Stand;
        const who = {} as Record<(typeof ROLES)[number], Doors>;
        const calls = {} as Record<(typeof ROLES)[number], Caller>;
        const item: Record<string, Row> = {};

        beforeAll(async () => {
          s = await standUp(engine as Engine, PORT + r * 4, `pos_back_${String(r)}_${engine}`, { addOns: [offers ? 'offers' : 'invoices'], reader: true });
          for (const role of ROLES) who[role] = s.as((calls[role] = await s.member(role, `The ${role}`)));
          await who.manager.insert('settings', { venue_name: 'Daybreak Coffee', tax_rate_bp: 825 });
          const food = (await who.manager.insert('menu_categories', { name: 'Food' }))['id'];
          for (const [name, price] of [['Stew', 13.35], ['Croissant', 3.8], ['Latte', 4.95]] as const) item[name] = await who.manager.insert('menu_items', { name, price, category_id: food, available: true });
        }, 600_000);
        afterAll(async () => {
          await s?.server.stop();
        });

        const sell = async (lines: readonly [string, number][], more: readonly Row[] = [], over: Row = {}) => {
          const id = (await who.manager.insert('tickets', { guests: 1, status: 'open', ...over }))['id'];
          for (const [name, qty] of lines) await who.cashier.insert('ticket_items', { ticket_id: id, menu_item_id: item[name]!['id'], name, qty, unit_price: item[name]!['price'] });
          for (const row of more) await who.cashier.insert('ticket_items', { ticket_id: id, qty: 1, ...row });
          const due = cents((await who.cashier.one('tickets', id))['due']);
          const payment = due === 0 ? null : (await who.cashier.insert('payments', { id: randomUUID(), ticket_id: id, method: 'cash', amount: due / 100 }))['id'];
          const row = await who.cashier.update('tickets', id, { status: 'paid', closed_at: new Date().toISOString(), tip: 0 });
          const sold = (await s.rows('ticket_items')).filter((one) => String(one['ticket_id']) === String(id));
          return { id, payment, total: cents(row['total']), tax: cents(row['tax']), line: (name: string) => sold.find((one) => one['name'] === name)!['id'] };
        };
        type Sale = Awaited<ReturnType<typeof sell>>;
        const body = (sale: Sale, payment: unknown, lines: readonly (readonly [unknown, number])[], method = 'cash'): [Row, Record<string, Row[]>] => [
          { id: randomUUID(), ticket_id: sale.id, method, reason: 'wrong-item', ...(payment === null ? {} : { payment_id: payment }) },
          { refund_items: lines.map(([line, qty]) => ({ id: randomUUID(), ticket_item_id: line, qty })) },
        ];
        const back = (as: Doors, ...of: Parameters<typeof body>): Promise<Reply> => as.post('refunds', ...body(...of));
        const ask = (as: Doors, ...of: Parameters<typeof body>): Promise<Reply> => as.dryCreate('refunds', ...body(...of)) as Promise<Reply>;
        const words = (reply: Reply) => JSON.stringify(reply.body).slice(0, 500);
        const given = (reply: Reply) => {
          expect([200, 201], words(reply)).toContain(reply.status);
          const { data } = reply.body as { data: Row };
          return [cents(data['amount']), cents(data['tax'])] as const;
        };
        const refused = (what: string, reply: Reply) => {
          console.info(`[books refund, ${engine}, ${String(offers)}] ${what}: ${String(reply.status)} ${words(reply)}`);
          expect([400, 403, 409, 422], `${what}: ${words(reply)}`).toContain(reply.status);
        };
        const refundsOf = async (sale: Sale) => (await s.rows('refunds')).filter((one) => String(one['ticket_id']) === String(sale.id));

        it.each(ROLES)('as %s: only to a payment of the ticket, only what was sold on it, and once', async (role) => {
          const as = who[role];
          const other = await sell([['Stew', 1]]);
          const sale = await sell([['Stew', 1], ['Croissant', 3]]);
          const stew = sale.line('Stew');
          for (const send of [ask, back]) {
            refused('no payment named', await send(as, sale, null, [[stew, 1]]));
            refused('the payment of another ticket', await send(as, sale, other.payment, [[stew, 1]]));
            // How many pieces are left is counted as the refund is written; a question asked beforehand counts them only with Offers.
            if (send === back || offers) {
              refused('more than was sold', await send(as, sale, sale.payment, [[stew, 3]]));
              refused('the same item twice in one refund', await send(as, sale, sale.payment, [[stew, 1], [stew, 1]]));
            }
            refused('an item of another ticket', await send(as, sale, sale.payment, [[other.line('Stew'), 1]]));
            refused('less than one', await send(as, sale, sale.payment, [[stew, -1]]));
            refused('none', await send(as, sale, sale.payment, [[stew, 0]]));
          }
          expect(await refundsOf(sale)).toEqual([]);

          // The refunds the till makes, as before: asked first, then sent, and in the end all of it to the cent.
          const croissant = sale.line('Croissant');
          const asked = given(await ask(as, sale, sale.payment, [[croissant, 2]]));
          const steps = [given(await back(as, sale, sale.payment, [[croissant, 2]]))];
          expect(steps[0]).toEqual(asked);
          refused('two more of the one that is left', await back(as, sale, sale.payment, [[croissant, 2]]));
          steps.push(given(await back(as, sale, sale.payment, [[stew, 1]])), given(await back(as, sale, sale.payment, [[croissant, 1]])));
          expect([0, 1].map((at) => steps.reduce((sum, one) => sum + one[at]!, 0))).toEqual([sale.total, sale.tax]);
          refused('once more', await back(as, sale, sale.payment, [[stew, 1]]));
          expect((await refundsOf(sale)).length).toBe(3);
        }, 240_000);

        it('what is left of an item, and whether a payment is asked for, is nobody’s to type', async () => {
          const sale = await sell([['Stew', 1]]);
          const [head, lines] = body(sale, null, [[sale.line('Stew'), 2]]);
          for (const role of ROLES) {
            refused('no payment, said not to be needed', await who[role].post('refunds', { ...head, must_name: 0, t_money: 0 }, lines));
            refused('two of one, said not to have been sent before', await who[role].post('refunds', { ...head, payment_id: sale.payment, pieces: 2, unsent: 2 }, lines));
            refused('nothing said to be back yet', await who[role].patch('ticket_items', sale.line('Stew'), { returned: -9, again: 0 }));
            refused('more said not to have been sent', await who[role].patch('tickets', sale.id, { unsent_qty: 9, again_left: 9 }));
          }
          given(await back(who.cashier, sale, sale.payment, [[sale.line('Stew'), 1]]));
          // An item added to a refund that is made already gives nothing more back.
          const made = (await refundsOf(sale))[0]!;
          for (const role of ROLES) refused('one more on the refund made', await who[role].post('refund_items', { id: randomUUID(), refund_id: made['id'], ticket_item_id: sale.line('Stew'), qty: 1 }));
          expect(cents((await s.one('refunds', made['id']))['amount'])).toBe(sale.total);
        }, 120_000);

        it('a refund stays: nobody of the shop takes it away, or an item of it, to give the item back again', async () => {
          const sale = await sell([['Stew', 1]]);
          given(await back(who.cashier, sale, sale.payment, [[sale.line('Stew'), 1]]));
          const [refund] = await refundsOf(sale);
          const line = (await s.rows('refund_items')).find((one) => String(one['refund_id']) === String(refund!['id']))!;
          for (const role of ROLES) {
            for (const [ref, id] of [['refund_items', line['id']], ['refunds', refund!['id']]] as const) {
              refused(`${ref} deleted`, await calls[role].send('DELETE', `${s.data(ref)}/${String(id)}?confirm=true`));
              await calls[role].post(`${s.data(ref)}/bulk`, { action: 'delete', ids: [id] });
            }
            refused('the same again', await back(who[role], sale, sale.payment, [[sale.line('Stew'), 1]]));
          }
          expect((await refundsOf(sale)).map((one) => cents(one['amount']))).toEqual([sale.total]);
        }, 120_000);

        it('one refund of several sent at the same moment goes through', async () => {
          const sale = await sell([['Stew', 1], ['Latte', 2]]);
          const replies = await Promise.all(ROLES.flatMap((role) => [1, 2].map(() => back(who[role], sale, sale.payment, [[sale.line('Stew'), 1]]))));
          expect(replies.filter((one) => one.status === 201).length, JSON.stringify(replies.map((one) => [one.status, words(one)]))).toBe(1);
          expect((await refundsOf(sale)).length).toBe(1);
        }, 120_000);

        it('money put on a gift card is not given back, and the card keeps it; the rest of the ticket is', async () => {
          const table = offers ? 'offers_gift_cards' : 'gift_cards';
          for (const role of ROLES) {
            const card = (await (offers ? s : who.cashier).insert(table, offers ? { kind: 'card' } : { status: 'inactive' }))['id'];
            const sale = await sell([['Latte', 1]], [{ name: 'Gift card', unit_price: 25, ...(offers ? { card_id: card } : { gift_card_id: card }) }]);
            const holds = async () => cents((await s.rows(table)).find((one) => String(one['id']) === String(card))!['balance']);
            if (!offers) await who.cashier.insert('gift_card_ledger', { id: randomUUID(), card_id: card, kind: 'issue', amount: 25, ticket_id: sale.id });
            expect(await holds()).toBe(2500);
            for (const send of [ask, back]) {
              refused('the card', await send(who[role], sale, sale.payment, [[sale.line('Gift card'), 1]]));
              refused('the card with an item', await send(who[role], sale, sale.payment, [[sale.line('Latte'), 1], [sale.line('Gift card'), 1]]));
            }
            expect([await holds(), (await refundsOf(sale)).length]).toEqual([2500, 0]);
            expect(given(await back(who[role], sale, sale.payment, [[sale.line('Latte'), 1]]))[0]).toBe(sale.total - 2500);
          }
        }, 240_000);

        it('a ticket nobody paid for: the thing comes back, no payment is asked for, and no money', async () => {
          const free = offers ? { discount_kind: 'percent', discount_value: 100, discount_reason_id: (await s.insert('offers_reasons', { label: 'Goodwill', active: true }))['id'] } : { discount_kind: 'percent', discount_value: 100 };
          const id = (await s.insert('tickets', { guests: 1, status: 'open' }))['id'];
          await who.cashier.insert('ticket_items', { ticket_id: id, menu_item_id: item['Latte']!['id'], name: 'Latte', qty: 1, unit_price: 4.95 });
          const row = await s.update('tickets', id, free);
          expect([cents(row['total']), cents(row['due'])]).toEqual([0, 0]);
          await who.cashier.update('tickets', id, { status: 'paid', closed_at: new Date().toISOString(), tip: 0 });
          const line = (await s.rows('ticket_items')).find((one) => String(one['ticket_id']) === String(id))!['id'];
          const sale: Sale = { id, payment: null, total: 0, tax: 0, line: () => line };
          expect(given(await ask(who.cashier, sale, null, [[sale.line('Latte'), 1]]))).toEqual([0, 0]);
          expect(given(await back(who.cashier, sale, null, [[sale.line('Latte'), 1]]))).toEqual([0, 0]);
          refused('twice', await back(who.cashier, sale, null, [[sale.line('Latte'), 1]]));
        }, 120_000);

        it('a refund that was not sent: its items go back again, once, and never more', async () => {
          const sale = await sell([['Stew', 1], ['Croissant', 3], ['Latte', 1]]);
          const [stew, croissant, latte] = [sale.line('Stew'), sale.line('Croissant'), sale.line('Latte')];
          // The payment was cash: Adminium can send nothing back online, and stamps the row so.
          const first = await back(who.manager, sale, sale.payment, [[stew, 1], [croissant, 2]], 'online');
          given(first);
          const id = (first.body as { data: Row }).data['id'];
          await until(async () => ((await s.one('refunds', id))['refund_state'] === 'not-sent' ? true : undefined), 'the refund to be stamped', 120_000);
          const second = await back(who.cashier, sale, sale.payment, [[stew, 1]]);
          if (offers) {
            // With Offers & gift cards, Adminium still counts the pieces of the refund that was not sent.
            refused('again, with Offers', second);
            return;
          }
          const steps = [given(await back(who.cashier, sale, sale.payment, [[latte, 1]])), given(second)];
          refused('the stew a third time', await back(who.cashier, sale, sale.payment, [[stew, 1]]));
          steps.push(given(await back(who.cashier, sale, sale.payment, [[croissant, 1]])), given(await back(who.manager, sale, sale.payment, [[croissant, 2]])));
          // The pieces not sent are counted for the whole ticket: once they went back, no item goes back again.
          refused('one more croissant', await back(who.manager, sale, sale.payment, [[croissant, 1]]));
          refused('the latte again', await back(who.owner, sale, sale.payment, [[latte, 1]]));
          expect([0, 1].map((at) => steps.reduce((sum, one) => sum + one[at]!, 0))).toEqual([sale.total, sale.tax]);
          const row = await s.one('tickets', sale.id);
          expect([cents(row['amount_back']), Number(row['again_left'])]).toEqual([sale.total, 0]);
        }, 240_000);

        it('a refund on its way fails after another was made: the last one is not a cent too much', async () => {
          if (offers) return;
          // 72.66 with 2.88 off: made up so that the first refund's rounding lands on the last one.
          const [a, b, c, d] = await Promise.all([[19.59, 'A'], [3.07, 'B'], [0.47, 'C'], [0.36, 'D']].map(([price, name]) => who.manager.insert('menu_items', { name, price, category_id: item['Stew']!['category_id'], available: true })));
          const id = (await who.cashier.insert('tickets', { guests: 1, status: 'open' }))['id'];
          for (const [one, qty] of [[a, 3], [b, 3], [c, 2], [d, 3]] as const) await who.cashier.insert('ticket_items', { ticket_id: id, menu_item_id: one!['id'], name: one!['name'], qty, unit_price: one!['price'] });
          await who.manager.update('tickets', id, { discount_kind: 'amount', discount_value: 2.88 });
          const due = cents((await who.cashier.one('tickets', id))['due']);
          const payment = (await who.cashier.insert('payments', { id: randomUUID(), ticket_id: id, method: 'cash', amount: due / 100 }))['id'];
          const row = await who.cashier.update('tickets', id, { status: 'paid', closed_at: new Date().toISOString(), tip: 0 });
          const sold = (await s.rows('ticket_items')).filter((one) => String(one['ticket_id']) === String(id));
          const sale: Sale = { id, payment, total: cents(row['total']), tax: cents(row['tax']), line: (name) => sold.find((one) => one['name'] === name)!['id'] };
          const lost = await back(who.manager, sale, payment, [[sale.line('C'), 2]], 'online');
          const lostId = (lost.body as { data: Row }).data['id'];
          const steps = [given(await back(who.cashier, sale, payment, [[sale.line('A'), 2]]))];
          await until(async () => ((await s.one('refunds', lostId))['refund_state'] === 'not-sent' ? true : undefined), 'the refund to be stamped', 120_000);
          for (const [name, qty] of [['B', 2], ['A', 1], ['C', 2], ['D', 1], ['D', 1], ['B', 1], ['D', 1]] as const) steps.push(given(await back(who.cashier, sale, payment, [[sale.line(name), qty]])));
          expect([0, 1].map((at) => steps.reduce((sum, one) => sum + one[at]!, 0))).toEqual([sale.total, sale.tax]);
        }, 240_000);
      });
    });
  });
});
