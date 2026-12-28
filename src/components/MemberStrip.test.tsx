/**
 * WHAT THE TILL SAYS ABOUT A GUEST'S POINTS once Offers keeps them, and the
 * pages of the move. Rendered to static markup (node): the server's render
 * reads the store's first state, so each case writes into that.
 */
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '../i18n';
import { NO_FEATURES } from '../features';
import { Catch } from '../app/Catch';
import type { GuestPoints, Programme } from '../state/memberPoints';
import { usePos, type PosState } from '../state/store';
import { MemberStrip, RewardLine } from './MemberStrip';
import { PointsMoveBanner } from './PointsMoveBanner';
import { SwapSheet } from './SwapSheet';
import { EnrollGuest } from './FindMember';
import { TicketPane } from './TicketPane';
import { Loyalty } from '../screens/Loyalty';
import { csvCell } from '../screens/PointsMove';

const first = usePos.getInitialState();
const were = { ...first };
afterEach(() => void Object.assign(first, were));

const reward = { id: '1', name: 'Croissant', points: 180, worth: 'thing' as const, value: null, what: 'item', source: 'pos:menu_items', sourceRow: '7', minSpend: 0, notAlone: true, days: 30 };
const programme: Programme = { on: true, by: 'money', each: 1, from: 0, months: 36, terms: 'The terms', levels: [], rewards: [reward, { ...reward, id: '2', name: 'Bag of beans', points: 2000 }] };
const dana = { id: '1', memberNo: '1001', name: 'Dana Whitfield', mobile: '4155550132', email: 'dana@example.com', joinedAt: 0, points: 0, lifetime: 0, visits: 0 };
const member = (over = {}): GuestPoints => ({ customerId: '1', is: 'member', said: true, before: 0, open: [], member: { id: '4', name: 'Dana Whitfield', email: 'dana@example.com', mobile: '4155550132', balance: 1083, ever: 1490, level: 'Gold', ...over } });
const inOffers: Partial<PosState> = { connected: true, online: true, features: { ...NO_FEATURES, offers: true, points: true }, pointsMoved: '2027-03-01T09:00:00Z', programme, members: { 1: dana }, ticket: { number: 6305, table: null, seats: 1, openedAt: 0, items: [], customerId: '1', rid: 'tmp:1' } };

const html = (node: ReactElement, state: Partial<PosState>) => {
  Object.assign(first, state);
  return renderToStaticMarkup(<I18nProvider>{node}</I18nProvider>);
};
const strip = (guest: GuestPoints | undefined, more: Partial<PosState> = {}) => html(<MemberStrip />, { ...inOffers, guestPoints: guest === undefined ? {} : { 1: guest }, ...more });

describe('the ticket’s guest', () => {
  it('nobody yet: the way to add one', () => {
    expect(html(<MemberStrip />, { ...inOffers, ticket: { ...inOffers.ticket!, customerId: undefined } })).toContain('Add a member');
  });
  it('a member: points, level and Swap, and a way off the ticket', () => {
    const shown = strip(member());
    expect(shown).toContain('Dana Whitfield');
    expect(shown).toContain('1,083 points');
    expect(shown).toContain('Gold');
    expect(shown).toContain('data-swap=""');
    expect(shown).toContain('aria-label="Take the member off this ticket"');
  });
  it('a guest whose points wait is asked, with two answers that look alike', () => {
    const shown = strip({ ...member(), is: 'old', member: null, before: 214, said: false });
    expect(shown).toContain('<b>214 points</b> from before');
    expect(shown).toContain('“Shall we keep your points going?”');
    expect(shown).toContain('The terms');
    const [no, yes] = [...shown.matchAll(/<button[^>]*style="([^"]*)"[^>]*>(?:(?!<\/button>).)*?(Not now|They said yes)/g)].map((one) => one[1]);
    expect(no).toBeDefined();
    expect(yes).toBe(no);
  });
  it('asked and not now, the question is gone from this ticket; offline it waits', () => {
    const old = { ...member(), is: 'old' as const, member: null, before: 214, said: false };
    expect(strip(old, { notNow: ['tmp:1:1'] })).not.toContain('Shall we');
    const offline = strip(old, { online: false, notNow: [] });
    expect(offline).toContain('We ask at the next visit');
    expect(offline).not.toContain('They said yes');
  });
  it('without a connection a member still earns, and cannot swap', () => {
    const shown = strip(member(), { online: false });
    expect(shown).toContain('Swapping needs a connection. This ticket still earns.');
    expect(shown).not.toContain('data-swap');
  });
  it('a guest who owes points after a refund reads none, never less', () => {
    const shown = strip(member({ balance: -12 }));
    expect(shown).toContain('0 points');
    expect(shown).toContain('12 points</b> still open from a refund');
    expect(shown).not.toContain('-12');
  });
  it('a reward swapped earlier is offered again until it is on the ticket', () => {
    const open = [{ voucherId: '9', name: 'Croissant', last4: '7F2K', until: '2027-04-02', rewardId: '1' }];
    expect(strip({ ...member(), open })).toContain('Use it');
    expect(strip({ ...member(), open }, { ticket: { ...inOffers.ticket!, codes: [{ id: 'c', typed: 'held:9', reward: { voucherId: '9', name: 'Croissant', last4: '7F2K', amount: 3.8 } }] } })).not.toContain('Use it');
  });
  it('somebody who is no member can be enrolled; with Offers off nothing is said of points', () => {
    const guest = { ...member(), is: 'guest' as const, member: null };
    expect(strip(guest)).toContain('Enroll');
    const off = strip(guest, { features: { ...NO_FEATURES } });
    expect(off).toContain('Dana Whitfield');
    expect(off).not.toContain('Enroll');
    expect(off).not.toContain('points');
  });
});

describe('a reward on the ticket', () => {
  const code = { id: 'c', typed: 'held:9', reward: { voucherId: '9', name: 'Croissant', last4: '7F2K', amount: 3.8 } };
  it('says what came off and has its Undo', () => {
    const shown = html(<RewardLine code={code} />, inOffers);
    expect(shown).toContain('…7F2K');
    expect(shown).toContain('−$3.80');
    expect(shown).toContain('aria-label="Undo Croissant"');
  });
  it('is one line on the ticket: neither Offers’ own line nor what was typed shows beside it', () => {
    const items = [{ key: 'a', id: 'croissant', qty: 1, selection: {}, note: '', seat: 0, sent: false }];
    const server = { subtotal: 3.8, discount: 3.8, net: 0, tax: 0, total: 0, rates: [], mode: 'added', due: 0, applied: [{ name: 'Voucher · Croissant', kind: 'voucher', amount: 3.8 }] };
    const shown = html(<TicketPane />, { ...inOffers, guestPoints: { 1: member() }, ticket: { ...inOffers.ticket!, items, codes: [code], server } as never });
    expect(shown.match(/data-reward-line/g)).toHaveLength(1);
    expect(shown).not.toContain('Voucher · Croissant');
    expect(shown).not.toContain('held:9');
  });
});

describe('the swap sheet', () => {
  it('shows every reward, those out of reach with what is missing, and waits for the digits', () => {
    const shown = html(<SwapSheet />, { ...inOffers, guestPoints: { 1: member() }, swap: { open: true, first: '1', busy: false, words: null, wrong: false } });
    expect(shown).toContain('“The last three digits of your mobile?”');
    expect(shown.match(/data-digit/g)).toHaveLength(3);
    expect(shown).toContain('Has 1,083, this costs 2,000');
    expect(shown).toContain('Swap 180 points');
    expect(shown).toContain('aria-disabled="true"');
    expect(shown).toContain('Good for 30 days. Needs something else that is paid for.');
  });
  it('asks a member without a mobile for their email', () => {
    expect(html(<SwapSheet />, { ...inOffers, guestPoints: { 1: member({ mobile: null }) }, swap: { open: true, first: null, busy: false, words: null, wrong: false } })).toContain('“What is your email?”');
  });
});

describe('enrolling', () => {
  it('has the sentence to read out, with this shop’s own rule', () => {
    const none = { ...inOffers, enrollOpen: true, ticket: { ...inOffers.ticket!, customerId: undefined } };
    expect(html(<EnrollGuest />, none)).toContain('“You get 1 point for each $1.00. We keep your name and number for it, and you can leave at any time.”');
    expect(html(<EnrollGuest />, { ...none, programme: { ...programme, by: 'order', each: 10 } })).toContain('“You get 10 points for each visit.');
  });
});

describe('the move', () => {
  const manager = { roles: [{ slug: 'pos-manager' }], tables: {} } as never;
  const look = { guests: 312, withPoints: 201, points: 48210, running: false, doubts: [], rewards: [{ id: '1', name: 'Pumpkin loaf', points: 180, itemId: '8', gone: true }] };
  const two: Partial<PosState> = { ...inOffers, pointsMoved: null, access: { roles: [{ slug: 'pos-owner' }], tables: {} } as never, addOnTables: { 'offers:settings': 'offers_settings' }, pointsMove: { ...first.pointsMove, look } };
  it('is offered to whoever may run it, on a till that has points, and to nobody else', () => {
    expect(html(<PointsMoveBanner />, two)).toContain('Move points into Offers');
    expect(html(<PointsMoveBanner />, { ...two, access: manager })).toContain('Move points into Offers');
    expect(html(<PointsMoveBanner />, { ...two, access: { roles: [], tables: { settings: ['read'] } } as never })).toBe('');
    expect(html(<PointsMoveBanner />, { ...two, pointsMove: { ...first.pointsMove, look: { ...look, points: 0 } } })).toBe('');
    expect(html(<PointsMoveBanner />, { ...two, pointsMoved: '2027-03-01' })).toBe('');
    expect(html(<PointsMoveBanner />, { ...two, features: { ...NO_FEATURES } })).toBe('');
  });
  it('looks first: the figures, and that nobody becomes a member by it', () => {
    const shown = html(<Loyalty />, { ...two, view: 'loyalty', pointsMove: { ...first.pointsMove, open: true, look } });
    for (const words of ['312', '201', '48,210', 'Nobody becomes a member by this.', 'Download the list']) expect(shown).toContain(words);
  });
  it('broken off, says nothing has switched over and goes on', () => {
    const shown = html(<Loyalty />, { ...two, pointsMove: { ...first.pointsMove, open: true, look, broke: true, done: 88, of: 201 } });
    expect(shown).toContain('Stopped after 88 of 201 guests: the connection broke.');
    expect(shown).toContain('Go on');
  });
  it('afterwards shows who waits, and the old rows with their button', () => {
    const after = { movedAt: '2027-03-01T09:00:00Z', guests: 201, points: 48210, yes: 61, brought: 26910, waiting: [{ id: '2', name: 'Theo', mobile: null, points: 214 }], canTurnBack: false, counted: true, sales: [{ ticketId: '7', ticket: '5012', at: '2027-03-02T08:15:00Z', customerId: '2', name: 'Theo', why: 'refund' as const, points: -5, said: false }], doubts: [{ id: 'a', at: '2027-02-01T08:15:00Z', customerId: '2', name: 'Theo', ticket: null, points: 5000, why: 'no-ticket' as const, by: 'Maya', said: false }], late: [{ id: '9', at: '2027-03-01T08:15:00Z', customerId: '1', name: 'Dana Whitfield', ticket: '5179', why: 'offline' as const, points: 9 }] };
    const shown = html(<Loyalty />, { ...two, pointsMoved: '2027-03-01T09:00:00Z', pointsMove: { ...first.pointsMove, open: true, after } });
    for (const words of ['61 guests', '26,910 points came along', '1 March 2030', 'A till that was offline', '+9', 'Take over']) expect(shown.replace('March 1, 2030', '1 March 2030')).toContain(words);
    expect(shown).not.toContain('Turn it back');
    // "Nothing for you to do" only while no row or ticket asks for a word.
    expect(shown).not.toContain('Nothing for you to do.');
    expect(html(<Loyalty />, { ...two, pointsMoved: '2027-03-01T09:00:00Z', pointsMove: { ...first.pointsMove, open: true, after: { ...after, doubts: [], sales: [], late: [] } } })).toContain('Nothing for you to do.');
    // A row with no ticket behind it is there with its writer; only the owner is given the buttons.
    for (const words of ['Rows with no paid ticket behind them', 'Nothing is taken from anybody until you leave a row out.', 'Maya', 'No ticket', '+5,000', 'Tickets from before the move', '−5']) expect(shown).toContain(words);
    const asManager = html(<Loyalty />, { ...two, pointsMoved: '2027-03-01T09:00:00Z', access: manager, pointsMove: { ...first.pointsMove, open: true, after } });
    expect(asManager).toContain('Maya');
    expect(asManager).toContain('The owner decides this');
    for (const button of ['Take over', 'Leave it out', 'Take them off']) {
      expect(shown).toContain(button);
      expect(asManager).not.toContain(button);
    }
  });
  it('a name in the list cannot run as a formula in a spreadsheet', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvCell('+49 171')).toBe("'+49 171");
    expect(csvCell('Whitfield, Dana')).toBe('"Whitfield, Dana"');
    expect(csvCell(-12)).toBe('-12');
  });
});

describe('the loyalty screen', () => {
  it('without Offers, and before the move, is the till’s own', () => {
    for (const state of [{ features: { ...NO_FEATURES }, pointsMoved: null }, { pointsMoved: null }]) {
      const shown = html(<Loyalty />, { ...inOffers, ...state });
      expect(shown).toContain('Enroll');
      expect(shown).not.toContain('Name, number, mobile or email');
    }
  });
  it('with Offers switched off after the move says where the points are', () => {
    expect(html(<Loyalty />, { ...inOffers, features: { ...NO_FEATURES } })).toContain('data-points-off');
  });
});

describe('a screen whose file is gone after an update', () => {
  it('is caught, with "Load again"', () => {
    expect(Catch.getDerivedStateFromError()).toEqual({ failed: true });
    const again = vi.fn();
    const caught = new Catch({ children: 'the screen', again });
    expect(caught.render()).toBe('the screen');
    caught.state = { failed: true };
    const shown = renderToStaticMarkup(<I18nProvider>{caught.render()}</I18nProvider>);
    expect(shown).toContain('role="alert"');
    expect(shown).toContain('Load again');
  });
});
