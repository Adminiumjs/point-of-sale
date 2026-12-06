/**
 * "Preview: not live": the band over the guests' pages while they show a manager's unsaved look (the till's Guest
 * pages screen opened this tab, or the demo showed it in place). "Make it live" saves it as that screen's Save does;
 * "Close preview" closes the tab (in the demo: back to the till's screen). Drawn by the page, above every slot.
 */
import { askMakeLive, closePreview, usePreview } from '../app/lookPreview';
import { useT } from '../i18n';
import { css } from '../components/css';

export function PreviewBand() {
  const t = useT();
  const preview = usePreview((s) => s.preview);
  if (preview === null) return null;
  const said = preview.state === 'saving' ? t('preview.saving') : preview.state === 'live' ? t('preview.isLive') : preview.state === 'failed' ? t('preview.failed') : null;
  const button = 'min-height:32px;padding:0 12px;border-radius:calc(var(--radius-control) - 4px);border:1px solid currentColor;background:transparent;color:inherit;font-family:inherit;font-size:var(--text-sm);font-weight:var(--weight-heavy);cursor:pointer;';
  return (
    <div role="region" aria-label={t('preview.band')} data-preview-band="" style={css('flex-shrink:0;display:flex;align-items:center;gap:8px 14px;flex-wrap:wrap;padding:8px 18px;background:var(--fg);color:var(--bg);font-size:var(--text-sm);')}>
      <strong style={css('font-weight:var(--weight-heavy);')}>{t('preview.band')}</strong>
      {said === null ? null : (
        <span role="status" aria-live="polite">
          {said}
        </span>
      )}
      <span style={css('margin-inline-start:auto;display:flex;gap:8px;')}>
        {preview.state !== 'live' && (
          <button type="button" className="pos-press" disabled={preview.state === 'saving'} onClick={askMakeLive} style={css(button)}>
            {t('preview.live')}
          </button>
        )}
        <button type="button" className="pos-press" onClick={closePreview} style={css(button)}>
          {t('preview.close')}
        </button>
      </span>
    </div>
  );
}
