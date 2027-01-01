/**
 * A shop stood up for a contract file: the built Adminium on one engine, the
 * add-ons the file asks for uploaded and ticked, this repo's manifest
 * installed, and the doors the till speaks through — each a plain HTTP call
 * as the signed-in session makes it.
 *
 * Tests only; nothing that ships imports it.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { portLoyalty, type LoyaltyBook } from '../data/loyalty';
import { createSessionTransport } from '../data/sessionSource';
import { realTables } from '../data/tableOfRef';
import { addOnBundle, appBundle, boot, Caller, type Bundle, FROM_ADMINIUM, ok, releasedBundle, until, type BootOptions, type Engine, type Reply, type Server } from './harness';

export type Row = Record<string, unknown>;

export const ADMIN = { email: process.env['E2E_ADMIN_EMAIL'] ?? 'e2e@adminium.local', password: process.env['E2E_ADMIN_PASSWORD'] ?? 'adminium-e2e-password' };

/** Cents, from whatever the engine hands back (`"12.5000"`, `12.5`). */
export const cents = (value: unknown): number => Math.round(Number(value) * 100);
/** The figure as a receipt prints it. */
export const money = (value: unknown): string => (value === null || value === undefined ? '—' : (Math.round(Number(value) * 100) / 100).toFixed(2));

/** The till's own member search, spoken as this caller. */
export async function memberBook(caller: Caller): Promise<LoyaltyBook> {
  const config = ok(await caller.get<{ tables?: Record<string, string>; connectionId: string; installId: string; csrfToken: string; timezone: string; currency: string }>('/apps/pos/staff/surface-config.json'));
  const transport = createSessionTransport({
    tableOfRef: realTables(config.tables ?? {}),
    connectionId: config.connectionId,
    installId: config.installId,
    staff: { csrfToken: config.csrfToken, timezone: config.timezone, currency: config.currency },
    fetchImpl: caller.fetchAs(),
  } as never);
  return portLoyalty(transport.port);
}

export interface Stand {
  server: Server;
  staff: Caller;
  connectionId: string;
  /** Tables by the name the manifest gives them (`tickets`), and an add-on's by its stored name (`offers_gift_cards`). */
  ids: Record<string, string>;
  data(ref: string): string;
  insert(ref: string, values: Row, children?: Record<string, Row[]>): Promise<Row>;
  /** The whole reply of a create, refused or not. */
  post(ref: string, values: Row, children?: Record<string, Row[]>): Promise<Reply<{ data: Row } & Row>>;
  update(ref: string, id: unknown, values: Row): Promise<Row>;
  patch(ref: string, id: unknown, values: Row): Promise<Reply<{ data: Row } & Row>>;
  /** What a save would answer, with nothing written. */
  dryCreate(ref: string, values: Row, children?: Record<string, Row[]>): Promise<Reply<Row>>;
  dryUpdate(ref: string, id: unknown, values: Row): Promise<Reply<Row>>;
  one(ref: string, id: unknown): Promise<Row>;
  rows(ref: string, query?: string): Promise<Row[]>;
  config(): Promise<{ addOns?: Record<string, unknown>; tables?: Record<string, string> } & Row>;
  /** A second member of staff holding one of the till's roles, signed in; `also` names other roles they hold (`Offers manager`). */
  member(role: 'cashier' | 'manager' | 'owner', name: string, also?: readonly string[]): Promise<Caller>;
  /** The same doors, spoken through another caller. */
  as(caller: Caller): Pick<Stand, 'insert' | 'post' | 'update' | 'patch' | 'dryCreate' | 'dryUpdate' | 'one' | 'rows'>;
  refreshIds(): Promise<void>;
}

/** Brings a file's lines in to a table, as whoever may import does on Adminium's own page. */
export async function importRows(caller: Caller, connectionId: string, table: string, lines: readonly Row[]): Promise<{ status: number; text: string }> {
  const columns = Object.keys(lines[0]!);
  const csv = [columns.join(','), ...lines.map((line) => columns.map((column) => String(line[column] ?? '')).join(','))].join('\n');
  const up = await caller.post<{ data: { fileId: string } }>('/api/v1/imports/upload?filename=points.csv', Buffer.from(csv), { 'content-type': 'text/csv' });
  if (up.status !== 201) return { status: up.status, text: JSON.stringify(up.body) };
  const { fileId } = up.body.data;
  const made = await caller.post<{ data: { import: { id: string } } }>('/api/v1/imports', { fileId, connectionId, table, mapping: { columns: columns.map((column) => ({ from: column, to: column })) } });
  if (made.status !== 201) return { status: made.status, text: JSON.stringify(made.body) };
  const { id } = made.body.data.import;
  ok(await caller.post(`/api/v1/imports/${id}/run`), 202);
  const done = await until(async () => {
    const now = ok(await caller.get<{ data: { status: string; stats: unknown } }>(`/api/v1/imports/${id}`)).data;
    return ['succeeded', 'failed', 'cancelled'].includes(now.status) ? now : undefined;
  }, 'the lines to be brought in');
  return { status: 201, text: JSON.stringify(done) };
}

/**
 * What 0.3.10 adds to the tables of the versions before: what Adminium works
 * out about a points row or a gift card row (the paid ticket behind it), what
 * waiting points are brought to, and what the owner has decided. None of it is
 * typed by an update; most of it Adminium works out at once from what is there.
 * With them, what 0.3.11 adds: what a line costs, how far a discount goes, the
 * tip as it stands, what a card's payment took off the card, and hours.
 */
export const FROM_0310: Readonly<Record<string, readonly string[]>> = {
  tickets: ['cards_back', 'cards_back_open', 'cards_loaded', 'cards_open', 'cards_returned', 'cards_sold', 'points_back', 'points_given', 'points_missed', 'points_open', 'points_seen_at', 'points_shut', 'points_worth', 'visit_since',
    'books_cards', 'books_rate', 'card_gap', 'cards_paid', 'cards_taken', 'discount_allowed', 'discount_cap', 'discount_limit', 'discount_staff_id', 'discounted_at', 'discounted_by', 'free_lines', 'rewards_open', 'rewards_taken', 'tip_less', 'tip_now'],
  ticket_items: ['card_value', 'free_line', 'known', 'menu_price', 'options_price', 'price', 'rung_at', 'set_price', 'set_price_by', 't_shut'],
  ticket_item_modifiers: ['menu_delta'],
  payments: ['own_card'],
  shifts: ['changed_at', 'changed_by', 'closed'],
  time_clock: ['corrected', 'ended', 'hours', 'in_typed_at', 'looked_at', 'out_typed_at', 'to_check', 'written_by'],
  refunds: ['refund_done_at', 'to_card'],
  customers: ['addressed', 'addressed_at', 'reach_by', 'email_key', 'ever_good', 'has', 'kept_late', 'keyed_at', 'keys', 'mobile_key', 'points_good', 'reach_at', 'visits_before', 'visits_since', 'waits'],
  loyalty_ledger: ['took_one', 'counts', 'doubled', 'fits', 'review', 'seen_at', 'seen_by', 't_customer', 't_points', 't_status', 'written_by'],
  gift_card_ledger: ['taken_off', 'fits', 'given_back', 'put_on', 'standing', 't_status', 'written_by'],
  settings: ['discount_max', 'points_checked', 'points_shut'],
};
/** What 0.3.11 alone adds to 0.3.10. */
export const FROM_0311: Readonly<Record<string, readonly string[]>> = {
  time_clock: ['corrected', 'ended', 'hours', 'in_typed_at', 'looked_at', 'out_typed_at', 'to_check', 'written_by'],
  shifts: ['changed_at', 'changed_by', 'closed'],
  tickets: ['books_cards', 'books_rate', 'card_gap', 'cards_paid', 'cards_taken', 'discount_allowed', 'discount_cap', 'discount_limit', 'discount_staff_id', 'discounted_at', 'discounted_by', 'free_lines', 'rewards_open', 'rewards_taken', 'tip_less', 'tip_now'],
  ticket_items: ['free_line', 'known', 'menu_price', 'options_price', 'price', 'rung_at', 'set_price', 'set_price_by', 't_shut'],
  ticket_item_modifiers: ['menu_delta'],
  payments: ['own_card'],
  refunds: ['refund_done_at'],
  customers: ['addressed', 'addressed_at', 'reach_by'],
  loyalty_ledger: ['took_one'],
  gift_card_ledger: ['taken_off'],
  settings: ['discount_max'],
};
/**
 * What 0.3.12 adds: up to three tax rates, which one a category and an item
 * are sold at, and net and tax by rate on a ticket, a line and a refund. All
 * but the owner's choices is worked out from what is there.
 */
export const FROM_0312: Readonly<Record<string, readonly string[]>> = {
  menu_categories: ['tax_class'],
  menu_items: ['category_class', 'rate_pick', 'rate_pick_away', 'tax_class', 'tax_class_away'],
  tickets: ['amount_back', 'books_net', 'books_tax', 'goods_1', 'goods_2', 'goods_3', 'goods_back_1', 'goods_back_2', 'goods_back_3', 'left_1', 'left_2', 'left_3', 'net_1', 'net_2', 'net_3', 'off_2', 'off_3', 'own_off_2', 'own_off_3', 'paper_subtotal', 'rate_only', 'tax_1', 'tax_2', 'tax_3', 'tax_mode', 'tax_rate_2_bp', 'tax_rate_3_bp'],
  ticket_items: ['at_1', 'at_2', 'at_3', 'm_rate', 'm_rate_away', 'rate_asked', 'rate_no', 't_rate_1', 't_rate_2', 't_rate_3', 'takeaway', 'tax_rate'],
  refunds: ['goods_before', 'goods_paid', 'gross_1', 'gross_2', 'gross_3', 'gross_load', 'is_1', 'is_2', 'is_3', 'is_own_1', 'is_own_2', 'is_own_3', 'is_p1', 'is_p2', 'is_split', 'load_paid', 'net_1', 'net_2', 'net_3', 'one_tax', 'own_total', 'sent_back', 'split_at', 'sub_after', 'sub_before', 't_amount_back', 't_back_1', 't_back_2', 't_back_3', 't_goods_1', 't_goods_2', 't_goods_3', 't_mode', 't_net_1', 't_net_2', 't_net_3', 't_only', 't_tax_1', 't_tax_2', 't_tax_3', 'tax_1', 'tax_2', 'tax_3', 'was_1', 'was_2', 'was_3', 'was_own_1', 'was_own_2', 'was_own_3', 'was_p1', 'was_p2'],
  refund_items: ['qty_1', 'qty_2', 'qty_3', 'qty_load', 'rate_no'],
  settings: ['tax_mode', 'tax_rate_2_bp', 'tax_rate_3_bp'],
};
/** What 0.3.13 adds: what a refund may still give back, piece by piece and payment by payment. All of it is worked out. */
export const FROM_0313: Readonly<Record<string, readonly string[]>> = {
  payments: ['money_part'],
  tickets: ['again_left', 'again_qty', 'loads_back', 'money_paid', 'tax_back', 'unsent_qty'],
  ticket_items: ['again', 'load_back', 'returned'],
  refunds: ['back_sub', 'exact', 'exact_at', 'must_name', 'pieces', 't_loads_back', 't_money', 't_tax_back', 'tax_now', 'tax_rest', 'unsent'],
};
/** What 0.3.14 adds: each rate in percent, as the books read it. */
export const FROM_0314: Readonly<Record<string, readonly string[]>> = {
  tickets: ['books_rate_1', 'books_rate_2', 'books_rate_3'],
};
/** What 0.3.16 adds: who somebody is in Staff rota, and since when the hours are kept there. */
export const FROM_0316: Readonly<Record<string, readonly string[]>> = {
  staff: ['rota_member_id'],
  time_clock: ['kept_in', 'rota_since'],
  settings: ['clock_in_rota'],
};
/** What the version after 0.3.16 adds: the points of a refund that was never sent. All of it is worked out. */
export const FROM_0317: Readonly<Record<string, readonly string[]>> = {
  customers: ['ever_good_own', 'lifetime_own', 'points_again', 'points_good_own', 'points_own'],
  refunds: ['points_due', 'points_lost'],
  tickets: ['points_ahead', 'points_owed', 'points_took', 'points_unsent'],
};
const joined = (...lists: Readonly<Record<string, readonly string[]>>[]): Record<string, string[]> =>
  Object.fromEntries([...new Set(lists.flatMap((list) => Object.keys(list)))].map((ref) => [ref, lists.flatMap((list) => list[ref] ?? []).sort()]));
/** Everything Adminium works out at an update to this build, from a version before 0.3.10. */
export const WORKED_OUT: Readonly<Record<string, readonly string[]>> = joined(FROM_0310, FROM_0312, FROM_0313, FROM_0314, FROM_0316, FROM_0317);
/** The columns of an earlier update, with those of 0.3.10 and later. */
export const with0310 = (columns: Readonly<Record<string, readonly string[]>>): Record<string, string[]> => joined(columns, FROM_0310, FROM_0312, FROM_0313, FROM_0314, FROM_0316, FROM_0317);
/** What an update from 0.3.10 adds. */
export const SINCE_0310: Readonly<Record<string, readonly string[]>> = joined(FROM_0311, FROM_0312, FROM_0313, FROM_0314, FROM_0316, FROM_0317);

export interface StandOptions extends BootOptions {
  /** The add-ons ticked at the install. */
  addOns?: string[];
  /** The add-ons whose own sample goes in, before the app's. */
  addOnSamples?: string[];
  /** The app's own sample too. */
  sample?: boolean;
  /** Uploaded, but not ticked: there to be attached later. */
  uploadOnly?: string[];
  /** Another version of the app than this build (a release, from its tag), and of the add-ons (`OLD_ADD_ONS_REPO`). */
  app?: Bundle & { key: string; version: string };
  addOnsRepo?: string;
}

export async function upload(staff: Caller, key: string, repo?: string): Promise<{ key: string; version: string }> {
  const addOn = addOnBundle(key, repo);
  const staged = await staff.post(`/api/v1/add-ons/upload?expectedSha512=${encodeURIComponent(addOn.integrity)}`, addOn.buffer);
  if (![200, 201].includes(staged.status)) throw new Error(`add-on upload ${key}: ${JSON.stringify(staged.body).slice(0, 600)}`);
  return { key: addOn.key, version: addOn.version };
}

const PREFIX = 'pos_';

/** A link from a child table to its parent, by the id a tree save names it with. */
export interface Relation {
  id: string;
  from: { tableId: string; columns: string[] };
  to: { tableId: string };
}
const RELATIONS = new WeakMap<Record<string, string>, Relation[]>();

export function doors(staff: Caller, connectionId: string, ids: Record<string, string>): Pick<Stand, 'data' | 'insert' | 'post' | 'update' | 'patch' | 'dryCreate' | 'dryUpdate' | 'one' | 'rows'> {
  const data = (ref: string) => {
    const id = ids[ref];
    if (id === undefined) throw new Error(`no table "${ref}" here: ${Object.keys(ids).sort().join(', ')}`);
    return `/api/v1/data/${connectionId}/${encodeURIComponent(id)}`;
  };
  // A tree save names its children by the link's id, as the till's own door does.
  const body = (parent: string, values: Row, children?: Record<string, Row[]>) => {
    if (children === undefined) return { values };
    const linked: Record<string, { values: Row }[]> = {};
    for (const [ref, list] of Object.entries(children)) {
      const relation = (RELATIONS.get(ids) ?? []).find((r) => r.from.tableId === ids[ref] && r.to.tableId === ids[parent]);
      if (relation === undefined) throw new Error(`"${ref}" is no child of "${parent}"`);
      linked[relation.id] = list.map((row) => ({ values: row }));
    }
    return { values, children: linked };
  };
  return {
    data,
    post: (ref, values, children) => staff.post(data(ref), body(ref, values, children)),
    insert: async (ref, values, children) => ok(await staff.post<{ data: Row }>(data(ref), body(ref, values, children)), 201).data,
    patch: (ref, id, values) => staff.patch(`${data(ref)}/${String(id)}`, { values }),
    update: async (ref, id, values) => ok(await staff.patch<{ data: Row }>(`${data(ref)}/${String(id)}`, { values })).data,
    dryCreate: (ref, values, children) => staff.post(`${data(ref)}/dry-run`, body(ref, values, children)),
    dryUpdate: (ref, id, values) => staff.post(`${data(ref)}/${String(id)}/dry-run`, { values }),
    one: async (ref, id) => ok(await staff.get<{ data: Row }>(`${data(ref)}/${String(id)}`)).data,
    rows: async (ref, query = '') => {
      const out: Row[] = [];
      for (let offset = 0; ; offset += 200) {
        const page = ok(await staff.get<{ data: Row[] }>(`${data(ref)}?limit=200&offset=${String(offset)}${query === '' ? '' : `&${query}`}`)).data;
        out.push(...page);
        if (page.length < 200) return out;
      }
    },
  };
}

export async function readIds(staff: Caller, connectionId: string, into: Record<string, string> = {}): Promise<Record<string, string>> {
  const schema = ok(await staff.get<{ model: { tables: { id: string; name: string }[]; relations: Relation[] } }>(`/api/v1/connections/${connectionId}/schema`));
  const ids: Record<string, string> = into;
  RELATIONS.set(ids, schema.model.relations);
  for (const table of schema.model.tables) ids[table.name.startsWith(PREFIX) ? table.name.slice(PREFIX.length) : table.name] = table.id;
  return ids;
}

export async function standUp(engine: Engine, port: number, database: string, options: StandOptions = {}): Promise<Stand> {
  const { addOns = [], addOnSamples = [], sample = false, uploadOnly = [], app = appBundle(), addOnsRepo, ...bootOptions } = options;
  // `CONTRACT_POOL_OF_ONE=1`: every stand's server gets one connection to the shop's database, so everything waits its turn.
  const server = await boot(engine, port, database, { ...bootOptions, ...(process.env['CONTRACT_POOL_OF_ONE'] === '1' ? { poolOfOne: true } : {}) });
  try {
    return await standOn(server, engine, { addOns, addOnSamples, sample, uploadOnly, app, addOnsRepo });
  } catch (error) {
    // A stand that never came up leaves no server behind on its ports.
    await server.stop();
    throw error;
  }
}

async function standOn(server: Server, engine: Engine, options: Required<Pick<StandOptions, 'addOns' | 'addOnSamples' | 'sample' | 'uploadOnly' | 'app'>> & Pick<StandOptions, 'addOnsRepo'>): Promise<Stand> {
  const { addOns, addOnSamples, sample, uploadOnly, app, addOnsRepo } = options;
  const staff = new Caller(server.base, { origin: server.base });
  await staff.signIn(ADMIN.email, ADMIN.password);
  const connectionId = ok(await staff.get<{ connections: { id: string; name: string }[] }>('/api/v1/connections')).connections.find((c) => c.name === 'northwind')!.id;

  const listed: { key: string; version: string }[] = [];
  for (const key of addOns) listed.push(await upload(staff, key, addOnsRepo));
  for (const key of uploadOnly) await upload(staff, key, addOnsRepo);
  const staged = await staff.post(`/api/v1/apps/upload?expectedSha512=${encodeURIComponent(app.integrity)}`, app.buffer);
  if (![200, 201].includes(staged.status)) throw new Error(`upload: ${JSON.stringify(staged.body).slice(0, 1500)}`);
  const body = { key: app.key, version: app.version, connectionId };
  const planned = await staff.post<{ plan: { checksum: string; installable: boolean } }>('/api/v1/apps/plan', body);
  if (planned.status !== 200 || !planned.body.plan.installable) {
    // What stands in the way first: the plan itself lists every column.
    const { create: _create, ...rest } = (planned.body.plan ?? planned.body) as Row;
    throw new Error(`the plan: ${JSON.stringify(rest).slice(0, 3000)}`);
  }
  const installed = await staff.post<{ schema: { created: string[] }; rules: { skipped: unknown[] } }>('/api/v1/apps/install', { ...body, planChecksum: planned.body.plan.checksum, ...(listed.length === 0 ? {} : { addOns: listed }) });
  if (installed.status !== 200) throw new Error(`the install: ${JSON.stringify(installed.body).slice(0, 3000)}\n${server.log().slice(-3000)}`);
  if (installed.body.rules.skipped.length > 0) throw new Error(`the install skipped rules: ${JSON.stringify(installed.body.rules.skipped).slice(0, 3000)}`);
  ok(await staff.patch(`/api/v1/connections/${connectionId}`, { currency: 'USD' }));

  const ids = await readIds(staff, connectionId);
  for (const key of addOnSamples) {
    ok(await staff.post(`/api/v1/add-ons/${key}/sample-data`));
    await until(async () => (ok(await staff.get<{ loaded: boolean }>(`/api/v1/add-ons/${key}/sample-data`)).loaded ? true : undefined), `${key}'s sample to be added`);
  }
  if (sample) {
    ok(await staff.post('/api/v1/apps/pos/sample-data'));
    await until(async () => (ok(await staff.get<{ loaded: boolean }>('/api/v1/apps/pos/sample-data')).loaded ? true : undefined), 'the sample to be added');
  }

  const mine = doors(staff, connectionId, ids);
  let members = 0;
  const member = async (role: 'cashier' | 'manager' | 'owner', name: string, also: readonly string[] = []): Promise<Caller> => {
    members += 1;
    const email = `${role}-${String(members)}-${engine}@till.example`;
    const password = `contract-${role}-${String(members)}-pass!`;
    const roles = ok(await staff.get<{ roles: { id: string; key?: string; name: string }[] }>('/api/v1/roles')).roles;
    const roleIds = [`POS ${role}`, ...also].map((wanted) => {
      const found = roles.find((r) => r.name === wanted);
      if (found === undefined) throw new Error(`no role "${wanted}": ${roles.map((r) => r.name).join(', ')}`);
      return found.id;
    });
    // Invited with exactly these roles; they set a password from the invitation and sign in.
    const invited = ok(await staff.post<{ invite: { token: string } }>('/api/v1/users', { email, name, roleIds }), 201);
    ok(await new Caller(server.base, { origin: server.base }).post('/api/v1/auth/password/reset', { token: invited.invite.token, newPassword: password }));
    const caller = new Caller(server.base, { origin: server.base });
    await caller.signIn(email, password);
    return caller;
  };

  return {
    server,
    staff,
    connectionId,
    ids,
    ...mine,
    config: async () => ok(await staff.get('/apps/pos/staff/surface-config.json')),
    member,
    as: (caller) => doors(caller, connectionId, ids),
    refreshIds: async () => {
      await readIds(staff, connectionId, ids);
    },
  };
}

/** A shop that began on the released version: what it did there, then the update to this build. */
export interface UpdatedShop {
  server: Server;
  staff: Caller;
  connectionId: string;
  ids: Record<string, string>;
  d: ReturnType<typeof doors>;
}

/**
 * The released version installed on the Adminium it was released for, with
 * its own sample and whatever `under` does through that version's doors; then
 * that Adminium stopped, this build's started on the same data, and the app
 * updated — with `addOns` connected as it updates.
 */
export async function standUpFromRelease(
  engine: Engine,
  port: number,
  database: string,
  options: { addOns?: string[]; under?: (d: ReturnType<typeof doors>) => Promise<void> } = {},
): Promise<UpdatedShop> {
  const shop = mkdtempSync(join(tmpdir(), `pos-shop-${database}-`));
  let server = await boot(engine, port, database, { adminium: FROM_ADMINIUM, keep: shop });
  const signIn = async () => {
    const caller = new Caller(server.base, { origin: server.base });
    await caller.signIn(ADMIN.email, ADMIN.password);
    return caller;
  };
  try {
    let staff = await signIn();
    const connectionId = ok(await staff.get<{ connections: { id: string; name: string }[] }>('/api/v1/connections')).connections.find((c) => c.name === 'northwind')!.id;
    ok(await staff.patch(`/api/v1/connections/${connectionId}`, { currency: 'USD' }));
    const put = async (kind: 'add-ons' | 'apps', bundle: { buffer: Buffer; integrity: string }) => {
      const reply = await staff.post(`/api/v1/${kind}/upload?expectedSha512=${encodeURIComponent(bundle.integrity)}`, bundle.buffer);
      if (![200, 201].includes(reply.status)) throw new Error(`upload: ${JSON.stringify(reply.body).slice(0, 800)}`);
    };
    const released = releasedBundle();
    await put('apps', released);
    const body = { key: released.key, version: released.version, connectionId };
    ok(await staff.post('/api/v1/apps/install', { ...body, planChecksum: ok(await staff.post<{ plan: { checksum: string } }>('/api/v1/apps/plan', body)).plan.checksum }));
    ok(await staff.post('/api/v1/apps/pos/sample-data'));
    await until(async () => (ok(await staff.get<{ loaded: boolean }>('/api/v1/apps/pos/sample-data')).loaded ? true : undefined), 'the sample to be added');
    if (options.under !== undefined) await options.under(doors(staff, connectionId, await readIds(staff, connectionId)));

    await server.stop();
    server = await boot(engine, port, database, { keep: shop });
    staff = await signIn();
    for (const key of options.addOns ?? []) await put('add-ons', addOnBundle(key));
    const app = appBundle();
    await put('apps', app);
    const plan = ok(await staff.post<{ plan: { checksum: string; installable: boolean } }>('/api/v1/apps/plan', { key: app.key, version: app.version, connectionId })).plan;
    // From 0.3.4 the booking page's key reads four more settings columns: the operator allows it (update.test proves the question).
    const updated = await staff.post('/api/v1/apps/pos/update', { planChecksum: plan.checksum, publicAccess: true, roleGrants: true, roleTables: true, publicWider: true, ...((options.addOns ?? []).length === 0 ? {} : { addOns: (options.addOns ?? []).map((key) => ({ key, version: addOnBundle(key).version })) }) });
    if (updated.status !== 200) throw new Error(`the update: ${JSON.stringify(updated.body).slice(0, 2000)}`);
    const ids = await readIds(staff, connectionId);
    return { server, staff, connectionId, ids, d: doors(staff, connectionId, ids) };
  } catch (error) {
    await server.stop();
    throw error;
  }
}

const MENU = new WeakMap<object, Map<string, unknown>>();
/**
 * Something the shop sells: the till rings up what is on the menu, at the
 * menu's price. Written once for a name and a price, by whoever may write the menu.
 */
export async function onMenu(shop: Pick<Stand, 'insert'>, name: string, price: number): Promise<unknown> {
  const made = MENU.get(shop) ?? new Map<string, unknown>();
  MENU.set(shop, made);
  const key = `${name} ${String(price)}`;
  if (!made.has(key)) made.set(key, (await shop.insert('menu_items', { name, price, available: true }))['id']);
  return made.get(key);
}
