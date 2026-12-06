/**
 * THE CAFÉ'S OWN LOOK OF ITS FRAME: the announcement, the header and the
 * footer as Point of Sale draws them, from their slot's props. The header is
 * the one the guests' pages have always had (the venue's mark and name, the
 * page, the steps); the footer is new (the © line and the venue's address).
 * Every value is a token, so a token look (a built-in skin, the owner's held
 * accent) restyles these drawings without redrawing them.
 */
import type { ComponentType, ReactNode } from "react";

import { css } from "../components/css.ts";
import type { SlotId, SlotProps, Target } from "./props.ts";
import { follow, hrefOf, type RouteId } from "./routes.ts";

/** A link the owner typed: a route of the page's, or a checked `https:` / `mailto:` address. */
export function TargetLink({ link, style }: { link: Target; style: string }): ReactNode {
  if (/^(https|mailto):/i.test(link.to)) {
    return (
      <a href={link.to} style={css(style)} {...(link.to.toLowerCase().startsWith("https:") ? { rel: "noopener noreferrer" } : {})}>
        {link.label}
      </a>
    );
  }
  return (
    <a
      href={hrefOf(link.to as RouteId)}
      style={css(style)}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        follow(link.to);
      }}
    >
      {link.label}
    </a>
  );
}

function Announcement({ text, link, t }: SlotProps["announcement"]): ReactNode {
  return (
    <div role="region" aria-label={t.label} style={css("flex-shrink:0;background:var(--accent);color:var(--accent-fg);")}>
      <p style={css("max-width:560px;margin:0 auto;padding:8px 18px;font-size:var(--text-12h);font-weight:var(--weight-bold);line-height:1.5;text-align:center;")}>
        <span>{text}</span>
        {link === null ? null : (
          <>
            {" "}
            <TargetLink link={link} style="color:inherit;font-weight:var(--weight-heavy);text-decoration:underline;text-underline-offset:2px;" />
          </>
        )}
      </p>
    </div>
  );
}

/** The header every guest page shares: the venue's mark and name, the page, the steps. */
function Header({ brand, page, steps }: SlotProps["header"]): ReactNode {
  const mark = (brand.mark !== "" ? brand.mark : brand.name.charAt(0)) || "•";
  const current = steps.findIndex((s) => s.current);
  return (
    <header style={css("flex-shrink:0;display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:14px 18px;background:var(--surface);border-bottom:1px solid var(--border);")}>
      {brand.logo === null ? (
        <div aria-hidden="true" style={css("width:38px;height:38px;border-radius:var(--radius-chip);background:var(--accent);color:var(--accent-fg);display:flex;align-items:center;justify-content:center;font-family:var(--font-display);font-weight:var(--weight-heavy);font-size:var(--text-18);letter-spacing:-.03em;flex-shrink:0;")}>
          {mark}
        </div>
      ) : (
        <img src={brand.logo.url} alt="" style={css("width:38px;height:38px;border-radius:var(--radius-chip);object-fit:contain;flex-shrink:0;")} />
      )}
      <div style={css("min-width:0;")}>
        {brand.name !== "" && <div style={css("font-family:var(--font-display);font-size:var(--text-16h);font-weight:var(--weight-heavy);letter-spacing:-.02em;")}>{brand.name}</div>}
        {brand.tagline !== null && <div style={css("font-size:var(--text-xs);font-weight:var(--weight-semibold);color:var(--fg-subtle);")}>{brand.tagline}</div>}
        <h1 style={css("margin:0;font-size:var(--text-xs);font-weight:var(--weight-normal);color:var(--fg-muted);")}>{page}</h1>
      </div>
      {steps.length > 0 && (
        <ol style={css("list-style:none;margin:0;margin-inline-start:auto;padding:0;display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end;")}>
          {steps.map((step, i) => {
            const on = i === current;
            return (
              <li
                key={step.label}
                aria-current={on ? "step" : undefined}
                style={css("font-size:var(--text-11h);font-weight:var(--weight-heavy);letter-spacing:.02em;padding:5px 11px;border-radius:var(--radius-pill);white-space:nowrap;background:" + (on ? "var(--accent)" : "var(--surface-3)") + ";color:" + (on ? "var(--accent-fg)" : "var(--fg-muted)") + ";")}
              >
                {step.label}
              </li>
            );
          })}
        </ol>
      )}
    </header>
  );
}

/** The foot of every guest page: the © line (or the owner's own lines) and the venue's address. */
function Footer({ line, lines, address }: SlotProps["footer"]): ReactNode {
  const small = "font-size:var(--text-12h);line-height:1.6;color:var(--fg-muted);";
  return (
    <footer style={css("flex-shrink:0;border-top:1px solid var(--border);background:var(--surface);")}>
      <div style={css("max-width:560px;margin:0 auto;padding:16px 18px;display:flex;align-items:flex-start;justify-content:space-between;gap:8px 16px;flex-wrap:wrap;")}>
        {lines.length > 0 ? (
          <span style={css("display:flex;flex-direction:column;" + small)}>
            {lines.map((l, i) => (
              <bdi key={i}>{l}</bdi>
            ))}
          </span>
        ) : (
          // Isolated: a Latin name in an Arabic page keeps its own order ("© 2026 Daybreak Coffee").
          <bdi style={css(small)}>{line}</bdi>
        )}
        {address !== null && (
          <address style={css("font-style:normal;" + small + "color:var(--fg-subtle);")}>
            <bdi>{address}</bdi>
          </address>
        )}
      </div>
    </footer>
  );
}

export const OWN: { readonly [K in SlotId]: ComponentType<SlotProps[K]> } = {
  announcement: Announcement,
  header: Header,
  footer: Footer,
};
