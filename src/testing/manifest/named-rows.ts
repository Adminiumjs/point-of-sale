/*
 * VENDORED VERBATIM from packages/manifest/src/named-rows.ts.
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
 * WHERE A TABLE NAMES A ROW OF ANOTHER BY ITS NUMBER.
 *
 * A column marked `tableRef` holds a table's stored name; which row of it is
 * meant stands in the column beside it. Nothing in a manifest ties the two:
 * the names do, and every published add-on follows them.
 *
 *   source_table + source_row        record_table + record_key
 *   for_table    + for_record        table_ref    + row_key
 *
 * A `tableRef` column with no such neighbour names a table and no row.
 */

const ENDS = ['row', 'key', 'record'] as const;

/** The column that says which row of the table `tableColumn` names, among a table's columns; undefined when it names no row. */
export function namedRowColumn(tableColumn: string, has: (column: string) => boolean): string | undefined {
  const stem = tableColumn === 'table_ref' ? 'row' : tableColumn.endsWith('_table') ? tableColumn.slice(0, -'_table'.length) : undefined;
  if (stem === undefined) return undefined;
  return ENDS.map((end) => `${stem}_${end}`).find(has);
}
