import { useRef, useState } from 'react';
import { usePos, type TippedSale } from '../state/store';
import { money } from '../state/calc';
import { useT } from '../i18n';
import { Icon } from './Icon';
import { useDialog } from './useDialog';
import { css } from './css';

/** An amount as it is typed anywhere: a comma or a point before the cents. */
export const typedAmount = (text: string): number | null => {
  const clean = text.trim().replace(/\s/g, '').replace(',', '.');
  if (!/^\d{1,6}(\.\d{0,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100) / 100;
};

/**
 * THE TIP AFTER PAYMENT: a guest writes it on the card slip, and it is entered
 * later. The whole tip is typed as the slip says it; what is saved is a line
 * of its own beside the ticket, with who entered it and when. Whoever took the
 * ticket enters it until the shift is closed; after that a manager does.
 */
export function TipAfter({ sale }: { sale: TippedSale }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  if (sale.rid === undefined) return null;
  return (
    <>
      <button
        ref={opener}
        data-tip-after=""
        className="pos-press"
        onClick={() => setOpen(true)}
        style={css('width:100%;min-height:56px;padding:8px 16px;border-radius:15px;border:1px solid var(--border-strong);background:var(--surface);color:var(--fg);font-family:inherit;font-size:15px;font-weight:800;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:9px;')}
      >
        <Icon name="hand-coins" size={19} />
        {sale.tip > 0 ? t('tipAfter.change', { amount: money(sale.tip) }) : t('tipAfter.add')}
      </button>
      {open && (
        <TipSheet
          sale={sale}
          onClose={() => {
            setOpen(false);
            opener.current?.focus();
          }}
        />
      )}
    </>
  );
}

function TipSheet({ sale, onClose }: { sale: TippedSale; onClose: () => void }) {
  const t = useT();
  const changeTip = usePos((s) => s.changeTip);
  const [text, setText] = useState(sale.tip > 0 ? sale.tip.toFixed(2) : '');
  const [busy, setBusy] = useState(false);
  const [words, setWords] = useState<string | null>(null);
  const dialog = useDialog<HTMLDivElement>(onClose);
  const amount = typedAmount(text);
  const can = amount !== null && amount !== sale.tip && !busy;
  const save = async () => {
    if (!can || amount === null) return;
    setBusy(true);
    const refusal = await changeTip(sale, amount);
    setBusy(false);
    setWords(refusal);
    if (refusal === null) onClose();
  };
  return (
    <div onClick={onClose} style={css('position:fixed;inset:0;z-index:216;background:var(--scrim);display:flex;align-items:center;justify-content:center;padding:26px;animation:pos-scrim .18s ease;')}>
      <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="tip-after-title" onClick={(e) => e.stopPropagation()} style={css('width:100%;max-width:400px;max-height:88%;overflow-y:auto;background:var(--surface);border-radius:22px;padding:24px;box-shadow:0 24px 60px rgba(10,10,20,.32);')}>
        <div style={css('display:flex;align-items:center;gap:10px;')}>
          <div id="tip-after-title" style={css('flex:1;min-width:0;font-size:19px;font-weight:800;letter-spacing:-.02em;')}>{t('tipAfter.title', { n: sale.number })}</div>
          <button className="pos-press" onClick={onClose} aria-label={t('common.close')} style={css('width:44px;height:44px;border-radius:11px;border:1px solid var(--border);background:var(--surface-2);color:var(--fg-muted);display:flex;align-items:center;justify-content:center;cursor:pointer;')}>
            <Icon name="x" size={18} />
          </button>
        </div>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <label htmlFor="tip-after" style={css('display:block;font-size:13px;font-weight:700;color:var(--fg-muted);margin:12px 0 8px;')}>{t('tipAfter.label')}</label>
          <input
            id="tip-after"
            autoFocus
            inputMode="decimal"
            autoComplete="off"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setWords(null);
            }}
            aria-describedby="tip-after-help"
            style={css("width:100%;height:62px;padding:0 16px;border-radius:14px;border:1.5px solid var(--border-strong);background:var(--surface);color:var(--fg);font-size:26px;font-weight:800;box-sizing:border-box;font-family:'JetBrains Mono',monospace;")}
          />
          <div id="tip-after-help" role="status" style={css('min-height:38px;margin:10px 0 14px;font-size:13px;line-height:1.45;color:' + (words === null ? 'var(--fg-muted)' : 'var(--danger)') + ';')}>
            {words ?? t('tipAfter.help')}
          </div>
          <button type="submit" className="pos-press" disabled={!can} style={css('width:100%;height:58px;border-radius:15px;border:none;font-family:inherit;font-size:16px;font-weight:800;cursor:' + (can ? 'pointer' : 'not-allowed') + ';background:' + (can ? 'var(--accent)' : 'var(--surface-3)') + ';color:' + (can ? 'var(--accent-fg)' : 'var(--fg-subtle)') + ';')}>
            {t('tipAfter.save')}
          </button>
        </form>
      </div>
    </div>
  );
}
