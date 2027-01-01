import { useEffect, useState } from 'react';
import { usePos } from '../state/store';
import { choicesFor, clockPlaceOf, likely, ROTA_CLOCK_PATH, type RotaMember } from '../state/rotaClock';
import { may } from '../state/may';
import type { Staff } from '../data/types';
import { useI18n, useT } from '../i18n';
import { Icon } from './Icon';
import { css } from './css';
import { mainKey, plainKey, usePointsWords } from './points';

/** Opens the rota's shared clock beside the till: the till keeps its ticket. */
export const openRotaClock = (): void => void window.open(ROTA_CLOCK_PATH, '_blank', 'noopener');

/** Who decides where the hours are kept: whoever may change the shop's settings, a manager. */
export const useKeepsHours = (): boolean => usePos((s) => may(s.access, 'settings', 'update'));

/** Whom somebody of the till is in Staff rota; at two places, the one that says they are in. */
export function memberOf(person: Staff, members: readonly RotaMember[] | null): RotaMember | null {
  if (members === null || person.rotaMember == null) return null;
  const linked = members.find((one) => one.id === person.rotaMember);
  if (linked === undefined) return null;
  return members.find((one) => one.person === linked.person && one.state !== 'out') ?? linked;
}

/** Reads Staff rota when the screen opens, once a minute while it stays open, and when somebody comes back from the clock. */
export function useRotaRead(): void {
  const load = usePos((s) => s.loadRota);
  const on = usePos((s) => s.connected && clockPlaceOf(s.features['rota-clock'], s.clockInRota) !== 'own');
  useEffect(() => {
    if (!on) return;
    const read = () => {
      if (document.visibilityState !== 'hidden') void load();
    };
    read();
    const timer = setInterval(read, 60_000);
    document.addEventListener('visibilitychange', read);
    window.addEventListener('focus', read);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', read);
      window.removeEventListener('focus', read);
    };
  }, [on, load]);
}

/** A press that is asked again: what it does holds for the whole shop. */
function SureButton({ name, main, disabled, warn, onSure }: { name: string; main: boolean; disabled: boolean; /** Said with the question. */ warn?: string | null; onSure: () => void }) {
  const t = useT();
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (!asked) return;
    const timer = setTimeout(() => setAsked(false), warn ? 20_000 : 5000);
    return () => clearTimeout(timer);
  }, [asked, warn]);
  const button = (
    <button
      className="pos-press"
      disabled={disabled}
      onClick={() => {
        setAsked(!asked);
        if (asked) onSure();
      }}
      style={css((main || asked ? mainKey : plainKey) + 'min-height:46px;height:auto;padding-top:8px;padding-bottom:8px;')}
    >
      {asked ? t('rota.sure') : name}
    </button>
  );
  if (!warn) return button;
  return (
    <>
      {asked && <p role="alert" data-rota-still-in="" style={css('flex-basis:100%;margin:0;font-size:14px;font-weight:700;line-height:1.5;')}>{warn}</p>}
      {button}
    </>
  );
}

const box = 'max-width:680px;margin:0 auto 14px;padding:16px;border-radius:16px;box-sizing:border-box;';

/**
 * WHERE THE WORKING HOURS ARE KEPT, above the list of people: the offer while
 * Staff rota is here and the hours are still the till's, the way to its clock
 * once they are its, and what to do when it has gone.
 */
export function RotaHours({ who, onWho }: { who: boolean; onWho: () => void }) {
  const s = usePos();
  const t = useT();
  const { date } = useI18n();
  const { comma } = usePointsWords();
  const manages = useKeepsHours();
  const [busy, setBusy] = useState(false);
  const place = clockPlaceOf(s.features['rota-clock'], s.clockInRota);
  const move = (where: 'rota' | 'till') => {
    setBusy(true);
    void s.moveClock(where).finally(() => setBusy(false));
  };
  const moment = (at: number) => date(new Date(at), { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const names = (people: readonly Staff[]) => people.map((p) => p.name).join(comma);
  const open = s.roster.filter((p) => s.clock.some((c) => c.staffId === p.id));
  // In at the rota now, or on a break there: keeping hours at the till again ends none of it.
  const still = s.roster.filter((p) => (memberOf(p, s.rotaMembers)?.state ?? 'out') !== 'out');
  const unlinked = s.rotaMembers === null ? [] : s.roster.filter((p) => memberOf(p, s.rotaMembers) === null);

  return (
    <>
      {s.clockLost.map((one) => (
        <div key={`${one.staffId}-${one.at}`} role="alert" data-rota-lost="" style={css(box + 'display:flex;align-items:center;gap:12px;flex-wrap:wrap;background:var(--warn-soft, var(--surface-3));border:1px solid var(--border-strong);')}>
          <div style={css('flex:1;min-width:200px;font-size:14px;font-weight:600;line-height:1.45;')}>{t(one.until === undefined ? 'rota.lost' : 'rota.lostBoth', { name: one.name, time: moment(one.at), end: one.until === undefined ? '' : moment(one.until) })}</div>
          <button className="pos-press" onClick={() => s.clearLost(one)} style={css(plainKey + 'height:44px;')}>{t('rota.lostDone')}</button>
        </div>
      ))}
      {place === 'offer' && manages && s.connected && (
        <section data-rota="offer" aria-label={t('rota.title')} style={css(box + 'background:var(--accent-soft);')}>
          <div style={css('display:flex;align-items:center;gap:10px;font-size:16px;font-weight:800;')}>
            <Icon name="clock" size={19} />
            {t('rota.title')}
          </div>
          <p style={css('margin:8px 0 0;font-size:14px;line-height:1.5;')}>{t('rota.why')}</p>
          {unlinked.length > 0 && <p style={css('margin:8px 0 0;font-size:14px;line-height:1.5;')}>{t('rota.unlinked', { names: names(unlinked) })}</p>}
          {open.length > 0 && <p style={css('margin:8px 0 0;font-size:14px;line-height:1.5;')}>{t('rota.openNow', { names: names(open) })}</p>}
          {s.rotaStale && <p role="status" style={css('margin:8px 0 0;font-size:14px;font-weight:700;')}>{t('rota.stale')}</p>}
          <div style={css('display:flex;flex-wrap:wrap;gap:9px;margin-top:14px;')}>
            <SureButton name={t('rota.move')} main disabled={busy || s.rotaMembers === null} onSure={() => move('rota')} />
            <button className="pos-press" aria-expanded={who} onClick={onWho} style={css(plainKey + 'min-height:46px;')}>{t('rota.who')}</button>
          </div>
        </section>
      )}
      {(place === 'rota' || place === 'gone') && (
        <section data-rota={place} style={css(box + 'background:' + (place === 'rota' ? 'var(--accent-soft)' : 'var(--surface-3)') + ';')}>
          <div style={css('font-size:15px;font-weight:800;')}>{place === 'rota' ? t('rota.on', { date: date(new Date(s.clockInRota ?? 0), { dateStyle: 'medium' }) }) : t(s.rotaOld ? 'rota.old' : 'rota.gone')}</div>
          <p style={css('margin:6px 0 0;font-size:14px;line-height:1.5;')}>{t(place === 'rota' ? 'rota.onSub' : !manages ? 'rota.goneAsk' : s.rotaOld ? 'rota.oldManager' : 'rota.goneManager')}</p>
          {open.length > 0 && <p style={css('margin:8px 0 0;font-size:14px;font-weight:700;line-height:1.5;')}>{t('rota.openNow', { names: names(open) })}</p>}
          {place === 'rota' && s.rotaStale && <p role="status" style={css('margin:8px 0 0;font-size:14px;font-weight:700;')}>{t('rota.stale')}</p>}
          {manages && (
            <div style={css('display:flex;flex-wrap:wrap;gap:9px;margin-top:14px;')}>
              {place === 'rota' && <button className="pos-press" aria-expanded={who} onClick={onWho} style={css(plainKey + 'min-height:46px;')}>{t('rota.who')}</button>}
              <SureButton name={t('rota.back')} main={false} disabled={busy} warn={place === 'gone' ? t('rota.stillUnseen') : still.length > 0 ? t('rota.stillIn', { names: names(still) }) : null} onSure={() => move('till')} />
            </div>
          )}
        </section>
      )}
    </>
  );
}

/** Who somebody of the till is in Staff rota: chosen by a manager, the likely one offered first. */
export function RotaLink({ person }: { person: Staff }) {
  const t = useT();
  const { locale } = useI18n();
  const members = usePos((s) => s.rotaMembers);
  const roster = usePos((s) => s.roster);
  const link = usePos((s) => s.linkRota);
  const [busy, setBusy] = useState(false);
  if (members === null) return null;
  const choices = choicesFor(person.id, roster, members, locale);
  const linked = members.find((one) => one.id === person.rotaMember);
  const value = choices.find((one) => one.person === linked?.person)?.id ?? '';
  const guess = value === '' ? likely(person.name, choices) : null;
  const set = (id: string | null) => {
    setBusy(true);
    void link(person.id, id).finally(() => setBusy(false));
  };
  return (
    <div data-rota-link={person.id} style={css('flex-basis:100%;display:flex;flex-wrap:wrap;align-items:center;gap:9px;')}>
      <select aria-label={t('rota.whoFor', { name: person.name })} value={value} disabled={busy} onChange={(e) => set(e.target.value === '' ? null : e.target.value)} style={css('flex:1;min-width:180px;height:46px;padding:0 12px;border-radius:12px;border:1.5px solid var(--border-strong);background:var(--surface);color:var(--fg);font-family:inherit;font-size:14px;font-weight:600;')}>
        <option value="">{t('rota.nobody')}</option>
        {choices.map((one) => (
          <option key={one.id} value={one.id}>{one.name}</option>
        ))}
      </select>
      {guess !== null && (
        <button className="pos-press" disabled={busy} onClick={() => set(guess.id)} style={css(plainKey + 'min-height:46px;')}>{t('rota.likely', { name: guess.name })}</button>
      )}
    </div>
  );
}
