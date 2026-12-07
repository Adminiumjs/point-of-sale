import { useEffect } from 'react';
import { applyBrand } from '../app/brand';
import { LOOKS, rootLook } from '../app/looks';
import { useI18n, useT } from '../i18n';
import { GuestsSkin, SKIN } from '../skin/kit';
import { setAmbient } from '../i18n/ambient';
import { Icon } from '../components/Icon';
import { css } from '../components/css';
import { Book } from './Book';
import { GiftCardPage, GuestNotFound } from './GiftCardPage';
import { CancelSheet, ManageBooking } from './ManageBooking';
import { LegalBand } from './LegalBand';
import { LegalPage } from './LegalPage';
import { PreviewBand } from './PreviewBand';
import { Gated } from './Gated';
import { useGate } from '../app/gate';
import { pageName } from './legal';
import { Slot } from '../skin/slot';
import { useAnnouncement, useBrand, useFooter } from '../skin/build';
import { useGuests, type GuestView } from './store';

/**
 * The Guests pages: the header, the step pills, the page's column, the cancel
 * sheet and the toast. The customer surface mounts it through `GuestsApp`; the
 * demo's till renders it as two of its own screens (`book`, `manage`).
 */
export function GuestsScreen({ view }: { view?: GuestView }) {
  const t = useT();
  const { locale } = useI18n();
  const s = useGuests();
  // The demo's till says which page it is showing; the customer surface's URL does it through the store.
  useEffect(() => {
    if (view !== undefined && useGuests.getState().view !== view) useGuests.setState({ view });
  }, [view]);
  const current = view ?? s.view;
  const book = current === 'book';
  // A gift card's balance needs neither the booking rules nor a table: it is its own page, there only with Offers & gift cards.
  const balance = current === 'balance';
  const bookSteps = [t('guest.stepWhen'), t('guest.stepDetails'), t('guest.stepConfirmed')];
  const manageSteps = [t('guest.stepFind'), t('guest.stepBooking'), t('guest.stepDone')];
  const manageAt = s.booking === null || s.manageStep === 'find' ? 0 : s.manageStep === 'booking' || s.manageStep === 'when' ? 1 : 2;
  const at = book ? (s.bookStep === 'when' ? 0 : s.bookStep === 'details' ? 1 : 2) : manageAt;
  const legalPage = s.legalPage;
  // Behind the surface's gate every page but the legal ones is the gated page.
  const gated = useGate() !== null && legalPage === null;
  const steps = legalPage !== null || balance || gated ? [] : (book ? bookSteps : manageSteps).map((label, i) => ({ label, current: i === at }));
  const brand = useBrand();
  // The owner's accent, held to AA, while the guests' pages are drawn (the till's own screens keep the café's own; the demo's till shows them too).
  const accent = useGuests((g) => g.venue?.accent ?? null);
  const accentDark = useGuests((g) => g.venue?.accentDark ?? null);
  // The café's saved look, or a served config's for this load, or a preview tab's unsaved one (each over the last).
  const chosen = useGuests((g) => g.venue?.look ?? null);
  // A café's own skin package, when one is worn, is the look instead (the kit's start-up wears it).
  const look = rootLook(chosen, SKIN.getState().skin !== null);
  // The look the café picked (tokens only), worn on the root while the guests' pages are drawn.
  useEffect(() => {
    if (look === null) return;
    document.documentElement.dataset['look'] = look;
    return () => {
      delete document.documentElement.dataset['look'];
    };
  }, [look]);
  // The owner's accent, held to AA over the look worn, while the guests' pages are drawn.
  useEffect(() => applyBrand({ accent, accentDark }, look === null ? undefined : LOOKS[look]), [accent, accentDark, look]);
  const footer = useFooter();
  const announcement = useAnnouncement();

  // The screen's name in the skin contract: every one a rules screen.
  const screen = legalPage !== null ? 'legal' : gated ? 'gated' : balance ? (s.balance === null ? 'not-found' : 'balance') : book ? 'book' : 'manage';
  const title = legalPage !== null ? pageName(legalPage) : gated ? t('guest.bookTitle') : t(balance ? (s.balance === null ? 'guest.notFoundTitle' : 'guest.cardTitle') : book ? 'guest.bookTitle' : 'guest.manageTitle');

  return (
    <GuestsSkin screen={screen} language={locale}>
    <div className="pos-guests" style={css('flex:1;min-height:0;display:flex;flex-direction:column;background:var(--bg);position:relative;font-family:var(--font-text);')}>
      <PreviewBand />
      {announcement !== null && <Slot id="announcement" props={announcement} />}
      <Slot id="header" props={{ brand, page: title, steps }} />
      {/*
       * The page scrolls under the header: its main, then the footer and the legal band at the foot of the column
       * (outside the main, so the main holds no slot: every guest page is a rules screen).
       */}
      <div className="pos-scroll" style={css('flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;')}>
      <main id="main" data-kit-rules-main="" style={css('flex:1 0 auto;padding:22px 18px 30px;')}>
        <div className="guest-col">
          {legalPage !== null ? (
            <LegalPage page={legalPage} />
          ) : gated ? (
            <Gated />
          ) : balance ? (
            s.balance === null ? (
              <GuestNotFound onBook={() => s.setView('book')} />
            ) : (
              <GiftCardPage />
            )
          ) : s.loadFailed ? (
            <div role="alert" style={css('display:flex;flex-direction:column;gap:14px;align-items:center;text-align:center;padding:30px 0;')}>
              <Icon name="cloud-off" size={34} color="var(--fg-muted)" />
              <div style={css('font-size:var(--text-base);font-weight:var(--weight-bold);color:var(--fg-muted);')}>{t('guest.errNetwork', { venue: s.venue?.name || t('guest.theVenue') })}</div>
              <button className="pos-press" onClick={() => s.port !== null && void s.start(s.port)} style={css('height:48px;padding:0 20px;border-radius:calc(var(--radius-control) - 1px);border:none;background:var(--accent);color:var(--accent-fg);font-size:var(--text-base);font-weight:var(--weight-heavy);cursor:pointer;')}>
                {t('guest.tryAgain')}
              </button>
            </div>
          ) : s.rules === null ? (
            <div role="status" style={css('padding:30px 0;text-align:center;font-size:var(--text-md);font-weight:var(--weight-semibold);color:var(--fg-muted);')}>{t('guest.loading')}</div>
          ) : book ? (
            <Book />
          ) : (
            <ManageBooking />
          )}
        </div>
      </main>
      <Slot id="footer" props={footer} />
      <LegalBand />
      </div>
      <CancelSheet />
      {s.toast !== null && (
        <div role="status" style={css('position:absolute;left:50%;bottom:24px;transform:translateX(-50%);z-index:230;padding:12px 18px;border-radius:var(--radius-control);background:var(--fg);color:var(--bg);font-size:var(--text-md);font-weight:var(--weight-bold);box-shadow:var(--shadow-lg);max-width:calc(100% - 32px);')}>
          {s.toast}
        </div>
      )}
    </div>
    </GuestsSkin>
  );
}

/**
 * The customer surface's root. It has no till around it, so it does the two
 * things the till's `App` does for itself: hands the live locale to the
 * modules outside React, and follows the reader's light or dark setting.
 */
export function GuestsApp() {
  const { locale, t, money, number } = useI18n();
  setAmbient(locale, t, money, number);
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    const apply = () => {
      document.documentElement.dataset.theme = media?.matches ? 'dark' : 'light';
    };
    apply();
    media?.addEventListener?.('change', apply);
    return () => media?.removeEventListener?.('change', apply);
  }, []);
  return (
    <div className="pos-app">
      <div className="pos-terminal">
        <GuestsScreen />
      </div>
    </div>
  );
}
