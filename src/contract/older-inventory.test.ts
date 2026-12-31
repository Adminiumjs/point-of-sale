/**
 * AN OLDER INVENTORY. From 0.3.16 a sale names its ticket on the stock
 * movement, which Inventory takes from 1.0.65. A shop that updates the till
 * first is told so in the plan of the update, sells on, and has what it sold
 * meanwhile counted once Inventory is new enough.
 */
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { appBundle, missing, OLD_ADD_ONS_REPO, oldAddOnsHere, ok, taggedBundle, until, type Caller } from './harness';
import { standUp, upload, type Row, type Stand } from './stand';

const FROM = '0.3.15';
const why = missing() ?? (oldAddOnsHere() ? null : 'CONTRACT_OLD_ADD_ONS_REPO is not set') ?? (taggedBundle(FROM) === null ? `the tag v${FROM} is not in this clone` : null);
if (why !== null && process.env['ADMINIUM_REQUIRE_CONTRACT'] === '1') throw new Error(`the contract must run here, and cannot: ${why}`);
const PORT = Number(process.env['CONTRACT_PORT'] ?? 4931) + 250;

interface Plan {
  checksum: string;
  addOns?: { key: string; state?: string; problems?: { code: string; message: string }[] }[];
}

describe.skipIf(why !== null)(`a ${FROM} shop with an older Inventory${why === null ? '' : ` — skipped: ${why}`}`, () => {
  let s: Stand;
  let app: ReturnType<typeof appBundle>;
  beforeAll(async () => {
    app = appBundle();
    s = await standUp('sqlite', PORT, 'pos_oldstock', { app: taggedBundle(FROM)!, addOns: ['inventory'], addOnSamples: ['inventory'], addOnsRepo: OLD_ADD_ONS_REPO });
  }, 600_000);
  afterAll(async () => {
    await s?.server.stop();
  });

  let cashier: Caller;
  let person: Row;
  let mug: Row;
  let point: Row;
  const stock = async (): Promise<number> => Number((await s.rows('inventory_stock_points')).find((one) => one['id'] === point['id'])!['on_hand']);
  const sell = async (): Promise<Row> => {
    const till = s.as(cashier);
    const ticket = await till.insert('tickets', { guests: 1, status: 'open', staff_id: person['id'] });
    await till.insert('ticket_items', { ticket_id: ticket['id'], menu_item_id: mug['id'], name: mug['name'], qty: 1, unit_price: mug['price'], seat: 1 });
    await till.insert('payments', { id: randomUUID(), ticket_id: ticket['id'], method: 'cash', amount: Number((await till.one('tickets', ticket['id']))['due']), staff_id: person['id'] });
    const closed = await till.patch('tickets', ticket['id'], { status: 'paid', closed_at: new Date().toISOString(), tip: 0 });
    expect(closed.status, JSON.stringify(closed.body).slice(0, 800)).toBe(200);
    return ticket;
  };

  it('is told in the plan which Inventory it needs, sells on, and has every sale counted once Inventory is new enough', async () => {
    await s.insert('settings', { venue_name: 'Daybreak Goods', tax_rate_bp: 825 });
    person = await s.insert('staff', { name: 'Mira Costa' });
    const shelf = await s.insert('menu_categories', { name: 'Homeware' });
    mug = await s.insert('menu_items', { name: 'Stoneware mug', price: 14, category_id: shelf['id'] });
    cashier = await s.member('cashier', 'Sam Okafor');
    point = (await s.rows('inventory_stock_points')).find((one) => Number(one['available']) >= 8 && Number(one['available']) <= 60)!;
    ok(await s.staff.post(s.data('inventory_links'), { values: { source_table: 'pos:menu_items', source_row: String(mug['id']), kind: 'item', item_id: point['item_id'], qty: '1', place_id: point['place_id'] } }), 201);
    const first = await stock();
    await sell();
    expect(await stock()).toBe(first - 1);

    expect([200, 201]).toContain((await s.staff.post(`/api/v1/apps/upload?expectedSha512=${encodeURIComponent(app.integrity)}`, app.buffer)).status);
    const { plan } = ok(await s.staff.post<{ plan: Plan }>('/api/v1/apps/plan', { key: app.key, version: app.version, connectionId: s.connectionId }));
    const said = plan.addOns!.find((one) => one.key === 'inventory')!;
    expect([said.state, said.problems?.map((one) => one.code)]).toEqual(['outdated', ['ADD_ON_OUT_OF_RANGE']]);
    expect(said.problems![0]!.message).toContain('Point of Sale works with Inventory >=1.0.65');
    const updated = await s.staff.post<{ to?: string }>('/api/v1/apps/pos/update', { planChecksum: plan.checksum, publicAccess: true, roleGrants: true, roleTables: true });
    expect([updated.status, updated.body.to], JSON.stringify(updated.body).slice(0, 1500)).toEqual([200, app.version]);
    cashier = await s.member('cashier', 'Ana Ruiz');

    // The older Inventory cannot be asked about a paper: the sale goes through, and waits to be counted.
    const waiting = await sell();
    console.info(`[older inventory] on hand ${String(first - 1)} before, ${String(await stock())} after the sale`);

    const newer = await upload(s.staff, 'inventory');
    const next = ok(await s.staff.post<{ checksum?: string }>('/api/v1/add-ons/inventory/update/plan', { to: newer.version }));
    const reply = await s.staff.post('/api/v1/add-ons/inventory/update', { to: newer.version, ...(next.checksum === undefined ? {} : { planChecksum: next.checksum }), roleTables: true });
    expect(reply.status, JSON.stringify(reply.body).slice(0, 1500)).toBe(200);
    await until(async () => ((await stock()) === first - 2 ? true : undefined), 'the sale that waited is counted', 180_000);
    await sell();
    expect(await stock()).toBe(first - 3);
    const named = (await s.rows('inventory_movements')).filter((row) => row['source_table'] === 'pos:tickets').map((row) => String(row['source_row']));
    expect(named).toContain(String(waiting['id']));
  }, 600_000);
});
