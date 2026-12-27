/** The till's door for moving its points into Offers (`pointsMove.ts`), spoken through the till's own session. */
import type { Desk } from '../data/desk';
import { asSinkError, type RowId } from '../data/sink';
import { MoveRefused } from './move';
import type { PointsMoveDoor } from './pointsMove';

const refusal = (raw: unknown): never => {
  const error = asSinkError(raw);
  if (error.kind === 'refused' || error.kind === 'signed-out') throw new MoveRefused(error.status, error.code, error.reason);
  throw error;
};

export function pointsMoveDoorOf(d: Desk): PointsMoveDoor {
  return {
    // Every row, however many: a guest left out would be a guest's points lost.
    rows: (table, where) => d.rows(table, where, Number.MAX_SAFE_INTEGER).catch(refusal),
    patch: async (table, id, values) => {
      await d.patch(table, id as RowId, values).catch(refusal);
    },
    writtenBy: (table, id) => d.writtenBy(table, id as RowId).catch(refusal),
    create: async (table, values) => {
      await d.create(table, values).catch(refusal);
    },
  };
}
