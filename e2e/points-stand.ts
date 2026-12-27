/**
 * The café `points.e2e.ts` walks: a built Adminium on SQLite with Offers &
 * gift cards beside this repo's app and its BUILT staff screens, and guests
 * who have points from the till's own time. Nothing has moved yet: the owner
 * does that on the screen.
 *
 * Run by `vite-node`, as `live-stand.ts` is; it writes where the café is and
 * each session's cookie to `POINTS_STAND_OUT` and stays up until SIGTERM.
 *
 * Tests only; nothing that ships imports it.
 */
import { writeFileSync } from 'node:fs';

import { appBundle, missing } from '../src/contract/harness.ts';
import { importRows, standUp } from '../src/contract/stand.ts';

const PORT = Number(process.env['POINTS_STAND_PORT'] ?? 8960);
const OUT = process.env['POINTS_STAND_OUT'] ?? '';

export interface PointsStand {
  base: string;
  pid: number;
  connectionId: string;
  /** Each person's session, as the `cookie` header a browser would send. */
  cookies: { cashier: string; manager: string; owner: string };
  guests: number;
  withPoints: number;
  points: number;
}

const GUESTS: [string, string, string | null, number][] = [
  ['Dana Whitfield', '(415) 555-0132', 'dana.whitfield@example.com', 1083],
  ['Theo Lindqvist', '(415) 555-0177', null, 214],
  ['Mina Aoki', '(415) 555-0166', 'mina.aoki@example.com', 412],
  ['Priya Raman', '(415) 555-0128', 'priya.raman@example.com', 642],
  ['Lena Brandt', '(415) 555-0119', null, 96],
  ['سلمى حداد', '(415) 555-0188', 'salma.haddad@example.com', 530],
  ['Jonas Keller', '(415) 555-0154', null, 0],
];

async function main(): Promise<void> {
  const why = missing();
  if (why !== null) throw new Error(why);
  if (OUT === '') throw new Error('POINTS_STAND_OUT is not set');
  if (!appBundle().built) throw new Error('the staff screens are not built: run `npm run build:surface` first');
  const s = await standUp('sqlite', PORT, 'pos_e2e_points', { addOns: ['offers', 'invoices'] });
  let stopping = false;
  const stop = (): void => {
    if (stopping) return;
    stopping = true;
    void s.server.stop().finally(() => process.exit(0));
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  try {
    await s.insert('settings', { venue_name: 'Daybreak Coffee', tax_rate_bp: 825 });
    const coffee = await s.insert('menu_categories', { name: 'Coffee' });
    const bakery = await s.insert('menu_categories', { name: 'Bakery' });
    const items: Record<string, unknown> = {};
    for (const [name, price, shelf, available] of [
      ['Latte', 4.8, coffee, true],
      ['Flat White', 4.5, coffee, true],
      ['Bag of beans', 16, coffee, true],
      ['Croissant', 3.8, bakery, true],
      ['Pumpkin loaf', 4.2, bakery, false],
    ] as const) items[name] = (await s.insert('menu_items', { name, price, category_id: shelf['id'], available }))['id'];
    for (const [i, [name, points, item]] of ([['Croissant', 180, 'Croissant'], ['Latte', 250, 'Latte'], ['Pumpkin loaf', 220, 'Pumpkin loaf'], ['Bag of beans', 900, 'Bag of beans']] as const).entries()) {
      await s.insert('rewards', { name, points, menu_item_id: items[item], active: true, position: i + 1 });
    }
    const cashier = await s.member('cashier', 'Maya Ortiz');
    const manager = await s.member('manager', 'Tom Reyes');
    const owner = await s.member('owner', 'Priya Nair', ['Offers manager']);
    // What the guests had on the shop's old cards, written by hand by its manager.
    const byHand = s.as(manager);
    let jonas: unknown;
    for (const [name, mobile, email, points] of GUESTS) {
      const guest = await s.insert('customers', { name, mobile, email });
      if (points > 0) await byHand.insert('loyalty_ledger', { id: crypto.randomUUID(), customer_id: guest['id'], kind: 'adjust', points, visit: 1, at: '2026-11-02T10:00:00.000Z' });
      if (name.startsWith('Jonas')) jonas = guest['id'];
    }
    // One row a file brought in, with no ticket behind it: the owner is asked about it.
    const brought = await importRows(s.staff, s.connectionId, s.ids['loyalty_ledger']!, [{ id: crypto.randomUUID(), customer_id: jonas, kind: 'earn', points: 5000, visit: 0, at: '2026-11-03T10:00:00.000Z' }]);
    if (!brought.text.includes('succeeded')) throw new Error(`the file: ${brought.text}`);
    const out: PointsStand = {
      base: s.server.base,
      pid: process.pid,
      connectionId: s.connectionId,
      cookies: { cashier: cashier.session, manager: manager.session, owner: owner.session },
      guests: GUESTS.length,
      withPoints: GUESTS.filter((one) => one[3] > 0).length,
      points: GUESTS.reduce((sum, one) => sum + one[3], 0),
    };
    writeFileSync(OUT, JSON.stringify(out), { mode: 0o600 });
  } catch (error) {
    await s.server.stop();
    throw error;
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
