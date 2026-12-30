/**
 * A CARD CHARGE WHOSE ANSWER NEVER CAME, AT THE TILL, ON EVERY ENGINE.
 *
 * The amount is on the reader, the payment service's answer is lost, and
 * asking again is refused: nobody knows whether the card was charged. Adminium
 * says so, and puts no other charge of that ticket on a reader until somebody
 * marked it as checked. As a cashier and as a manager:
 *
 *   - the till says it, also after a reload, and takes no money another way
 *     before the cashier confirmed;
 *   - marked as checked, the ticket is charged and closed as any other;
 *   - confirmed, it is closed in cash;
 *   - a payment that turns up late closes the ticket, on whichever till;
 *   - one written down by hand counts, before anything is offered again;
 *   - an amount still on the reader is shown again after a reload, and taken
 *     off before the money is taken another way;
 *   - when the line drops during that, it comes off once the line is back,
 *     also after the ticket was closed: the next guest pays by card, and no
 *     card pays the closed ticket;
 *   - an earlier part payment is not the late one, and a merged ticket brings
 *     what is known along.
 *
 * Every step at the till is its own code (`openTill`). Skipped where the
 * Adminium under test has no word for such a charge.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { ADMINIUM_REPO, ENGINES, missing, ok, until, type Caller, type Engine } from './harness';
import { pairReader, tap, till as doorsOf } from './service';
import { cents, standUp, type Row, type Stand } from './stand';
import { openTill, type Till } from './till';

const why = missing();
if (why !== null && process.env['ADMINIUM_REQUIRE_CONTRACT'] === '1') throw new Error(`the contract must run here, and cannot: ${why}`);
const PORT = Number(process.env['CONTRACT_PORT'] ?? 4931) + 240;

/** Whether this Adminium tells a till of a charge without an answer. */
const says = (word: string): boolean => {
  if (why !== null) return false;
  try {
    return readFileSync(join(ADMINIUM_REPO, 'apps', 'server', 'dist', 'payments', 'reader-charges.js'), 'utf8').includes(word);
  } catch {
    return false;
  }
};
const told = says("'unanswered'");
/** Whether it tells the mark as well. */
const marks = says('checked: true');

describe.skipIf(why !== null || !told)(`a card charge without an answer${why === null ? (told ? '' : ' — skipped: this Adminium does not tell a till of one') : ` — skipped: ${why}`}`, () => {
  ENGINES.forEach(([engine, available]) => {
    describe.skipIf(!available)(`on ${engine}`, () => {
      let s: Stand;
      let mug: Row;
      let readerId: string;
      const who: Record<string, Caller> = {};
      /** What each till keeps on its device. */
      const device = () => {
        const kept = new Map<string, string>();
        return { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
      };
      const counter = async (path: string, body: Row = {}) => {
        const res = await fetch(`${s.server.reader}${path}`, { method: 'POST', body: JSON.stringify(body) });
        if (!res.ok) throw new Error(`the counter: ${String(res.status)} ${await res.text()}`);
      };
      /** A mug on a new ticket, rung up by the payment manager who is rehearsing: a test payment may land there. */
      const ticket = async () => {
        const id = (await s.insert('tickets', { guests: 1, status: 'open' }))['id'];
        await s.insert('ticket_items', { ticket_id: id, menu_item_id: mug['id'], name: 'Mug', qty: 1, unit_price: 14 });
        return id;
      };
      /** The till opened anew on that device, with the ticket left on the register. */
      const open = async (caller: Caller, kept: ReturnType<typeof device>, id: unknown): Promise<Till> => {
        vi.stubGlobal('localStorage', kept);
        const till = await openTill(caller, { takeUp: true });
        const { config } = await doorsOf(caller);
        // The demo reader is a test reader, which a till offers to the payment manager alone: here to whoever stands at it.
        till.usePos.setState({ mode: 'retail', payments: { ...(config.payments as object), test: true } as never, readerId });
        await till.s().loadReaders();
        await till.s().refreshTicket();
        await till.calm('the ticket on the register');
        expect(String(till.key(till.s().ticket.rid!))).toBe(String(id));
        till.s().openPay();
        return till;
      };
      const failed = (till: Till) => (error: unknown) => {
        throw new Error(`${String(error)}; charge: ${JSON.stringify(till.s().charge)}; unsure: ${JSON.stringify(till.s().unsure)}; said: ${till.said.slice(-3).join(' | ')}\n${till.refusals.slice(-3).join('\n')}`);
      };
      const unsure = (till: Till) => until(async () => till.s().unsure ?? undefined, 'the till to say that nobody knows', 90_000).catch(failed(till));
      const closed = (till: Till) => until(async () => (till.s().view === 'complete' ? till.s().lastSale! : undefined), 'the sale to close', 90_000).catch(failed(till));
      const payments = async (id: unknown) => (await s.rows('payments')).filter((row) => String(row['ticket_id']) === String(id));
      const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
      const onReader = (till: Till) => until(async () => (till.s().charge?.phase === 'on_reader' ? true : undefined), 'the amount on the reader', 60_000).catch(failed(till));
      /** The charge this device keeps for that ticket. */
      const attemptOf = (kept: ReturnType<typeof device>, id: unknown) => (JSON.parse(kept.getItem('pos-charges')!) as Record<string, { attemptId: string }>)[String(id)]!.attemptId;
      /** Charged on the reader; the answer is lost, and the next try is refused. */
      const noAnswer = async (till: Till) => {
        await counter('/answers', { next: ['lost', 'refused'] });
        till.s().onCharge();
        await unsure(till);
        expect(till.s().charge).toBeNull();
      };

      beforeAll(async () => {
        s = await standUp(engine as Engine, PORT, `pos_unanswered_${engine}`, { reader: true });
        await s.insert('settings', { venue_name: 'Daybreak Goods', tax_rate_bp: 825 });
        const shelf = await s.insert('menu_categories', { name: 'Homeware' });
        mug = await s.insert('menu_items', { name: 'Mug', price: 14, category_id: shelf['id'], available: true });
        who['cashier'] = await s.member('cashier', 'Noah Lind');
        who['manager'] = await s.member('manager', 'Priya Nair');
        readerId = (await pairReader(s, (await doorsOf(who['cashier'])).pay)).id;
      }, 600_000);
      afterAll(async () => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
        await s?.server.stop();
      });

      (['cashier', 'manager'] as const).forEach((role) => {
        it(`as a ${role}: said, known after a reload, and charged again only once it was marked as checked`, async () => {
          const kept = device();
          const id = await ticket();
          let till = await open(who[role]!, kept, id);
          await noAnswer(till);
          const attempt = attemptOf(kept, id);
          // Cash is asked about first; No leaves everything as it was.
          till.s().setMethod('cash');
          expect([till.s().payMethod, till.s().unsureWay]).toEqual(['card', 'cash']);
          till.s().payAnyway(false);

          // The page is loaded anew: the till still knows.
          till.usePos.setState({ view: 'register' });
          till = await open(who[role]!, kept, id);
          await unsure(till);

          // Nobody looked yet: Adminium puts nothing on the reader.
          till.s().chargeChecked();
          await until(async () => (till.s().unsure?.notYet === true ? true : undefined), 'Adminium to say not yet', 60_000).catch(failed(till));
          expect(await payments(id)).toEqual([]);
          // Neither may this person mark it: that is for whoever manages payments.
          expect((await who[role]!.post(`/api/v1/payments/activity/attempts/${attempt}/check`, { note: 'Looked' })).status).toBe(403);

          // They look: the guest's card was declined. Then it is marked, and charged.
          await tap(s.server.reader, 'declined');
          ok(await s.staff.post(`/api/v1/payments/activity/attempts/${attempt}/check`, { note: 'Declined at the payment service' }), 204);
          // An Adminium that tells the mark takes the notice away by itself: then it is the usual button.
          if (till.s().unsure === null) till.s().onCharge();
          else till.s().chargeChecked();
          await until(async () => (till.s().charge?.phase === 'on_reader' ? true : undefined), 'the amount on the reader', 60_000).catch(failed(till));
          expect(till.s().unsure).toBeNull();
          await tap(s.server.reader, 'succeeds', '2.00');
          const sale = await closed(till);
          expect(sale.splits.map((one) => [one.via, cents(one.amount), one.last4])).toEqual([['reader', 1716, '4242']]);
          expect((await payments(id)).map((row) => [row['method'], cents(row['amount'])])).toEqual([['online', 1516]]);
          await till.saved();
          expect((await s.one('tickets', id))['status']).toBe('paid');
          expect(kept.getItem('pos-charges')).toBeNull();
        }, 300_000);

        it(`as a ${role}: taken in cash once confirmed`, async () => {
          const kept = device();
          const id = await ticket();
          const till = await open(who[role]!, kept, id);
          await noAnswer(till);
          till.s().setMethod('cash');
          till.s().payAnyway(true);
          till.s().cashPreset(20);
          till.s().onCharge();
          await closed(till);
          await till.saved();
          expect((await payments(id)).map((row) => [row['method'], cents(row['amount'])])).toEqual([['cash', 1516]]);
          expect((await s.one('tickets', id))['status']).toBe('paid');
          expect(kept.getItem('pos-charges')).toBeNull();
          await tap(s.server.reader, 'declined');
        }, 300_000);
      });

      it('a payment that turns up late closes the ticket, on a till that never sent it too', async () => {
        const kept = device();
        const id = await ticket();
        // The first till's charge hangs: its answer does not come. The next try, a minute later, is refused.
        const first = await open(who['cashier']!, kept, id);
        await counter('/answers', { next: ['held', 'refused'] });
        first.s().onCharge();
        await until(async () => (first.s().charge?.phase === 'sending' ? true : undefined), 'the charge to be sent');
        await until(async () => {
          const { data } = ok(await s.staff.get<{ data: { rows: { flag: { code: string } | null }[] } }>('/api/v1/payments/activity'));
          return data.rows[0]?.flag?.code === 'reader-unanswered' ? true : undefined;
        }, 'Adminium to say that nobody knows', 150_000);

        // Another till has the ticket by now: Adminium tells it when it charges.
        first.usePos.setState({ view: 'register', charge: null });
        const second = await open(who['manager']!, device(), id);
        second.s().onCharge();
        await unsure(second);
        expect(second.s().unsure?.anyway).toBe(false);

        // The card had been charged, and the answer comes after all.
        await tap(s.server.reader, 'succeeds', '1.00');
        await counter('/release');
        const sale = await closed(second);
        expect(sale.splits.map((one) => [one.via, cents(one.amount), one.last4])).toEqual([['reader', 1616, '4242']]);
        expect((await payments(id)).map((row) => [row['method'], cents(row['amount'])])).toEqual([['online', 1516]]);
        await second.saved();
        expect((await s.one('tickets', id))['status']).toBe('paid');
      }, 420_000);

      it('still on the reader when the page is loaded anew: shown again, and taken off before cash is taken', async () => {
        const kept = device();
        const id = await ticket();
        let till = await open(who['cashier']!, kept, id);
        till.s().onCharge();
        await onReader(till);
        till.usePos.setState({ view: 'register' });
        till = await open(who['cashier']!, kept, id);
        expect(till.s().charge).toMatchObject({ again: true });
        await onReader(till);
        till.s().setMethod('cash');
        expect([till.s().payMethod, till.s().unsureWay]).toEqual(['card', 'cash']);
        till.s().payAnyway(true);
        await until(async () => (till.s().payMethod === 'cash' ? true : undefined), 'cash', 60_000).catch(failed(till));
        till.s().cashPreset(20);
        till.s().onCharge();
        await closed(till);
        await till.saved();
        // Nothing is on the reader any more to be paid a second time.
        await tap(s.server.reader, 'succeeds', '0').catch(() => undefined);
        await pause(5_000);
        expect((await payments(id)).map((row) => [row['method'], cents(row['amount'])])).toEqual([['cash', 1516]]);
      }, 300_000);

      it('the line drops while the amount is to come off: cash is taken, it comes off later, and the next guest pays by card', async () => {
        const kept = device();
        const id = await ticket();
        let till = await open(who['cashier']!, kept, id);
        till.s().onCharge();
        await onReader(till);
        till.usePos.setState({ view: 'register' });
        till = await open(who['cashier']!, kept, id);
        await onReader(till);
        till.s().setMethod('cash');
        till.line.up = false;
        till.s().payAnyway(true);
        await until(async () => (till.s().payMethod === 'cash' ? true : undefined), 'cash', 60_000).catch(failed(till));
        // Said while it is there.
        expect(till.s().takeOff.map((one) => [one.ticket, one.state])).toEqual([[String(id), 'on']]);
        till.line.up = true;
        await till.s().refreshTicket();
        till.s().cashPreset(20);
        till.s().onCharge();
        await closed(till);
        await till.saved();
        await until(async () => (till.s().takeOff.length === 0 ? true : undefined), 'the amount to come off', 60_000).catch(failed(till));
        expect(kept.getItem('pos-take-off')).toBeNull();

        const next = await ticket();
        const other = await open(who['cashier']!, kept, next);
        other.s().onCharge();
        await onReader(other);
        await tap(s.server.reader, 'succeeds', '0');
        await closed(other);
        await other.saved();
        const rows = async (ticketId: unknown) => (await payments(ticketId)).map((row) => [row['method'], cents(row['amount'])]);
        expect([await rows(id), await rows(next)]).toEqual([[['cash', 1516]], [['online', 1516]]]);
      }, 300_000);

      it('the page is loaded anew after that, with the line still down: it comes off all the same', async () => {
        const kept = device();
        const id = await ticket();
        let till = await open(who['cashier']!, kept, id);
        till.s().onCharge();
        await onReader(till);
        till.usePos.setState({ view: 'register' });
        till = await open(who['cashier']!, kept, id);
        await onReader(till);
        till.s().setMethod('cash');
        till.line.up = false;
        till.s().payAnyway(true);
        await until(async () => (till.s().payMethod === 'cash' ? true : undefined), 'cash', 60_000).catch(failed(till));
        till.usePos.setState({ view: 'register' });
        expect(JSON.parse(kept.getItem('pos-take-off')!)).toHaveLength(1);
        till = await open(who['cashier']!, kept, id);
        await until(async () => (till.s().takeOff.length === 0 ? true : undefined), 'the amount to come off', 60_000).catch(failed(till));
        await expect(tap(s.server.reader, 'succeeds', '0')).rejects.toThrow();
        expect(await payments(id)).toEqual([]);
      }, 300_000);

      it('a part paid at another till is not taken for the late payment', async () => {
        const one = device();
        const two = device();
        const id = await ticket();
        const second = await open(who['manager']!, two, id);
        second.usePos.setState({ view: 'register' });
        const first = await open(who['cashier']!, one, id);
        first.usePos.setState({ splitMode: 'amount', splitCustom: '5' });
        first.s().onCharge();
        await onReader(first);
        await tap(s.server.reader, 'succeeds', '0');
        await until(async () => (first.s().splits.length === 1 ? true : undefined), 'the part', 60_000).catch(failed(first));
        await first.calm('the figures');
        await noAnswer(first);
        first.usePos.setState({ view: 'register' });

        vi.stubGlobal('localStorage', two);
        await second.s().refreshTicket();
        await second.calm('the figures');
        second.s().openPay();
        second.s().onCharge();
        await unsure(second);
        await pause(15_000);
        expect(second.s().unsure).not.toBeNull();
        second.s().setMethod('cash');
        expect([second.s().payMethod, second.s().unsureWay]).toEqual(['card', 'cash']);
        second.s().payAnyway(true);
        second.s().cashPreset(20);
        second.s().onCharge();
        await closed(second);
        await second.saved();
        expect((await payments(id)).reduce((sum, row) => sum + cents(row['amount']), 0)).toBe(1516);
        await tap(s.server.reader, 'declined').catch(() => undefined);
      }, 300_000);

      it('parked and merged into another ticket: the till still says it, and asks', async () => {
        const kept = device();
        const id = await ticket();
        const till = await open(who['cashier']!, kept, id);
        await noAnswer(till);
        till.usePos.setState({ view: 'register' });
        till.s().hold();
        till.s().tapTile(String(mug['id']));
        await till.calm('the next ticket');
        // Tickets the tests before this one left open are parked here too.
        till.s().doMerge(till.s().held.find((one) => one.rid !== undefined && String(till.key(one.rid)) === String(id))!.number);
        await till.calm('the merge');
        till.s().openPay();
        await unsure(till);
        const into = String(till.key(till.s().ticket.rid!));
        expect(into).not.toBe(String(id));
        expect(Object.keys(JSON.parse(kept.getItem('pos-charges')!) as object)).toEqual([into]);
        till.s().setMethod('cash');
        expect([till.s().payMethod, till.s().unsureWay]).toEqual(['card', 'cash']);
        till.s().payAnyway(false);
        // Not on the reader again while nobody has looked.
        till.s().chargeChecked();
        await until(async () => (till.s().unsure?.notYet === true ? true : undefined), 'not yet', 60_000).catch(failed(till));
        expect(till.s().charge).toBeNull();
        await tap(s.server.reader, 'declined').catch(() => undefined);
      }, 300_000);

      it('written down by hand, then marked as checked: the ticket closes on that payment', async () => {
        const kept = device();
        const id = await ticket();
        const till = await open(who['cashier']!, kept, id);
        await noAnswer(till);
        const attempt = attemptOf(kept, id);
        await s.insert('payments', { ticket_id: id, method: 'card', amount: 15.16, tip: 0 });
        ok(await s.staff.post(`/api/v1/payments/activity/attempts/${attempt}/check`, { note: 'Charged. Written down by hand.' }), 204);
        till.s().chargeChecked();
        const sale = await closed(till);
        expect(sale).toMatchObject({ change: 0, paidAlready: true });
        await till.saved();
        expect((await payments(id)).map((row) => [row['method'], cents(row['amount'])])).toEqual([['card', 1516]]);
        expect((await s.one('tickets', id))['status']).toBe('paid');
        await tap(s.server.reader, 'declined').catch(() => undefined);
      }, 300_000);

      it.skipIf(!marks)('marked as checked, and charged after all: said, and no other way is offered unasked', async () => {
        const kept = device();
        const id = await ticket();
        const till = await open(who['cashier']!, kept, id);
        const unanswered = async () => ok(await s.staff.get<{ data: { rows: { id: string; flag: { code: string } | null }[] } }>('/api/v1/payments/activity')).data.rows.filter((row) => row.flag?.code === 'reader-unanswered');
        const before = (await unanswered()).map((row) => row.id);
        // The answer hangs; the next try, a minute later, is refused. The till waits on.
        await counter('/answers', { next: ['held', 'refused'] });
        till.s().onCharge();
        const { id: attempt } = await until(async () => (await unanswered()).find((row) => !before.includes(row.id)), 'Adminium to say that nobody knows', 150_000);
        ok(await s.staff.post(`/api/v1/payments/activity/attempts/${attempt}/check`, { note: 'Not charged, as far as we see' }), 204);
        // The card had been charged, and the answer comes after all: too late for Adminium to write it down by itself.
        await tap(s.server.reader, 'succeeds', '0');
        await counter('/release');
        await until(async () => (till.s().unsure?.taken === true ? true : undefined), 'the till to say that the card was charged', 90_000).catch(failed(till));
        till.s().setMethod('cash');
        expect([till.s().payMethod, till.s().unsureWay]).toEqual(['card', 'cash']);
        expect(await payments(id)).toEqual([]);
      }, 420_000);
    });
  });
});
