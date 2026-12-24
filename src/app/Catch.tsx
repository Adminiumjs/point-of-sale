/**
 * What stands in when a part of the app cannot be drawn. Some screens are files of their own, loaded when they open: a
 * till left open while the app was updated asks for a file that is gone, and without this the whole till goes blank.
 */
import { Component, type ReactNode } from 'react';
import { css } from '../components/css';
import { useT } from '../i18n';

export class Catch extends Component<{ children: ReactNode; again?: () => void }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  override render(): ReactNode {
    return this.state.failed ? <LoadAgain again={this.props.again ?? (() => window.location.reload())} /> : this.props.children;
  }
}

function LoadAgain({ again }: { again: () => void }) {
  const t = useT();
  return (
    <div role="alert" data-load-again="" style={css('flex:1;min-height:0;display:flex;align-items:center;justify-content:center;padding:24px;background:var(--bg);color:var(--fg);')}>
      <div style={css('max-width:440px;text-align:center;')}>
        <h1 style={css('font-size:20px;font-weight:800;letter-spacing:-.02em;margin:0;')}>{t('catch.title')}</h1>
        <p style={css('font-size:14.5px;line-height:1.5;color:var(--fg-muted);margin:10px 0 18px;')}>{t('catch.body')}</p>
        <button className="pos-press" onClick={again} style={css('height:52px;padding:0 24px;border-radius:14px;border:none;background:var(--accent);color:var(--accent-fg);font-family:inherit;font-size:15px;font-weight:800;cursor:pointer;')}>
          {t('catch.again')}
        </button>
      </div>
    </div>
  );
}
