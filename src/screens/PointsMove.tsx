/** Moving the till's own points into Offers: a look, the settings, one button — and, afterwards, who still waits. */
import { useState, type ReactNode } from 'react';
import { decidesPoints, isOffline, pointsState, usePos } from '../state/store';
import type { DoubtRow } from '../state/pointsMove';
import { money } from '../state/calc';
import { TIERS } from '../state/points';
import { beforeUntil, BEFORE_MONTHS } from '../state/memberPoints';
import { useI18n, useT, type MessageKey } from '../i18n';
import { Icon } from '../components/Icon';
import { AuxHeader } from '../components/AuxHeader';
import { css } from '../components/css';
import { mainKey, MONO, offKey, plainKey, usePointsWords } from '../components/points';

const card = 'background:var(--surface);border:1px solid var(--border);border-radius:16px;';

/** One value of a CSV file. A name that starts like a formula is kept as words, so no spreadsheet runs it. */
export function csvCell(value: string | number): string {
  if (typeof value === 'number') return String(value);
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function PointsMove() {
  const s = usePos();
  const t = useT();
  const { number } = usePointsWords();
  const after = pointsState(s) === 3;
  const [settings, setSettings] = useState(false);
  const move = s.pointsMove;
  const step = after || move.busy || move.broke ? 2 : settings ? 1 : 0;
  return (
    <div style={css('flex:1;min-height:0;display:flex;flex-direction:column;background:var(--bg);')}>
      <AuxHeader title={t('points.banner')} sub={t(after ? 'points.afterSub' : 'points.moveSub')} onBack={() => s.openPointsMove(false)} backLabel={t('loyalty.title')} />
      <div className="pos-scroll" style={css('flex:1;min-height:0;overflow-y:auto;padding:24px;')}>
        <div style={css('max-width:980px;margin:0 auto;display:grid;gap:16px;')}>
          {!after && (
            <ol style={css('display:flex;flex-wrap:wrap;gap:10px 22px;margin:0;padding:0;list-style:none;')}>
              {(['points.step.look', 'points.step.settings', 'points.step.move'] as const).map((word, i) => (
                <li key={word} aria-current={i === step ? 'step' : undefined} style={css('display:flex;align-items:center;gap:9px;font-size:14.5px;font-weight:700;color:var(--' + (i <= step ? 'fg' : 'fg-muted') + ');')}>
                  <span aria-hidden="true" style={css('width:28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:800;' + (i <= step ? 'background:var(--accent);color:var(--accent-fg);' : 'background:var(--surface-3);color:var(--fg-muted);'))}>{i < step ? <Icon name="check" size={15} /> : number(i + 1)}</span>
                  {t(word)}
                </li>
              ))}
            </ol>
          )}
          {after ? <After /> : move.busy ? <Moving /> : move.broke ? <Broke /> : settings ? <Settings onBack={() => setSettings(false)} /> : <Look onNext={() => setSettings(true)} />}
        </div>
      </div>
    </div>
  );
}

function Figure({ title, value, sub }: { title: string; value: string; sub?: string }) {
  return (
    <div style={css(card + 'padding:16px 18px;flex:1 1 200px;')}>
      <div style={css('font-size:14px;font-weight:600;color:var(--fg-muted);')}>{title}</div>
      <div style={css('font-size:25px;font-weight:800;letter-spacing:-.02em;margin-top:2px;')}>{value}</div>
      {sub !== undefined && <div style={css('font-size:14px;color:var(--fg-muted);')}>{sub}</div>}
    </div>
  );
}

function Note({ tone, icon, title, sub, children, alert }: { tone: 'pos' | 'warn' | 'accent' | 'plain'; icon: string; title: string; sub?: string; children?: ReactNode; alert?: boolean }) {
  return (
    <div role={alert ? 'alert' : 'status'} data-move-note={tone} style={css(card + 'padding:18px;display:flex;align-items:center;gap:14px;flex-wrap:wrap;' + (tone === 'plain' ? '' : `background:var(--${tone}-soft);border-color:transparent;`))}>
      <Icon name={icon} size={24} color={tone === 'plain' ? 'var(--fg)' : `var(--${tone})`} />
      <div style={css('flex:1;min-width:220px;')}>
        <div style={css('font-size:15.5px;font-weight:800;')}>{title}</div>
        {sub !== undefined && <div style={css('font-size:14px;line-height:1.5;margin-top:2px;')}>{sub}</div>}
      </div>
      {children}
    </div>
  );
}

/** The figures on their way; or no answer came, and they are asked for again when pressed. */
function Reading() {
  const s = usePos();
  const t = useT();
  if (!isOffline(s) && !s.pointsMove.unread) return <p role="status" style={css('font-size:14.5px;color:var(--fg-muted);')}>{t('loyalty.searching')}</p>;
  return (
    <Note tone="warn" icon="wifi-off" title={t('points.noAnswer')}>
      <button data-read-again="" className="pos-press" onClick={() => void s.lookPoints()} style={css(plainKey)}>{t('catch.again')}</button>
    </Note>
  );
}

const cell = 'padding:13px 18px;text-align:start;font-size:14.5px;border-top:1px solid var(--border);';
/** How many rows are drawn at once: the next come up as these are decided. */
const SHOWN = 60;

/** A list the owner goes through: its title, what it means, and a table. */
function Rows({ mark, title, sub, heads, children }: { mark: Record<string, string>; title: string; sub: string; heads: MessageKey[]; children: ReactNode }) {
  const s = usePos();
  const t = useT();
  return (
    <section {...mark} style={css(card + 'overflow:hidden;')}>
      <div style={css('padding:18px;')}>
        <h2 style={css('font-size:16px;font-weight:800;margin:0;')}>{title}</h2>
        <div style={css('font-size:14px;color:var(--fg-muted);margin-top:3px;line-height:1.5;')}>{sub}</div>
        {!decidesPoints(s) && <div style={css('font-size:14px;margin-top:6px;line-height:1.5;')}>{t('points.ownerOnly')}</div>}
      </div>
      <div style={css('overflow-x:auto;')}>
        <table style={css('width:100%;border-collapse:collapse;')}>
          <thead>
            <tr>
              {heads.map((word) => (
                <th key={word} scope="col" style={css(cell + 'background:var(--surface-2);font-weight:700;' + (word === 'points.title' ? 'text-align:end;' : ''))}>{t(word)}</th>
              ))}
              <td style={css(cell + 'background:var(--surface-2);')} />
            </tr>
          </thead>
          <tbody>{children}</tbody>
        </table>
      </div>
    </section>
  );
}

function Moment({ at }: { at: string }) {
  const { date } = useI18n();
  return (
    <>
      {date(new Date(at), { day: 'numeric', month: 'short', year: 'numeric' })}
      <div style={css('text-align:start;font-size:13px;color:var(--fg-muted);' + MONO)}><bdi dir="ltr">{date(new Date(at), { hour: '2-digit', minute: '2-digit' })}</bdi></div>
    </>
  );
}
function Signed({ points }: { points: number }) {
  const { number } = usePointsWords();
  return <span dir="ltr" style={css(MONO)}>{(points > 0 ? '+' : '−') + number(Math.abs(points))}</span>;
}

const WHY: Record<DoubtRow['why'], MessageKey> = { 'by-hand': 'points.whyHand', 'no-ticket': 'points.whyNoTicket', ticket: 'points.whyTicket', twice: 'points.whyTwice' };

/** Rows no paid ticket stands behind, with who wrote them: the owner's to count or to leave out. */
function Doubts({ rows, counted }: { rows: DoubtRow[]; counted: boolean }) {
  const s = usePos();
  const t = useT();
  const { pts } = usePointsWords();
  if (rows.length === 0) return null;
  const mine = decidesPoints(s);
  const { busy } = s.pointsMove;
  const small = css(plainKey + 'height:44px;');
  const writers = [...new Set(rows.map((row) => row.by))].map((by) => ({ who: by ?? t('points.unknown'), ids: rows.filter((row) => row.by === by).map((row) => row.id) })).filter((one) => one.ids.length > 1);
  return (
    <Rows mark={{ 'data-doubts': '' }} title={t('points.doubts')} sub={t(counted ? 'points.doubtsCounted' : 'points.doubtsSub')} heads={['points.day', 'points.writer', 'points.guest', 'points.why', 'points.title']}>
      {mine &&
        writers.map((one) => (
          <tr key={`all:${one.who}`} data-writer={one.who}>
            <td colSpan={6} style={css(cell)}>
              <div style={css('display:flex;gap:9px;flex-wrap:wrap;justify-content:flex-end;')}>
                <button className="pos-press" disabled={busy} onClick={() => void s.decideRows(one.ids, true)} style={small}>{t('points.countAll', { who: one.who })}</button>
                <button className="pos-press" disabled={busy} onClick={() => void s.decideRows(one.ids, false)} style={small}>{t('points.leaveAll', { who: one.who })}</button>
              </div>
            </td>
          </tr>
        ))}
      {rows.slice(0, SHOWN).map((row) => (
        <tr key={row.id} data-doubt={row.id}>
          <td style={css(cell)}><Moment at={row.at} /></td>
          <td style={css(cell)}><b dir="auto">{row.by ?? t('points.unknown')}</b></td>
          <td style={css(cell)}>
            <b dir="auto">{row.name}</b>
            {row.ticket !== null && <div style={css('font-size:13px;color:var(--fg-muted);')}>{t('points.ticketNo', { n: row.ticket })}</div>}
          </td>
          <td style={css(cell)}>
            {t(WHY[row.why])}
            {row.said && counted && <div style={css('font-size:13px;color:var(--fg-muted);line-height:1.45;max-width:260px;')}>{t('points.saidFix')}</div>}
          </td>
          <td style={css(cell + 'text-align:end;font-weight:800;')}><Signed points={row.points} /></td>
          <td style={css(cell)}>
            {mine && (
              <div style={css('display:flex;gap:9px;flex-wrap:wrap;justify-content:flex-end;')}>
                <button className="pos-press" disabled={busy} onClick={() => void s.decideRows([row.id], true)} aria-label={t('points.countItName', { p: pts(row.points), name: row.name })} style={small}>{t('points.countIt')}</button>
                <button className="pos-press" disabled={busy} onClick={() => void s.decideRows([row.id], false)} aria-label={t('points.leaveOutName', { p: pts(row.points), name: row.name })} style={small}>{t('points.leaveOut')}</button>
              </div>
            )}
          </td>
        </tr>
      ))}
    </Rows>
  );
}

function Look({ onNext }: { onNext: () => void }) {
  const s = usePos();
  const t = useT();
  const { number, day } = usePointsWords();
  const look = s.pointsMove.look;
  const [saving, setSaving] = useState(false);
  if (look === null) {
    return <Reading />;
  }
  const download = async () => {
    setSaving(true);
    const list = await s.pointsGuests();
    setSaving(false);
    if (list === null) {
      s.showToast(t('points.noAnswer'), 'error');
      return;
    }
    const head = [t('points.csvNumber'), t('loyalty.name'), t('points.mobile'), t('loyalty.email'), t('points.title'), t('points.csvEver')];
    const text = [head, ...list.map((one) => [one.number, one.name, one.mobile, one.email, one.points, one.ever])].map((row) => row.map(csvCell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF', text], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${t('points.csvFile')}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  const will: [string, string, string][] = [
    ['user', t('points.will1'), t('points.will1Sub')],
    ['message-square', t('points.will2'), `${t('points.question')} ${t('points.will2Sub')}`],
    ['clock', t('points.will3', { date: day(beforeUntil(new Date().toISOString())) }), t('points.will3Sub')],
    ['receipt-text', t('points.will4'), t('points.will4Sub')],
  ];
  return (
    <>
      {s.pointsMove.back && <Note tone="pos" icon="check-circle-2" title={t('points.turnedBack')} sub={t('points.turnedBackSub')} />}
      <div style={css('display:flex;gap:14px;flex-wrap:wrap;')}>
        <Figure title={t('points.guestsIn')} value={number(look.guests)} />
        <Figure title={t('points.havePoints')} value={number(look.withPoints)} />
        <Figure title={t('points.inAll')} value={number(look.points)} />
      </div>
      <section style={css(card + 'padding:20px;')}>
        <h2 style={css('font-size:17px;font-weight:800;margin:0 0 14px;')}>{t('points.whatHappens')}</h2>
        <div style={css('display:grid;gap:14px;')}>
          {will.map(([icon, title, sub]) => (
            <div key={icon} style={css('display:flex;gap:13px;')}>
              <Icon name={icon} size={21} color="var(--accent)" />
              <div style={css('flex:1;min-width:0;font-size:14.5px;line-height:1.5;')}>
                <b>{title}</b>
                <div style={css('color:var(--fg-muted);')}>{sub}</div>
              </div>
            </div>
          ))}
        </div>
      </section>
      <Doubts rows={look.doubts} counted={false} />
      <div style={css('display:flex;gap:10px;flex-wrap:wrap;')}>
        <button data-move-next="" className="pos-press" onClick={onNext} style={css(mainKey + 'height:54px;')}>
          {t('points.toSettings')}
        </button>
        {look.withPoints > 0 && (
          <button className="pos-press" disabled={saving} onClick={() => void download()} style={css(plainKey + 'height:54px;')}>
            <Icon name="arrow-down-left" size={18} />
            {t('points.download')}
          </button>
        )}
      </div>
    </>
  );
}

function Settings({ onBack }: { onBack: () => void }) {
  const s = usePos();
  const t = useT();
  const { pts, number, comma } = usePointsWords();
  const { look, outcome } = s.pointsMove;
  const off = isOffline(s);
  const chip = (words: string, tone: 'warn' | 'accent') => <span style={css(`display:inline-block;margin-inline-start:8px;padding:3px 10px;border-radius:20px;font-size:12.5px;font-weight:700;background:var(--${tone}-soft);color:var(--${tone});`)}>{words}</span>;
  const [a, b, c] = TIERS.map((step) => number(step.from)) as [string, string, string];
  const rows: { left: string; right: ReactNode }[] = [
    ...(look?.running === true
      ? []
      : [
          { left: t('points.ruleEach', { p: pts(1), amount: money(1) }), right: t('points.same') },
          { left: TIERS.map((step) => t(('points.level.' + step.tier) as MessageKey)).join(', '), right: t('points.sameLevels', { a, b, c }) },
        ]),
    ...(look?.rewards ?? []).map((reward) => ({ left: `${reward.name}${comma}${pts(reward.points)}`, right: reward.gone ? <>{t('points.comesOff')}{chip(t('points.gone'), 'warn')}</> : t('points.freeThing') })),
    ...(look?.running === true ? [] : [{ left: t('points.neverEnded'), right: <>{t('points.endAfter', { n: number(BEFORE_MONTHS) }, BEFORE_MONTHS)}{chip(t('points.new'), 'accent')}</> }]),
  ];
  const said = outcome === null || outcome.state === 'done' ? null : outcome.state === 'blocked' ? t('points.blocked', { tickets: outcome.tickets.map((one) => `#${one}`).join(comma) }) : t(outcome.state === 'ask-owner' ? 'points.askOwner' : outcome.state === 'ending' ? 'points.ending' : outcome.state === 'busy' ? 'points.busy' : 'points.refused');
  const cell = 'padding:14px 18px;text-align:start;font-size:14.5px;vertical-align:top;border-top:1px solid var(--border);';
  return (
    <>
      <section style={css(card + 'overflow:hidden;')}>
        <div style={css('padding:18px;')}>
          <h2 style={css('font-size:17px;font-weight:800;margin:0;')}>{t('points.takenOver')}</h2>
          <div style={css('font-size:14px;color:var(--fg-muted);margin-top:3px;line-height:1.5;')}>{t(look?.running === true ? 'points.staysThere' : 'points.changeLater')}</div>
        </div>
        <table style={css('width:100%;border-collapse:collapse;')}>
          <thead>
            <tr>
              <th scope="col" style={css(cell + 'background:var(--surface-2);font-weight:700;width:44%;')}>{t('points.inTill')}</th>
              <th scope="col" style={css(cell + 'background:var(--surface-2);font-weight:700;')}>{t('points.inOffers')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                <td style={css(cell + 'font-weight:600;')}>{row.left}</td>
                <td style={css(cell)}>{row.right}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {said !== null && <Note tone="warn" icon="alert-triangle" title={said} alert />}
      {off && <Note tone="warn" icon="wifi-off" title={t('points.noAnswer')} alert />}
      <div style={css('display:flex;gap:10px;align-items:center;flex-wrap:wrap;')}>
        <button className="pos-press" onClick={onBack} style={css(plainKey + 'height:54px;')}>{t('points.back')}</button>
        <button data-move-go="" className="pos-press" disabled={off || look === null} onClick={() => void s.movePoints()} style={css(mainKey + 'height:54px;' + (off || look === null ? offKey : ''))}>
          <Icon name="award" size={18} />
          {t('points.moveNow')}
        </button>
        <span style={css('font-size:14px;color:var(--fg-muted);')}>{t('points.canTurnBack')}</span>
      </div>
    </>
  );
}

function Moving() {
  const { done, of } = usePos((s) => s.pointsMove);
  const t = useT();
  const { number } = usePointsWords();
  const pct = of === 0 ? 0 : Math.round((done / of) * 100);
  return (
    <section role="status" style={css(card + 'padding:22px;display:grid;gap:12px;')}>
      <h2 style={css('font-size:17px;font-weight:800;margin:0;')}>{t('points.moving')}</h2>
      <div style={css('font-size:14.5px;')}>{t('points.progress', { a: number(done), b: number(of) })}</div>
      <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={t('points.moving')} style={css('height:12px;border-radius:20px;background:var(--surface-3);overflow:hidden;')}>
        <div style={css('height:100%;width:' + String(pct) + '%;border-radius:20px;background:var(--accent);transition:width .2s;')} />
      </div>
      <div style={css('font-size:14px;color:var(--fg-muted);line-height:1.5;')}>{t('points.progressSub')}</div>
    </section>
  );
}

function Broke() {
  const s = usePos();
  const t = useT();
  const { number } = usePointsWords();
  return (
    <Note tone="warn" icon="wifi-off" title={t('points.broke', { a: number(s.pointsMove.done), b: number(s.pointsMove.of) })} sub={t('points.brokeSub')} alert>
      <button data-move-go="" className="pos-press" onClick={() => void s.movePoints()} style={css(mainKey)}>{t('points.goOn')}</button>
    </Note>
  );
}

function After() {
  const s = usePos();
  const t = useT();
  const { pts, guests, day } = usePointsWords();
  const [list, setList] = useState(false);
  const { after, outcome, busy } = s.pointsMove;
  if (after === null) {
    return <Reading />;
  }
  const both = (g: number, p: number) => t('points.guestsPoints', { g: guests(g), p: pts(p) });
  const decides = decidesPoints(s);
  const turnBack = after.canTurnBack && decides && (
    <button data-turn-back="" className="pos-press" disabled={busy} onClick={() => void s.turnBackPoints()} style={css(plainKey)}>
      <Icon name="undo-2" size={17} />
      {t('points.turnBack')}
    </button>
  );
  return (
    <>
      {outcome?.state === 'done' && (
        <Note tone="pos" icon="check-circle-2" title={t('points.moved', { g: guests(outcome.guests), p: pts(outcome.points) })} sub={t('points.movedSub')}>
          {turnBack}
        </Note>
      )}
      <div style={css('display:flex;gap:14px;flex-wrap:wrap;')}>
        <Figure title={t('points.stillWaiting')} value={guests(after.waiting.length)} sub={pts(after.points - after.brought)} />
        <Figure title={t('points.saidYesTitle')} value={guests(after.yes)} sub={t('points.cameAlong', { p: pts(after.brought) })} />
        <Figure title={t('points.movedOn')} value={day(after.movedAt)} sub={both(after.guests, after.points)} />
      </div>
      <section style={css(card + 'overflow:hidden;')}>
        <div style={css('padding:18px;display:flex;align-items:center;gap:14px;flex-wrap:wrap;')}>
          <Icon name="message-square" size={22} />
          <div style={css('flex:1;min-width:220px;font-size:14.5px;line-height:1.5;')}>
            {/* Said only while nothing below asks for a word. */}
            {after.doubts.length + after.sales.length + after.late.length === 0 && <b>{t('points.nothingToDo')}</b>}
            <div style={css('color:var(--fg-muted);')}>{t('points.keptUntil', { date: day(beforeUntil(after.movedAt)) })}</div>
          </div>
          {outcome?.state !== 'done' && turnBack}
          {after.waiting.length > 0 && (
            <button className="pos-press" aria-expanded={list} onClick={() => setList(!list)} style={css(plainKey)}>
              <Icon name="users" size={17} />
              {t(list ? 'points.hideWaits' : 'points.whoWaits')}
            </button>
          )}
        </div>
        {list && (
          <ul style={css('margin:0;padding:0;list-style:none;')}>
            {after.waiting.map((one) => (
              <li key={one.id} style={css(cell + 'display:flex;gap:12px;')}>
                <span style={css('flex:1;min-width:0;font-weight:700;text-align:start;')}><bdi>{one.name}</bdi></span>
                <span style={css('color:var(--fg-muted);' + MONO)}><bdi dir="ltr">{one.mobile ?? ''}</bdi></span>
                <b>{pts(one.points)}</b>
              </li>
            ))}
          </ul>
        )}
      </section>
      <Doubts rows={after.doubts} counted={after.counted} />
      {after.sales.length > 0 && (
        <Rows mark={{ 'data-late-sales': '' }} title={t('points.sales')} sub={t('points.salesSub')} heads={['points.day', 'points.guest', 'points.why', 'points.title']}>
          {after.sales.map((sale) => {
            const what = t(sale.said ? 'points.byHandDone' : sale.points > 0 ? 'points.addThem' : 'points.takeOff');
            return (
              <tr key={`${sale.ticketId}:${sale.why}`}>
                <td style={css(cell)}><Moment at={sale.at} /></td>
                <td style={css(cell)}>
                  <b dir="auto">{sale.name}</b>
                  {sale.ticket !== null && <div style={css('font-size:13px;color:var(--fg-muted);')}>{t('points.ticketNo', { n: sale.ticket })}</div>}
                </td>
                <td style={css(cell)}>{t(sale.why === 'refund' ? 'points.whyRefund' : 'points.whyOffline')}</td>
                <td style={css(cell + 'text-align:end;font-weight:800;')}><Signed points={sale.points} /></td>
                <td style={css(cell + 'text-align:end;')}>
                  {decides && <button className="pos-press" disabled={busy} onClick={() => void s.settleLateSale(sale)} aria-label={t('points.settleName', { what, p: pts(Math.abs(sale.points)), name: sale.name })} style={css(plainKey + 'height:44px;')}>{what}</button>}
                </td>
              </tr>
            );
          })}
        </Rows>
      )}
      {after.late.length > 0 && (
        <Rows mark={{ 'data-old-rows': '' }} title={t('points.oldRows')} sub={t('points.oldRowsSub')} heads={['points.day', 'points.guest', 'points.why', 'points.title']}>
          {after.late.map((row) => (
            <tr key={row.id}>
              <td style={css(cell)}><Moment at={row.at} /></td>
              <td style={css(cell)}>
                <b dir="auto">{row.name}</b>
                {row.ticket !== null && <div style={css('font-size:13px;color:var(--fg-muted);')}>{t('points.ticketNo', { n: row.ticket })}</div>}
              </td>
              <td style={css(cell)}>{t(row.why === 'refund' ? 'points.whyRefund' : 'points.whyOffline')}</td>
              <td style={css(cell + 'text-align:end;font-weight:800;')}><Signed points={row.points} /></td>
              <td style={css(cell + 'text-align:end;')}>
                {decides && <button className="pos-press" disabled={busy} onClick={() => void s.takeOverRow(row)} aria-label={t('points.takeOverName', { p: pts(row.points), name: row.name })} style={css(plainKey + 'height:44px;')}>{t('points.takeOver')}</button>}
              </td>
            </tr>
          ))}
        </Rows>
      )}
    </>
  );
}
