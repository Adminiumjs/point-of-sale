/**
 * AN OLDER INVENTORY. From 0.3.16 a sale names its ticket on the stock
 * movement, which Inventory takes from 1.0.65. A shop that updates the till
 * first is told so before anything is written, keeps what it has, and updates
 * once Inventory is new enough.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { appBundle, missing, OLD_ADD_ONS_REPO, oldAddOnsHere, ok, taggedBundle, type Reply } from './harness';
import { standUp, upload, type Stand } from './stand';

const FROM = '0.3.15';
const why = missing() ?? (oldAddOnsHere() ? null : 'CONTRACT_OLD_ADD_ONS_REPO is not set') ?? (taggedBundle(FROM) === null ? `the tag v${FROM} is not in this clone` : null);
if (why !== null && process.env['ADMINIUM_REQUIRE_CONTRACT'] === '1') throw new Error(`the contract must run here, and cannot: ${why}`);
const PORT = Number(process.env['CONTRACT_PORT'] ?? 4931) + 250;

interface Plan {
  installable: boolean;
  checksum: string;
  problems: unknown[];
  addOns?: { key: string; state?: string; action?: string | null; installed?: string | null }[];
}

describe.skipIf(why !== null)(`a ${FROM} shop with an older Inventory${why === null ? '' : ` — skipped: ${why}`}`, () => {
  let s: Stand;
  let app: ReturnType<typeof appBundle>;
  beforeAll(async () => {
    app = appBundle();
    s = await standUp('sqlite', PORT, 'pos_oldstock', { app: taggedBundle(FROM)!, addOns: ['inventory'], addOnsRepo: OLD_ADD_ONS_REPO });
  }, 600_000);
  afterAll(async () => {
    await s?.server.stop();
  });

  const plan = async (): Promise<Plan> => ok(await s.staff.post<{ plan: Plan }>('/api/v1/apps/plan', { key: app.key, version: app.version, connectionId: s.connectionId })).plan;
  const update = async (body: Record<string, unknown>): Promise<Reply<Record<string, unknown>>> => s.staff.post('/api/v1/apps/pos/update', { publicAccess: true, roleGrants: true, roleTables: true, ...body });
  const version = async (): Promise<string | undefined> => ok(await s.staff.get<{ apps: { key: string; version: string }[] }>('/api/v1/apps')).apps.find((one) => one.key === 'pos')?.version;

  it('is told which Inventory it needs before anything is written, and updates together with it', async () => {
    expect([200, 201]).toContain((await s.staff.post(`/api/v1/apps/upload?expectedSha512=${encodeURIComponent(app.integrity)}`, app.buffer)).status);
    const before = await plan();
    const row = before.addOns?.find((one) => one.key === 'inventory');
    console.info(`[older inventory] ${JSON.stringify({ installable: before.installable, problems: before.problems, row })}`);
    const alone = await update({ planChecksum: before.checksum });
    console.info(`[older inventory, alone] ${String(alone.status)} ${JSON.stringify(alone.body).slice(0, 1500)}`);
    expect(alone.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(alone.body)).toMatch(/inventory/i);
    expect(await version()).toBe(FROM);

    const newer = await upload(s.staff, 'inventory');
    const again = await plan();
    const together = await update({ planChecksum: again.checksum, addOns: [newer] });
    expect(together.status, JSON.stringify(together.body).slice(0, 1500)).toBe(200);
    expect(await version()).toBe(app.version);
  }, 300_000);
});
