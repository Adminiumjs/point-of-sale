/**
 * The shop's people, as the manifest tells Adminium of them: who a member is
 * and where a guest's address, name or phone is copied, which emails the
 * do-not-email list may stop (none: a receipt is service mail), and which
 * tables the law keeps.
 *
 * E-mail to contacts reads the declaration for an audience; finding,
 * exporting and erasing a person's data read it for where that person is. A
 * column that holds a guest's address and is not declared here is found by
 * nothing, so the last check of the first block looks for one.
 */
import { describe, expect, it } from 'vitest';

import manifest from '../manifest.json';
import { mailClassFloorIssues, mailClassOf } from './testing/manifest/mail-class.ts';
import { validateManifest } from './testing/manifest/index.ts';

type Json = Record<string, unknown>;
type Column = Json & { ref: string; type: string; references?: string; semantic?: string; rules?: Json & { personal?: boolean; rollup?: Json; validation?: { format?: string } } };
type Table = Json & { ref: string; keep?: Json; columns: Column[] };

const m = manifest as unknown as Json & {
  version: string;
  compatibility: { minAdminiumVersion: string };
  people: (Json & { table: string; copies?: { table: string; column: string; holds: string; via?: string }[] })[];
  outbox: Json & { table: string; recipient: Json; kinds: Record<string, string>; classes: Record<string, string> };
  requiredSchema: { tables: Table[] };
  roles: { key: string; permissions: string[] }[];
  emailTemplates: { key: string }[];
  automations?: unknown[];
};
const table = (ref: string) => m.requiredSchema.tables.find((t) => t.ref === ref)!;
const column = (t: string, ref: string) => table(t).columns.find((c) => c.ref === ref);
const valid = (doc: unknown) => validateManifest(doc as never);
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

describe("the shop's people", () => {
  it('are the loyalty members: their address, their name and its first word, a customer once they have visited, and every copy of a guest', () => {
    expect(m.people).toEqual([
      {
        table: 'customers',
        kind: 'people',
        email: 'email',
        name: 'name',
        firstName: 'firstWordOfName',
        customer: 'visits',
        copies: [
          { table: 'tickets', column: 'receipt_to', holds: 'email', via: 'customer_id' },
          // What a guest said when they joined the points, or swapped some.
          { table: 'points_asks', column: 'email', holds: 'email', via: 'customer_id' },
          { table: 'points_asks', column: 'mobile', holds: 'phone', via: 'customer_id' },
          { table: 'points_asks', column: 'name', holds: 'name', via: 'customer_id' },
          { table: 'points_asks', column: 'proof', holds: 'details', via: 'customer_id' },
          // The email and the mobile their waiting points were brought to.
          { table: 'points_asks', column: 'own_email', holds: 'email', via: 'customer_id' },
          { table: 'points_asks', column: 'own_mobile', holds: 'phone', via: 'customer_id' },
        ],
        // A member may be known by their mobile alone (walk-ins): texts, the do-not-text list and an erasure find them by it.
        phone: 'mobile',
      },
      // A booking's guest is a person of their own, by address or by mobile: the booking form's box for texts is theirs.
      { table: 'reservations', kind: 'people', email: 'email', phone: 'mobile', name: 'name', firstName: 'firstWordOfName' },
    ]);
    // Nothing the shop keeps says yes to news, nor a language, nor that the opt-out line was shown: the consent log alone holds a yes.
    for (const person of m.people) for (const key of ['consent', 'language', 'optOutMark', 'carry', 'company']) expect([person.table, key, person[key]]).toEqual([person.table, key, undefined]);
  });

  it('ask for the Adminium that reads them, and come as a patch', () => {
    expect(m.compatibility.minAdminiumVersion).toBe('0.4.22');
    expect(m.version).toBe('0.3.12');
    expect(valid(m)).toMatchObject({ ok: true });
  });

  it('have one address: the one the outbox writes a member to', () => {
    const person = m.people[0]!;
    expect([m.outbox.recipient['table'], m.outbox.recipient['email'], m.outbox.recipient['name']]).toEqual([person['table'], person['email'], person['name']]);
    // Another address for the same people is refused, so the two cannot drift apart.
    const drifted = copy(m);
    drifted.people[0]!['email'] = 'mobile';
    expect(valid(drifted)).toMatchObject({ ok: false });
  });

  it('are customers by their visits, the points history’s until the points moved, and their paid tickets’ since', () => {
    expect(column('customers', 'visits')).toMatchObject({ type: 'int', rules: { formula: { add: [{ coalesce: ['visits_before', 0] }, { coalesce: ['visits_since', 0] }] } } });
    expect(column('customers', 'visits_before')).toMatchObject({ rules: { rollup: { from: 'loyalty_ledger', via: 'customer_id', sum: 'visit' } } });
    expect(column('customers', 'visits_since')).toMatchObject({ rules: { rollup: { from: 'tickets', via: 'customer_id', sum: 'visit_since' } } });
  });

  it("are copied onto text columns, linked back to the member where the row has a link (a booking has none)", () => {
    for (const c of m.people[0]!.copies ?? []) {
      expect([c.table, c.column, column(c.table, c.column)?.type]).toEqual([c.table, c.column, 'text']);
      if (c.via !== undefined) expect([c.table, c.via, column(c.table, c.via)?.references]).toEqual([c.table, c.via, 'customers']);
    }
    expect(table('reservations').columns.filter((c) => c.references === 'customers')).toEqual([]);
  });

  it("leave no copy of a guest's address, name or phone undeclared on another table but the outbox's own", () => {
    const declared = new Set(m.people.flatMap((p) => (p.copies ?? []).map((c) => `${c.table}.${c.column}`)));
    const reaches = (c: Column) => c.semantic === 'email' || c.rules?.validation?.format === 'email' || c.rules?.validation?.format === 'phone' || c.rules?.personal === true;
    // The shop's own staff are no guests: their sign-in is Adminium's, not a contact's.
    const NOT_GUESTS = [...m.people.map((p) => p.table), m.outbox.table, 'staff'];
    const found = m.requiredSchema.tables
      .filter((t) => !NOT_GUESTS.includes(t.ref))
      .flatMap((t) => {
        // A name counts on a row that also reaches a person (a booking), not on a dish or a reward.
        const person = t.columns.some((c) => c.type === 'text' && c.rules?.personal !== false && reaches(c));
        return t.columns.filter((c) => c.type === 'text' && c.rules?.personal !== false && (reaches(c) || (person && c.semantic === 'name'))).map((c) => `${t.ref}.${c.ref}`);
      });
    expect(table('staff').columns.some((c) => c.semantic === 'email')).toBe(true);
    expect(found.length).toBeGreaterThan(0);
    expect(found.filter((ref) => !declared.has(ref))).toEqual([]);
  });

  it("mark a member's mobile as personal, and the till's roles, which find members by it, may read it", () => {
    expect(column('customers', 'mobile')?.rules?.personal).toBe(true);
    expect(m.roles.map((role) => [role.key, role.permissions.includes('table:@customers:read_pii')])).toEqual([
      ['cashier', true],
      ['manager', true],
      // The owner's role is the manager's with more: what it does not say itself comes from there.
      ['owner', false],
    ]);
    expect(m.roles.find((role) => role.key === 'owner')).toMatchObject({ cloneFrom: 'manager' });
  });
});

describe('the tables the law keeps', () => {
  it('are the money: tickets, payments, refunds and the gift card ledger, kept for tax, and no other', () => {
    const kept = m.requiredSchema.tables.filter((t) => t.keep !== undefined).map((t) => [t.ref, t.keep]);
    expect(kept).toEqual([
      ['tickets', { law: 'tax' }],
      ['payments', { law: 'tax' }],
      ['refunds', { law: 'tax' }],
      ['tip_changes', { law: 'tax' }],
      ['gift_card_ledger', { law: 'tax' }],
    ]);
  });
});

describe("the shop's emails", () => {
  it('are one kind, the receipt, and it is service mail: the do-not-email list never stops it', () => {
    const texts = Object.keys((m.outbox['channels'] ?? {}) as Record<string, string>);
    expect(Object.keys(m.outbox.kinds).filter((kind) => !texts.includes(kind))).toEqual(['receipt']);
    expect(m.outbox.classes['receipt']).toBe('service');
    expect(mailClassOf(m as never, { outboxKind: 'receipt' })).toBe('service');
  });

  it('say a class for every kind, and every class is of a kind', () => {
    expect(Object.keys(m.outbox.classes).sort()).toEqual(Object.keys(m.outbox.kinds).sort());
    expect(m.automations).toBeUndefined();
    expect(mailClassFloorIssues(m as never)).toEqual([]);
    // A kind with no class is refused at this floor, so a kind added later cannot go out unsaid.
    const unsaid = copy(m);
    delete (unsaid.outbox as Json)['classes'];
    expect(mailClassFloorIssues(unsaid as never).length).toBeGreaterThan(0);
    expect(valid(unsaid)).toMatchObject({ ok: false });
  });
});
