/**
 * A TILL, as the browser runs it, for a contract file: the store, its outbox
 * and its desk over a signed-in session, wired as `main.tsx` wires them. Each
 * till is its own copy of the app's modules, so two can stand side by side.
 *
 * Tests only; nothing that ships imports it.
 */
import { vi } from 'vitest';

import { ok, until, type Caller } from './harness';

interface StaffAnswer {
  tables?: Record<string, string>;
  connectionId: string;
  installId: string;
  csrfToken: string;
  timezone: string;
  currency: string;
  addOns?: Record<string, { tables?: Record<string, string> }>;
  access?: never;
  payments?: never;
  user?: { name: string; email: string };
}

export type Till = Awaited<ReturnType<typeof openTill>>;

/** `takeUp`: the ticket left on the register stays on it, as after a reload. */
export async function openTill(caller: Caller, { takeUp = false }: { takeUp?: boolean } = {}) {
  vi.resetModules();
  vi.stubEnv('VITE_ADMINIUM_SURFACE_SIDE', 'staff');
  const config = ok(await caller.get<StaffAnswer>('/apps/pos/staff/surface-config.json'));
  const [{ createSessionTransport }, { realTables }, { sessionSink }, { addOnTables, sessionDesk, setDesk, desk }, { setSink, outbox, WRITE_TABLES }, { loadSnapshot, snapshotSource }, { setDataSource }, { setHistory, portHistory }, { setLoyalty, portLoyalty }, { setPayDesk, sessionPayDesk }, { SESSION_STAFF_ID, initialsOf }, { setTenantCurrency }] = await Promise.all([
    import('../data/sessionSource'),
    import('../data/tableOfRef'),
    import('../data/sink'),
    import('../data/desk'),
    import('../state/writes'),
    import('../data/adminiumSource'),
    import('../data/source'),
    import('../data/history'),
    import('../data/loyalty'),
    import('../data/payDesk'),
    import('../data/sessionOperator'),
    import('../i18n/ambient'),
  ]);
  /** The cable: pulled out, no call reaches Adminium. */
  const line = { up: true };
  const through = caller.fetchAs();
  /** What Adminium refused, for a failing step's message. */
  const refusals: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!line.up) throw new TypeError('fetch failed');
    const reply = await through(input, init).catch((error: unknown) => {
      refusals.push(`${init?.method ?? 'GET'} ${String(input).replace(/^.*\/data\/[^/]*\//, '')} never answered: ${String(error)} (${String((error as { cause?: unknown }).cause)})`);
      throw error;
    });
    if (reply.status >= 400) refusals.push(`${init?.method ?? 'GET'} ${String(input).replace(/^.*\/data\/[^/]*\//, '')} ${String(init?.body ?? '').slice(0, 200)} → ${String(reply.status)} ${(await reply.clone().text()).slice(0, 400)}`);
    return reply;
  }) as typeof fetch;
  const transport = createSessionTransport({
    tableOfRef: realTables(config.tables ?? {}),
    connectionId: config.connectionId,
    installId: config.installId,
    staff: { csrfToken: config.csrfToken, timezone: config.timezone, currency: config.currency },
    fetchImpl,
  } as never);
  const snap = await loadSnapshot(transport.port);
  if (snap === null) throw new Error('the till could not read the shop');
  const operator = { id: SESSION_STAFF_ID, name: config.user?.name ?? 'Till', initials: initialsOf(config.user?.name ?? 'Till'), role: '', pin: '' };
  setTenantCurrency(snap.currency);
  setDataSource(snapshotSource(snap, operator, config.user?.email ?? null));
  const optionNames = new Map(snap.groups.flatMap((g) => g.options.map((o) => [o.id, o.name] as const)));
  const past = portHistory(transport.port, { timeZone: snap.timezone, optionName: (id) => optionNames.get(id) ?? null, tableLabel: (id) => snap.tables.find((x) => x.id === id)?.label ?? null });
  setHistory(past);
  const book = portLoyalty(transport.port);
  setLoyalty(book);
  const [{ usePos, pointsState }, { featuresOf, rotaTooOld }, rewards] = await Promise.all([import('../state/store'), import('../features'), book.rewards().catch(() => [])]);
  usePos.setState({ rewards, features: featuresOf(config.addOns as never), rotaOld: rotaTooOld(config.addOns as never), access: config.access ?? null, addOnTables: addOnTables(config.addOns), noSettings: snap.taxRate === null, cardsMoved: snap.cardsMoved, pointsMoved: snap.pointsMoved, clockInRota: snap.clockInRota, ownCards: snap.ownCards });
  const tables = { ...WRITE_TABLES, ...(config.tables ?? {}) };
  setSink(sessionSink(transport, tables));
  setDesk(sessionDesk(transport, { ...tables, ...addOnTables(config.addOns) }));
  setPayDesk(sessionPayDesk(transport, tables['tickets'] ?? 'pos_tickets'));
  // A till that opens takes up a ticket left on the register; each of these begins a new one.
  usePos.setState({ connected: true, ...(takeUp ? {} : { ticket: { number: 0, table: null, seats: 1, openedAt: Date.now(), items: [] } }) });

  const s = () => usePos.getState();
  /** Every toast the till showed, oldest first: they leave the screen, and a failing step wants to know. */
  const said: string[] = [];
  usePos.subscribe((now, was) => {
    if (now.toast !== null && now.toast !== was.toast) said.push(now.toast.msg);
  });
  const calm = async (label = 'the till to be done', ms = 30_000) => {
    // Everything saved, every figure in, and nothing of the points on its way.
    let still = 0;
    await until(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
      const busy = outbox().state().pending > 0 || s().ticketBusy || s().pointsBusy || s().swap.busy || (s().ticket.rid !== undefined && s().ticket.items.length > 0 && s().ticket.server === undefined);
      still = busy ? 0 : still + 1;
      return still >= 4 ? true : undefined;
    }, label, ms);
  };
  return {
    usePos,
    s,
    line,
    said,
    refusals,
    calm,
    desk: () => desk()!,
    outbox,
    points: () => pointsState(s()),
    /** The database's own key for one of the till's. */
    key: (rid: string) => outbox().resolve(rid),
    saved: () => outbox().idle(),
    /** An earlier sale, as Refunds finds it. */
    past,
    /** Pay what is on the register in cash. */
    pay: async () => {
      await calm('the ticket’s figures');
      const rid = s().ticket.rid;
      s().openPay();
      s().setMethod('cash');
      s().cashPreset(500);
      const before = s().lastSale;
      s().onCharge();
      const sale = await until(async () => (s().lastSale !== before && s().lastSale !== null ? s().lastSale! : undefined), 'the sale to close', 30_000).catch((error: unknown) => {
        throw new Error(`${String(error)}; said: ${said.slice(-4).join(' | ')}; paying: ${String(s().paying)}; waiting: ${String(outbox().state().pending)}\n${refusals.slice(-3).join('\n')}`);
      });
      await outbox().idle();
      return { sale, id: outbox().resolve(rid!) };
    },
  };
}
