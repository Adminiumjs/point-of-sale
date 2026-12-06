/**
 * The guests' pages behind their surface's gate (`../app/gate.ts`): closed (the owner switched this address off), or
 * for invited guests only (the café keeps no guest accounts to sign in with). The venue's name and phone, read on
 * every surface; the legal band stays under it, and the legal pages stay open.
 */
import { useT } from '../i18n';
import { Icon } from '../components/Icon';
import { css } from '../components/css';
import { useGate } from '../app/gate';
import { useGuests } from './store';

export function Gated() {
  const t = useT();
  const gate = useGate();
  const venue = useGuests((s) => s.venue);
  const name = venue?.name || t('guest.theVenue');
  const closed = gate === 'closed';
  return (
    <div data-screen="Gated" data-gate={gate ?? ''} style={css('display:flex;flex-direction:column;align-items:center;text-align:center;gap:14px;padding:30px 0;')}>
      <div aria-hidden="true" style={css('width:64px;height:64px;border-radius:calc(var(--radius-card) + 4px);background:var(--surface-2);border:1px solid var(--border);color:var(--fg-muted);display:flex;align-items:center;justify-content:center;')}>
        <Icon name={closed ? 'calendar-x' : 'lock-keyhole'} size={30} />
      </div>
      <div>
        <h2 style={css('margin:0;font-family:var(--font-heading);font-size:var(--text-2xl);font-weight:var(--weight-heavy);letter-spacing:-.025em;')}>{t(closed ? 'guest.gateClosedTitle' : 'guest.gateInvitedTitle')}</h2>
        <p style={css('margin:6px 0 0;font-size:var(--text-md);color:var(--fg-muted);line-height:1.5;')}>
          {venue?.phone ? <WithPhone text={t('guest.gateCallUs', { venue: name, phone: PHONE })} phone={venue.phone} /> : t('guest.gateAsk', { venue: name })}
        </p>
      </div>
    </div>
  );
}

const PHONE = '\u0000';

/** A sentence with the venue's phone in it, the number kept whole and in its own direction. */
function WithPhone({ text, phone }: { text: string; phone: string }) {
  const [before, after = ''] = text.split(PHONE);
  return (
    <>
      {before}
      <bdi dir="ltr" style={css('white-space:nowrap;')}>{phone}</bdi>
      {after}
    </>
  );
}
