/**
 * A SHOP THAT MOVES ITS WORKING HOURS INTO STAFF ROTA, ON EVERY ENGINE.
 *
 * It starts on 0.3.15 (its tag) with real hours: an old day, one a manager
 * put right, and somebody who is clocked in while the app is updated. Nobody
 * has saved its settings yet: a clock needs none. Then
 *
 *   - the update keeps every row, and changes nothing about the clock;
 *   - Staff rota connected changes nothing either: a manager switches, once
 *     the shop's settings are saved, and no settings are ever made for it;
 *   - from then on Adminium refuses a new row of the till's own clock from
 *     anybody, by any door, and the open row is ended by a person;
 *   - the till reads who is in and since when, and nothing else of the rota;
 *   - with the add-on switched off nobody is counted twice or lost: the till
 *     says so, and a manager can turn the clock back.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { addOnBundle, appBundle, ENGINES, missing, ok, rawTables, taggedBundle, until, versionAfter, type Caller, type Engine } from './harness';
import { FROM_0316, FROM_0317, importRows, standUp, upload, type Row, type Stand } from './stand';
import { openTill } from './till';

const FROM = '0.3.15';
const why = missing() ?? (taggedBundle(FROM) === null ? `the tag v${FROM} is not in this clone` : null);
if (why !== null && process.env['ADMINIUM_REQUIRE_CONTRACT'] === '1') throw new Error(`the contract must run here, and cannot: ${why}`);
const PORT = Number(process.env['CONTRACT_PORT'] ?? 4931) + 240;
const TO = versionAfter(FROM);
const HOUR = 3_600_000;
const ago = (hours: number): string => new Date(Date.now() - hours * HOUR).toISOString();
type Doors = ReturnType<Stand['as']>;

describe.skipIf(why !== null)(`a ${FROM} shop that moves its hours into Staff rota${why === null ? '' : ` — skipped: ${why}`}`, () => {
  ENGINES.forEach(([engine, available]) => {
    describe.skipIf(!available)(`on ${engine}`, () => {
      const database = `pos_rota_${engine}`;
      let s: Stand;
      let who: Record<'cashier' | 'manager' | 'owner', Caller>;
      let d: Record<'cashier' | 'manager' | 'owner', Doors>;
      const staff: Record<string, unknown> = {};
      const entry: Record<string, unknown> = {};
      const member: Record<string, unknown> = {};

      beforeAll(async () => {
        s = await standUp(engine as Engine, PORT, database, { app: taggedBundle(FROM)! });
        who = { cashier: await s.member('cashier', 'Maya Ortiz'), manager: await s.member('manager', 'Tom Reyes'), owner: await s.member('owner', 'Ada Lind') };
        d = { cashier: s.as(who.cashier), manager: s.as(who.manager), owner: s.as(who.owner) };
      }, 600_000);
      afterAll(async () => {
        await s?.server.stop();
      });

      const tap = (at: unknown, kind: string, hours: number) => {
        const when = new Date(Date.now() - hours * HOUR);
        const day = (shift: number) => new Date(when.getTime() - shift * 24 * HOUR).toISOString().slice(0, 10);
        return s.insert('staff_rota_taps', { member_id: at, kind, said_at: when.toISOString(), said_on: day(0), said_prev: day(1), via: 'tablet', client_key: `${String(at)}-${kind}-${String(hours)}` });
      };
      const refusedShut = (reply: { status: number; body: unknown }) => {
        expect([reply.status, JSON.stringify(reply.body)], JSON.stringify(reply.body).slice(0, 600)).toEqual([409, expect.stringContaining('rota_since')]);
      };

      /** Deletes a row as an administrator does, and takes it back if Adminium offers to: whether it did. */
      const undone = async (row: Row): Promise<boolean> => {
        const gone = await s.staff.send<{ undoToken: string | null }>('DELETE', `${s.data('time_clock')}/${String(row['id'])}?confirm=true`);
        expect(gone.status, JSON.stringify(gone.body)).toBe(200);
        if (gone.body.undoToken === null) return false;
        ok(await s.staff.post(`/api/v1/data/undo/${gone.body.undoToken}`));
        expect((await d.owner.rows('time_clock')).filter((one) => one['id'] === row['id'])).toHaveLength(1);
        return true;
      };

      it(`keeps hours at the till on ${FROM}`, async () => {
        for (const [key, name] of [['mia', 'Mia Kowalska'], ['ali', 'Ali Demir'], ['jon', 'Jon Berg']] as const) staff[key] = (await d.manager.insert('staff', { name, active: true }))['id'];
        const old = await d.cashier.insert('time_clock', { staff_id: staff['mia'], clock_in: ago(30) });
        await d.cashier.update('time_clock', old['id'], { clock_out: ago(22) });
        const put = await d.cashier.insert('time_clock', { staff_id: staff['ali'], clock_in: ago(28) });
        await d.cashier.update('time_clock', put['id'], { clock_out: ago(27) });
        const ask = await d.cashier.insert('clock_asks', { clock_id: put['id'], wants_in: ago(29), wants_out: ago(21), reason: 'Forgot' });
        await d.manager.update('clock_asks', ask['id'], { state: 'confirmed' });
        const open = await d.cashier.insert('time_clock', { staff_id: staff['ali'], clock_in: ago(3) });
        Object.assign(entry, { old: old['id'], put: put['id'], open: open['id'] });
        // Hours deleted in Adminium can be brought back there with Undo.
        expect(await undone(await s.insert('time_clock', { staff_id: staff['jon'], clock_in: ago(50), clock_out: ago(49) }))).toBe(true);
        const [back] = (await d.owner.rows('time_clock')).filter((row) => row['staff_id'] === staff['jon']);
        expect((await s.staff.send('DELETE', `${s.data('time_clock')}/${String(back!['id'])}?confirm=true`)).status).toBe(200);
      }, 300_000);

      it('updates in place: columns only, every row as it was, and the clock goes on', async () => {
        const raw = () => rawTables(engine as Engine, PORT, database, 'pos_');
        const before = await raw();
        const app = appBundle(TO);
        expect([200, 201]).toContain((await s.staff.post(`/api/v1/apps/upload?expectedSha512=${encodeURIComponent(app.integrity)}`, app.buffer)).status);
        const { plan } = ok(await s.staff.post<{ plan: { installable: boolean; checksum: string; problems: unknown[] } }>('/api/v1/apps/plan', { key: app.key, version: app.version, connectionId: s.connectionId }));
        expect([plan.installable, plan.problems]).toEqual([true, []]);
        const asked = await s.staff.post<{ from: string; to: string; app: { rules?: { skipped: unknown[] } } }>('/api/v1/apps/pos/update', { planChecksum: plan.checksum, publicAccess: true, roleGrants: true, roleTables: true });
        expect([asked.status, asked.body.from, asked.body.to, asked.body.app?.rules?.skipped ?? []], JSON.stringify(asked.body).slice(0, 2000)).toEqual([200, FROM, TO, []]);
        await s.refreshIds();
        const after = await raw();
        for (const [name, was] of Object.entries(before)) {
          const fresh = [FROM_0316, FROM_0317].flatMap((list) => list[name.replace(/^pos_/, '')] ?? []);
          const kept = (row: Record<string, string | null>) => Object.fromEntries(Object.entries(row).filter(([column]) => !fresh.includes(column)));
          expect([name, Object.keys(after[name]!.columns).filter((column) => !(column in was.columns)).sort()]).toEqual([name, [...fresh].sort()]);
          expect(after[name]!.rows.map(kept), `the rows of ${name}`).toEqual(was.rows);
        }
        expect((await d.owner.rows('time_clock')).map((row) => row['kept_in'])).toEqual(['till', 'till', 'till']);
        const till = await openTill(who.cashier);
        expect([till.s().features['rota-clock'], till.s().clockInRota, till.s().clock.map((one) => one.staffId)]).toEqual([false, null, [String(staff['ali'])]]);
        till.s().clockIn(String(staff['jon']));
        await till.saved();
        expect((await d.owner.rows('time_clock')).filter((row) => row['clock_out'] === null)).toHaveLength(2);
        till.s().clockOut(String(staff['jon']));
        await till.saved();
        expect(till.refusals).toEqual([]);
        // From here on Adminium offers no Undo for a row of this clock, as the README says.
        const changed = await s.staff.send<{ undoToken: string | null }>('PATCH', `${s.data('time_clock')}/${String(entry['old'])}`, { values: { clock_out: ago(21) } });
        expect([changed.status, changed.body.undoToken]).toEqual([200, null]);
        expect(await undone(await s.insert('time_clock', { staff_id: staff['jon'], clock_in: ago(50), clock_out: ago(49) }))).toBe(false);
      }, 300_000);

      it('Staff rota is connected: nothing changes until a manager links the people and switches', async () => {
        const addOn = await upload(s.staff, 'staff-rota');
        const where = { ...addOn, connectionId: s.connectionId, attachTo: ['pos'] };
        const { plan } = ok(await s.staff.post<{ plan: { checksum?: string; installable?: boolean } }>('/api/v1/add-ons/plan', where));
        const added = await s.staff.post('/api/v1/add-ons', { ...where, ...(plan.checksum === undefined ? {} : { planChecksum: plan.checksum }), publicAccess: true, roleTables: true });
        expect([200, 201], JSON.stringify(added.body).slice(0, 1500)).toContain(added.status);
        await s.refreshIds();
        if ((await s.rows('staff_rota_settings')).length === 0) await s.insert('staff_rota_settings', {});
        const [mill, harbour] = [await s.insert('staff_rota_places', { name: 'Mill Lane', time_zone: 'Europe/Berlin' }), await s.insert('staff_rota_places', { name: 'Harbour', time_zone: 'Europe/Berlin' })];
        for (const [key, short] of [['mia', 'Mia K.'], ['ali', 'Ali D.']] as const) {
          const person = await s.insert('staff_rota_people', { short_name: short });
          member[key] = (await s.insert('staff_rota_members', { place_id: mill['id'], person_id: person['id'] }))['id'];
          if (key === 'mia') member['mia@B'] = (await s.insert('staff_rota_members', { place_id: harbour['id'], person_id: person['id'] }))['id'];
        }
        const till = await openTill(who.cashier);
        expect([till.s().features['rota-clock'], till.s().clockInRota]).toEqual([true, null]);
        till.s().clockIn(String(staff['jon']));
        await till.saved();
        till.s().clockOut(String(staff['jon']));
        await till.saved();
        expect(till.refusals).toEqual([]);

        // Not a cashier's to decide, nor whom somebody is.
        expect(await till.s().moveClock('rota')).toBe(false);
        expect((await d.cashier.patch('staff', staff['mia'], { rota_member_id: member['mia'] })).status).toBe(403);
        expect(await d.owner.rows('settings')).toEqual([]);

        const desk = await openTill(who.manager);
        await desk.s().loadRota();
        expect(desk.s().rotaMembers?.map((one) => [one.name, one.state]).sort()).toEqual([['Ali D.', 'out'], ['Mia K.', 'out'], ['Mia K.', 'out']]);
        expect(await desk.s().linkRota(String(staff['mia']), String(member['mia']))).toBe(true);
        expect(await desk.s().linkRota(String(staff['ali']), String(member['ali']))).toBe(true);
        // Nobody has saved the settings yet, so nobody has chosen a tax rate: the change waits for them, and makes none itself.
        expect(await desk.s().moveClock('rota')).toBe(false);
        expect(desk.said.at(-1)).toContain('Save your settings with your tax rate first');
        expect(await d.owner.rows('settings')).toEqual([]);
        desk.line.up = false;
        expect(await desk.s().moveClock('rota')).toBe(false);
        desk.line.up = true;
        expect([await d.owner.rows('settings'), desk.s().clockInRota]).toEqual([[], null]);
        await d.manager.insert('settings', { venue_name: 'Café Morgenrot', tax_rate_bp: 1900 });
        desk.line.up = false;
        expect(await desk.s().moveClock('rota')).toBe(false);
        desk.line.up = true;
        expect((await d.owner.rows('settings')).map((row) => [row['tax_rate_bp'], row['clock_in_rota']])).toEqual([[1900, null]]);
        expect(await desk.s().moveClock('rota')).toBe(true);
        const kept = await d.owner.rows('settings');
        expect([kept.length, kept[0]!['clock_in_rota'] === null, kept[0]!['tax_rate_bp'], (await d.owner.one('staff', staff['mia']))['rota_member_id']]).toEqual([1, false, 1900, member['mia']]);
        expect(desk.refusals).toEqual([]);
      }, 300_000);

      it('the till’s own clock takes nothing new from anybody; the open row is ended by a person, and old hours are still put right', async () => {
        const count = (await d.owner.rows('time_clock')).length;
        for (const doors of [d.cashier, d.manager, d.owner, s]) refusedShut(await doors.post('time_clock', { staff_id: staff['mia'], clock_in: ago(1) }));
        // Nobody at the till brings a file in either. (Whoever may do everything still can: old hours are history, not a clock-in.)
        for (const role of ['cashier', 'manager', 'owner'] as const) expect([role, (await importRows(who[role], s.connectionId, s.ids['time_clock']!, [{ staff_id: staff['mia'], clock_in: ago(1) }])).status]).toEqual([role, 403]);
        expect((await d.owner.rows('time_clock')).length).toBe(count);
        // Nothing was ended by the change.
        expect((await d.owner.one('time_clock', entry['open']))['clock_out']).toBeNull();
        const till = await openTill(who.cashier);
        await till.s().loadRota();
        expect(till.s().clock.map((one) => [one.staffId, one.rid])).toEqual([[String(staff['ali']), String(entry['open'])]]);
        till.s().clockOut(String(staff['ali']));
        await till.saved();
        expect((await d.owner.one('time_clock', entry['open']))['clock_out']).not.toBeNull();
        const ask = await d.cashier.insert('clock_asks', { clock_id: entry['open'], wants_in: ago(4), wants_out: ago(1), reason: 'Came earlier' });
        await d.manager.update('clock_asks', ask['id'], { state: 'confirmed' });
        expect(Math.round(Number((await d.owner.one('time_clock', entry['open']))['hours']) * 100)).toBe(300);
        expect(till.refusals).toEqual([]);
      }, 240_000);

      it('the till shows who is in and since when, at whichever place, and reads nothing else of the rota', async () => {
        await tap(member['mia@B'], 'in', 2);
        await tap(member['ali'], 'in', 2);
        await tap(member['ali'], 'break', 0.5);
        const till = await openTill(who.cashier);
        const states = await until(async () => {
          await till.s().loadRota();
          const read = Object.fromEntries((till.s().rotaMembers ?? []).map((one) => [one.id, one]));
          return read[String(member['mia'])]?.state === 'in' && read[String(member['ali'])]?.state === 'break' ? read : undefined;
        }, 'the rota to say who is in', 120_000);
        expect(Math.abs(states[String(member['mia'])]!.since! - (Date.now() - 2 * HOUR))).toBeLessThan(5 * 60_000);
        const rows = await d.cashier.rows('staff_rota_members');
        for (const row of rows) expect(Object.keys(row).sort()).toEqual(['active', 'clock_state', 'id', 'person_id', 'short_name', 'since']);
        for (const table of Object.keys(s.ids).filter((name) => name.startsWith('staff_rota_') && name !== 'staff_rota_members')) expect([table, [403, 404].includes((await who.cashier.get(s.data(table))).status)]).toEqual([table, true]);
        expect([403, 404]).toContain((await d.cashier.patch('staff_rota_members', member['mia'], { clock_state: 'out' })).status);
      }, 240_000);

      it('a clock-in made without a connection, before the till heard of the change, is refused and stays in sight', async () => {
        const till = await openTill(who.cashier);
        till.usePos.setState({ clockInRota: null });
        expect(till.s().clock).toEqual([]);
        till.line.up = false;
        till.s().clockIn(String(staff['jon']));
        expect(till.s().clock).toHaveLength(1);
        till.s().clockOut(String(staff['jon']));
        till.line.up = true;
        await until(async () => (till.s().clockLost[0]?.until !== undefined ? true : undefined), 'both refusals to be heard', 90_000);
        expect([till.s().clockLost.map((one) => one.name), till.s().clock]).toEqual([['Jon Berg'], []]);
        expect(till.said.at(-1)).toContain('Jon Berg');
      }, 180_000);

      it('switched off: the till knows, its own clock stays shut, and a manager can turn it back', async () => {
        ok(await s.staff.patch('/api/v1/add-ons/staff-rota', { attachedTo: 'pos', enabled: false }));
        const off = await openTill(who.cashier);
        expect([off.s().features['rota-clock'], off.s().clockInRota === null]).toEqual([false, false]);
        refusedShut(await d.cashier.post('time_clock', { staff_id: staff['jon'], clock_in: ago(0.1) }));
        const desk = await openTill(who.manager);
        expect(await desk.s().moveClock('till')).toBe(true);
        const till = await openTill(who.cashier);
        till.s().clockIn(String(staff['jon']));
        await till.saved();
        expect([till.refusals, (await d.owner.rows('time_clock')).filter((row) => row['clock_out'] === null).map((row) => row['staff_id'])]).toEqual([[], [staff['jon']]]);
        ok(await s.staff.patch('/api/v1/add-ons/staff-rota', { attachedTo: 'pos', enabled: true }));
        expect(addOnBundle('staff-rota').key).toBe('staff-rota');
      }, 240_000);
    });
  });
});
