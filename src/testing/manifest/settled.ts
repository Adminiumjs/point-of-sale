/*
 * VENDORED VERBATIM from packages/manifest/src/settled.ts.
 * Never hand-edit this copy: change the monorepo package and re-run
 * `node scripts/sync-manifest-validator.mjs`.
 *
 * WHY A COPY. `@adminium/manifest` is not published to npm and this app is a
 * standalone repo that must build from a clean clone, so it cannot depend on
 * the monorepo. It lives under `testing/` because `zod` is a devDependency
 * here and a runtime dependency the host does not carry — nothing in
 * the shipped bundle's import graph may reach it, which sources.test.ts gates.
 *
 * The only edits are import specifiers: `.js` becomes `.ts`, and the
 * `@adminium/add-on-contracts` package import becomes relative ones.
 */
/**
 * A COLUMN A TOTAL MOVES AFTER THE SAVE, AND WHETHER ANYTHING HEARS IT.
 *
 * A rollup (and the balance it keeps beside it) is settled after a save of
 * the rows under it: a learner's progress saved, the enrolment's count moves,
 * and nobody wrote the enrolment. A formula over such a total moves with it.
 * Such a move is told to rules, the outbox, issues and open screens only of a
 * formula column over the total that carries `announce: true` (the settle
 * tells it once the save has committed). Anything that watches another such
 * column for a change waits for a move it is never told of, so it is refused
 * where it is written, naming the column to watch instead.
 */
import { formulaColumns, type FormulaExpr } from './formula.ts';

interface SettledColumn {
  ref: string;
  rules?: Readonly<Record<string, unknown>> | undefined;
}

/** Whether `ref` moves only when a total settles after a save, and nothing is told of that move. */
export function settledUntold(columns: readonly SettledColumn[], ref: string, seen: ReadonlySet<string> = new Set()): boolean {
  if (seen.has(ref)) return false;
  const column = columns.find((one) => one.ref === ref);
  if (column === undefined) return false;
  const rules = column.rules ?? {};
  if (rules['rollup'] !== undefined) return true;
  // The balance a total keeps beside it (`fee − waived − paid`) is settled with it.
  if (columns.some((other) => ((other.rules?.['rollup'] as { balance?: { column?: unknown } } | undefined)?.balance?.column ?? null) === ref)) return true;
  if (rules['formula'] === undefined || rules['announce'] === true) return false;
  const next = new Set([...seen, ref]);
  return formulaColumns(rules['formula'] as FormulaExpr).some((read) => settledUntold(columns, read, next));
}

/** What a watcher of such a column is told. */
export function settledUntoldMessage(table: string, ref: string): string {
  return `"${table}.${ref}" moves when a total Adminium settles after a save, and nothing is told of that move: watch a formula column over the total that carries "announce": true`;
}
