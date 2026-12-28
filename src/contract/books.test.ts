/**
 * THE TILL'S DAYS IN THE BOOKS, TO THE CENT, ON EVERY ENGINE.
 *
 * Adminium adds up what a shop sold and took, a day at a time, from the
 * columns the manifest's `books` names. Here a small shop trades for a few
 * days with everything a till does to money — cash, a card with a tip, a tip
 * entered afterwards, a discount, another price, a gift card sold and one that
 * pays, a ticket paid in two parts, a refund a day later, a drawer that is
 * short — its days go to demo books, and Adminium's own comparison of the two
 * finds nothing apart. The sums are held against the tickets' own as well.
 */
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { appBundle, ENGINES, missing, ok, until, writeSource, type Engine } from './harness';
import { cents, standUp, type Row, type Stand } from './stand';

const why = missing();
if (why !== null && process.env['ADMINIUM_REQUIRE_CONTRACT'] === '1') throw new Error(`the contract must run here, and cannot: ${why}`);
const PORT = Number(process.env['CONTRACT_PORT'] ?? 4931) + 72;
const DAY = 86_400_000;
/** Noon, a few days ago: the days that follow are over when the books look at them. */
const NOON = Math.floor(Date.now() / DAY) * DAY - 5 * DAY + 12 * 3_600_000;
const isoDay = (at: number) => new Date(at).toISOString().slice(0, 10);

interface Proof {
  equal: boolean;
  apps: { app: string; equal: boolean; orders: number; whole: Record<string, { count: number }>; differ: unknown[]; open: unknown[]; waiting: unknown[] }[];
  undated: { count: number };
}
interface Entry {
  kind: string;
  day: string;
  total: number;
  tax: number | null;
}

describe.skipIf(why !== null)(`the till's days in the books${why === null ? '' : ` — skipped: ${why}`}`, () => {
  ENGINES.forEach(([engine, available]) => {
    describe.skipIf(!available)(`on ${engine}`, () => {
      let s: Stand;
      let d: Pick<Stand, 'insert' | 'post' | 'update' | 'patch' | 'one' | 'rows'>;
      let manager: typeof d & { drop: (ref: string, id: unknown) => Promise<{ status: number }> };
      beforeAll(async () => {
        s = await standUp(engine as Engine, PORT, `pos_books_${engine}`, { now: NOON });
        d = s.as(await s.member('cashier', 'Maya Ortiz'));
        const tom = await s.member('manager', 'Tom Reyes');
        manager = { ...s.as(tom), drop: (ref, id) => tom.send('DELETE', `/api/v1/data/${s.connectionId}/${encodeURIComponent(s.ids[ref]!)}/${String(id)}`) };
      }, 600_000);
      afterAll(async () => {
        await s?.server.stop();
      });

      it('goes there whole: every sale, every payment, every tip and the drawer', async () => {
        await manager.insert('settings', { venue_name: 'Daybreak Coffee', tax_rate_bp: 2000 });
        const shelf = (await manager.insert('menu_categories', { name: 'Kitchen' }))['id'];
        const stew = (await manager.insert('menu_items', { name: 'Stew', price: 13.35, category_id: shelf, available: true }))['id'];
        const tea = (await manager.insert('menu_items', { name: 'Tea', price: 2.95, category_id: shelf, available: true }))['id'];
        const maya = (await manager.insert('staff', { name: 'Maya Ortiz', active: true }))['id'];
        const shift = (await d.insert('shifts', { opened_by: maya, started_at: new Date(NOON).toISOString(), opening_float: 100 }))['id'];
        const ticket = async (lines: Row[], over: Row = {}) => {
          const id = (await d.insert('tickets', { guests: 1, status: 'open', staff_id: maya, shift_id: shift, ...over }))['id'];
          for (const line of lines) await d.insert('ticket_items', { ticket_id: id, qty: 1, ...line });
          return id;
        };
        const due = async (id: unknown) => cents((await d.one('tickets', id))['due']) / 100;
        const pay = async (id: unknown, method: string, amount?: number, tip = 0) => (await d.insert('payments', { id: randomUUID(), ticket_id: id, method, amount: amount ?? (await due(id)), tip, staff_id: maya }))['id'];
        const close = (id: unknown, tip = 0, at = NOON) => d.update('tickets', id, { status: 'paid', closed_at: new Date(at).toISOString(), tip });
        const plain = { menu_item_id: stew, name: 'Stew' };

        // The first day.
        const cash = await ticket([plain, { menu_item_id: tea, name: 'Tea', qty: 3 }]);
        await pay(cash, 'cash');
        // A sale says when it was: without its hour it would be on no day of the books.
        expect((await d.patch('tickets', cash, { status: 'paid' })).code).toBe('STATE_MOVE_REFUSED');
        await close(cash);
        const tipped = await ticket([plain], { discount_kind: 'percent', discount_value: 15 });
        await pay(tipped, 'card', undefined, 2);
        await close(tipped, 2);
        await d.insert('tip_changes', { id: randomUUID(), ticket_id: tipped, amount: 1.35, staff_id: maya });
        const halves = await ticket([plain, plain]);
        await pay(halves, 'cash', 10);
        await pay(halves, 'card', undefined, 3);
        await close(halves, 3);
        const card = (await d.insert('gift_cards', { status: 'inactive' }))['id'];
        const sold = await ticket([{ gift_card_id: card, name: 'Gift card', unit_price: 25 }, { menu_item_id: tea, name: 'Tea' }]);
        await pay(sold, 'card');
        await close(sold);
        await d.insert('gift_card_ledger', { id: randomUUID(), card_id: card, kind: 'issue', amount: 25, ticket_id: sold, staff_id: maya });
        await d.update('gift_cards', card, { status: 'active', issued_at: new Date(NOON).toISOString() });

        // A part paid on an open ticket and given back: no refund can stand on it, a manager takes the payment off, and the guest pays anew.
        const twice = await ticket([plain]);
        const part = await pay(twice, 'cash', 5);
        const [first] = (await d.rows('ticket_items')).filter((row) => row['ticket_id'] === twice);
        const early = await manager.post('refunds', { id: randomUUID(), ticket_id: twice, method: 'cash', payment_id: part }, { refund_items: [{ id: randomUUID(), ticket_item_id: first!['id'], qty: 1 }] });
        expect([early.status, early.code]).toEqual([409, 'RECORD_LOCKED']);
        expect((await manager.drop('payments', part)).status).toBeLessThan(300);
        expect(await due(twice)).toBe(16.02);
        await pay(twice, 'card');
        await close(twice);
        // Given back where the money was taken, outside the till, before the ticket was closed: the sale is what was kept.
        const outside = await ticket([plain]);
        const paidOutside = await pay(outside, 'card');
        expect((await manager.patch('payments', paidOutside, { refunded_elsewhere: 4 })).status).toBe(403);
        await writeSource(engine as Engine, PORT, `pos_books_${engine}`, `UPDATE pos_payments SET refunded_elsewhere = 4 WHERE id = '${String(paidOutside)}'`);
        expect(await due(outside)).toBe(0);
        await close(outside);

        // The next day: a card pays a part, a manager gives another price, and somebody has money back.
        await s.server.setClock(NOON + DAY);
        const byCard = await ticket([plain, plain]);
        await d.insert('gift_card_ledger', { id: randomUUID(), card_id: card, kind: 'redeem', amount: -25, ticket_id: byCard, staff_id: maya });
        await pay(byCard, 'gift_card', 25);
        await pay(byCard, 'cash');
        await close(byCard, 0, NOON + DAY);
        const lower = await ticket([plain]);
        const line = (await d.rows('ticket_items')).find((row) => row['ticket_id'] === lower)!;
        await manager.update('ticket_items', line['id'], { set_price: 9.99 });
        await pay(lower, 'cash');
        await close(lower, 0, NOON + DAY);
        const paidLine = (await d.rows('ticket_items')).find((row) => row['ticket_id'] === cash && row['menu_item_id'] === tea)!;
        const refund = await d.insert('refunds', { id: randomUUID(), ticket_id: cash, method: 'cash', payment_id: (await d.rows('payments')).find((row) => row['ticket_id'] === cash)!['id'], reason: 'Quality', staff_id: maya }, { refund_items: [{ id: randomUUID(), ticket_item_id: paidLine['id'], qty: 1 }] });
        expect([cents(refund['amount']), cents(refund['tax'])]).toEqual([354, 59]);
        await d.update('shifts', shift, { ended_at: new Date(NOON + DAY).toISOString(), closed_by: maya, counted_cash: 160.25, expected_cash: 161, over_short: -0.75 });

        // Three days on, the owner switches the books on, from the first day.
        await s.server.setClock(NOON + 4 * DAY);
        const owner = s.staff;
        const app = appBundle();
        const install = ok(await owner.get<{ apps: { key: string; installId: string }[] }>('/api/v1/apps')).apps.find((one) => one.key === app.key)!;
        const { accountId } = ok(await owner.post<{ accountId: string }>('/api/v1/books/demo', { install: install.installId, company: 'acme', name: 'Acme Ltd' }));
        const { id } = ok(await owner.post<{ id: string }>('/api/v1/books/company', { accountId, company: 'acme', name: 'Acme Ltd', startDay: isoDay(NOON) }));
        const lists = ok(await owner.get<{ accounts: { id: string; use: string }[]; taxCodes: { id: string; rateBp: number | null }[] }>(`/api/v1/books/company/${id}/lists`));
        const at = `/api/v1/books/company/${id}`;
        for (let round = 0; round < 3; round += 1) {
          const { lines } = ok(await owner.get<{ lines: { line: string; group: string; taxed: boolean; rateBp: number | null; account: string | null }[] }>(`${at}/lines`));
          const open = lines.filter((one) => one.account === null);
          if (open.length === 0) break;
          ok(await owner.put(`${at}/lines`, { lines: open.map((one) => ({ line: one.line, account: (lists.accounts.find((x) => x.use === (one.group === 'money' ? 'money' : 'income')) ?? lists.accounts[0]!).id, taxCode: one.taxed ? lists.taxCodes.find((x) => x.rateBp === (one.rateBp ?? 2000))!.id : null })) }));
        }
        const state = ok(await owner.get<{ company: Record<string, unknown> }>('/api/v1/books')).company;
        for (const question of (state['questions'] ?? []) as { question: string; options?: string[]; about: string | null }[]) ok(await owner.put(`${at}/answers/${question.question}`, { answer: question.options?.includes('yes') === false ? question.options[0]! : 'yes', about: question.about }));
        for (const rule of (state['rules'] ?? state['switches'] ?? []) as { rule: string }[]) ok(await owner.put(`${at}/switches/${rule.rule}`, { gear: 'self', sinceDay: isoDay(NOON) }));

        const proof = await until(async () => {
          const now = ok(await owner.get<Proof>(`${at}/proof?from=${isoDay(NOON)}&to=${isoDay(NOON + 2 * DAY)}`));
          return now.equal && now.apps.length > 0 ? now : undefined;
        }, 'the books to agree', 700_000).catch(async (error: unknown) => {
          throw new Error(`${String(error)}\n${JSON.stringify(ok(await owner.get(`${at}/proof?from=${isoDay(NOON)}&to=${isoDay(NOON + 2 * DAY)}`))).slice(0, 5000)}\n${JSON.stringify(ok(await owner.get(`${at}/entries?list=needs-you&limit=50`))).slice(0, 3000)}`);
        });
        expect(proof.undated.count).toBe(0);
        expect(proof.apps.map((one) => [one.app, one.equal, one.orders])).toEqual([['Point of Sale', true, 8]]);
        // By hand: 26.64 + 16.97 (its tip 3.35) + 35.04 + 28.54 (25.00 of it a card) + 16.02 paid anew + 12.02 kept of 16.02, and the day after 32.04 + 11.99 − 3.54 back − 0.75 short.
        const { entries } = ok(await owner.get<{ entries: Entry[] }>(`${at}/entries?list=sent&limit=50`));
        expect(entries.map((one) => [one.kind, one.day, one.total, one.tax]).sort()).toEqual([
          ['takings', isoDay(NOON), 13523, 1731],
          ['takings', isoDay(NOON + DAY), 3974, 675],
        ]);
      }, 900_000);
    });
  });
});
