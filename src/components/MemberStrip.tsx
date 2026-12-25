/**
 * The ticket's guest, once Offers keeps the points: a member with what they
 * have, a guest whose points wait and who is asked, or nobody yet.
 *
 * The question never blocks: Pay stays lit, and paying without an answer is
 * "not now". Its two answers look alike, so nobody taps yes for the guest by
 * its colour.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { money } from '../state/calc';
import { isOffline, pointsState, ticketBrings, usePos } from '../state/store';
import { useT } from '../i18n';
import { Icon } from './Icon';
import { css } from './css';
import { Bold, mainKey, MONO, plainKey, Terms, usePointsWords } from './points';

const strip = (tone: 'accent' | 'plain') => 'flex-shrink:0;margin:10px 12px 0;padding:12px;border-radius:15px;display:grid;gap:10px;font-size:14px;line-height:1.45;color:var(--fg);background:var(--' + (tone === 'accent' ? 'accent-soft' : 'surface-2') + ');';

export function MemberStrip() {
  const s = usePos();
  const t = useT();
  const { pts, day } = usePointsWords();
  const state = pointsState(s);
  // The email a guest gives with their yes; null until the cashier presses for the field.
  const [address, setAddress] = useState<string | null>(null);
  const customerId = s.ticket.customerId;
  const row = customerId === undefined ? undefined : s.members[customerId];
  useEffect(() => setAddress(null), [customerId]);
  if (state === 4) {
    // Moved, and Offers is switched off: the guest stays on the ticket, and nothing is said of points nobody can give.
    if (customerId === undefined) return null;
    return (
      <div data-member="off" style={css(strip('plain'))}>
        <Who name={row?.name ?? t('ticket.member')} />
      </div>
    );
  }
  if (customerId === undefined) {
    return (
      <div data-member="none" style={css(strip('plain') + 'padding:8px;')}>
        <button className="pos-press" onClick={() => s.setFindOpen(true)} style={css(plainKey + 'width:100%;')}>
          <Icon name="award" size={18} />
          {t('points.add')}
        </button>
      </div>
    );
  }
  const guest = s.guestPoints[customerId];
  const off = isOffline(s);
  const name = row?.name ?? guest?.member?.name ?? t('ticket.member');
  const terms = s.programme?.terms ?? null;

  if (guest === undefined || guest.is === 'guest') {
    return (
      <div data-member="guest" style={css(strip('plain'))}>
        <Who
          name={name}
          sub={guest === undefined ? undefined : t('points.notMember')}
          act={
            guest !== undefined && s.programme?.on === true && !off ? (
              <button className="pos-press" disabled={s.pointsBusy} onClick={() => s.setEnrollOpen(true)} style={css(plainKey)}>
                <Icon name="user-plus" size={17} />
                {t('points.enroll')}
              </button>
            ) : undefined
          }
        />
      </div>
    );
  }

  if (guest.is === 'old') {
    const later = s.notNow.includes(`${s.ticket.rid ?? ''}:${customerId}`);
    const ask = !later && s.programme?.on === true;
    const blankEmail = row !== undefined && (row.email ?? '').trim() === '';
    return (
      <div data-member="old" style={css(strip(ask ? 'accent' : 'plain'))}>
        <Who name={name} sub={<Bold k="points.fromBefore" params={{ p: pts(guest.before) }} />} icon="award" />
        {ask && off && <Line icon="wifi-off">{t('points.offlineAsk')}</Line>}
        {ask && !off && (
          <>
            <div style={css('font-size:18px;font-weight:800;line-height:1.3;letter-spacing:-.01em;')}>{t('points.question')}</div>
            <div>
              {t('points.keep')}
              <Terms terms={terms} />
            </div>
            {blankEmail &&
              (address === null ? (
                <button data-add-email="" className="pos-press" onClick={() => setAddress('')} style={css(plainKey + 'height:44px;justify-content:flex-start;')}>
                  <Icon name="at-sign" size={17} />
                  {t('points.addEmail')}
                </button>
              ) : (
                <input id="yes-email" type="email" dir="auto" autoFocus autoComplete="off" value={address} onChange={(e) => setAddress(e.target.value)} aria-label={t('loyalty.email')} placeholder={t('loyalty.email')} style={css('width:100%;height:48px;padding:0 14px;border-radius:13px;border:1.5px solid var(--border-strong);background:var(--surface);color:var(--fg);font-size:15px;font-weight:600;font-family:inherit;box-sizing:border-box;')} />
              ))}
            <div style={css('display:flex;gap:9px;')}>
              <button className="pos-press" disabled={s.pointsBusy} onClick={s.notNowPoints} style={css(plainKey + 'height:54px;flex:1;')}>
                {t('points.notNow')}
              </button>
              <button data-said-yes="" className="pos-press" disabled={s.pointsBusy} onClick={() => void s.sayYes(customerId, blankEmail ? (address ?? '') : '')} style={css(plainKey + 'height:54px;flex:1;')}>
                <Icon name="check" size={18} />
                {t('points.saidYes')}
              </button>
            </div>
          </>
        )}
      </div>
    );
  }

  const member = guest.member!;
  const brings = ticketBrings(s);
  const onTicket = (s.ticket.codes ?? []).map((code) => code.reward?.voucherId);
  const waiting = guest.open.find((one) => !onTicket.includes(one.voucherId));
  return (
    <div data-member="member" style={css(strip('accent'))}>
      <Who
        name={name}
        icon="award"
        // Anybody may look at the till: a guest who owes points reads none, never less.
        sub={
          <>
            <b>{pts(Math.max(0, member.balance))}</b>
            {member.level === null ? '' : ` · ${member.level}`}
          </>
        }
        act={
          off || member.email === null || member.balance <= 0 || s.programme === null || !s.programme.rewards.length ? undefined : (
            <button data-swap="" className="pos-press" disabled={s.pointsBusy} onClick={() => s.openSwap(true)} style={css(mainKey)}>
              <Icon name="gift" size={18} />
              {t('points.swap')}
            </button>
          )
        }
      />
      {off ? (
        <Line icon="wifi-off">{t('points.offlineStrip')}</Line>
      ) : member.balance < 0 ? (
        <div>
          <Bold k="points.below" params={{ p: pts(-member.balance) }} />
        </div>
      ) : (
        brings > 0 && (
          <div data-brings="" style={css('font-weight:600;')}>
            <Bold k="points.brings" params={{ p: pts(brings) }} />
          </div>
        )
      )}
      {!off && member.email !== null && waiting !== undefined && (
        <div style={css('display:flex;align-items:center;gap:9px;')}>
          <span style={css('flex:1;min-width:0;')}>{waiting.until === null ? <Bold k="points.hasRewardOpen" params={{ name: waiting.name }} /> : <Bold k="points.hasReward" params={{ name: waiting.name, date: day(waiting.until, { day: 'numeric', month: 'long' }) }} />}</span>
          <button className="pos-press" disabled={s.pointsBusy || s.ticket.items.length === 0} onClick={() => void s.useReward(waiting.voucherId)} style={css(plainKey + 'height:44px;' + (s.ticket.items.length === 0 ? 'opacity:.55;cursor:not-allowed;' : ''))}>
            {t('points.useIt')}
          </button>
        </div>
      )}
      {!off && member.email === null && <div>{t('points.mobileOnly')}</div>}
    </div>
  );
}

function Who({ name, sub, icon = 'user', act }: { name: string; sub?: ReactNode; icon?: string; act?: ReactNode }) {
  const s = usePos();
  const t = useT();
  return (
    <div style={css('display:flex;align-items:center;gap:10px;')}>
      <Icon name={icon} size={21} color="var(--accent)" />
      <button className="pos-press" onClick={s.openLoyalty} style={css('flex:1;min-width:0;min-height:44px;border:none;background:transparent;color:inherit;font-family:inherit;text-align:start;cursor:pointer;padding:0;')}>
        <span style={css('display:block;font-size:15px;font-weight:800;line-height:1.3;color:var(--accent);overflow-wrap:anywhere;')}><bdi>{name}</bdi></span>
        {sub !== undefined && <span style={css('display:block;font-size:14px;font-weight:600;')}>{sub}</span>}
      </button>
      {act}
      <button className="pos-press" onClick={s.detachMember} aria-label={t('ticket.removeMember')} title={t('ticket.removeMember')} style={css('width:44px;height:44px;border-radius:11px;border:none;background:transparent;color:var(--accent);display:flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0;')}>
        <Icon name="x" size={18} />
      </button>
    </div>
  );
}

function Line({ icon, children }: { icon: string; children: ReactNode }) {
  return (
    <div style={css('display:flex;align-items:center;gap:9px;font-weight:600;')}>
      <Icon name={icon} size={18} color="var(--warn)" />
      <span>{children}</span>
    </div>
  );
}

/** A reward on the ticket, under its items: what came off, and Undo until it is paid. */
export function RewardLine({ code }: { code: { id: string; reward?: { name: string; last4: string; amount: number } } }) {
  const s = usePos();
  const t = useT();
  const reward = code.reward!;
  return (
    <div data-reward-line="" style={css('display:flex;align-items:center;gap:8px;padding:6px 0;')}>
      <span style={css('flex:1;min-width:0;color:var(--pos);font-size:14.5px;font-weight:700;')}>
        {reward.name}
        <span style={css('display:block;font-size:12px;font-weight:600;color:var(--fg-muted);')}>
          {t('points.reward')}
          {reward.last4 !== '' && (
            <>
              {' · '}
              <span dir="ltr" style={css(MONO)}>…{reward.last4}</span>
            </>
          )}
        </span>
      </span>
      <b dir="ltr" style={css('color:var(--pos);font-size:14.5px;' + MONO)}>−{money(reward.amount)}</b>
      <button className="pos-press" onClick={() => void s.undoReward(code.id)} aria-label={t('points.undoName', { name: reward.name })} style={css('height:44px;padding:0 12px;border-radius:11px;border:none;background:transparent;color:var(--accent);font-family:inherit;font-size:14px;font-weight:800;cursor:pointer;flex-shrink:0;')}>
        {t('points.undo')}
      </button>
    </div>
  );
}
