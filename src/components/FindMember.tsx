/**
 * A member for the ticket: found by name, number, mobile or email, or somebody
 * new who has just said yes to the sentence the cashier reads out.
 */
import { useEffect, useState } from 'react';
import { usePos } from '../state/store';
import { money } from '../state/calc';
import { mobileKey, type FoundGuest } from '../state/memberPoints';
import { initialsOf } from '../state/points';
import { useT } from '../i18n';
import { Icon } from './Icon';
import { css } from './css';
import { mainKey, MONO, offKey, plainKey, Sheet, Terms, usePointsWords } from './points';
import { TillTextsBox } from './TillTextsBox';

/** The field that finds people: a pause in typing is a search, and a scanner's Enter is one at once. */
export function FindField({ autoFocus = false }: { autoFocus?: boolean }) {
  const find = usePos((s) => s.findGuests);
  const asked = usePos((s) => s.foundQuery);
  const t = useT();
  const [query, setQuery] = useState(asked);
  useEffect(() => {
    if (query === asked) return;
    const timer = setTimeout(() => find(query), 250);
    return () => clearTimeout(timer);
  }, [query, asked, find]);
  return (
    <div style={css('display:flex;align-items:center;gap:10px;height:54px;padding:0 15px;border-radius:14px;border:1.5px solid var(--border-strong);background:var(--surface);')}>
      <Icon name="search" size={19} color="var(--fg-muted)" />
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') find(query);
        }}
        aria-label={t('points.findHint')}
        placeholder={t('points.findHint')}
        autoComplete="off"
        autoFocus={autoFocus}
        inputMode="search"
        style={css('flex:1;min-width:0;height:48px;border:none;background:transparent;outline:none;font-size:16px;font-weight:600;font-family:inherit;color:var(--fg);')}
      />
      <Icon name="scan-line" size={18} color="var(--fg-muted)" />
    </div>
  );
}

/** What the search came to: the people, or why there are none. */
export function FoundList({ chosen, onPick }: { chosen?: FoundGuest | null; onPick: (guest: FoundGuest) => void }) {
  const s = usePos();
  const t = useT();
  if (s.foundQuery.trim() === '') return null;
  if (s.foundBusy) return <p role="status" style={css('margin:0;padding:12px 4px;font-size:14px;color:var(--fg-muted);')}>{t('loyalty.searching')}</p>;
  if (s.found === null || s.found.length === 0) {
    return (
      <p role="status" style={css('margin:0;padding:20px 4px;text-align:center;font-size:14px;color:var(--fg-muted);')}>
        {t(s.found === null ? 'points.noAnswer' : 'points.nobody')}
      </p>
    );
  }
  return (
    <div style={css('display:grid;gap:8px;')}>
      {s.found.map((guest) => {
        const on = chosen != null && chosen.customerId === guest.customerId && chosen.memberId === guest.memberId;
        return (
          <button key={`${guest.customerId ?? ''}:${guest.memberId ?? ''}`} data-found="" className="pos-press" aria-pressed={chosen === undefined ? undefined : on} onClick={() => onPick(guest)} style={css('display:flex;align-items:center;gap:11px;min-height:64px;padding:11px 13px;border-radius:15px;text-align:start;font-family:inherit;color:var(--fg);cursor:pointer;border:1.5px solid ' + (on ? 'var(--accent)' : 'var(--border)') + ';background:' + (on ? 'var(--accent-soft)' : 'var(--surface)') + ';')}>
            <span aria-hidden="true" style={css('width:40px;height:40px;border-radius:12px;flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:800;background:' + (on ? 'var(--accent)' : 'var(--surface-3)') + ';color:' + (on ? 'var(--accent-fg)' : 'var(--fg-muted)') + ';')}>{initialsOf(guest.name)}</span>
            <span style={css('flex:1;min-width:0;')}>
              <span style={css('display:block;font-size:15px;font-weight:700;')}><bdi>{guest.name}</bdi></span>
              <span style={css('display:block;font-size:12.5px;color:var(--fg-muted);text-align:start;overflow:hidden;text-overflow:ellipsis;' + MONO)}><bdi dir="ltr">{guest.mobile ?? guest.email ?? ''}</bdi></span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function FindMember() {
  const s = usePos();
  const t = useT();
  if (!s.findOpen) return null;
  return (
    <Sheet
      id="find-member"
      icon="award"
      title={t('points.add')}
      width={480}
      onClose={() => s.setFindOpen(false)}
      foot={
        <button
          className="pos-press"
          onClick={() => {
            const typed = s.foundQuery;
            s.setFindOpen(false);
            s.setEnrollOpen(true);
            usePos.setState({ foundQuery: typed });
          }}
          style={css(mainKey + 'height:56px;flex:1;font-size:16px;')}
        >
          <Icon name="user-plus" size={18} />
          {t('points.enrollGuest')}
        </button>
      }
    >
      <div style={css('display:grid;gap:12px;')}>
        <FindField autoFocus />
        <FoundList onPick={(guest) => void s.takeGuest(guest)} />
      </div>
    </Sheet>
  );
}

/** Somebody new, or the guest on the ticket who is no member yet. */
export function EnrollGuest() {
  const open = usePos((s) => s.enrollOpen);
  return open ? <Enrolling /> : null;
}

function Enrolling() {
  const s = usePos();
  const t = useT();
  const { pts } = usePointsWords();
  const here = s.view === 'register' && s.ticket.customerId !== undefined ? s.members[s.ticket.customerId] : undefined;
  // What was typed to look for them is not typed again.
  const typed = here === undefined ? s.foundQuery.trim() : '';
  const [name, setName] = useState(here?.name ?? (/\p{L}/u.test(typed) && !typed.includes('@') ? typed : ''));
  const [mobile, setMobile] = useState(here?.mobile ?? (typed !== '' && !/[\p{L}@]/u.test(typed) ? typed : ''));
  const [email, setEmail] = useState(here?.email ?? (typed.includes('@') ? typed : ''));
  const [textsOk, setTextsOk] = useState(false);
  const [saving, setSaving] = useState(false);
  const programme = s.programme;
  const reachable = mobile.trim() === '' ? /^\S+@\S+\.\S+$/.test(email.trim()) : mobileKey(mobile) !== null && (email.trim() === '' || /^\S+@\S+\.\S+$/.test(email.trim()));
  const can = name.trim() !== '' && reachable && !saving;
  const close = () => {
    s.setEnrollOpen(false);
    usePos.setState({ foundQuery: '', found: [] });
  };
  const yes = async () => {
    if (!can) return;
    setSaving(true);
    const joined = await s.enrollGuest({ name, mobile, email, textsOk });
    setSaving(false);
    if (joined) close();
  };
  const field = 'width:100%;height:50px;padding:0 14px;border-radius:13px;border:1.5px solid var(--border-strong);background:var(--surface);color:var(--fg);font-size:15px;font-weight:600;font-family:inherit;box-sizing:border-box;';
  const label = 'display:block;font-size:12.5px;font-weight:800;color:var(--fg-muted);margin-bottom:6px;';
  const each = programme?.each ?? 1;
  return (
    <Sheet
      id="enroll"
      icon="user-plus"
      title={t('points.enrollGuest')}
      width={480}
      onClose={close}
      foot={
        <>
          <button className="pos-press" onClick={close} style={css(plainKey + 'height:56px;')}>
            {t('common.cancel')}
          </button>
          <button data-enroll-yes="" className="pos-press" aria-disabled={!can} onClick={() => void yes()} style={css(mainKey + 'height:56px;flex:1;font-size:16px;' + (can ? '' : offKey))}>
            <Icon name="check" size={18} />
            {t('points.saidYes')}
          </button>
        </>
      }
    >
      <div style={css('display:grid;gap:13px;')}>
        <label>
          <span style={css(label)}>{t('loyalty.name')}</span>
          <input id="enroll-name" dir="auto" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" autoFocus={name === ''} style={css(field)} />
        </label>
        <div style={css('display:grid;grid-template-columns:1fr 1fr;gap:11px;')}>
          <label>
            <span style={css(label)}>{t('points.mobile')}</span>
            <input id="enroll-mobile" type="tel" dir="ltr" value={mobile} onChange={(e) => setMobile(e.target.value)} autoComplete="off" autoFocus={name !== '' && mobile === ''} style={css(field)} />
          </label>
          <label>
            <span style={css(label)}>{t('loyalty.email')}</span>
            <input id="enroll-email" type="email" dir="auto" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t('points.orThis')} autoComplete="off" style={css(field)} />
          </label>
        </div>
        <TillTextsBox id="enroll-texts" mobile={mobile} checked={textsOk} onChange={setTextsOk} />
        <div style={css('padding:13px 14px;border-radius:14px;background:var(--accent-soft);')}>
          <p style={css('margin:0 0 4px;font-size:12.5px;font-weight:800;color:var(--fg-muted);')}>{t('points.readOut')}</p>
          <p style={css('margin:0;font-size:16px;font-weight:700;line-height:1.4;')}>{programme?.by === 'order' ? t('points.readOrder', { p: pts(each) }) : t('points.readMoney', { p: pts(each), amount: money(1) })}</p>
          <Terms terms={programme?.terms ?? null} />
        </div>
        {email.trim() === '' && <p style={css('margin:0;font-size:13.5px;color:var(--fg-muted);line-height:1.5;')}>{t('points.noEmailMeans')}</p>}
      </div>
    </Sheet>
  );
}
