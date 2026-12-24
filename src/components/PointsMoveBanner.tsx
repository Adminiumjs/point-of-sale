import { useEffect } from 'react';
import { pointsState, seesPointsMove, usePos } from '../state/store';
import { useT } from '../i18n';
import { Icon } from './Icon';
import { css } from './css';
import { mainKey, plainKey } from './points';

/** The way to the move, for whoever runs the till, while Offers is connected and the till still keeps its own points. */
export function PointsMoveBanner() {
  const s = usePos();
  const t = useT();
  const shown = pointsState(s) === 2 && seesPointsMove(s) && s.connected && !s.pointsMove.later && !s.pointsMove.open;
  const read = s.lookPoints;
  const look = s.pointsMove.look;
  useEffect(() => {
    if (shown && look === null) void read();
  }, [shown, look, read]);
  // A shop that never gave a point has nothing to be asked about here; the Loyalty screen still shows the way.
  if (!shown || look === null || look.points === 0) return null;
  return (
    <div role="region" aria-label={t('points.banner')} data-points-banner="" style={css('flex-shrink:0;display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:12px 18px 0;padding:12px 14px;border-radius:14px;background:var(--accent-soft);color:var(--accent);')}>
      <Icon name="award" size={20} />
      <div style={css('flex:1;min-width:180px;')}>
        <div style={css('font-size:14.5px;font-weight:800;')}>{t('points.banner')}</div>
        <div style={css('font-size:13px;color:var(--fg);margin-top:2px;')}>{t('points.bannerSub')}</div>
      </div>
      <button className="pos-press" onClick={s.laterPointsMove} style={css(plainKey + 'height:44px;')}>{t('points.later')}</button>
      <button className="pos-press" onClick={() => s.openPointsMove(true)} style={css(mainKey + 'height:44px;')}>{t('points.lookOpen')}</button>
    </div>
  );
}
