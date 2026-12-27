/** Loyalty & rewards once Offers keeps the points: the same screen, with Offers' members, levels and rewards. */
import { useEffect, useState } from 'react';
import { isOffline, pointsState, seesPointsMove, usePos } from '../state/store';
import { levelAbove, type FoundGuest, type MemberEntry } from '../state/memberPoints';
import { initialsOf } from '../state/points';
import { money } from '../state/calc';
import { useI18n, useT, type MessageKey } from '../i18n';
import { Icon } from '../components/Icon';
import { AuxHeader } from '../components/AuxHeader';
import { css } from '../components/css';
import { FindField, FoundList } from '../components/FindMember';
import { Bold, mainKey, MONO, offKey, plainKey, usePointsWords } from '../components/points';

const card = 'background:var(--surface);border:1px solid var(--border);border-radius:20px;padding:20px 22px;';
const KINDS: Record<string, MessageKey> = { earn: 'points.kind.earn', return: 'points.kind.return', swap: 'points.kind.swap', undo: 'points.kind.undo', adjust: 'points.kind.adjust', end: 'points.kind.end', bring: 'points.kind.bring', leave: 'points.kind.leave' };

export function LoyaltyPoints() {
  const s = usePos();
  const t = useT();
  const state = pointsState(s);
  const customerId = s.ticket.customerId;
  const onTicket = customerId === undefined ? undefined : s.members[customerId];
  const back = () => usePos.setState({ view: 'register' });
  // The screen opens on the ticket's own guest.
  useEffect(() => {
    const now = usePos.getState();
    if (state === 3 && now.picked === null && onTicket !== undefined) now.pickGuest({ customerId: onTicket.id, memberId: null, name: onTicket.name, mobile: onTicket.mobile, email: onTicket.email });
  }, [state, onTicket]);
  if (state === 4) {
    return (
      <div style={css('flex:1;min-height:0;display:flex;flex-direction:column;background:var(--bg);')}>
        <AuxHeader title={t('loyalty.title')} onBack={back} backLabel={t('nav.register')} />
        <div role="note" data-points-off="" style={css('max-width:620px;margin:24px auto;padding:16px 18px;border-radius:16px;background:var(--surface);border:1px solid var(--border);font-size:14.5px;line-height:1.5;')}>
          <b>{t('points.offNote')}</b>
          <div style={css('color:var(--fg-muted);margin-top:4px;')}>{t('points.offHint')}</div>
        </div>
      </div>
    );
  }
  return (
    <div style={css('flex:1;min-height:0;display:flex;flex-direction:column;background:var(--bg);')}>
      <AuxHeader title={t('loyalty.title')} sub={t('loyalty.sub')} onBack={back} backLabel={t('nav.register')}>
        <div style={css('margin-inline-start:auto;display:flex;gap:9px;')}>
          {seesPointsMove(s) && (
            <button data-open-move="" className="pos-press" onClick={() => s.openPointsMove(true)} aria-label={t('points.fromTill')} style={css(plainKey)}>
              <Icon name="arrow-left-right" size={17} />
              <span className="aux-back-label">{t('points.fromTill')}</span>
            </button>
          )}
          <button className="pos-press" onClick={() => s.setEnrollOpen(true)} aria-label={t('points.enrollGuest')} style={css(plainKey)}>
            <Icon name="user-plus" size={17} />
            <span className="aux-back-label">{t('points.enrollGuest')}</span>
          </button>
        </div>
      </AuxHeader>
      <div className="pos-scroll" style={css('flex:1;min-height:0;overflow-y:auto;padding:22px 24px;')}>
        <div style={css('display:flex;gap:20px;flex-wrap:wrap;align-items:flex-start;max-width:1040px;margin:0 auto;')}>
          <div style={css('flex:1 1 280px;min-width:260px;display:grid;gap:12px;')}>
            <FindField />
            <FoundList chosen={s.picked} onPick={(guest) => s.pickGuest(guest)} />
            {s.foundQuery.trim() === '' && s.picked === null && <p style={css('margin:0;padding:8px 4px;font-size:14px;color:var(--fg-muted);line-height:1.5;')}>{t('loyalty.startHint')}</p>}
          </div>
          <div style={css('flex:2 1 440px;min-width:300px;display:grid;gap:16px;')}>
            {s.picked === null ? (
              <div style={css('background:var(--surface);border:1px dashed var(--border-strong);border-radius:20px;padding:34px 24px;text-align:center;color:var(--fg-muted);')}>
                <Icon name="award" size={30} color="var(--fg-muted)" />
                <div style={css('font-size:16px;font-weight:800;color:var(--fg);margin-top:10px;')}>{t('loyalty.noneTitle')}</div>
                <div style={css('font-size:14px;margin-top:6px;line-height:1.5;')}>{t('loyalty.noneBody')}</div>
              </div>
            ) : (
              <Person guest={s.picked} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Person({ guest }: { guest: FoundGuest }) {
  const s = usePos();
  const t = useT();
  const { pts, number, day } = usePointsWords();
  const { number: format } = useI18n();
  const off = isOffline(s);
  const onTicket = guest.customerId !== null && s.ticket.customerId === guest.customerId;
  // The ticket's own reading is the newer one: a swap a moment ago is in it.
  const points = (onTicket ? s.guestPoints[guest.customerId!] : undefined) ?? s.pickedPoints;
  const member = points?.member ?? null;
  const above = member === null || s.programme === null ? null : levelAbove(s.programme, member.ever);
  const rewards = s.programme?.rewards ?? [];
  return (
    <>
      <section data-person="" style={css(card + 'padding:24px;box-shadow:var(--shadow);')}>
        <div style={css('display:flex;align-items:center;gap:14px;')}>
          <div aria-hidden="true" style={css('width:54px;height:54px;border-radius:15px;background:var(--accent);color:var(--accent-fg);display:flex;align-items:center;justify-content:center;font-size:19px;font-weight:800;flex-shrink:0;')}>{initialsOf(guest.name)}</div>
          <div style={css('flex:1;min-width:0;')}>
            <h2 style={css('font-size:20px;font-weight:800;letter-spacing:-.02em;margin:0;text-align:start;')}><bdi>{guest.name}</bdi></h2>
            <div style={css('font-size:13px;color:var(--fg-muted);text-align:start;overflow-wrap:anywhere;' + MONO)}><bdi dir="ltr">{[guest.mobile ?? guest.email, member === null ? null : `#${String(10000 + Number(member.id))}`].filter(Boolean).join(' · ')}</bdi></div>
          </div>
          {member?.level != null && <span style={css('font-size:12.5px;font-weight:800;padding:5px 12px;border-radius:20px;flex-shrink:0;background:var(--accent-soft);color:var(--accent);')}>{member.level}</span>}
        </div>
        {points === null || points === undefined ? (
          <div role="status" style={css('margin:18px 0 0;font-size:14px;color:var(--fg-muted);display:flex;align-items:center;gap:12px;flex-wrap:wrap;')}>
            {off || s.pickedUnread ? t('points.noAnswer') : t('loyalty.searching')}
            {(off || s.pickedUnread) && <button className="pos-press" onClick={() => s.pickGuest(guest)} style={css(plainKey)}>{t('catch.again')}</button>}
          </div>
        ) : member === null ? (
          <p style={css('margin:18px 0 0;font-size:15px;')}>{points.is === 'old' ? <Bold k="points.fromBefore" params={{ p: pts(points.before) }} /> : t('points.notMember')}</p>
        ) : (
          <>
            <div style={css('margin:20px 0 0;background:var(--surface-2);border-radius:14px;padding:14px 16px;')}>
              <div style={css('font-size:12.5px;font-weight:700;color:var(--fg-muted);')}>{t('points.title')}</div>
              <div style={css('font-size:30px;font-weight:800;letter-spacing:-.02em;' + MONO)}>{number(Math.max(0, member.balance))}</div>
              {member.balance < 0 && <div style={css('font-size:13.5px;')}><Bold k="points.below" params={{ p: pts(-member.balance) }} /></div>}
              {s.pickedActivity?.ends != null && member.balance > 0 && <div style={css('font-size:13.5px;color:var(--fg-muted);')}>{t('points.ends', { p: pts(s.pickedActivity.ends.points), date: day(s.pickedActivity.ends.on) })}</div>}
            </div>
            {(s.programme?.levels.length ?? 0) > 0 && (
              <>
                <div style={css('display:flex;justify-content:space-between;font-size:13.5px;font-weight:700;color:var(--fg-muted);margin:16px 0 8px;')}>
                  <span>{above === null ? t('points.topLevel') : t('points.toLevel', { p: pts(above.need), level: above.name })}</span>
                  {above !== null && <span style={css(MONO)}>{format(above.pct / 100, { style: 'percent' })}</span>}
                </div>
                <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={above?.pct ?? 100} aria-label={t('points.level')} style={css('height:10px;border-radius:20px;background:var(--surface-3);overflow:hidden;')}>
                  <div style={css('height:100%;width:' + String(above?.pct ?? 100) + '%;border-radius:20px;background:var(--accent);')} />
                </div>
              </>
            )}
          </>
        )}
        <div style={css('display:flex;gap:10px;margin-top:18px;flex-wrap:wrap;')}>
          {onTicket ? (
            <>
              <div style={css('flex:1;display:flex;align-items:center;gap:8px;min-height:48px;padding:0 14px;border-radius:13px;background:var(--pos-soft);color:var(--pos);font-size:14px;font-weight:800;')}>
                <Icon name="check-circle-2" size={18} />
                {t('loyalty.onTicket')}
              </div>
              <button className="pos-press" onClick={s.detachMember} style={css(plainKey)}>{t('loyalty.takeOff')}</button>
            </>
          ) : (
            <button className="pos-press" onClick={() => void s.takeGuest(guest)} style={css(mainKey + 'flex:1;')}>
              <Icon name="user-check" size={18} />
              {t('loyalty.addToTicket')}
            </button>
          )}
        </div>
      </section>
      {member !== null && s.pickedBrought !== null && <BroughtAlong key={s.pickedBrought.askId} />}
      {member !== null && (
        <section style={css(card)}>
          <h3 style={css('font-size:15px;font-weight:800;margin:0 0 14px;')}>{t('loyalty.rewards')}</h3>
          {rewards.length === 0 && <div style={css('font-size:14px;color:var(--fg-muted);')}>{t('loyalty.noRewards')}</div>}
          {member.email === null && <p style={css('margin:0 0 14px;font-size:14px;line-height:1.5;')}>{t('points.mobileOnly')}</p>}
          <div style={css('display:grid;gap:10px;')}>
            {rewards.map((reward) => {
              const enough = member.balance >= reward.points;
              // Points are swapped onto a ticket: a guest who is on none is put on one first.
              const can = enough && onTicket && !off;
              return (
                <div key={reward.id} style={css('display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:14px;border:1px solid var(--border);')}>
                  <Icon name={reward.worth === 'amount' ? 'banknote' : 'gift'} size={21} color="var(--accent)" />
                  <div style={css('flex:1;min-width:0;')}>
                    <div style={css('font-size:15px;font-weight:700;')}>{reward.name}</div>
                    <div style={css('font-size:13px;color:var(--fg-muted);')}>
                      {enough ? pts(reward.points) : t('points.has', { a: number(Math.max(0, member.balance)), b: number(reward.points) })}
                      {reward.minSpend > 0 ? ` · ${t('points.fromAmount', { amount: money(reward.minSpend) })}` : ''}
                    </div>
                  </div>
                  <button className="pos-press" disabled={!can} onClick={() => s.openSwap(true, reward.id)} aria-label={t('points.swapName', { name: reward.name })} style={css(mainKey + 'height:44px;' + (can ? '' : offKey))}>
                    {t('points.swap')}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}
      {member !== null && s.pickedActivity !== null && (
        <section style={css(card)}>
          <h3 style={css('font-size:15px;font-weight:800;margin:0 0 14px;')}>{t('loyalty.activity')}</h3>
          {s.pickedActivity.entries.length === 0 && <div style={css('font-size:14px;color:var(--fg-muted);')}>{t('loyalty.noActivity')}</div>}
          <div style={css('display:grid;gap:12px;')}>{s.pickedActivity.entries.map((entry) => <Row key={entry.id} entry={entry} />)}</div>
        </section>
      )}
    </>
  );
}

/** For a manager: who asked this guest for their old points, and the way to take them back from a wrong person. */
function BroughtAlong() {
  const s = usePos();
  const t = useT();
  const { pts, day } = usePointsWords();
  const [open, setOpen] = useState(false);
  const [why, setWhy] = useState('');
  const brought = s.pickedBrought!;
  const who = [...new Set([brought.by, brought.signedIn].filter((one): one is string => one !== null))].join(' · ') || t('points.unknown');
  const can = why.trim() !== '' && !s.pointsBusy;
  return (
    <section data-brought="" style={css(card)}>
      <div style={css('display:flex;align-items:center;gap:12px;flex-wrap:wrap;font-size:14.5px;line-height:1.5;')}>
        <span style={css('flex:1;min-width:200px;')}><Bold k="points.broughtBy" params={{ p: pts(brought.points), date: brought.at === null ? '' : day(brought.at), who }} /></span>
        <button className="pos-press" aria-expanded={open} onClick={() => setOpen(!open)} style={css(plainKey)}>
          <Icon name="undo-2" size={17} />
          {t('points.takeBack')}
        </button>
      </div>
      {open && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (can) void s.undoBrought(why);
          }}
          style={css('display:grid;gap:10px;margin-top:14px;')}
        >
          <p style={css('margin:0;font-size:14px;line-height:1.5;color:var(--fg-muted);')}>{t('points.takeBackSub')}</p>
          <label style={css('display:grid;gap:6px;font-size:13.5px;font-weight:700;')}>
            {t('points.takeBackWhy')}
            <input value={why} maxLength={200} onChange={(e) => setWhy(e.target.value)} style={css('height:48px;padding:0 14px;border-radius:13px;border:1px solid var(--border-strong);background:var(--surface);color:var(--fg);font:inherit;font-size:16px;font-weight:500;')} />
          </label>
          <button type="submit" className="pos-press" disabled={!can} style={css(mainKey + 'justify-self:start;' + (can ? '' : offKey))}>{t('points.takeBack')}</button>
        </form>
      )}
    </section>
  );
}

function Row({ entry }: { entry: MemberEntry }) {
  const t = useT();
  const { number, day } = usePointsWords();
  const words = KINDS[entry.kind];
  const up = entry.points > 0;
  return (
    <div style={css('display:flex;align-items:center;gap:12px;')}>
      <span aria-hidden="true" style={css('width:34px;height:34px;border-radius:10px;flex-shrink:0;display:flex;align-items:center;justify-content:center;background:var(--' + (up ? 'pos-soft' : 'accent-soft') + ');color:var(--' + (up ? 'pos' : 'accent') + ');')}>
        <Icon name={up ? 'plus' : entry.kind === 'swap' ? 'gift' : 'undo-2'} size={16} />
      </span>
      <div style={css('flex:1;min-width:0;')}>
        <div style={css('font-size:14px;font-weight:700;')}>{words === undefined ? t('points.title') : t(words)}</div>
        <div style={css('font-size:12.5px;color:var(--fg-muted);')}>{[day(entry.at, { day: 'numeric', month: 'short', year: 'numeric' }), entry.label].filter(Boolean).join(' · ')}</div>
      </div>
      <b dir="ltr" style={css('font-size:14.5px;' + MONO)}>{(up ? '+' : '−') + number(Math.abs(entry.points))}</b>
    </div>
  );
}
