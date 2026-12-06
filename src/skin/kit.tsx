/**
 * A CAFÉ'S OWN SKIN PACKAGE, WORN BY THE GUESTS' PAGES.
 *
 * Adminium hands an install's skin in its customer `surface-config.json`
 * (`skin`): one café's own look, as data, written for this build's contract
 * (`public/skin-contract.json`). The start-up is the skin kit's
 * (`createSkinBoot`), the same in every app; what is the café's is said here:
 *
 *   - its hosts: none (the guests' pages have no nav, theme switch or
 *     language picker), handed as a function, as the kit asks (0.3.91);
 *   - its links (a route id followed by the page's own navigation, its
 *     address under the page's mount for a new tab; a legal page's route draws
 *     its words with no link until the legal pages are there);
 *   - the screens a skin may dress: none. Every guest page is a rules screen,
 *     a screen added later too.
 *
 * `bootSkin` loads the skin within the kit's budget or not at all, before the
 * first paint; `?skin=off` never loads one. Whatever fails (a package that
 * doesn't fit the contract, a file that can't be read, the budget) is said in
 * the console and the page draws the café's own look; Studio in the dashboard
 * says the same to the owner.
 *
 * NEVER IN THE DEMO OR THE TILL: only the guests' start on a real Adminium
 * (`../main.tsx`, `bootGuests`) calls it, and only with a served config.
 */
import type { SkinContract } from "@adminiumjs/skin-kit";
import { createSkinBoot, type SkinBoot, type SkinBootOptions } from "@adminiumjs/skin-kit/boot";
import type { SkinLinkProps } from "@adminiumjs/skin-kit/react";
import type { MouseEvent, ReactNode } from "react";

import CONTRACT_JSON from "../../public/skin-contract.json";
import { t } from "../i18n/ambient.ts";
import { surfaceBase } from "../urlSync.ts";
import type { SlotId } from "./props.ts";
import { hrefOf, routeOf, ROUTES, type RouteId } from "./routes.ts";
import { WORDS } from "./slot.tsx";

/** The contract this build speaks: the same file is served beside `index.html`, where Adminium reads it. */
export const CONTRACT = CONTRACT_JSON as unknown as SkinContract;

const plainClick = (e: MouseEvent): boolean => !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0);

/**
 * A skin's link. A route id the page can open is its own navigation on a plain click, and its address under the
 * page's mount otherwise (a new tab, a copied link); an address the page checked (`mailto:`, `https:`) or a part of
 * the page (`#sk-…`) is drawn as it is; a route id the page can't open now draws its words with no link.
 */
export function SkinLink({ to, external, className, label, children }: SkinLinkProps): ReactNode {
  const named = { ...(className === undefined ? {} : { className }), ...(label === undefined ? {} : { "aria-label": label }) };
  if (external || to.startsWith("#")) {
    return (
      <a href={to} {...named} {...(external ? { rel: "noopener noreferrer" } : {})}>
        {children}
      </a>
    );
  }
  const open = routeOf(to);
  if (open === null || !(ROUTES as readonly string[]).includes(to)) return <span {...named}>{children}</span>;
  const href = `${surfaceBase(window.location.pathname, import.meta.env.BASE_URL)}${hrefOf(to as RouteId).replace(/^\.\//, "")}`;
  return (
    <a
      href={href}
      {...named}
      onClick={(e) => {
        if (!plainClick(e)) return;
        e.preventDefault();
        open();
      }}
    >
      {children}
    </a>
  );
}

/** The café's start-up: its hosts (none), links and the screens a skin may dress (none). `more` is for tests only. */
export function makeSkinBoot(more: Pick<SkinBootOptions, "loadOptions" | "log" | "onNewer" | "rereadMs"> = {}): SkinBoot {
  return createSkinBoot(CONTRACT, {
    hosts: () => ({}),
    // The contract lists no icons: no slot is handed one.
    icon: () => null,
    free: [],
    viewName: (view) => view,
    renderLink: (props) => <SkinLink {...props} />,
    ...more,
  });
}

/** The guests' one skin start-up. */
export const SKIN: SkinBoot = makeSkinBoot();

/** Load and apply the config's skin, once, before the first paint. Never throws: any failure is the café's own look. */
export const bootSkin = (entry: unknown, reread?: () => Promise<unknown>): Promise<void> => SKIN.boot(entry, reread);

/** A slot's own words, read as it draws, in the guest's language. */
const words = (slot: string): Readonly<Record<string, string>> => (WORDS as Record<string, ((tt: typeof t) => Record<string, string>) | undefined>)[slot as SlotId]?.(t) ?? {};

/** Give every slot below the loaded skin, for this screen (`GUEST_SCREENS`), in the guest's language. */
export function GuestsSkin({ screen, language, children }: { screen: string; language: string; children: ReactNode }): ReactNode {
  return (
    <SKIN.Provider view={screen} language={language} words={words}>
      {children}
    </SKIN.Provider>
  );
}
