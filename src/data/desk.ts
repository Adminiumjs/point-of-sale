/**
 * The till's direct doors: what it asks Adminium and needs the answer to NOW.
 *
 * The outbox (`state/outbox.ts`) is for changes that may wait for a
 * connection. These may not: a figure the screen is about to show, a try
 * before a save (a dry run), a gift card paying, a code being looked up. None
 * of them is ever answered from the till's own memory, and none is queued —
 * without a connection they are refused here and the screen says so.
 *
 *   sessionDesk   Adminium's data API, as the signed-in staff member
 *   null          the demo and the tests: there is no server to ask, so the
 *                 till shows its own estimate and calls nothing
 *
 * Tables are named as the outbox names them (`tickets`, `ticket_codes`); an
 * add-on's by its key and short name (`offers:reasons`), which the staff
 * config maps to the name it is stored under.
 *
 * A refusal throws the sink's own `SinkError`, with the server's `details`.
 */
import type { ListCondition } from './snapshotPort';
import type { SessionTransport } from './sessionSource';
import { asSinkError, dbKey, SinkError, type ChildRows, type RowId, type SinkRow } from './sink';

/** One reduction of a ticket, as Adminium worked it out. */
export interface WireApplied {
  line?: unknown;
  name: unknown;
  kind: string;
  amount: number | string;
  typed?: boolean;
}

/** A save's whole answer: the row, and what the rules said beside it. */
export interface DeskReply {
  data: SinkRow;
  /** The reductions on the ticket after this write (Offers). */
  applied?: WireApplied[];
  /** Things worth saying that refused nothing (`better-offer-applied`). */
  told?: { note: string; name?: unknown }[];
  /** A gift card payment: what the card covers, and what is then left to pay. */
  payment?: { amount: number | string; due: number | string };
  /**
   * What a save hands its maker once: for a new gift card, the ticket that
   * prints it. The reply also carries the card's whole code; this door drops
   * it as it reads the reply, so no screen and no store ever holds one.
   */
  once?: { table?: string; key?: string; column: string; print?: string }[];
  /** A refund's limits: what each payment took and can still give back. */
  refund?: {
    refundable?: number | string;
    taxRefundable?: number | string;
    payments?: { key: string; took: number | string; givenBack?: number | string; max: number | string }[];
  };
}

/** What Offers knows of a typed or scanned value; never the value back. */
export interface LookUp {
  found: boolean;
  kind?: 'gift-card' | 'voucher' | 'pack' | 'code';
  /** Which of Offers' tables the row is in, by its short name (`gift_cards`), and the row's key. */
  table?: string;
  key?: string;
  last4?: string;
  record?: Record<string, unknown>;
}

/** A menu item's stock word (Inventory). */
export interface StockWord {
  id: string;
  state: 'in' | 'low' | 'out';
  exact?: number | string;
  after?: number | string;
}

export interface OneByOneReply {
  results: { id?: unknown; ok: boolean; error?: { code: string; reason?: string } }[];
  notRun: number;
}

export interface Desk {
  /** One row by its key. */
  one(ref: string, id: RowId): Promise<SinkRow>;
  /** Every row a condition matches, a page at a time (at most `max`). */
  rows(ref: string, where?: ListCondition, max?: number): Promise<SinkRow[]>;
  /** Who made a row and when, as Adminium's own history has it; null when it does not say. */
  writtenBy(ref: string, id: RowId): Promise<{ by: string | null; at: string } | null>;
  /** A save, sent now. */
  create(ref: string, values: SinkRow, children?: ChildRows[]): Promise<DeskReply>;
  patch(ref: string, id: RowId, values: SinkRow): Promise<DeskReply>;
  /** What a save would answer, with nothing written. */
  dryCreate(ref: string, values: SinkRow, children?: ChildRows[]): Promise<DeskReply>;
  dryUpdate(ref: string, id: RowId, values: SinkRow): Promise<DeskReply>;
  /** The same change to each row, each a save of its own. */
  oneByOne(ref: string, ids: unknown[], values: SinkRow): Promise<OneByOneReply>;
  /** Offers' look-up of a typed or scanned value. */
  lookUp(value: string): Promise<LookUp>;
  /** Inventory's stock words for menu items, at most 60 a call. */
  stockWords(ids: string[]): Promise<StockWord[]>;
  /**
   * Where a new gift card prints, once: Offers draws it for the person who
   * made the card, on the ticket their save was handed. The address answers
   * one time, within a minute.
   */
  cardPrintUrl(cardId: RowId, ticket: string): Promise<string>;
}

let current: Desk | null = null;
/** The desk, or null where there is no server to ask (the demo, the tests). */
export const desk = (): Desk | null => current;
export function setDesk(next: Desk | null): void {
  current = next;
}

/** An add-on's table, by key and short name, as the staff config stores it. */
export function addOnTables(addOns: Readonly<Record<string, { tables?: Readonly<Record<string, string>> }>> | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, addOn] of Object.entries(addOns ?? {})) {
    for (const [short, stored] of Object.entries(addOn.tables ?? {})) out[`${key}:${short}`] = stored;
  }
  return out;
}

const PAGE = 200;
const WORDS_MAX = 60;

/** `once` as the till keeps it: which row and its print ticket — never the value (a card's whole code). */
export function onceOf(raw: unknown): Pick<DeskReply, 'once'> {
  if (!Array.isArray(raw)) return {};
  return {
    once: raw.flatMap((one) => {
      const e = (one ?? {}) as Record<string, unknown>;
      if (typeof e['column'] !== 'string') return [];
      return [
        {
          column: e['column'],
          ...(e['table'] === undefined ? {} : { table: String(e['table']) }),
          ...(e['key'] === undefined ? {} : { key: String(e['key']) }),
          ...(typeof e['print'] === 'string' && e['print'] !== '' ? { print: e['print'] } : {}),
        },
      ];
    }),
  };
}

export function sessionDesk(transport: SessionTransport, tableOfRef: Readonly<Record<string, string>>): Desk {
  const tableOf = (ref: string): string => {
    const table = tableOfRef[ref];
    if (table !== undefined) return table;
    // An add-on's table the config did not list is stored under its key and short name.
    const at = ref.indexOf(':');
    if (at > 0) return `${ref.slice(0, at).replace(/-/g, '_')}_${ref.slice(at + 1)}`;
    throw new SinkError(`unknown ref "${ref}"`, 'refused', 400, 'UNKNOWN_REF');
  };
  const base = async (ref: string): Promise<string> => `/api/v1/data/${encodeURIComponent(await transport.connection())}/${encodeURIComponent(tableOf(ref))}`;
  const read = async <T>(path: string): Promise<T> => {
    try {
      return await transport.get<T>(path);
    } catch (error) {
      throw asSinkError(error);
    }
  };
  /** One retry with a fresh token when the session's has rotated — as the sink does. */
  const send = async <T>(path: string, method: 'POST' | 'PATCH', body: unknown): Promise<T> => {
    try {
      return await transport.mutate<T>(path, method, body);
    } catch (error) {
      if ((error as { code?: string }).code !== 'CSRF_FAILED') throw asSinkError(error);
      await transport.refresh().catch(() => undefined);
      try {
        return await transport.mutate<T>(path, method, body);
      } catch (again) {
        throw asSinkError(again);
      }
    }
  };
  const tree = async (values: SinkRow, children?: ChildRows[]): Promise<{ values: SinkRow; children?: Record<string, { values: SinkRow }[]> }> => {
    if (children === undefined || children.length === 0) return { values };
    const linked: Record<string, { values: SinkRow }[]> = {};
    for (const child of children) linked[await transport.relation(tableOf(child.ref), child.via)] = child.rows.map((row) => ({ values: row }));
    return { values, children: linked };
  };
  const reply = (body: Partial<DeskReply> | null | undefined): DeskReply => ({ ...(body ?? {}), data: body?.data ?? {}, ...onceOf(body?.once) });

  return {
    async one(ref, id) {
      return (await read<{ data?: SinkRow }>(`${await base(ref)}/${encodeURIComponent(String(dbKey(id)))}`)).data ?? {};
    },
    async rows(ref, where, max = 10_000) {
      const out: SinkRow[] = [];
      const filter = where === undefined ? '' : `&where=${encodeURIComponent(JSON.stringify(where))}`;
      for (let offset = 0; offset < max; offset += PAGE) {
        const page = (await read<{ data?: SinkRow[] }>(`${await base(ref)}?limit=${String(PAGE)}&offset=${String(offset)}${filter}`)).data ?? [];
        out.push(...page);
        if (page.length < PAGE) break;
      }
      return out;
    },
    async writtenBy(ref, id) {
      const path = `${await base(ref)}/${encodeURIComponent(String(dbKey(id)))}/history?limit=100`;
      let cursor: string | null = null;
      // Newest first: the row's making is the last entry.
      for (let page = 0; page < 10; page += 1) {
        const answer: { entries?: { createdAt: number; actorLabel?: string | null; action: string }[]; nextCursor?: string | null } = await read(`${path}${cursor === null ? '' : `&cursor=${encodeURIComponent(cursor)}`}`);
        cursor = answer.nextCursor ?? null;
        if (cursor !== null) continue;
        const first = answer.entries?.at(-1);
        return first === undefined || !/create|import|insert/.test(first.action) ? null : { by: first.actorLabel ?? null, at: new Date(first.createdAt).toISOString() };
      }
      return null;
    },
    async create(ref, values, children) {
      return reply(await send<DeskReply>(await base(ref), 'POST', await tree(values, children)));
    },
    async patch(ref, id, values) {
      return reply(await send<DeskReply>(`${await base(ref)}/${encodeURIComponent(String(dbKey(id)))}`, 'PATCH', { values }));
    },
    async dryCreate(ref, values, children) {
      return reply(await send<DeskReply>(`${await base(ref)}/dry-run`, 'POST', await tree(values, children)));
    },
    async dryUpdate(ref, id, values) {
      return reply(await send<DeskReply>(`${await base(ref)}/${encodeURIComponent(String(dbKey(id)))}/dry-run`, 'POST', { values }));
    },
    async oneByOne(ref, ids, values) {
      const answer = await send<Partial<OneByOneReply>>(`${await base(ref)}/one-by-one`, 'POST', { ids, values });
      return { results: answer.results ?? [], notRun: answer.notRun ?? 0 };
    },
    async lookUp(value) {
      const answer = await send<Partial<LookUp> & { data?: Partial<LookUp> }>('/api/v1/add-ons/offers/look-up', 'POST', { value });
      const found = answer.data ?? answer;
      return { ...found, found: found.found === true, ...(found.key === undefined || found.key === null ? {} : { key: String(found.key) }) };
    },
    async cardPrintUrl(cardId, ticket) {
      const answer = await send<{ printUrl?: unknown }>('/api/v1/add-ons/offers/documents/render', 'POST', {
        kind: 'gift-card',
        table: 'gift_cards',
        key: dbKey(cardId),
        once: ticket,
        // The print made when the card is sold: it shows what the card was loaded with.
        values: { first: '1' },
      });
      if (typeof answer.printUrl !== 'string' || answer.printUrl === '') throw new SinkError('no address came back', 'refused', 502, 'NO_PRINT_URL');
      return answer.printUrl;
    },
    async stockWords(ids) {
      const out: StockWord[] = [];
      for (let at = 0; at < ids.length; at += WORDS_MAX) {
        const chunk = ids.slice(at, at + WORDS_MAX);
        const answer = await read<{ data?: StockWord[] }>(`/api/v1/words/inventory/stock?table=${encodeURIComponent('pos:menu_items')}&ids=${chunk.map(encodeURIComponent).join(',')}`);
        out.push(...(answer.data ?? []).map((word) => ({ ...word, id: String(word.id) })));
      }
      return out;
    },
  };
}
