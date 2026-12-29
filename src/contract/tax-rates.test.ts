/**
 * SEVERAL TAX RATES ON ONE TICKET, ON EVERY ENGINE.
 *
 * A café sells drinks at 19 % and food at 7 %, a coffee to take away at 7 %
 * too. Adminium works out net and tax rate by rate; the till's estimate
 * (`estimate` in state/calc.ts) and its refund arithmetic (`refundRates` in
 * state/tax.ts) are held against it, cent for cent: by hand on a few tickets,
 * and on two hundred made-up ones. Then what a cashier may not type, what a
 * change in Settings leaves alone, a "2 for 1" given back in two steps, and
 * what the books get of a ticket at two rates.
 */
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { estimate, type EstimateLine } from '../state/calc';
import { RATE_NOS, ratesOfRow, refundRates, taxOfRow, type RateNo, type TaxSettings } from '../state/tax';
import { openBooks } from './booksDesk';
import { ENGINES, missing, until, type Caller, type Engine } from './harness';
import { cents, standUp, type Row, type Stand } from './stand';
import { openTill } from './till';

const why = missing();
if (why !== null && process.env['ADMINIUM_REQUIRE_CONTRACT'] === '1') throw new Error(`the contract must run here, and cannot: ${why}`);
const PORT = Number(process.env['CONTRACT_PORT'] ?? 4931) + 84;
const DAY = 86_400_000;
const NOON = Math.floor(Date.now() / DAY) * DAY - 5 * DAY + 12 * 3_600_000;

type Doors = ReturnType<Stand['as']>;
type Three = [number, number, number];
const three = (row: Row, what: string): Three => RATE_NOS.map((no) => cents(row[`${what}_${String(no)}`] ?? 0)) as Three;
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);
/** The same numbers on every run and every engine. */
const dice = (seed: number) => () => {
  seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
  return seed / 2_147_483_648;
};

describe.skipIf(why !== null)(`tax by rate on a built Adminium${why === null ? '' : ` — skipped: ${why}`}`, () => {
  ENGINES.forEach(([engine, available]) => {
    describe.skipIf(!available)(`on ${engine}`, () => {
      let s: Stand;
      let person: unknown;
      let settings: unknown;
      let cashier: Doors;
      let manager: Doors;
      let owner: Doors;
      let cashierCaller: Caller;
      let food: unknown;
      const menu: Record<string, Row> = {};

      /** The receipt Invoices & Receipts draws and emails: its figures. */
      const drawn = async (id: unknown) => {
        const reply = await s.staff.post<{ printUrl: string; document: { subject: { fields: Record<string, number> } } }>('/api/v1/apps/pos/documents/render', { kind: 'receipt', ref: 'tickets', pk: { id } });
        expect([200, 201], JSON.stringify(reply.body).slice(0, 400)).toContain(reply.status);
        const { subtotal, tax, total } = reply.body.document.subject.fields;
        return { figures: [subtotal, tax, total], page: (await s.staff.get(reply.body.printUrl)).bytes.toString('utf8') };
      };
      const shop = async (addOns: string[]) => {
        s = await standUp(engine as Engine, PORT, `pos_tax_${addOns[0]!}_${engine}`, { addOns, now: NOON });
        cashierCaller = await s.member('cashier', 'Maya Ortiz');
        cashier = s.as(cashierCaller);
        manager = s.as(await s.member('manager', 'Tom Reyes'));
        owner = s.as(await s.member('owner', 'Ada Lind'));
        settings = (await owner.insert('settings', { venue_name: 'Café Morgenrot', tax_rate_bp: 1900 }))['id'];
        person = (await manager.insert('staff', { name: 'Maya Ortiz', active: true }))['id'];
        food = (await manager.insert('menu_categories', { name: 'Food' }))['id'];
        const drinks = (await manager.insert('menu_categories', { name: 'Drinks' }))['id'];
        for (const [name, price, category] of [['Stew', 13.35, food], ['Croissant', 3.8, food], ['Lemonade', 4.2, drinks], ['Latte', 4.9, drinks]] as const) menu[name] = await manager.insert('menu_items', { name, price, category_id: category, available: true });
      };
      beforeAll(() => shop(['invoices']), 600_000);
      afterAll(async () => {
        vi.unstubAllEnvs();
        await s?.server.stop();
      });

      const open = async (as: Doors, lines: readonly (readonly [string, number, Row?])[], over: Row = {}): Promise<unknown> => {
        const id = (await as.insert('tickets', { guests: 1, status: 'open', staff_id: person, ...over }))['id'];
        for (const [name, qty, more] of lines) await as.insert('ticket_items', { ticket_id: id, menu_item_id: menu[name]!['id'], name, qty, unit_price: menu[name]!['price'], ...more });
        return id;
      };
      const linesOf = async (id: unknown) => (await s.rows('ticket_items')).filter((row) => String(row['ticket_id']) === String(id));
      const pay = async (id: unknown, at = NOON): Promise<Row> => {
        const due = cents((await cashier.one('tickets', id))['due']) / 100;
        if (due > 0) await cashier.insert('payments', { id: randomUUID(), ticket_id: id, method: 'cash', amount: due, staff_id: person });
        return cashier.update('tickets', id, { status: 'paid', closed_at: new Date(at).toISOString(), tip: 0 });
      };
      const paymentOf = async (id: unknown) => (await s.rows('payments')).find((row) => String(row['ticket_id']) === String(id))!['id'];
      const giveBack = async (id: unknown, lines: { line: unknown; qty: number }[]) =>
        cashier.insert('refunds', { id: randomUUID(), ticket_id: id, method: 'cash', payment_id: await paymentOf(id), reason: 'Quality', staff_id: person }, { refund_items: lines.map((one) => ({ id: randomUUID(), ticket_item_id: one.line, qty: one.qty })) });
      /** The rates add up to the ticket, always. */
      const adds = (row: Row) => {
        expect(sum(three(row, 'tax')), 'the tax of the rates').toBe(cents(row['tax']));
        expect(sum(three(row, 'net')) + (row['tax_mode'] === 'included' ? cents(row['tax']) : 0), 'the net of the rates').toBe(cents(row['net']));
      };

      it('one rate: figures as they always were, and all of it at the first', async () => {
        const row = await cashier.one('tickets', await open(cashier, [['Stew', 1], ['Lemonade', 2]]));
        expect([cents(row['net']), cents(row['tax']), cents(row['total'])]).toEqual([2175, 413, 2588]);
        expect([three(row, 'net'), three(row, 'tax')]).toEqual([[2175, 0, 0], [413, 0, 0]]);
        const paid = await pay(row['id']);
        const [stew] = await linesOf(paid['id']);
        const refund = await giveBack(row['id'], [{ line: stew!['id'], qty: 1 }]);
        expect([cents(refund['amount']), cents(refund['tax']), three(refund, 'net'), three(refund, 'tax')]).toEqual([1588, 253, [1335, 0, 0], [253, 0, 0]]);
      }, 120_000);

      it('the manager fills in 7 % and puts food on it: the next ticket is taxed by rate, an open one stays as it was opened', async () => {
        const before = await open(cashier, [['Lemonade', 1]]);
        await manager.update('settings', settings, { tax_rate_2_bp: 700 });
        await manager.update('menu_categories', food, { tax_class: 'rate_2' });
        await manager.update('menu_items', menu['Latte']!['id'], { tax_class_away: 'rate_2' });
        // The ticket from before has no second rate: food rung up on it now is taxed at the first.
        await cashier.insert('ticket_items', { ticket_id: before, menu_item_id: menu['Stew']!['id'], name: 'Stew', qty: 1, unit_price: 13.35 });
        const old = await cashier.one('tickets', before);
        expect([three(old, 'net'), three(old, 'tax')]).toEqual([[1755, 0, 0], [333, 0, 0]]);

        // Stew 13.35 + Croissant 2 × 3.80 at 7 %, Lemonade 2 × 4.20 + Latte 4.90 at 19 %.
        const id = await open(cashier, [['Stew', 1], ['Croissant', 2], ['Lemonade', 2], ['Latte', 1]]);
        const row = await cashier.one('tickets', id);
        expect([three(row, 'net'), three(row, 'tax')]).toEqual([[1330, 2095, 0], [253, 147, 0]]);
        expect([cents(row['subtotal']), cents(row['tax']), cents(row['total'])]).toEqual([3425, 400, 3825]);
        const lines = await linesOf(id);
        expect(lines.map((line) => [line['name'], Number(line['tax_rate'])])).toEqual([['Stew', 7], ['Croissant', 7], ['Lemonade', 19], ['Latte', 19]]);

        // The coffee goes out of the door: 7 %. And stays after all.
        const latte = lines.find((line) => line['name'] === 'Latte')!['id'];
        await cashier.update('ticket_items', latte, { takeaway: true });
        const away = await cashier.one('tickets', id);
        expect([three(away, 'net'), three(away, 'tax')]).toEqual([[840, 2585, 0], [160, 181, 0]]);
        await cashier.update('ticket_items', latte, { takeaway: false });
        expect(three(await cashier.one('tickets', id), 'tax')).toEqual([253, 147, 0]);

        // Ten percent off the whole ticket: each rate bears its part by what was sold at it.
        const off = await cashier.update('tickets', id, { discount_kind: 'percent', discount_value: 10 });
        expect([cents(off['own_discount']), three(off, 'net'), three(off, 'tax'), cents(off['total'])]).toEqual([343, [1197, 1885, 0], [227, 132, 0], 3441]);
        adds(off);
        // On the house: nothing at any rate.
        const comp = await manager.update('tickets', id, { discount_kind: 'comp', discount_value: null });
        expect([three(comp, 'net'), three(comp, 'tax'), cents(comp['total'])]).toEqual([[0, 0, 0], [0, 0, 0], 0]);
      }, 180_000);

      it('a gift card sold on such a ticket is at no rate', async () => {
        const card = (await cashier.insert('gift_cards', { status: 'inactive' }))['id'];
        const id = await open(cashier, [['Stew', 1], ['Lemonade', 1]]);
        await cashier.insert('ticket_items', { ticket_id: id, gift_card_id: card, name: 'Gift card', qty: 1, unit_price: 25 });
        const row = await cashier.one('tickets', id);
        expect([three(row, 'net'), three(row, 'tax'), cents(row['total'])]).toEqual([[420, 1335, 0], [80, 93, 0], 4428]);
        expect((await linesOf(id)).find((line) => line['name'] === 'Gift card')!['tax_rate'] ?? null).toBeNull();
      }, 60_000);

      it('prices that contain the tax: the guest pays the menu’s numbers, and the tax is taken out of them', async () => {
        const before = await open(cashier, [['Stew', 1]]);
        await manager.update('settings', settings, { tax_mode: 'included' });
        expect(cents((await cashier.one('tickets', before))['total'])).toBe(1428);
        const id = await open(cashier, [['Stew', 1], ['Croissant', 2], ['Lemonade', 2], ['Latte', 1]]);
        const row = await cashier.one('tickets', id);
        // 20.95 × 7 / 107 = 1.37, 13.30 × 19 / 119 = 2.12.
        expect([cents(row['total']), three(row, 'net'), three(row, 'tax')]).toEqual([3425, [1118, 1958, 0], [212, 137, 0]]);
        const paid = await pay(id);
        expect(cents(paid['charged'])).toBe(3425);
        // On the drawn receipt the subtotal is without the tax: nothing looks like a reduction.
        const paper = await drawn(id);
        expect(paper.figures).toEqual([3076, 349, 3425]);
        expect(paper.page).not.toMatch(/-\s?\$?3\.49|−\s?\$?3\.49/);
        const lines = await linesOf(id);
        const refund = await giveBack(id, [{ line: lines[0]!['id'], qty: 1 }]);
        expect([cents(refund['amount']), three(refund, 'net'), three(refund, 'tax')]).toEqual([1335, [0, 1248, 0], [0, 87, 0]]);
        await manager.update('settings', settings, { tax_mode: 'added' });
      }, 120_000);

      it('the till itself: rung up, one to take away, paid, printed, found again and given back, all by rate', async () => {
        const till = await openTill(cashierCaller);
        expect(till.s().ticket.items).toEqual([]);
        for (const name of ['Stew', 'Latte', 'Lemonade']) till.s().tapTile(String(menu[name]!['id']));
        await till.calm();
        const rates = () => (till.s().ticket.server?.rates ?? []).map((one) => [one.bp, cents(one.net), cents(one.tax)]);
        expect(rates()).toEqual([[1900, 910, 173], [700, 1335, 93]]);
        till.s().setLineAway(till.s().ticket.items.find((x) => x.id === String(menu['Latte']!['id']))!.key, true);
        await till.calm();
        expect(rates()).toEqual([[1900, 420, 80], [700, 1825, 128]]);
        const { sale, id } = await till.pay();
        expect(sale.rates?.map((one) => [one.bp, cents(one.net), cents(one.tax)])).toEqual([[1900, 420, 80], [700, 1825, 128]]);
        expect(sale.items.map((one) => [one.name, one.rateBp])).toEqual([['Stew', 700], ['Latte', 700], ['Lemonade', 1900]]);
        // Found again, as Refund finds it: each line with the rate it was sold at.
        const number = String((await cashier.one('tickets', id))['number']);
        const [found] = await till.past.find(number);
        expect(found!.lines.map((one) => [one.name, one.rateNo])).toEqual([['Stew', 2], ['Latte', 2], ['Lemonade', 1]]);
        till.s().pickRefundSale(found!);
        // All of it is picked to begin with: only the lemonade goes back.
        till.s().toggleRefundLine(0);
        till.s().toggleRefundLine(1);
        const quote = await until(async () => till.s().refundQuote ?? undefined, 'the refund’s figures', 30_000);
        expect([cents(quote.amount), quote.rates?.map((one) => [one.bp, cents(one.net), cents(one.tax)])]).toEqual([500, [[1900, 420, 80]]]);
        // A shift's sums by rate come from Adminium's own figures.
        const day = await till.past.taxes(NOON - DAY);
        expect(day.rates.map((one) => one.bp)).toEqual(expect.arrayContaining([1900, 700]));
      }, 120_000);

      it('a till open since before the owner changed a rate: totals, table and the letters on the paper are Adminium’s', async () => {
        const water = await manager.insert('menu_items', { name: 'Water', price: 2.5, category_id: food, tax_class: 'rate_1', available: true });
        const till = await openTill(cashierCaller);
        await manager.update('menu_items', water['id'], { tax_class: 'rate_2' });
        for (const id of [water['id'], menu['Lemonade']!['id']]) till.s().tapTile(String(id));
        await till.calm();
        const { sale } = await till.pay();
        expect(sale.rates?.map((one) => [one.bp, cents(one.net), cents(one.tax)])).toEqual([[1900, 420, 80], [700, 250, 18]]);
        expect(sale.items.map((one) => [one.name, one.rateBp])).toEqual([['Water', 700], ['Lemonade', 1900]]);
      }, 120_000);

      it('two hundred made-up tickets: the till’s estimate is Adminium’s figure, rate by rate; and what goes back never passes what a rate took', async () => {
        // Adminium answers one person 300 times a minute: several write these, and wait when told to.
        const hands = [manager];
        for (const name of ['Ana Ruiz', 'Ben Cole', 'Cleo Marsh', 'Dirk Voss']) hands.push(s.as(await s.member('manager', name)));
        let turn = 0;
        const patient = async <T,>(ask: (d: Doors) => Promise<T>): Promise<T> => {
          for (let tries = 0; ; tries += 1) {
            turn += 1;
            try {
              return await ask(hands[turn % hands.length]!);
            } catch (error) {
              if (tries > 20 || !String(error).includes('RATE_LIMITED')) throw error;
              await new Promise((resolve) => setTimeout(resolve, 3_000));
            }
          }
        };
        const roll = dice(20_261);
        const pick = <T,>(from: readonly T[]): T => from[Math.floor(roll() * from.length)]!;
        const goods: { id: unknown; price: number; rate: RateNo }[] = [];
        for (let i = 0; i < 24; i += 1) {
          const rate = pick(RATE_NOS);
          const price = Math.round(10 + roll() * 2_990) / 100;
          goods.push({ rate, price, id: (await manager.insert('menu_items', { name: `Thing ${String(i)}`, price, available: true, tax_class: `rate_${String(rate)}` }))['id'] });
        }
        let refunds = 0;
        for (let i = 0; i < 200; i += 1) {
          if (i % 20 === 0) {
            const rates = { tax_rate_bp: pick([1900, 825, 2000, 2550]), tax_rate_2_bp: pick([700, 0, 1050, 510]), tax_rate_3_bp: pick([null, 1300, 260]) };
            await manager.update('settings', settings, { ...rates, tax_mode: i % 40 === 0 ? 'added' : 'included' });
          }
          const mine = Array.from({ length: 1 + Math.floor(roll() * 5) }, () => ({ ...pick(goods), qty: 1 + Math.floor(roll() * 4) }));
          const off = roll() < 0.3 ? null : roll() < 0.6 ? ({ kind: 'percent', value: pick([5, 7.5, 10, 12.5, 33]) } as const) : ({ kind: 'amount', value: Math.round(roll() * 2_000) / 100 } as const);
          const id = (await patient((d) => d.insert('tickets', { guests: 1, status: 'open', staff_id: person, ...(off === null ? {} : { discount_kind: off.kind, discount_value: off.value }) }, { ticket_items: mine.map((one, x) => ({ menu_item_id: one.id, name: `Thing ${String(x)}`, qty: one.qty, unit_price: one.price })) })))['id'];
          const row = await patient((d) => d.one('tickets', id));
          const tax: TaxSettings = taxOfRow(row);
          const e = estimate(mine.map((one): EstimateLine => ({ unit: one.price, qty: one.qty, rate: one.rate })), off === null ? null : { kind: off.kind === 'percent' ? 'pct' : 'amt', value: off.value }, tax);
          const at = `ticket ${String(i)}: ${JSON.stringify({ tax, off, mine: mine.map((one) => [one.price, one.qty, one.rate]) })}`;
          expect([cents(row['tax']), cents(row['total'])], at).toEqual([cents(e.tax), cents(e.total)]);
          expect(ratesOfRow(row), at).toEqual(e.rates);
          adds(row);
          if (i % 5 !== 0 || cents(row['total']) === 0) continue;

          // One in five is paid and goes back piece by piece, until all of it is back.
          const payment = (await patient((d) => d.insert('payments', { id: randomUUID(), ticket_id: id, method: 'cash', amount: cents(row['due']) / 100, staff_id: person })))['id'];
          await patient((d) => d.update('tickets', id, { status: 'paid', closed_at: new Date(NOON).toISOString(), tip: 0 }));
          const kept = await patient((d) => d.rows('ticket_items', `where=${encodeURIComponent(JSON.stringify({ column: 'ticket_id', op: 'eq', value: id }))}`));
          const lines = mine.map((_one, x) => kept.find((line) => line['name'] === `Thing ${String(x)}` && String(line['ticket_id']) === String(id))!['id']);
          const sold = { goods: [0, 0, 0] as Three, net: three(row, 'net'), tax: three(row, 'tax') };
          const noOf = (one: (typeof mine)[number]) => (tax.rates[one.rate - 1] === null ? 1 : one.rate);
          for (const one of mine) sold.goods[noOf(one) - 1]! += Math.round(one.price * 100) * one.qty;
          const left = mine.map((one) => one.qty);
          const before: Three = [0, 0, 0];
          const backNet: Three = [0, 0, 0];
          const backTax: Three = [0, 0, 0];
          let paidBack = 0;
          while (sum(left) > 0) {
            const some = left.map((n) => (roll() < 0.5 ? 0 : Math.ceil(roll() * n)));
            if (sum(some) === 0) continue;
            const back: Three = [0, 0, 0];
            some.forEach((n, x) => (back[noOf(mine[x]!) - 1]! += Math.round(mine[x]!.price * 100) * n));
            const refund = await patient((d) => d.insert('refunds', { id: randomUUID(), ticket_id: id, method: 'cash', payment_id: payment, reason: 'Quality', staff_id: person }, { refund_items: some.flatMap((n, x) => (n === 0 ? [] : [{ id: randomUUID(), ticket_item_id: lines[x], qty: n }])) }));
            refunds += 1;
            const several = [0, 1, 2].filter((x) => sold.net[x]! + sold.tax[x]! > 0).length > 1;
            if (several) {
              const own = refundRates(sold, before, back, paidBack);
              expect([cents(refund['amount']), three(refund, 'net'), three(refund, 'tax')], `${at}, back ${JSON.stringify(some)}`).toEqual([own.amount, own.rates.map((r) => r.net), own.rates.map((r) => r.tax)]);
            }
            expect(sum(three(refund, 'net')) + sum(three(refund, 'tax')), at).toBe(cents(refund['amount']));
            expect(sum(three(refund, 'tax')), at).toBe(cents(refund['tax']));
            paidBack += cents(refund['amount']);
            for (const x of [0, 1, 2]) {
              before[x]! += back[x]!;
              backNet[x]! += three(refund, 'net')[x]!;
              backTax[x]! += three(refund, 'tax')[x]!;
              expect(backNet[x]! + backTax[x]!, `${at}, rate ${String(x + 1)}`).toBeLessThanOrEqual(sold.net[x]! + sold.tax[x]!);
            }
            some.forEach((n, x) => (left[x]! -= n));
          }
          const several = [0, 1, 2].filter((x) => sold.net[x]! + sold.tax[x]! > 0).length > 1;
          expect([paidBack, sum(backTax)], `${at}: all of it back`).toEqual([cents(row['total']), cents(row['tax'])]);
          if (several) expect([paidBack, backNet, backTax], `${at}: all of it back`).toEqual([cents(row['total']), sold.net, sold.tax]);
        }
        expect(refunds).toBeGreaterThan(40);
        await manager.update('settings', settings, { tax_rate_bp: 1900, tax_rate_2_bp: 700, tax_rate_3_bp: null, tax_mode: 'added' });
      }, 1_500_000);

      it('nothing of it is a cashier’s to type: neither the rates, nor the way, nor a sum', async () => {
        /** Refused outright, or saved with the typed value dropped: never kept. */
        const never = async (reply: Awaited<ReturnType<Doors['post']>>, column: string, typed: number | string, ref: string) => {
          if (reply.status >= 400) return;
          const kept = (await s.one(ref, reply.body.data['id']))[column];
          expect([ref, column, kept === typed || (typeof typed === 'number' && Number(kept) === typed)], JSON.stringify(reply.body.data).slice(0, 200)).toEqual([ref, column, false]);
        };
        const id = await open(cashier, [['Stew', 1], ['Lemonade', 1]]);
        const [stew] = await linesOf(id);
        for (const [column, typed] of [['tax_rate_bp', 1], ['tax_rate_2_bp', 1], ['tax_rate_3_bp', 1], ['tax_mode', 'included'], ['net_1', 7.77], ['net_2', 7.77], ['tax_1', 7.77], ['tax_2', 7.77], ['goods_2', 7.77], ['rate_only', 3], ['books_net', 7.77], ['books_tax', 7.77], ['amount_back', 7.77], ['goods_back_1', 7.77]] as const) {
          await never(await cashier.post('tickets', { guests: 1, status: 'open', [column]: typed }), column, typed, 'tickets');
          await never(await cashier.patch('tickets', id, { [column]: typed }), column, typed, 'tickets');
        }
        for (const [column, typed] of [['rate_no', 3], ['tax_rate', 1], ['t_rate_2', 1], ['m_rate', 3], ['rate_asked', 3]] as const) {
          await never(await cashier.post('ticket_items', { ticket_id: id, menu_item_id: menu['Lemonade']!['id'], name: 'Lemonade', qty: 1, unit_price: 4.2, voided_at: new Date(NOON).toISOString(), [column]: typed }), column, typed, 'ticket_items');
          await never(await cashier.patch('ticket_items', stew!['id'], { [column]: typed }), column, typed, 'ticket_items');
        }
        for (const [column, typed] of [['tax_rate_2_bp', 1], ['tax_mode', 'included']] as const) expect((await cashier.patch('settings', settings, { [column]: typed })).status, column).toBeGreaterThanOrEqual(400);
        expect((await cashier.patch('menu_items', menu['Stew']!['id'], { tax_class: 'rate_1' })).status).toBeGreaterThanOrEqual(400);
        expect((await cashier.patch('menu_categories', food, { tax_class: 'rate_1' })).status).toBeGreaterThanOrEqual(400);
        const row = await cashier.one('tickets', id);
        expect([three(row, 'net'), three(row, 'tax')]).toEqual([[420, 1335, 0], [80, 93, 0]]);

        await pay(id);
        // Everything a refund says of its rates is worked out: from a request that types all of it, nothing stays.
        const typed = Object.fromEntries(['net_1', 'net_2', 'tax_1', 'tax_2', 't_back_1', 't_amount_back', 't_tax_back', 't_net_2', 'was_1', 'is_1', 'own_total', 'must_name', 't_money'].map((column) => [column, 7.77]));
        const refund = await cashier.post('refunds', { id: randomUUID(), ticket_id: id, method: 'cash', payment_id: await paymentOf(id), staff_id: person, t_only: 1, ...typed }, { refund_items: [{ id: randomUUID(), ticket_item_id: stew!['id'], qty: 1, rate_no: 1 }] });
        if (refund.status < 400) expect([cents(refund.body.data['amount']), three(refund.body.data, 'net'), three(refund.body.data, 'tax')]).toEqual([1428, [0, 1335, 0], [0, 93, 0]]);
      }, 240_000);

      it('an item moved to another category is taxed as sold there from the next line on; what is on a ticket stays', async () => {
        const id = await open(cashier, [['Lemonade', 1]]);
        await manager.update('menu_items', menu['Lemonade']!['id'], { category_id: food });
        await cashier.insert('ticket_items', { ticket_id: id, menu_item_id: menu['Lemonade']!['id'], name: 'Lemonade', qty: 1, unit_price: 4.2 });
        expect(three(await cashier.one('tickets', id), 'net')).toEqual([420, 420, 0]);
        // Its own rate wins over its category's.
        await manager.update('menu_items', menu['Lemonade']!['id'], { tax_class: 'rate_1' });
        await cashier.insert('ticket_items', { ticket_id: id, menu_item_id: menu['Lemonade']!['id'], name: 'Lemonade', qty: 1, unit_price: 4.2 });
        expect(three(await cashier.one('tickets', id), 'net')).toEqual([840, 420, 0]);
      }, 60_000);

      it('the books take each rate of a ticket at its own, also with a gift card on it, when only the food comes back, and where prices contain the tax', async () => {
        // A day of its own, with three tickets; the day after it the food of one of them comes back; the third day's prices contain the tax.
        const day = NOON + DAY;
        await s.server.setClock(day);
        const mixed = await open(cashier, [['Stew', 1], ['Latte', 1]]);
        const card = (await cashier.insert('gift_cards', { status: 'inactive' }))['id'];
        await cashier.insert('ticket_items', { ticket_id: mixed, gift_card_id: card, name: 'Gift card', qty: 1, unit_price: 25 });
        for (const id of [await open(cashier, [['Stew', 1]]), await open(cashier, [['Latte', 2]]), mixed]) await pay(id, day);
        const row = await s.one('tickets', mixed);
        expect(RATE_NOS.map((no) => Number(row[`books_rate_${String(no)}`]))).toEqual([19, 7, 0]);

        const after = day + DAY;
        await s.server.setClock(after);
        await pay(await open(cashier, [['Latte', 2]]), after);
        const back = await giveBack(mixed, [{ line: (await linesOf(mixed)).find((one) => one['name'] === 'Stew')!['id'], qty: 1 }]);
        expect([three(back, 'net'), three(back, 'tax')]).toEqual([[0, 1335, 0], [0, 93, 0]]);

        const third = after + DAY;
        await s.server.setClock(third);
        await owner.update('settings', settings, { tax_mode: 'included' });
        await pay(await open(cashier, [['Stew', 1], ['Latte', 1]]), third);

        await s.server.setClock(NOON + 4 * DAY);
        const books = await openBooks(s, 'Acme GmbH', day);
        const sent = await until(async () => {
          const now = await Promise.all([day, after, third].map((when) => books.on('sent', when)));
          return now.every((one) => one.length === 1) ? now.map(([one]) => one!) : undefined;
        }, 'the three days to be sent', 700_000).catch(async (error: unknown) => {
          throw new Error(`${String(error)}\n${await books.said(day, third)}`);
        });
        const figures = await Promise.all(sent.map(async (one) => (await books.sides(one.id)).sales));
        expect(figures).toEqual([
          { 'sales.1900': [490 + 980, 93 + 186], 'sales.700': [1335 + 1335, 93 + 93] },
          { 'sales.1900': [980, 186], 'sales.700': [-1335, -93] },
          { 'sales.1900': [412, 78], 'sales.700': [1248, 87] },
        ]);
        expect((await books.proof(day, third)).equal).toBe(true);
      }, 1_500_000);

      it('a rate typed as 7 is refused in the reader\u2019s language, and 0, 700 and an empty one are taken', async () => {
        for (const column of ['tax_rate_bp', 'tax_rate_2_bp', 'tax_rate_3_bp']) {
          for (const typed of [1, 7, 19, 99]) await expect(owner.update('settings', settings, { [column]: typed }), `${column} ${String(typed)}`).rejects.toThrow('Write the rate in hundredths of a percent: 7% is 700.');
          for (const typed of [0, 100, 700]) expect(Number((await owner.update('settings', settings, { [column]: typed }))[column])).toBe(typed);
        }
        expect((await owner.update('settings', settings, { tax_rate_3_bp: null }))['tax_rate_3_bp']).toBeNull();
      }, 120_000);

      it('two for the price of one across both rates, given back in two steps: no rate gives back more than it took', async () => {
        await s.server.stop();
        await shop(['offers']);
        await manager.update('settings', settings, { tax_rate_2_bp: 700 });
        await manager.update('menu_categories', food, { tax_class: 'rate_2' });
        const offer = await s.insert('offers_offers', { name: 'Pair', public_name: { 'en-US': 'Two, the cheaper on us' }, gives: 'bonus_item', buy_qty: 2, bonus_qty: 1, trigger: 'automatic', applies_to: 'lines', starts_on: '2026-01-01' });
        for (const name of ['Croissant', 'Lemonade']) await s.insert('offers_offer_targets', { offer_id: offer['id'], kind: 'item', source_table: 'pos:menu_items', source_row: String(menu[name]!['id']), label: name });
        await s.update('offers_offers', offer['id'], { status: 'active' });
        // Both ways round, and with something else beside the pair.
        for (const [lines, order] of [[[['Lemonade', 1], ['Croissant', 1]], [0, 1]], [[['Lemonade', 1], ['Croissant', 1]], [1, 0]], [[['Lemonade', 2], ['Croissant', 2], ['Stew', 1]], [2, 0, 1]], [[['Lemonade', 2], ['Croissant', 2], ['Latte', 1]], [0, 2, 1]]] as [[string, number][], number[]][]) {
          const id = await open(cashier, lines);
          const row = await cashier.one('tickets', id);
          adds(row);
          expect(cents(row['discount']), JSON.stringify(lines)).toBeGreaterThan(0);
          await pay(id);
          const made = await linesOf(id);
          const took = RATE_NOS.map((no) => three(row, 'net')[no - 1]! + three(row, 'tax')[no - 1]!);
          const back: Three = [0, 0, 0];
          const tax: Three = [0, 0, 0];
          for (const x of order) {
            const refund = await giveBack(id, [{ line: made[x]!['id'], qty: Number(made[x]!['qty']) }]);
            const said = JSON.stringify({ lines, order, x, took, refund });
            expect(sum(three(refund, 'net')) + sum(three(refund, 'tax')), said).toBe(cents(refund['amount']));
            expect(sum(three(refund, 'tax')), said).toBe(cents(refund['tax']));
            for (const at of [0, 1, 2]) {
              back[at]! += three(refund, 'net')[at]! + three(refund, 'tax')[at]!;
              tax[at]! += three(refund, 'tax')[at]!;
              expect(back[at]!, said).toBeLessThanOrEqual(took[at]!);
              expect(back[at]!, said).toBeGreaterThanOrEqual(0);
            }
          }
          expect([back, tax], JSON.stringify({ lines, order })).toEqual([took, three(row, 'tax')]);
        }
      }, 900_000);

      it('a gift card of Offers on the ticket: its money does not go back, Refund does not offer it, and the goods go back at their rates', async () => {
        const sums = (row: Row) => [cents(row['amount']), cents(row['tax']), three(row, 'net'), three(row, 'tax')];
        const sell = async (goods: string[]) => {
          const card = (await s.insert('offers_gift_cards', { kind: 'card' }))['id'];
          const id = await open(cashier, goods.map((name) => [name, 1]));
          await cashier.insert('ticket_items', { ticket_id: id, card_id: card, name: 'Gift card', qty: 1, unit_price: 25 });
          await pay(id);
          const lines = await linesOf(id);
          return { id, line: (name: string) => ({ line: lines.find((one) => one['name'] === name)!['id'], qty: 1 }) };
        };
        const stew = [0, 1335, 0];
        const latte = [490, 0, 0];
        const refusedCard = (run: Promise<Row>) => expect(run).rejects.toThrow(/"ticket_item_id":\{"code":"not-allowed"\}/);
        // The card alone, with one of the goods, with everything, and with goods at one rate: never. The goods go back at their own rates, as if it were not there.
        const first = await sell(['Stew', 'Latte']);
        await refusedCard(giveBack(first.id, [first.line('Gift card')]));
        await refusedCard(giveBack(first.id, [first.line('Gift card'), first.line('Stew')]));
        await refusedCard(giveBack(first.id, ['Stew', 'Latte', 'Gift card'].map(first.line)));
        expect(sums(await giveBack(first.id, [first.line('Stew')]))).toEqual([1428, 93, stew, [0, 93, 0]]);
        expect(sums(await giveBack(first.id, [first.line('Latte')]))).toEqual([583, 93, latte, [93, 0, 0]]);
        const second = await sell(['Stew', 'Latte']);
        expect(sums(await giveBack(second.id, ['Stew', 'Latte'].map(second.line)))).toEqual([2011, 186, [490, 1335, 0], [93, 93, 0]]);
        const one = await sell(['Stew']);
        await refusedCard(giveBack(one.id, [one.line('Gift card')]));
        expect(sums(await giveBack(one.id, [one.line('Stew')]))).toEqual([1428, 93, stew, [0, 93, 0]]);

        const till = await openTill(cashierCaller);
        const [found] = await till.past.find(String((await cashier.one('tickets', (await sell(['Stew'])).id))['number']));
        till.s().pickRefundSale(found!);
        expect(found!.lines.map((line, i) => [line.name, line.giftCard === true, till.s().refundSel.includes(i)])).toEqual([['Stew', false, true], ['Gift card', true, false]]);
      }, 300_000);
    });
  });
});
