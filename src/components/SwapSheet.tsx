/**
 * Points for a reward: which one, and the guest's proof that they are the
 * member — the last three digits of their mobile, or their email. A number
 * said aloud finds a member and never spends their points.
 *
 * The digits have keys of their own here, so no keyboard slides over the
 * rewards; a real keyboard's digits work too.
 */
import { useEffect, useRef, useState } from 'react';
import { usePos } from '../state/store';
import { itemById, money } from '../state/calc';
import { useT } from '../i18n';
import { Icon } from './Icon';
import { css } from './css';
import { mainKey, MONO, offKey, plainKey, Sheet, usePointsWords } from './points';

export function SwapSheet() {
  const open = usePos((s) => s.swap.open);
  return open ? <Swapping /> : null;
}

function Swapping() {
  const s = usePos();
  const t = useT();
  const { pts, number } = usePointsWords();
  const customerId = s.ticket.customerId;
  const member = customerId === undefined ? null : (s.guestPoints[customerId]?.member ?? null);
  const rewards = s.programme?.rewards ?? [];
  const canPay = (points: number) => member !== null && member.balance >= points;
  const [chosen, setChosen] = useState<string | null>(s.swap.first);
  const [digits, setDigits] = useState('');
  const [email, setEmail] = useState('');
  // A member without a mobile has only their email to show for it.
  const [byEmail, setByEmail] = useState(member !== null && member.mobile === null);
  const reward = rewards.find((one) => one.id === chosen && canPay(one.points));
  const proof = byEmail ? email.trim() : digits;
  const ready = reward !== undefined && (byEmail ? proof.includes('@') : proof.length === 3) && !s.swap.busy;
  const push = (key: string) => {
    if (s.swap.wrong || s.swap.words !== null) usePos.setState((st) => ({ swap: { ...st.swap, words: null, wrong: false } }));
    setDigits((was) => (key === 'x' ? was.slice(0, -1) : s.swap.wrong ? key : was.length < 3 ? was + key : was));
  };
  const typed = useRef(push);
  typed.current = push;
  const on = useRef(byEmail);
  on.current = byEmail;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (on.current) return;
      if (/^\d$/.test(e.key)) typed.current(e.key);
      else if (e.key === 'Backspace') typed.current('x');
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  if (member === null) return null;
  const go = () => {
    if (ready) void s.swapReward(reward.id, proof);
  };
  const enoughForAny = rewards.some((one) => canPay(one.points));
  return (
    <Sheet
      id="swap"
      icon="gift"
      title={t('points.swapTitle')}
      sub={`${member.name || (s.members[customerId!]?.name ?? '')}, ${pts(Math.max(0, member.balance))}`}
      width={700}
      onClose={() => s.openSwap(false)}
      foot={
        <>
          {member.email !== null && member.mobile !== null && (
            <button
              className="pos-press"
              onClick={() => {
                setByEmail(!byEmail);
                usePos.setState((st) => ({ swap: { ...st.swap, words: null, wrong: false } }));
              }}
              style={css(plainKey + 'height:56px;')}
            >
              <Icon name={byEmail ? 'phone-call' : 'at-sign'} size={18} />
              {t(byEmail ? 'points.useDigits' : 'points.useEmail')}
            </button>
          )}
          <button data-swap-go="" className="pos-press" aria-disabled={!ready} onClick={go} style={css(mainKey + 'height:56px;flex:1;font-size:16px;' + (ready ? '' : offKey))}>
            <Icon name="check" size={18} />
            {reward === undefined && !enoughForAny ? t('points.notEnoughYet') : reward === undefined ? t('points.swap') : t('points.swapN', { p: pts(reward.points) })}
          </button>
        </>
      }
    >
      <div className="swap-grid" style={css('display:grid;gap:22px;')}>
        <div role="radiogroup" aria-label={t('loyalty.rewards')} style={css('display:grid;gap:9px;align-content:start;')}>
          {rewards.map((one) => {
            const can = canPay(one.points);
            const mine = one.id === reward?.id;
            const icon = one.worth === 'amount' ? 'banknote' : one.sourceRow === null ? 'gift' : (s.rewards.find((old) => old.itemId === one.sourceRow)?.icon ?? 'gift');
            return (
              <button
                key={one.id}
                role="radio"
                aria-checked={mine}
                aria-disabled={!can}
                className="pos-press"
                onClick={() => {
                  if (can) setChosen(one.id);
                  usePos.setState((st) => ({ swap: { ...st.swap, words: null, wrong: false } }));
                }}
                style={css('display:flex;align-items:center;gap:12px;min-height:62px;padding:9px 13px;border-radius:15px;text-align:start;font-family:inherit;color:var(--fg);cursor:' + (can ? 'pointer' : 'not-allowed') + ';border:1.5px solid ' + (mine ? 'var(--accent)' : 'var(--border-strong)') + ';background:' + (mine ? 'var(--accent-soft)' : can ? 'var(--surface)' : 'var(--surface-2)') + ';')}
              >
                <Icon name={icon} size={21} color={mine ? 'var(--accent)' : can ? 'var(--fg)' : 'var(--fg-muted)'} />
                <span style={css('flex:1;min-width:0;')}>
                  <span style={css('display:block;font-size:15px;font-weight:700;color:' + (can ? 'var(--fg)' : 'var(--fg-muted)') + ';')}>{one.name}</span>
                  {!can && <span style={css('display:block;font-size:12.5px;font-weight:600;color:var(--fg-muted);')}>{t('points.has', { a: number(Math.max(0, member.balance)), b: number(one.points) })}</span>}
                </span>
                <b style={css('font-size:14.5px;color:' + (can ? 'var(--fg)' : 'var(--fg-muted)') + ';' + MONO)}>{number(one.points)}</b>
              </button>
            );
          })}
          {reward !== undefined && (
            <p style={css('margin:3px 0 0;font-size:14px;color:var(--fg-muted);')}>
              {[t('points.goodFor', { n: number(reward.days) }, reward.days), ...(reward.notAlone ? [t('points.needsPaid')] : []), ...(reward.minSpend > 0 ? [t('points.fromAmount', { amount: money(reward.minSpend) })] : [])].join(' ')}
              {reward.sourceRow !== null && reward.what !== 'category' && itemById(reward.sourceRow) !== undefined && s.unavail.includes(reward.sourceRow) ? ` ${t('loyalty.toastItemOff', { name: reward.name })}` : ''}
            </p>
          )}
        </div>
        <div style={css('display:grid;gap:10px;align-content:start;')}>
          <label htmlFor="swap-email" style={css('font-size:15px;font-weight:800;line-height:1.3;')}>{t(byEmail ? 'points.askEmail' : 'points.askDigits')}</label>
          {byEmail ? (
            <input
              id="swap-email"
              type="email"
              dir="ltr"
              autoFocus
              autoComplete="off"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (s.swap.words !== null) usePos.setState((st) => ({ swap: { ...st.swap, words: null, wrong: false } }));
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') go();
              }}
              aria-invalid={s.swap.wrong || undefined}
              aria-describedby={s.swap.words === null ? undefined : 'swap-words'}
              style={css('width:100%;height:54px;padding:0 14px;border-radius:13px;border:2px solid var(--' + (s.swap.wrong ? 'danger' : 'border-strong') + ');background:var(--surface);color:var(--fg);font-size:15px;font-weight:600;font-family:inherit;box-sizing:border-box;')}
            />
          ) : (
            <div role="group" aria-label={t('points.digits')} dir="ltr" style={css('display:flex;gap:9px;')}>
              {[0, 1, 2].map((i) => (
                <span key={i} data-digit="" style={css('flex:1;height:58px;border-radius:13px;border:2px solid var(--' + (s.swap.wrong ? 'danger' : i === digits.length ? 'accent' : 'fg-subtle') + ');display:flex;align-items:center;justify-content:center;font-size:25px;font-weight:700;' + MONO)}>
                  {digits[i] ?? ''}
                </span>
              ))}
            </div>
          )}
          {s.swap.words !== null && (
            <p id="swap-words" role="alert" style={css('margin:0;color:var(--danger);font-size:14px;font-weight:700;')}>
              {s.swap.words}
            </p>
          )}
          {!byEmail && (
            <div data-pad="" dir="ltr" style={css('display:grid;grid-template-columns:repeat(3,1fr);gap:8px;')}>
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'x'].map((key, i) =>
                key === '' ? (
                  <span key={i} />
                ) : (
                  <button key={key} className="pos-press" onClick={() => push(key)} aria-label={key === 'x' ? t('points.delete') : undefined} style={css(plainKey + 'height:54px;padding:0;font-size:21px;font-weight:700;' + MONO)}>
                    {key === 'x' ? <Icon name="delete" size={21} /> : key}
                  </button>
                ),
              )}
            </div>
          )}
        </div>
      </div>
    </Sheet>
  );
}
