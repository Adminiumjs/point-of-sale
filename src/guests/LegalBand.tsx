/**
 * THE LEGAL BAND: the café's legal pages (legal notice, privacy notice), after
 * the footer, outside every slot, on every guest page. A look may repeat the
 * links in its footer (`legal`, read-only); it can never hide them. Only the
 * pages written are linked; nothing to link draws no band.
 */
import { useT } from '../i18n';
import { css } from '../components/css';
import { bandLinks } from './legal';
import { LegalLink } from './LegalPage';
import { useGuests } from './store';

export function LegalBand() {
  const t = useT();
  const legal = useGuests((s) => s.legal);
  const open = useGuests((s) => s.legalPage);
  const links = bandLinks(legal);
  if (links.length === 0) return null;
  return (
    <nav data-kit-band="" data-legal-band="" aria-label={t('guest.legalBand')} style={css('flex-shrink:0;background:var(--surface);')}>
      <ul style={css('list-style:none;max-width:560px;margin:0 auto;padding:0 18px 18px;display:flex;flex-wrap:wrap;align-items:center;gap:4px 18px;')}>
        {links.map((link) => (
          <li key={link.to}>
            <LegalLink page={link.to} label={link.label} current={open === link.to} />
          </li>
        ))}
      </ul>
    </nav>
  );
}
