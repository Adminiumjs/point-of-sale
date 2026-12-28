import { useEffect, useState } from 'react';
import { desk } from '../data/desk';
import { dbKey, type SinkRow } from '../data/sink';
import { instant } from '../data/venueTime';
import type { Staff } from '../data/types';
import { usePos } from '../state/store';
import { useI18n } from '../i18n';
import { Icon } from './Icon';
import { useDialog } from './useDialog';
import { css } from './css';

interface Entry {
  id: string;
  from: number;
  to: number | null;
  waiting: boolean;
}

/** An instant as a `datetime-local` field holds it: this device's own wall clock. */
export const toField = (at: number): string => {
  const d = new Date(at);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${String(d.getFullYear())}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
};
export const fromField = (text: string): number | null => {
  const at = text === '' ? Number.NaN : new Date(text).getTime();
  return Number.isNaN(at) ? null : at;
};

const DAYS = 14;

/**
 * SOMEBODY'S HOURS ARE WRONG: they forgot to clock in, or out. Nobody changes
 * an entry at the till. The right times are asked for here, and a manager
 * confirms them in Adminium; until then the entry stays as it is.
 */
export function AskHours({ person, onClose }: { person: Staff; onClose: () => void }) {
  const { t, date } = useI18n();
  const askHours = usePos((s) => s.askHours);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState<Entry | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [words, setWords] = useState<string | null>(null);
  const dialog = useDialog<HTMLDivElement>(onClose);

  useEffect(() => {
    let live = true;
    const d = desk();
    if (d === null) {
      setEntries([]);
      return;
    }
    const mine = { column: 'staff_id', op: 'eq' as const, value: dbKey(person.id) };
    void Promise.all([
      d.rows('time_clock', { and: [mine, { column: 'clock_in', op: 'gte', value: new Date(Date.now() - DAYS * 86_400_000).toISOString() }] }, 200),
      d.rows('clock_asks', { and: [mine, { column: 'state', op: 'eq', value: 'asked' }] }, 200),
    ])
      .then(([rows, asks]: [SinkRow[], SinkRow[]]) => {
        if (!live) return;
        const waiting = new Set(asks.map((row) => String(row['clock_id'])));
        setEntries(
          rows
            .map((row) => ({ id: String(row['id']), from: instant(String(row['clock_in'])), to: row['clock_out'] === null || row['clock_out'] === undefined ? null : instant(String(row['clock_out'])), waiting: waiting.has(String(row['id'])) }))
            .sort((a, b) => b.from - a.from),
        );
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [person.id]);

  const time = (at: number) => date(new Date(at), { hour: 'numeric', minute: '2-digit' });
  const day = (at: number) => date(new Date(at), { weekday: 'short', month: 'short', day: 'numeric' });
  const span = (e: Entry) => `${time(e.from)} – ${e.to === null ? t('staff.askStill') : time(e.to)}`;
  // A time nobody touched stays to the second: the field shows minutes.
  const meant = (field: string, was: number | null | undefined) => (typeof was === 'number' && field === toField(was) ? was : fromField(field));
  const wantsFrom = meant(from, chosen?.from);
  const wantsTo = meant(to, chosen?.to);
  const wrong = wantsFrom !== null && wantsTo !== null && wantsTo < wantsFrom;
  const can = chosen !== null && wantsFrom !== null && (wantsTo !== null || (chosen.to === null && to === '')) && !wrong && !busy;
  const pick = (entry: Entry) => {
    setChosen(entry);
    setFrom(toField(entry.from));
    setTo(entry.to === null ? '' : toField(entry.to));
    setWords(null);
  };
  const send = async () => {
    if (!can || chosen === null || wantsFrom === null) return;
    setBusy(true);
    const refusal = await askHours({ clockId: chosen.id, from: wantsFrom, to: wantsTo, reason });
    setBusy(false);
    setWords(refusal);
    if (refusal === null) onClose();
  };
  const input = 'width:100%;height:50px;padding:0 13px;border-radius:13px;border:1.5px solid var(--border-strong);background:var(--surface);color:var(--fg);font-size:15px;font-weight:600;font-family:inherit;box-sizing:border-box;';
  const label = 'display:block;font-size:12.5px;font-weight:800;color:var(--fg-muted);margin-bottom:6px;';

  return (
    <div onClick={onClose} style={css('position:absolute;inset:0;z-index:210;background:var(--scrim);display:flex;align-items:center;justify-content:center;padding:16px;')}>
      <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="ask-hours-title" onClick={(e) => e.stopPropagation()} className="pos-scroll" style={css('width:min(480px,100%);max-height:92%;overflow-y:auto;background:var(--surface);border-radius:24px;padding:22px;box-shadow:0 24px 60px rgba(10,10,20,.3);')}>
        <div style={css('display:flex;align-items:center;gap:12px;')}>
          <div id="ask-hours-title" style={css('flex:1;min-width:0;font-size:19px;font-weight:800;letter-spacing:-.02em;')}>{t('staff.askTitle', { name: person.name })}</div>
          <button className="pos-press" onClick={onClose} aria-label={t('common.close')} style={css('width:44px;height:44px;border-radius:12px;border:1px solid var(--border);background:var(--surface-2);color:var(--fg-muted);display:flex;align-items:center;justify-content:center;cursor:pointer;')}>
            <Icon name="x" size={20} />
          </button>
        </div>
        <p style={css('font-size:13.5px;line-height:1.5;color:var(--fg-muted);margin:6px 0 16px;')}>{t('staff.askSub')}</p>
        {(failed || entries?.length === 0) && <p role="status" style={css('font-size:14px;font-weight:600;color:var(--fg-muted);')}>{t(failed ? 'staff.askOffline' : 'staff.askNone')}</p>}
        <div role="radiogroup" aria-label={t('staff.askWhich')} style={css('display:flex;flex-direction:column;gap:8px;margin-bottom:16px;')}>
          {(chosen === null ? (entries ?? []) : [chosen]).map((e) => (
            <button
              key={e.id}
              role="radio"
              aria-checked={chosen?.id === e.id}
              data-hours-entry=""
              disabled={e.waiting}
              className="pos-press"
              onClick={() => (chosen === null ? pick(e) : setChosen(null))}
              style={css('display:flex;align-items:center;gap:10px;min-height:50px;padding:8px 14px;border-radius:13px;text-align:start;font-family:inherit;font-size:14.5px;font-weight:700;color:var(--fg);cursor:' + (e.waiting ? 'default' : 'pointer') + ';border:1.5px solid ' + (chosen?.id === e.id ? 'var(--accent)' : 'var(--border)') + ';background:' + (chosen?.id === e.id ? 'var(--accent-soft)' : 'var(--surface)') + ';')}
            >
              <span style={css('flex:1;')}>{day(e.from)}</span>
              <span style={css('font-weight:600;color:var(--fg-muted);')}>{e.waiting ? t('staff.askWaiting') : span(e)}</span>
            </button>
          ))}
        </div>
        {chosen !== null && (
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
            style={css('display:flex;flex-direction:column;gap:13px;')}
          >
            <div>
              <label htmlFor="ask-from" style={css(label)}>{t('staff.askIn')}</label>
              <input id="ask-from" type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} style={css(input)} />
            </div>
            <div>
              <label htmlFor="ask-to" style={css(label)}>{t('staff.askOut')}</label>
              <input id="ask-to" type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} style={css(input)} />
            </div>
            <div>
              <label htmlFor="ask-why" style={css(label)}>{t('staff.askWhy')}</label>
              <input id="ask-why" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} autoComplete="off" style={css(input)} />
            </div>
            {(wrong || words !== null) && <div role="alert" style={css('font-size:13px;font-weight:700;color:var(--danger);')}>{words ?? t('staff.askWrong')}</div>}
            <button type="submit" className="pos-press" disabled={!can} style={css('height:56px;border-radius:15px;border:none;font-family:inherit;font-size:15px;font-weight:800;cursor:' + (can ? 'pointer' : 'not-allowed') + ';background:' + (can ? 'var(--accent)' : 'var(--surface-3)') + ';color:' + (can ? 'var(--accent-fg)' : 'var(--fg-subtle)') + ';')}>
              {t('staff.askSend')}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
