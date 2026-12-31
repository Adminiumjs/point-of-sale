/**
 * WORKING HOURS KEPT IN STAFF ROTA INSTEAD OF AT THE TILL.
 *
 * Point of Sale has a small time clock of its own (`time_clock`). A shop that
 * has the Staff rota add-on keeps its hours there: people clock in with their
 * own PIN on the rota's shared clock, breaks and corrections included, and
 * the till only shows who is in and since when.
 *
 * The change is a person's, never the add-on's arrival: a manager links the
 * people (`staff.rota_member_id`) and then switches (`settings.clock_in_rota`).
 * From that save on Adminium refuses a new row in the till's own clock,
 * whoever sends it (`time_clock.states.create`: each new row takes over
 * the moment the settings hold, and one that has it isn't made). Nothing else changes by
 * itself: a row that is open stays open until a person ends it, and every old
 * row stays to read and to correct.
 *
 *   own     no Staff rota here: the till's own clock, as ever
 *   offer   Staff rota is here, and the hours are still the till's
 *   rota    the hours are Staff rota's
 *   gone    the hours are Staff rota's, and it isn't connected (any more)
 */
import type { Desk } from '../data/desk';
import { dbKey, SinkError, type SinkRow } from '../data/sink';
import type { ClockEntry, Staff } from '../data/types';
import { instant } from '../data/venueTime';

export const ROTA_MEMBERS = 'staff-rota:members';
/** The rota's shared clock: a name, a PIN, one press. Connected once with six digits, as any tablet. */
export const ROTA_CLOCK_PATH = '/x/pin';

export type ClockPlace = 'own' | 'offer' | 'rota' | 'gone';
export const clockPlaceOf = (here: boolean, since: string | null): ClockPlace => (since === null ? (here ? 'offer' : 'own') : here ? 'rota' : 'gone');

/** Somebody of the rota, as far as it tells an app: a short name, and whether they are in. */
export interface RotaMember {
  id: string;
  person: string;
  name: string;
  state: 'in' | 'out' | 'break';
  since: number | null;
}

/** A clock-in the till made without a connection, which came after the change. */
export interface LostClockIn {
  staffId: string;
  name: string;
  at: number;
  /** When they clocked out again, still without a connection. */
  until?: number;
  /** The key the till gave the row it couldn't save. Never stored: the keys begin again with the page, and would name somebody else's row. */
  rid?: string;
}

const text = (value: unknown): string | null => (value === null || value === undefined || value === '' ? null : String(value));
const yes = (value: unknown): boolean => value === true || value === 1 || value === '1';
const stateIn = (value: unknown): RotaMember['state'] => (value === 'in' || value === 'break' ? value : 'out');

/** Who still works there. A Staff rota before 1.0.69 doesn't say, and everybody it names is offered. */
const working = (row: SinkRow): boolean => row['active'] === undefined || row['active'] === null || yes(row['active']);

export function memberIn(row: SinkRow): RotaMember {
  const since = text(row['since']);
  const at = since === null ? Number.NaN : instant(since);
  return { id: String(row['id']), person: text(row['person_id']) ?? String(row['id']), name: text(row['short_name']) ?? '', state: stateIn(row['clock_state']), since: Number.isNaN(at) ? null : at };
}

/** One entry for each person: whoever works at two places has the same clock at both. The names in order. */
export function peopleOf(members: readonly RotaMember[], tag?: string): RotaMember[] {
  const seen = new Map<string, RotaMember>();
  for (const one of members) if (!seen.has(one.person)) seen.set(one.person, one);
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name, tag));
}

/** Who may still be chosen for somebody: nobody already linked to another person of the till. */
export function choicesFor(staffId: string, roster: readonly Staff[], members: readonly RotaMember[], tag?: string): RotaMember[] {
  const personOf = new Map(members.map((one) => [one.id, one.person]));
  const taken = new Set(roster.flatMap((one) => (one.id === staffId || one.rotaMember == null ? [] : [personOf.get(one.rotaMember)])));
  return peopleOf(members, tag).filter((one) => !taken.has(one.person));
}

const plain = (name: string): string[] => name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((part) => part !== '');

/** The one who is probably meant ("Mia Kowalska" · "Mia K."), offered first and never linked by itself. */
export function likely(name: string, choices: readonly RotaMember[]): RotaMember | null {
  const [first, ...rest] = plain(name);
  if (first === undefined) return null;
  const fits = choices.filter((one) => {
    const [theirs, ...more] = plain(one.name);
    return theirs === first && (more.length === 0 || rest.length === 0 || more.every((part, i) => (rest[i] ?? '').startsWith(part)));
  });
  return fits.length === 1 ? fits[0]! : null;
}

export interface RotaRead {
  since: string | null;
  /** Null when Staff rota isn't there, or didn't answer. */
  members: RotaMember[] | null;
  /** The till's people and whom each is linked to. */
  links: Record<string, string | null>;
  /** The till's own rows nobody has ended yet. */
  open: ClockEntry[];
}

/** Everything the screen shows, asked now. */
export async function readRota(desk: Desk, here: boolean): Promise<RotaRead> {
  const [[settings], staff, open, members] = await Promise.all([
    desk.rows('settings', undefined, 1),
    desk.rows('staff', undefined, 1000),
    desk.rows('time_clock', { column: 'clock_out', op: 'is_null' }, 1000),
    here ? desk.rows(ROTA_MEMBERS, undefined, 2000).then((rows) => rows.filter(working).map(memberIn), () => null) : null,
  ]);
  return {
    since: text(settings?.['clock_in_rota']),
    members,
    links: Object.fromEntries(staff.map((row) => [String(row['id']), text(row['rota_member_id'])])),
    open: open.map((row) => ({ staffId: String(row['staff_id']), rid: String(row['id']), since: instant(String(row['clock_in'])) })),
  };
}

export const linkTo = (desk: Desk, staffId: string, memberId: string | null): Promise<unknown> => desk.patch('staff', dbKey(staffId), { rota_member_id: memberId === null ? null : dbKey(memberId) });

/** Nobody has saved the shop's settings yet, so there is no row to keep it in. */
export const NO_SETTINGS = 'NO_SETTINGS';

/**
 * The one save that changes where the hours are kept. Answers the moment as Adminium kept it.
 *
 * It never makes the settings row itself: a row made empty takes the column's
 * own tax rate, and every ticket after it would have a tax nobody chose.
 */
export async function keepHoursIn(desk: Desk, where: 'rota' | 'till', now = new Date()): Promise<string | null> {
  const settings = (await desk.rows('settings', undefined, 1))[0];
  if (settings === undefined) throw new SinkError('No settings are saved yet.', 'refused', 409, NO_SETTINGS);
  const reply = await desk.patch('settings', settings['id'] as number, { clock_in_rota: where === 'till' ? null : now.toISOString() });
  return where === 'till' ? null : (text(reply.data['clock_in_rota']) ?? now.toISOString());
}

// ── clock-ins that came too late ─────────────────────────────────────────────

const LOST = 'pos-clock-in-not-kept';

/** Kept on this device until somebody has seen to them: they are somebody's hours. */
export function lostClockIns(): LostClockIn[] {
  try {
    const kept = JSON.parse(localStorage.getItem(LOST) ?? '[]') as unknown;
    return Array.isArray(kept) ? kept.filter((one): one is LostClockIn => typeof one === 'object' && one !== null && typeof (one as LostClockIn).name === 'string' && typeof (one as LostClockIn).at === 'number') : [];
  } catch {
    return [];
  }
}
export function keepLost(lost: readonly LostClockIn[]): void {
  try {
    if (lost.length === 0) localStorage.removeItem(LOST);
    else localStorage.setItem(LOST, JSON.stringify(lost.map((one) => ({ ...one, rid: undefined }))));
  } catch {
    // A device that keeps nothing still shows them until the page is closed.
  }
}
