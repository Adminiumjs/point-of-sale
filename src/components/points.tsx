/** The small parts every points screen draws with. */
import { useEffect, useRef, type ReactNode } from 'react';
import { useI18n, useT, type MessageKey } from '../i18n';
import { Icon } from './Icon';
import { css } from './css';

export const MONO = "font-family:'JetBrains Mono',monospace;";
export const plainKey = 'height:48px;padding:0 16px;border-radius:13px;border:1px solid var(--border-strong);background:var(--surface);color:var(--fg);font-family:inherit;font-size:14px;font-weight:800;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:8px;flex-shrink:0;';
export const mainKey = 'height:48px;padding:0 18px;border-radius:13px;border:none;background:var(--accent);color:var(--accent-fg);font-family:inherit;font-size:14px;font-weight:800;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:8px;flex-shrink:0;';
export const offKey = 'background:var(--surface-3);color:var(--fg-muted);cursor:not-allowed;';

/** "1,083 points", and how a day is written. */
export function usePointsWords() {
  const t = useT();
  const { number, date, locale } = useI18n();
  return {
    /** What stands between two things named side by side. */
    comma: locale.startsWith('ar') ? '، ' : locale.startsWith('zh') ? '、' : ', ',
    pts: (n: number) => t('points.count', { n: number(n) }, n),
    guests: (n: number) => t('points.guests', { n: number(n) }, n),
    number,
    /** A day kept as `YYYY-MM-DD`, or a moment. */
    day: (value: string | Date, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' }) => {
      const plain = typeof value === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null;
      return date(plain === null ? new Date(value) : new Date(Number(plain[1]), Number(plain[2]) - 1, Number(plain[3])), opts);
    },
  };
}

/** A sentence with its figures in bold, wherever the language puts them. */
export function Bold({ k, params }: { k: MessageKey; params: Record<string, string> }) {
  const t = useT();
  const marks = Object.fromEntries(Object.keys(params).map((name) => [name, `\u0001${name}\u0001`]));
  return (
    <>
      {t(k, marks)
        .split('\u0001')
        .map((part, i) => (i % 2 === 1 ? <b key={i}>{params[part]}</b> : part))}
    </>
  );
}

/** A sheet over the till: its title, its body, and what is pressed at its foot. Escape and the scrim close it. */
export function Sheet({ id, icon, title, sub, width, onClose, foot, children }: { id: string; icon: string; title: string; sub?: string; width: number; onClose: () => void; foot: ReactNode; children: ReactNode }) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const closing = useRef(onClose);
  closing.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    if (box.current !== null && !box.current.contains(document.activeElement)) box.current.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closing.current();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      before?.focus?.();
    };
  }, []);
  return (
    <>
      <div onClick={onClose} style={css('position:absolute;inset:0;z-index:210;background:var(--scrim);animation:pos-scrim .2s ease;')} />
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        data-sheet={id}
        tabIndex={-1}
        className="pos-scroll"
        style={css('position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:211;width:min(' + String(width) + 'px, calc(100% - 32px));max-height:calc(100% - 24px);overflow-y:auto;background:var(--surface);color:var(--fg);border-radius:24px;padding:22px;box-shadow:0 24px 60px rgba(10,10,20,.3);outline:none;')}
      >
        <div style={css('display:flex;align-items:center;gap:12px;margin-bottom:18px;')}>
          <div aria-hidden="true" style={css('width:42px;height:42px;border-radius:13px;background:var(--accent-soft);color:var(--accent);display:flex;align-items:center;justify-content:center;flex-shrink:0;')}>
            <Icon name={icon} size={21} />
          </div>
          <div style={css('flex:1;min-width:0;')}>
            <h2 id={`${id}-title`} style={css('font-size:19px;font-weight:800;letter-spacing:-.02em;margin:0;')}>{title}</h2>
            {sub !== undefined && <div style={css('font-size:14px;color:var(--fg-muted);margin-top:2px;')}>{sub}</div>}
          </div>
          <button className="pos-press" onClick={onClose} aria-label={t('common.close')} style={css('width:46px;height:46px;border-radius:13px;border:1px solid var(--border);background:var(--surface-2);color:var(--fg);display:flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0;')}>
            <Icon name="x" size={20} />
          </button>
        </div>
        {children}
        <div style={css('display:flex;gap:9px;margin-top:18px;flex-wrap:wrap;')}>{foot}</div>
      </div>
    </>
  );
}

/** The programme's terms, opened and closed in place. */
export function Terms({ terms }: { terms: string | null }) {
  const t = useT();
  if (terms === null) return null;
  return (
    <details data-terms="" style={css('margin-top:2px;')}>
      <summary style={css('display:inline-flex;align-items:center;min-height:44px;color:var(--accent);font-weight:700;text-decoration:underline;cursor:pointer;')}>{t('points.terms')}</summary>
      <div className="pos-scroll" style={css('max-height:180px;overflow-y:auto;font-size:13px;line-height:1.5;white-space:pre-wrap;color:var(--fg);padding-bottom:6px;')}>{terms}</div>
    </details>
  );
}
