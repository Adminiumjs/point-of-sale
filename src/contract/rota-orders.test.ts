/**
 * STAFF ROTA AND THE TILL, UPDATED IN EITHER ORDER.
 *
 * A shop on 0.3.15 has the Staff rota of 1.0.68, which gives a till its people
 * without their names. Whichever of the two it updates first, the till works
 * on with its own clock in between and offers nothing of the rota, the plan
 * says what is behind, and with both up to date a manager can move the hours.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { appBundle, ENGINES, missing, ok, ROTA_BEFORE, rotaBeforeHere, taggedBundle, until, type Caller, type Engine } from './harness';
import { standUp, upload, type Stand } from './stand';
import { openTill } from './till';

const FROM = '0.3.15';
const why = missing() ?? (rotaBeforeHere() ? null : 'CONTRACT_ROTA_BEFORE is not set (the built add-ons 1.0.68)') ?? (taggedBundle(FROM) === null ? `the tag v${FROM} is not in this clone` : null);
if (why !== null && process.env['ADMINIUM_REQUIRE_CONTRACT'] === '1') throw new Error(`the contract must run here, and cannot: ${why}`);
const PORT = Number(process.env['CONTRACT_PORT'] ?? 4931) + 260;
const HOUR = 3_600_000;

describe.skipIf(why !== null)(`Staff rota 1.0.68 and Point of Sale ${FROM}${why === null ? '' : ` — skipped: ${why}`}`, () => {
  ENGINES.forEach(([engine, available]) => {
    describe.skipIf(!available).each(['the till first', 'the rota first'] as const)(`on ${engine}, %s`, (order) => {
      let s: Stand;
      let who: Record<'cashier' | 'manager', Caller>;
      const till0 = async (role: 'cashier' | 'manager') => openTill(who[role]);
      beforeAll(async () => {
        s = await standUp(engine as Engine, PORT, `pos_orders_${engine}`, { app: taggedBundle(FROM)! });
        who = { cashier: await s.member('cashier', 'Maya Ortiz'), manager: await s.member('manager', 'Tom Reyes') };
      }, 600_000);
      afterAll(async () => {
        await s?.server.stop();
      });

      const ids: Record<string, unknown> = {};
      const states: unknown[] = [];
      const updateTill = async (): Promise<void> => {
        const app = appBundle();
        expect([200, 201]).toContain((await s.staff.post(`/api/v1/apps/upload?expectedSha512=${encodeURIComponent(app.integrity)}`, app.buffer)).status);
        const { plan } = ok(await s.staff.post<{ plan: { checksum: string; installable: boolean; addOns?: { key: string; state?: string }[] } }>('/api/v1/apps/plan', { key: app.key, version: app.version, connectionId: s.connectionId }));
        expect(plan.installable).toBe(true);
        states.push(plan.addOns?.find((one) => one.key === 'staff-rota')?.state);
        const updated = await s.staff.post<{ to?: string }>('/api/v1/apps/pos/update', { planChecksum: plan.checksum, publicAccess: true, roleGrants: true, roleTables: true });
        expect([updated.status, updated.body.to], JSON.stringify(updated.body).slice(0, 1500)).toEqual([200, app.version]);
        await s.refreshIds();
      };
      const updateRota = async (): Promise<void> => {
        const newer = await upload(s.staff, 'staff-rota');
        const next = ok(await s.staff.post<{ checksum?: string }>('/api/v1/add-ons/staff-rota/update/plan', { to: newer.version }));
        const reply = await s.staff.post('/api/v1/add-ons/staff-rota/update', { to: newer.version, ...(next.checksum === undefined ? {} : { planChecksum: next.checksum }), publicAccess: true, roleTables: true });
        expect(reply.status, JSON.stringify(reply.body).slice(0, 1500)).toBe(200);
        await s.refreshIds();
      };
      /** Clocked in and out at the clock 0.3.15 has, as its till saves it: today's till reads columns that shop hasn't got. */
      const clockBefore = async (): Promise<void> => {
        const cashier = s.as(who.cashier);
        const row = await cashier.insert('time_clock', { staff_id: ids['jon'], clock_in: new Date(Date.now() - HOUR).toISOString() });
        await cashier.update('time_clock', row['id'], { clock_out: new Date().toISOString() });
      };
      /** Clocked in and out at the till's own clock, whatever else is there. */
      const ownClock = async (): Promise<void> => {
        const till = await till0('cashier');
        till.s().clockIn(String(ids['jon']));
        await till.saved();
        till.s().clockOut(String(ids['jon']));
        await till.saved();
        expect([till.refusals, till.s().clockInRota]).toEqual([[], null]);
      };

      it('has the rota of 1.0.68 connected, and its own clock', async () => {
        const addOn = await upload(s.staff, 'staff-rota', ROTA_BEFORE);
        expect(addOn.version).toBe('1.0.68');
        const where = { ...addOn, connectionId: s.connectionId, attachTo: ['pos'] };
        const { plan } = ok(await s.staff.post<{ plan: { checksum?: string } }>('/api/v1/add-ons/plan', where));
        const added = await s.staff.post('/api/v1/add-ons', { ...where, ...(plan.checksum === undefined ? {} : { planChecksum: plan.checksum }), publicAccess: true, roleTables: true });
        expect([200, 201], JSON.stringify(added.body).slice(0, 1500)).toContain(added.status);
        await s.refreshIds();
        if ((await s.rows('staff_rota_settings')).length === 0) await s.insert('staff_rota_settings', {});
        const place = await s.insert('staff_rota_places', { name: 'Mill Lane', time_zone: 'Europe/Berlin' });
        const person = await s.insert('staff_rota_people', { short_name: 'Mia K.' });
        ids['member'] = (await s.insert('staff_rota_members', { place_id: place['id'], person_id: person['id'] }))['id'];
        const manager = s.as(who.manager);
        for (const [key, name] of [['mia', 'Mia Kowalska'], ['jon', 'Jon Berg']] as const) ids[key] = (await manager.insert('staff', { name, active: true }))['id'];
        await manager.insert('settings', { venue_name: 'Café Morgenrot', tax_rate_bp: 1900 });
        await clockBefore();
      }, 300_000);

      it('one of the two is updated: the till goes on with its own clock, and offers nothing of the rota', async () => {
        await (order === 'the till first' ? updateTill() : updateRota());
        if (order === 'the rota first') return clockBefore();
        await ownClock();
        expect(states).toEqual(['outdated']);
        const desk = await till0('manager');
        await desk.s().loadRota();
        expect([desk.s().features['rota-clock'], desk.s().rotaMembers, desk.s().rotaStale, desk.refusals]).toEqual([false, null, false, []]);
      }, 300_000);

      it('the other is updated: who is in, and since when', async () => {
        await (order === 'the till first' ? updateRota() : updateTill());
        if (order === 'the rota first') expect(states).toEqual(['attached']);
        const desk = await till0('manager');
        await desk.s().loadRota();
        expect(desk.s().rotaMembers?.map((one) => [one.name, one.state, one.since])).toEqual([['Mia K.', 'out', null]]);
        expect([await desk.s().linkRota(String(ids['mia']), String(ids['member'])), await desk.s().moveClock('rota')]).toEqual([true, true]);
        expect(desk.refusals).toEqual([]);
        const at = new Date(Date.now() - 2 * HOUR);
        const day = (back: number) => new Date(at.getTime() - back * 24 * HOUR).toISOString().slice(0, 10);
        await s.insert('staff_rota_taps', { member_id: ids['member'], kind: 'in', said_at: at.toISOString(), said_on: day(0), said_prev: day(1), via: 'tablet', client_key: 'orders-in' });
        const till = await till0('cashier');
        const mia = await until(async () => {
          await till.s().loadRota();
          const one = till.s().rotaMembers?.[0];
          return one?.state === 'in' && one.since !== null ? one : undefined;
        }, 'the rota to say since when', 120_000);
        expect(Math.abs(mia.since! - at.getTime())).toBeLessThan(5 * 60_000);
        expect(till.refusals).toEqual([]);
      }, 300_000);
    });
  });
});
