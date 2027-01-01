/** What the staff screen shows while the hours are the till's, once they are Staff rota's, and when it has gone. */
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';

import { NO_FEATURES } from '../features';
import { I18nProvider } from '../i18n';
import type { RotaMember } from '../state/rotaClock';
import { usePos, type PosState } from '../state/store';
import { StaffClock } from './StaffClock';

const first = usePos.getInitialState();
const were = { ...first };
afterEach(() => void Object.assign(first, were));

const now = Date.now();
const members: RotaMember[] = [
  { id: '1', person: '11', name: 'Mia K.', state: 'in', since: now - 60_000 },
  { id: '2', person: '12', name: 'Ali D.', state: 'break', since: now - 60_000 },
];
const who = (id: string, name: string, rotaMember: string | null) => ({ id, name, initials: 'X', role: '', pin: '', rotaMember });
const manager = { roles: [{ slug: 'pos-manager' }], tables: { settings: ['read', 'update'] } } as unknown as PosState['access'];
const cashier = { roles: [{ slug: 'pos-cashier' }], tables: { settings: ['read'] } } as unknown as PosState['access'];
const base: Partial<PosState> = { connected: true, online: true, access: manager, features: { ...NO_FEATURES, 'rota-clock': true }, rotaMembers: members, clock: [], clockLost: [], roster: [who('1', 'Mia', '1'), who('2', 'Ali', '2'), who('3', 'Jon', null)] };
const show = (state: Partial<PosState>): string => {
  Object.assign(first, base, state);
  return renderToStaticMarkup(<I18nProvider><StaffClock /></I18nProvider>);
};
const count = (html: string, what: string): number => html.split(what).length - 1;

describe('staff & time clock', () => {
  it('without Staff rota it is the till’s own clock, and nothing is said of another', () => {
    const html = show({ features: { ...NO_FEATURES }, rotaMembers: null });
    expect(html).not.toContain('data-rota');
    expect(count(html, '>Clock in</button>')).toBe(3);
  });

  it('with Staff rota the change is offered to a manager, and never to a cashier', () => {
    const html = show({});
    expect(html).toContain('data-rota="offer"');
    expect(html).toContain('Not linked yet: Jon.');
    expect(count(html, '>Clock in</button>')).toBe(3);
    expect(html).not.toContain('data-rota-open');
    expect(show({ access: cashier })).not.toContain('data-rota');
  });

  it('once it is there the rota says who is in, its clock opens, and only an open entry is ended here', () => {
    const html = show({ clockInRota: new Date(now - 3_600_000).toISOString(), clock: [{ staffId: '3', rid: '9', since: now - 86_400_000 }] });
    expect(html).toContain('Clocked in since');
    expect(html).toContain('On a break since');
    expect(html).toContain('Not linked to Staff rota');
    expect(html).toContain('2 on shift');
    expect(count(html, 'data-rota-open')).toBe(3);
    expect(count(html, 'data-still-open')).toBe(1);
    expect(count(html, '>Clock out at the till</button>')).toBe(1);
    expect(html).toContain('Correct older hours');
  });

  it('two weeks later nothing of the till’s own is left to correct', () => {
    expect(show({ clockInRota: new Date(now - 15 * 86_400_000).toISOString() })).not.toContain('data-ask-hours');
  });

  it('when it has gone nobody clocks in on a clock that would refuse them', () => {
    const gone = { features: { ...NO_FEATURES }, rotaMembers: null, clockInRota: new Date(now - 3_600_000).toISOString() };
    const html = show(gone);
    expect(html).toContain('data-rota="gone"');
    expect(html).not.toContain('>Clock in</button>');
    expect(html).toContain('Keep hours at the till again');
    expect(show({ ...gone, access: cashier })).toContain('Ask a manager.');
    expect(show({ ...gone, access: cashier })).not.toContain('Keep hours at the till again');
  });

  it('a Staff rota too old to tell who is in asks for its update, not for a connection', () => {
    const old = { features: { ...NO_FEATURES }, rotaMembers: null, rotaOld: true, clockInRota: new Date(now - 3_600_000).toISOString() };
    const html = show(old);
    expect(html).toContain('this Staff rota is too old');
    expect(html).toContain('Update Staff rota in Adminium');
    expect(html).not.toContain('connected');
    expect(show({ ...old, access: cashier })).toContain('Ask a manager.');
  });
});
