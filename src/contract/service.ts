/**
 * WHAT A PAYMENT SERVICE SAYS LATER, AND ADMINIUM WRITES DOWN BY ITSELF.
 *
 * The demo card reader's payments are rehearsals, which Adminium keeps out of
 * the shop's figures. To see what it writes for a real one, a payment taken on
 * the demo reader is marked as live in Adminium's own store (`meta.db` of the
 * contract's server, SQLite on every engine), and the job a service's message
 * queues is queued as that message would. What is written to the shop's tables
 * is written by the server as built, as itself: no admin, no role.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sessionDesk, type Desk } from '../data/desk';
import { sessionPayDesk, type PayDesk } from '../data/payDesk';
import type { TillReader } from '../data/payments';
import { createSessionTransport } from '../data/sessionSource';
import { realTables } from '../data/tableOfRef';
import { WRITE_TABLES } from '../state/writes';
import { ADMINIUM_REPO, ok, until, type Caller } from './harness';
import type { Row, Stand } from './stand';

/** The till's doors as one person's till builds them from the staff config. */
export async function till(caller: Caller): Promise<{ desk: Desk; pay: PayDesk; config: Row & { payments?: Row } }> {
  const config = ok(await caller.get<Row & { tables?: Record<string, string>; connectionId?: string; installId?: string; csrfToken?: string; timezone?: string; currency?: string | null; payments?: Row }>('/apps/pos/staff/surface-config.json'));
  const tables = { ...WRITE_TABLES, ...(config.tables ?? {}) };
  const transport = createSessionTransport({
    tableOfRef: realTables(config.tables ?? {}),
    connectionId: config.connectionId,
    installId: config.installId,
    staff: { csrfToken: config.csrfToken!, timezone: config.timezone, currency: config.currency },
    fetchImpl: caller.fetchAs(),
  } as never);
  return { desk: sessionDesk(transport, tables), pay: sessionPayDesk(transport, tables['tickets'] ?? 'pos_tickets'), config };
}

/** The customer at the counter: a card on the demo reader. */
export async function tap(counter: string, card: 'succeeds' | 'declined', tip = '0'): Promise<void> {
  const res = await fetch(`${counter}/tap`, { method: 'POST', body: JSON.stringify({ card, tip }) });
  if (!res.ok) throw new Error(`the reader's counter: ${String(res.status)} ${await res.text()}`);
}

/** The demo reader paired by a payment manager, who goes on rehearsing. */
export async function pairReader(s: Stand, by: PayDesk): Promise<TillReader> {
  const on = { provider: 'demo-reader', mode: 'test', label: 'Front counter', locationId: 'loc_demo' };
  const { pairing } = ok(await s.staff.post<{ data: { pairing: string } }>('/api/v1/payments/readers/pairing', on)).data;
  const { code } = (await (await fetch(`${s.server.reader}/code?pairing=${encodeURIComponent(pairing)}`)).json()) as { code: string };
  ok(await s.staff.post('/api/v1/payments/readers/pairing/finish', { ...on, pairing, code }));
  ok(await s.staff.put('/api/v1/payments/rehearsal', { on: true }));
  return (await by.readers())[0]!;
}

interface Store {
  prepare(sql: string): { all(...args: unknown[]): Row[]; run(...args: unknown[]): { changes: number } };
  close(): void;
}

/** Adminium's own store, for as long as `work` takes. */
function store<T>(s: Stand, work: (db: Store) => T): T {
  const file = join(readFileSync(join(tmpdir(), `adminium-e2e-datadir-${new URL(s.server.base).port}.txt`), 'utf8').trim(), 'meta.db');
  const Database = createRequire(join(ADMINIUM_REPO, 'apps', 'e2e', 'package.json'))('better-sqlite3') as new (file: string, options: { timeout: number }) => Store;
  const db = new Database(file, { timeout: 10_000 });
  try {
    return work(db);
  } finally {
    db.close();
  }
}

/** One job of Adminium's, run by the server as it runs its own; it must succeed. */
async function job(s: Stand, kind: string, payload: Row): Promise<void> {
  const id = `job_${randomUUID()}`;
  const now = Date.now();
  store(s, (db) => db.prepare("INSERT INTO adminium_jobs (id, kind, payload, status, priority, run_at, attempts, max_attempts, created_at) VALUES (?, ?, ?, 'pending', 0, ?, 0, 1, ?)").run(id, kind, JSON.stringify(payload), now, now));
  const ended = await until(async () => store(s, (db) => db.prepare('SELECT status, last_error FROM adminium_jobs WHERE id = ?').all(id)).find((one) => ['succeeded', 'failed', 'cancelled'].includes(String(one['status']))), `the job ${kind}`, 60_000);
  if (ended['status'] !== 'succeeded') throw new Error(`${kind}: ${String(ended['status'])}: ${String(ended['last_error'])}`);
}

/** What Adminium keeps of the money given back on a payment, oldest first. */
export const keptRefunds = (s: Stand, attemptId: unknown): Row[] => store(s, (db) => db.prepare('SELECT * FROM adminium_refunds WHERE attempt_id = ? ORDER BY created_at, id').all(attemptId));

/**
 * Money given back at the payment service itself, past Adminium: its message
 * comes, and Adminium writes it to the payment it took. What it keeps of the
 * refund, and why the shop's table would not take it (`refused`, null when it did).
 */
export async function givenBackAtService(s: Stand, attemptId: unknown, amount: string): Promise<{ kept: Row; refused: string | null }> {
  const [attempt] = store(s, (db) => db.prepare('SELECT payment_ref, mode FROM adminium_payment_attempts WHERE id = ?').all(attemptId));
  const res = await fetch(`${s.server.reader}/refund`, { method: 'POST', body: JSON.stringify({ paymentRef: attempt!['payment_ref'], amount, currency: 'USD' }) });
  if (!res.ok) throw new Error(`the reader's counter: ${String(res.status)} ${await res.text()}`);
  const { ref } = (await res.json()) as { ref: string };
  await job(s, 'payments.refund', { provider: 'demo-reader', mode: 'test', refundRef: ref });
  const made = keptRefunds(s, attemptId).find((one) => one['provider_refund_id'] === ref);
  if (made === undefined) throw new Error('Adminium did not hear of the refund');
  // A rehearsal's stays in Adminium. Of a live payment it is written to the shop: the payment is one from here on.
  store(s, (db) => {
    db.prepare("UPDATE adminium_payment_attempts SET mode = 'live' WHERE id = ?").run(attemptId);
    db.prepare('UPDATE adminium_refunds SET applied_at = NULL WHERE id = ?').run(made['id']);
  });
  let refused: string | null = null;
  try {
    await job(s, 'payments.refund', { refundId: made['id'] });
  } catch (error) {
    refused = (error as Error).message;
  } finally {
    store(s, (db) => db.prepare('UPDATE adminium_payment_attempts SET mode = ? WHERE id = ?').run(attempt!['mode'], attemptId));
  }
  return { kept: keptRefunds(s, attemptId).find((one) => one['id'] === made['id'])!, refused };
}

/** The service says anew where a refund the till asked for stands, and Adminium stamps the till's own row. */
export async function stampAs(s: Stand, refundId: unknown, state: 'pending' | 'succeeded' | 'failed'): Promise<void> {
  const [kept] = store(s, (db) => db.prepare('SELECT id, app_connection, app_table, app_row_key FROM adminium_refunds WHERE app_row_key = ?').all(String(refundId)));
  if (kept === undefined) throw new Error(`Adminium keeps no refund for the row ${String(refundId)}`);
  store(s, (db) => db.prepare('UPDATE adminium_refunds SET state = ? WHERE id = ?').run(state, kept['id']));
  await job(s, 'payments.app-refund', { connectionId: kept['app_connection'], table: kept['app_table'], rowKey: kept['app_row_key'] });
}
