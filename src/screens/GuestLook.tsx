/**
 * HOW THE GUESTS' PAGES LOOK (A4-lite): booking a table, managing a booking and a gift card's balance, set from the
 * till by whoever may write the venue's settings.
 *
 *   - The line under the venue's name.
 *   - The accent, light and dark: typed as #rrggbb. Each is held to AA by the kit (`app/brand.ts`, over the look
 *     picked): the screen shows the colour that will be drawn, and says when it was moved to read.
 *   - The look: the café's own, Editorial or Corner (tokens only: colours, faces, corners).
 *   - Preview: the guests' pages in a new tab with these values, unsaved ("Preview: not live"); "Make it live" there
 *     saves as Save does. In the website's demo the preview is shown in place, on the till's own guest page.
 *   - What the café's legal texts still need, in Adminium Studio's own words (legal-kit's `legalNeedLines`, with the
 *     words written in Adminium laid over the kit's English in a language it does not ship).
 *   - A café's own skin package, when one is worn over the look (N14): chosen in Studio › Skins, never here, so the
 *     screen only says so, and whether the server's admin chose it for every café; "Open Studio › Skins" for whoever
 *     may open Studio (`data/skinPackage.ts`). Hosted builds only.
 *
 * Adminium refuses a write from anyone who may not update the settings; the till offers the screen only to them.
 */
import type { LegalNeedsFacts } from '@adminiumjs/legal-kit';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { heldAccent, POS_LOOK } from '../app/brand';
import { isLook, LOOKS } from '../app/looks';
import { guestsAddress, lookHost, showPreview, type LookValues } from '../app/lookPreview';
import type { GuestLook as Row } from '../data/adminiumSource';
import { needLines, readLegalNeeds } from '../data/legalNeeds';
import { mayOpenStudio, readSkinPackage, STUDIO_SKINS, type SkinPackage } from '../data/skinPackage';
import { useI18n, useT } from '../i18n';
import { AuxHeader, Caps } from '../components/AuxHeader';
import { Icon } from '../components/Icon';
import { css } from '../components/css';
import { outbox } from '../state/writes';
import { usePos } from '../state/store';
import { DEMO, SURFACE_SIDE } from '../surface';

const CHOICES = [
  { id: 'cafe', key: 'look.own' },
  { id: 'editorial', key: 'look.editorial' },
  { id: 'corner', key: 'look.corner' },
] as const;

const valuesOf = (row: Row): LookValues => ({ tagline: row.tagline, accent: row.accent, accent_dark: row.accent_dark, look: row.look });
const blank = (v: string): string | null => (v.trim() === '' ? null : v.trim());
const field = 'width:100%;min-height:46px;padding:0 13px;border-radius:12px;border:1.5px solid var(--border-control);background:var(--surface);color:var(--fg);font-family:inherit;font-size:15px;font-weight:600;box-sizing:border-box;';

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string | undefined; children: ReactNode }) {
  return (
    <div style={css('display:flex;flex-direction:column;gap:6px;')}>
      <label htmlFor={id} style={css('font-size:12.5px;font-weight:800;color:var(--fg-muted);')}>
        {label}
      </label>
      {children}
      {hint === undefined ? null : (
        <p id={`${id}-hint`} style={css('margin:0;font-size:12px;font-weight:600;color:var(--fg-muted);')}>
          {hint}
        </p>
      )}
    </div>
  );
}

/**
 * The skin package worn over the look, when one is: its name, who chose it (the café in Studio, or the server's admin
 * for every café), and Studio's Skins for whoever may open it. Nothing when none is worn.
 */
export function PackageBanner({ pkg, studio }: { pkg: SkinPackage | null; studio: boolean }) {
  const t = useT();
  if (pkg === null) return null;
  return (
    <div data-part="skin-package" role="note" style={css('display:flex;gap:10px;align-items:flex-start;padding:12px 14px;border-radius:12px;border:1px solid var(--border);background:var(--surface-2);')}>
      <span style={css('flex-shrink:0;display:flex;padding-top:1px;color:var(--fg-muted);')}>
        <Icon name="package" size={16} />
      </span>
      <div style={css('display:flex;flex-direction:column;gap:6px;min-width:0;')}>
        <p style={css('margin:0;font-size:13px;line-height:1.5;color:var(--fg-muted);')}>{t(pkg.server ? 'look.packageServer' : 'look.package', { name: pkg.name })}</p>
        {studio && (
          <a href={STUDIO_SKINS} target="_blank" rel="noopener" style={css('display:inline-flex;align-items:center;gap:7px;font-size:13.5px;font-weight:800;color:var(--accent);')}>
            <Icon name="arrow-up-right" size={16} className="rtl-flip" />
            {t('look.packageStudio')}
          </a>
        )}
      </div>
    </div>
  );
}

export function GuestLook() {
  const t = useT();
  const { locale, legal } = useI18n();
  const row = usePos((s) => s.guestLook);
  const [draft, setDraft] = useState<LookValues | null>(null);
  const [said, setSaid] = useState<'saved' | 'failed' | null>(null);
  const [saving, setSaving] = useState(false);
  const [needs, setNeeds] = useState<LegalNeedsFacts | null>(null);
  const [pkg, setPkg] = useState<{ pkg: SkinPackage | null; studio: boolean }>({ pkg: null, studio: false });
  useEffect(() => {
    if (row !== null && draft === null) setDraft(valuesOf(row));
  }, [row, draft]);
  useEffect(() => {
    let live = true;
    void readLegalNeeds().then((answer) => live && setNeeds(answer));
    // The hosted till only: the guests' pages beside it say which package they wear.
    if (SURFACE_SIDE === 'staff')
      void readSkinPackage(guestsAddress(window.location.pathname, window.location.origin)).then(async (worn) => {
        const studio = worn !== null && (await mayOpenStudio());
        if (live) setPkg({ pkg: worn, studio });
      });
    return () => {
      live = false;
    };
  }, []);

  const current = useRef<LookValues | null>(null);
  current.current = draft;
  const save = async (): Promise<boolean> => {
    const values = current.current;
    if (row === null || values === null) return false;
    setSaving(true);
    const answer = await outbox().update('settings', 'settings', row.id, { ...values });
    setSaving(false);
    const ok = answer !== null;
    if (ok) usePos.setState({ guestLook: { ...row, ...values } });
    setSaid(ok ? 'saved' : 'failed');
    return ok;
  };
  // The preview tabs this screen opened: answered with the values on screen now, pushed again as they change.
  const host = useMemo(() => (DEMO || typeof window === 'undefined' || row === null ? null : lookHost(() => current.current ?? valuesOf(row), save)), [row === null]);
  useEffect(() => () => host?.stop(), [host]);
  useEffect(() => host?.push(), [host, draft]);

  const lines = needLines(needs, locale, legal);
  if (row === null || draft === null) return null;
  const set = (patch: Partial<LookValues>) => {
    setSaid(null);
    setDraft({ ...draft, ...patch });
  };
  const ground = isLook(draft.look) ? LOOKS[draft.look] : POS_LOOK;
  const held = heldAccent({ accent: draft.accent, accentDark: draft.accent_dark }, ground);
  // With no accent typed, the look's own is drawn.
  const own = ground.accent;
  const moved = (typed: string | null, shown: string | undefined) => typed !== null && shown !== undefined && typed.toLowerCase() !== shown.toLowerCase();
  const dirty = JSON.stringify(draft) !== JSON.stringify(valuesOf(row));

  const preview = () => {
    if (DEMO) {
      // The demo: one page for both sides. The till's own guest page, with these values, until "Close preview".
      showPreview({ ...draft }, { makeLive: save, close: () => usePos.setState({ view: 'guestlook' }) });
      usePos.setState({ view: 'book' });
      return;
    }
    if (host === null) return;
    // Opened by this page (no `noopener`): the tab asks its opener for the values.
    window.open(`${guestsAddress(window.location.pathname, window.location.origin)}#look-preview=${host.issue()}`, '_blank');
  };

  const swatch = (colour: string | undefined) => (
    <span style={css('display:inline-flex;align-items:center;gap:8px;font-size:12.5px;font-weight:700;color:var(--fg-muted);')}>
      <span aria-hidden="true" style={css('width:22px;height:22px;border-radius:6px;border:1px solid var(--border-strong);background:' + (colour ?? 'transparent') + ';')} />
      {t('look.drawn')} <bdi dir="ltr">{colour}</bdi>
    </span>
  );
  const button = (primary: boolean) =>
    'display:inline-flex;align-items:center;gap:8px;min-height:46px;padding:0 18px;border-radius:12px;font-family:inherit;font-size:15px;font-weight:800;cursor:pointer;' +
    (primary ? 'border:none;background:var(--accent);color:var(--accent-fg);' : 'border:1.5px solid var(--border-control);background:var(--surface);color:var(--fg);');

  return (
    <div data-screen="GuestLook" style={css('flex:1;min-height:0;display:flex;flex-direction:column;background:var(--bg);')}>
      <AuxHeader heading title={t('look.title')} sub={t('look.lede')} onBack={() => usePos.setState({ view: 'register' })} backLabel={t('nav.register')} />
      <main className="pos-scroll" style={css('flex:1;min-height:0;overflow-y:auto;padding:22px;')}>
        <div style={css('max-width:640px;margin:0 auto;display:flex;flex-direction:column;gap:16px;')}>
          <section aria-label={t('look.title')} style={css('background:var(--surface);border:1px solid var(--border);border-radius:18px;padding:22px;display:flex;flex-direction:column;gap:16px;')}>
            <Field id="gl-tagline" label={t('look.tagline')}>
              <input id="gl-tagline" maxLength={60} value={draft.tagline ?? ''} onChange={(e) => set({ tagline: blank(e.target.value) })} style={css(field)} />
            </Field>
            <Caps>{t('look.accentTitle')}</Caps>
            <div style={css('display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px;')}>
              <Field id="gl-accent" label={t('look.accent')} hint={moved(draft.accent, held?.light.accent) ? t('look.moved', { colour: held!.light.accent }) : undefined}>
                <input id="gl-accent" dir="ltr" placeholder={POS_LOOK.accent.light} value={draft.accent ?? ''} onChange={(e) => set({ accent: blank(e.target.value) })} style={css(field + 'font-family:var(--font-mono);')} />
                {swatch(held?.light.accent ?? own.light)}
              </Field>
              <Field id="gl-accent-dark" label={t('look.accentDark')} hint={moved(draft.accent_dark ?? draft.accent, held?.dark.accent) ? t('look.moved', { colour: held!.dark.accent }) : undefined}>
                <input id="gl-accent-dark" dir="ltr" placeholder={POS_LOOK.accent.dark} value={draft.accent_dark ?? ''} onChange={(e) => set({ accent_dark: blank(e.target.value) })} style={css(field + 'font-family:var(--font-mono);')} />
                {swatch(held?.dark.accent ?? own.dark)}
              </Field>
            </div>
            <Caps>
              <span id="gl-look">{t('look.look')}</span>
            </Caps>
            <div role="group" aria-labelledby="gl-look" style={css('display:flex;gap:8px;flex-wrap:wrap;')}>
              {CHOICES.map((c) => {
                const on = (draft.look ?? 'cafe') === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={on}
                    className="pos-press"
                    onClick={() => set({ look: c.id === 'cafe' ? null : c.id })}
                    style={css('min-height:42px;padding:0 15px;border-radius:12px;font-family:inherit;font-size:14px;font-weight:800;cursor:pointer;border:1.5px solid ' + (on ? 'var(--accent)' : 'var(--border-control)') + ';background:' + (on ? 'var(--accent-soft)' : 'var(--surface)') + ';color:' + (on ? 'var(--accent)' : 'var(--fg)') + ';')}
                  >
                    {t(c.key)}
                  </button>
                );
              })}
            </div>
            <p style={css('margin:0;font-size:13px;color:var(--fg-muted);line-height:1.5;')}>{t('look.lookHint')}</p>
            <PackageBanner pkg={pkg.pkg} studio={pkg.studio} />
            <div style={css('display:flex;gap:10px;flex-wrap:wrap;align-items:center;')}>
              <button type="button" className="pos-press" disabled={!dirty || saving} aria-busy={saving || undefined} onClick={() => void save()} style={css(button(true) + (dirty ? '' : 'opacity:.55;cursor:not-allowed;'))}>
                <Icon name="check" size={17} />
                {t('look.save')}
              </button>
              <button type="button" className="pos-press" onClick={preview} style={css(button(false))}>
                <Icon name="eye" size={17} />
                {t('look.preview')}
              </button>
              <span role="status" aria-live="polite" style={css('font-size:13px;font-weight:700;color:' + (said === 'failed' ? 'var(--danger)' : 'var(--pos)') + ';')}>
                {said === 'saved' ? t('look.saved') : said === 'failed' ? t('look.failed') : ''}
              </span>
            </div>
          </section>
          {lines !== null && (
            <section data-part="legal-needs" role="note" aria-labelledby="gl-legal" style={css('background:var(--surface);border:1px solid var(--border);border-radius:18px;padding:22px;display:flex;flex-direction:column;gap:8px;')}>
              <h2 id="gl-legal" style={css('margin:0;font-size:15px;font-weight:800;')}>
                {lines.title}
              </h2>
              <ul style={css('margin:0;padding-inline-start:18px;font-size:13.5px;line-height:1.6;color:var(--fg-muted);')}>
                {lines.lines.map((line) => (
                  <li key={line.key}>{line.text}</li>
                ))}
              </ul>
              <p style={css('margin:0;font-size:13px;font-weight:700;color:var(--fg-muted);')}>{lines.where}</p>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
