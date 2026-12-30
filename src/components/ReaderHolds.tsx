import { useI18n } from '../i18n';
import { usePos } from '../state/store';
import { css } from './css';
import { Icon } from './Icon';

/**
 * What is still on a card reader although its money was taken another way, on
 * every screen of the till: the next card held to the reader would pay it. It
 * goes by itself once Adminium took it off. A card that was charged after all
 * stays until somebody says that the money was given back.
 */
export function ReaderHolds() {
  const all = usePos((s) => s.takeOff);
  const done = usePos((s) => s.takenOff);
  const { t, money } = useI18n();
  // Without an answer from the payment service nobody knows, and a person looks in Adminium; one just charged is being looked up.
  const shown = all.filter((one) => one.state === 'on' || one.state === 'lost' || one.state === 'charged');
  return shown.map((one) => {
    const words = { reader: one.reader, n: one.number };
    return (
      <div key={one.key} role="alert" data-take-off={one.state} style={css('flex-shrink:0;display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:12px 18px 0;padding:12px 16px;border-radius:14px;background:var(--warn-soft);color:var(--warn);font-size:14px;font-weight:700;line-height:1.45;')}>
        <Icon name={one.state === 'charged' ? 'circle-alert' : 'nfc'} size={20} />
        <span style={css('flex:1;min-width:220px;')}>{one.state === 'charged' ? t('takeOff.charged', { ...words, amount: money(one.amount ?? 0) }) : t(one.state === 'lost' || one.attemptId === null ? 'takeOff.may' : 'takeOff.holds', words)}</span>
        {one.state !== 'on' && (
          <button className="pos-press" data-take-off-done="" onClick={() => done(one.key)} style={css('height:44px;padding:0 18px;border-radius:12px;border:1px solid var(--border);background:var(--surface);color:var(--fg);font-family:inherit;font-size:14px;font-weight:800;cursor:pointer;white-space:nowrap;')}>
            {t(one.state === 'charged' ? 'takeOff.given' : 'takeOff.isOff')}
          </button>
        )}
      </div>
    );
  });
}
