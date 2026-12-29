/**
 * The till's days in demo books: a company connected by the owner, every line
 * with an account, every question answered, every rule left to run by itself.
 */
import { appBundle, ok } from './harness';
import type { Stand } from './stand';

export const isoDay = (at: number): string => new Date(at).toISOString().slice(0, 10);

interface Entry {
  id: string;
  day: string;
  state: string;
  tax: number | null;
}
interface Sides {
  lines: { line: string; net: number; tax: number }[];
  money: { line: string; amount: number }[];
}
export interface EntryReply {
  sides: Sides | null;
  changed: { entry: { id: string; reason: string | null }; before: Sides; after: Sides } | null;
}
/** Net and tax of each line of the till’s, which the books call `<app>:sales.<rate>`. */
export const salesOf = (sides: Pick<Sides, 'lines'>): Record<string, [number, number]> => Object.fromEntries(sides.lines.map((one) => [one.line.slice(one.line.indexOf(':') + 1), [one.net, one.tax]] as const).filter(([line]) => line.startsWith('sales')).map(([line, sums]) => [line, [...sums]]));

export async function openBooks(s: Stand, name: string, from: number) {
  const admin = s.staff;
  const install = ok(await admin.get<{ apps: { key: string; installId: string }[] }>('/api/v1/apps')).apps.find((one) => one.key === appBundle().key)!;
  const { accountId } = ok(await admin.post<{ accountId: string }>('/api/v1/books/demo', { install: install.installId, company: 'acme', name }));
  const { id } = ok(await admin.post<{ id: string }>('/api/v1/books/company', { accountId, company: 'acme', name, startDay: isoDay(from) }));
  const at = `/api/v1/books/company/${id}`;
  const lists = ok(await admin.get<{ accounts: { id: string; use: string }[]; taxCodes: { id: string; rateBp: number | null }[] }>(`${at}/lists`));

  /** Every line that has no account yet gets one. */
  const match = async (): Promise<void> => {
    for (let round = 0; round < 3; round += 1) {
      const { lines } = ok(await admin.get<{ lines: { line: string; group: string; taxed: boolean; rateBp: number | null; account: string | null }[] }>(`${at}/lines`));
      // A rate of an earlier day may have no code in the demo books, and is not asked for on these days.
      const unset = lines.filter((one) => one.account === null && (!one.taxed || lists.taxCodes.some((x) => x.rateBp === one.rateBp)));
      if (unset.length === 0) return;
      ok(await admin.put(`${at}/lines`, { lines: unset.map((one) => ({ line: one.line, account: (lists.accounts.find((x) => x.use === (one.group === 'money' ? 'money' : 'income')) ?? lists.accounts[0]!).id, taxCode: one.taxed ? lists.taxCodes.find((x) => x.rateBp === one.rateBp)!.id : null })) }));
    }
  };
  await match();
  const state = ok(await admin.get<{ company: Record<string, unknown> }>('/api/v1/books')).company;
  const questions = (state['questions'] ?? []) as { question: string; options?: string[]; about: string | null }[];
  for (const one of questions) ok(await admin.put(`${at}/answers/${one.question}`, { answer: one.options?.includes('yes') === false ? one.options[0]! : 'yes', about: one.about }));
  for (const rule of (state['rules'] ?? state['switches'] ?? []) as { rule: string }[]) ok(await admin.put(`${at}/switches/${rule.rule}`, { gear: 'self', sinceDay: isoDay(from) }));

  const listed = async (list: string): Promise<Entry[]> => ok(await admin.get<{ entries: Entry[] }>(`${at}/entries?list=${list}&limit=100`)).entries;
  const entry = async (one: string): Promise<EntryReply> => ok(await admin.get<EntryReply>(`/api/v1/books/entries/${one}`));
  const proof = async (first: number, last: number) => ok(await admin.get<{ equal: boolean; apps: { orders: number }[] }>(`${at}/proof?from=${isoDay(first)}&to=${isoDay(last)}`));
  return {
    questions: questions.map((one) => one.question),
    match,
    /** The entries of one day on a list. */
    on: async (list: string, day: number) => (await listed(list)).filter((one) => one.day === isoDay(day)),
    entry,
    sides: async (one: string) => {
      const { sides } = await entry(one);
      return { sales: salesOf(sides!), money: sides!.money };
    },
    leaveOut: async (one: string, reason: string) => void ok(await admin.post(`/api/v1/books/entries/${one}/leave-out`, { reason })),
    proof,
    /** What the page would show, for a failure. */
    said: async (first: number, last: number) => (await Promise.all(['needs-you', 'waiting', 'left-out', 'sent'].map(async (list) => `${list}: ${JSON.stringify(await listed(list)).slice(0, 2000)}`))).join('\n') + `\n${JSON.stringify(await proof(first, last)).slice(0, 3000)}`,
  };
}
