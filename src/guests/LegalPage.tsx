/**
 * One of the café's legal pages (`legal/<page>`, a rules screen: a skin draws only the header and the footer round
 * it), drawn by the café and never in a slot (product research, not legal advice):
 *
 *   - the legal notice: the café's own text, then the business as Adminium serves it;
 *   - the privacy notice: the café's own text.
 *
 * A text is the café's own small Markdown (legal-kit's `parse`): every part a text node, never markup. A page not
 * written says so; "Back" returns to the page it was opened from.
 */
import type { Block, Inline } from '@adminiumjs/legal-kit';
import { Fragment, type MouseEvent, type ReactNode } from 'react';

import { useT } from '../i18n';
import { Icon } from '../components/Icon';
import { css } from '../components/css';
import { surfaceBase } from '../urlSync';
import { blocksOf, legalPath, pageName, type LegalIdentity, type LegalPage as Page } from './legal';
import { outline } from './parts';
import { useGuests } from './store';

const LINK = 'color:var(--accent);font-weight:var(--weight-bold);text-decoration:underline;text-underline-offset:3px;';

/** A path under the guests' mount as an address (a new tab, a copied link); `#` outside a browser. */
export function siteHref(path: string): string {
  if (typeof window === 'undefined') return '#';
  return `${surfaceBase(window.location.pathname, import.meta.env.BASE_URL)}${path}`;
}

/** A link to one of the café's legal pages: its own address, and the page's own navigation on a plain click. */
export function LegalLink({ page, label, current = false, style = 'display:inline-flex;align-items:center;min-height:24px;font-size:var(--text-12h);font-weight:var(--weight-bold);color:var(--fg-muted);text-decoration:underline;text-decoration-color:var(--border-strong);text-underline-offset:3px;' }: { page: Page; label: string; current?: boolean; style?: string }) {
  const onClick = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    useGuests.getState().openLegal(page);
  };
  return (
    <a href={siteHref(legalPath(page))} onClick={onClick} style={css(style)} {...(current ? { 'aria-current': 'page' as const } : {})}>
      {label}
    </a>
  );
}

/** A line's words, its links as real links (a web address in a new tab). */
function Words({ parts }: { parts: readonly Inline[] }) {
  return (
    <>
      {parts.map((part, i) =>
        part.kind === 'link' ? (
          <a key={i} href={part.href} style={css(LINK)} {...(/^https?:/.test(part.href) ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
            {part.text}
          </a>
        ) : (
          <Fragment key={i}>{part.text}</Fragment>
        ),
      )}
    </>
  );
}

const H = 'margin:0;font-family:var(--font-heading);font-size:var(--text-base);font-weight:var(--weight-heavy);letter-spacing:-.01em;';
const P = 'margin:0;font-size:var(--text-md);line-height:1.6;color:var(--fg-muted);';

/** Blocks of the small Markdown, as text: the text's own headings sit one level under the page's title (h2). */
export function LegalBlocks({ blocks }: { blocks: readonly Block[] }) {
  return (
    <div dir="auto" style={css('display:flex;flex-direction:column;gap:12px;')}>
      {blocks.map((block, i) => {
        switch (block.kind) {
          case 'heading': {
            const Tag = `h${String(Math.min(4, 2 + Math.max(1, block.level - 1)))}` as 'h3' | 'h4';
            return (
              <Tag key={i} style={css(H + 'margin-top:6px;')}>
                {block.text}
              </Tag>
            );
          }
          case 'para':
            return (
              <p key={i} style={css(P)}>
                <Words parts={block.text} />
              </p>
            );
          case 'list': {
            const L = block.ordered ? 'ol' : 'ul';
            return (
              <L key={i} style={css(P + 'padding-inline-start:20px;display:flex;flex-direction:column;gap:4px;')}>
                {block.items.map((item, j) => (
                  <li key={j}>
                    <Words parts={item} />
                  </li>
                ))}
              </L>
            );
          }
        }
      })}
    </div>
  );
}

/** One line of the business: its label and value. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={css('display:flex;align-items:flex-start;gap:14px;padding:10px 0;border-top:1px solid var(--border);')}>
      <dt style={css('font-size:var(--text-sm);font-weight:var(--weight-bold);color:var(--fg-muted);flex-shrink:0;')}>{label}</dt>
      <dd style={css('margin:0;margin-inline-start:auto;font-size:var(--text-md);font-weight:var(--weight-bold);text-align:end;overflow-wrap:anywhere;')}>{children}</dd>
    </div>
  );
}

/** The business the texts name: the café's own block after the legal notice. */
export function Business({ identity }: { identity: LegalIdentity | null }) {
  const t = useT();
  if (identity === null) return null;
  const lines = [identity.name, identity.address].filter((x): x is string => typeof x === 'string' && x.trim() !== '');
  return (
    <section aria-labelledby="lg-business" data-legal="business" style={css('padding:16px 18px;border:1px solid var(--border);border-radius:var(--radius-card);background:var(--surface);display:flex;flex-direction:column;gap:6px;')}>
      <h3 id="lg-business" style={css(H)}>
        {t('guest.legalBusiness')}
      </h3>
      {lines.map((line, i) => (
        <p key={i} style={css(P + 'color:var(--fg);')}>
          <bdi>{line}</bdi>
        </p>
      ))}
      <dl style={css('margin:4px 0 0;')}>
        {identity.representative ? <Row label={t('guest.legalRepresentative')}>{identity.representative}</Row> : null}
        {identity.email ? (
          <Row label={t('guest.legalEmail')}>
            <a style={css(LINK)} href={`mailto:${identity.email}`}>
              {identity.email}
            </a>
          </Row>
        ) : null}
        {identity.phone ? (
          <Row label={t('guest.legalPhone')}>
            <a style={css(LINK)} href={`tel:${identity.phone.replace(/[^\d+]/g, '')}`}>
              <bdi dir="ltr">{identity.phone}</bdi>
            </a>
          </Row>
        ) : null}
        {identity.vatId ? <Row label={t('guest.legalVatId')}>{identity.vatId}</Row> : null}
        {identity.register ? <Row label={t('guest.legalRegister')}>{identity.register}</Row> : null}
      </dl>
    </section>
  );
}

/** The page: its title, the café's text (or that it is not written), the business under the legal notice, Back. */
export function LegalPage({ page }: { page: Page }) {
  const t = useT();
  const legal = useGuests((s) => s.legal);
  const blocks = blocksOf(legal, page);
  return (
    <article data-legal={page} style={css('display:flex;flex-direction:column;gap:18px;')}>
      <h2 style={css('margin:0;font-family:var(--font-heading);font-size:var(--text-2xl);font-weight:var(--weight-heavy);letter-spacing:-.025em;')}>{pageName(page)}</h2>
      {blocks.length === 0 ? <p style={css(P)}>{t('guest.legalNotWritten')}</p> : <LegalBlocks blocks={blocks} />}
      {page === 'legal-notice' && <Business identity={legal?.identity ?? null} />}
      <button type="button" className="pos-press" onClick={() => useGuests.getState().openLegal(null)} style={css(outline)}>
        <Icon name="arrow-left" size={17} className="rtl-flip" />
        {t('guest.legalBack')}
      </button>
    </article>
  );
}
