/**
 * POINT OF SALE'S GUEST PAGES, DRAWN IN A REAL BROWSER: A SCREENSHOT AND AXE PER STATE.
 *
 * Why this exists. The unit suites run in jsdom, which cannot see colour or
 * size; nothing kept a picture of the guests' pages (book a table, manage a
 * booking, a gift card's balance). The skin seam that follows maps every
 * style literal of those pages onto tokens, one for one, and cuts the header
 * and a new footer into slots; this run is how that change proves what it
 * moved. Every state below is screenshotted against a Linux baseline and swept
 * by axe with `color-contrast` and `target-size` ON. A change meant to show
 * updates the baselines in the same commit and says so in `DECLARED-DIFFS.md`.
 *
 * What it drives. The demo build (`npm run build:demo`), served as the website
 * frames it (`serve.mjs`), with no Adminium anywhere: the demo café lives in
 * the page. `?guests=book|manage|balance&lang=…` draws the customer surface's
 * own root (`GuestsApp`) on its own, as a guest's phone shows it (demo build
 * only, `src/main.tsx`); the theme follows the browser, as the guests' pages
 * do. A state is then reached through the demo's own handles
 * (`window.__pos.card.play`, the card's shortcuts) or by pressing what a guest
 * presses, found by role and by the page's own words (`window.__pos.t`).
 *
 * Determinism. The browser's clock is pinned (Tue 28 Jul 2026, 10:00 in San
 * Francisco, before the evening service) and its random numbers are seeded, so
 * the code a new booking gets is the same on every run. Fonts are waited for,
 * motion is reduced, animations and the caret are off, toasts are waited out,
 * the pointer is moved off whatever it pressed. Each test is a fresh browser
 * context, so a fresh café.
 *
 * ─── THE STATE TABLE ───────────────────────────────────────────────────────
 *
 * Every state at 1280 light in en-US (`BASE`), and the busiest ones again in a
 * chosen mix of dark, Arabic (ar-EG, right to left) and 390 (a guest's phone).
 * Nothing on these pages is paid (a free table booking, a balance check), so
 * no German button shot is needed (V24 asks for the buttons that make a
 * payment duty).
 *
 * The pages' legal part (LW): the band after the footer on every page (the
 * demo café has written both texts), the legal notice and the privacy notice
 * as pages (`page=`), the privacy line above "Confirm booking".
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

import { build } from "esbuild";

type Theme = "light" | "dark";
type Lang = "en-US" | "ar-EG" | "de-DE";
interface Look {
  theme: Theme;
  width: 390 | 1280;
  lang: Lang;
}

const HEIGHT = { 390: 844, 1280: 900 } as const;
const look = (theme: Theme, width: 390 | 1280, lang: Lang = "en-US"): Look => ({ theme, width, lang });

const BASE = look("light", 1280);
const DARK = look("dark", 1280);
const PHONE = look("light", 390);
const PHONE_AR = look("light", 390, "ar-EG");
const PHONE_DARK = look("dark", 390);

// ── the demo ────────────────────────────────────────────────────────────────

/** Tue 28 Jul 2026, 10:00 in San Francisco: the evening's times are all ahead. */
const NOW = Date.parse("2026-07-28T17:00:00Z");

/**
 * The kit's own checks of a drawn page (`@adminiumjs/skin-kit/testing`'s `contractButtonProblems` and
 * `rulesScreenProblems`), bundled for the browser and run on the page itself. Nothing on these pages makes a payment
 * duty, so no contract button is drawn: the first check proves there is none in a slot or with a skin's class; the
 * second refuses a slot inside a rules screen's main (every guest page is one).
 */
const KIT_CHECKS = (async () => {
  const dist = dirname(createRequire(import.meta.url).resolve("@adminiumjs/skin-kit"));
  const out = await build({
    stdin: { contents: `export { contractButtonProblems, rulesScreenProblems } from ${JSON.stringify(join(dist, "conformance.js"))};`, resolveDir: dist, loader: "js" },
    bundle: true,
    write: false,
    format: "iife",
    globalName: "__kitChecks",
    platform: "browser",
  });
  return out.outputFiles[0]!.text;
})();

/** The page's handles, as `src/main.tsx` puts them on the window (the demo build's `?guests=` only). */
interface Pos {
  card: { play(id: string): void };
  t(key: string, vars?: Record<string, string | number>, count?: number): string;
  guests: { getState(): { toast: string | null } };
}

/** Random numbers drawn the same on every run (the code a new booking gets). */
function seedRandom(): void {
  let s = 0x2f6e2b1;
  const next = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  Math.random = next;
  crypto.getRandomValues = (<T extends ArrayBufferView | null>(array: T): T => {
    if (array !== null) {
      const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
      for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(next() * 256);
    }
    return array;
  }) as typeof crypto.getRandomValues;
  let n = 0;
  crypto.randomUUID = () => {
    n += 1;
    return `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}` as `${string}-${string}-${string}-${string}-${string}`;
  };
}

/** A fresh café in a look, opened on a guest page as the address asks (or, `till`, on one of the till's screens). */
async function open(page: Page, l: Look, view: string, extra: Record<string, string> = {}, till?: string): Promise<void> {
  await page.setViewportSize({ width: l.width, height: HEIGHT[l.width] });
  await page.emulateMedia({ colorScheme: l.theme, reducedMotion: "reduce" });
  await page.clock.setFixedTime(NOW);
  await page.addInitScript(seedRandom);
  if (till !== undefined) {
    await page.goto(`./?${new URLSearchParams({ screen: till, lang: l.lang }).toString()}`);
    await page.waitForFunction(() => (window as unknown as { __pos?: unknown }).__pos !== undefined);
    await expect(page.locator("html")).toHaveAttribute("lang", l.lang);
    return;
  }
  const q = new URLSearchParams({ guests: view, lang: l.lang, ...extra });
  await page.goto(`./?${q.toString()}`);
  await page.waitForFunction(() => (window as unknown as { __pos?: unknown }).__pos !== undefined);
  await expect(page.locator("main")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", l.lang);
  await expect(page.locator("html")).toHaveAttribute("dir", l.lang === "ar-EG" ? "rtl" : "ltr");
}

/** One of the card's shortcuts, as the card plays it. */
async function play(page: Page, id: string): Promise<void> {
  await page.evaluate((s) => (window as unknown as { __pos: Pos }).__pos.card.play(s), id);
}

/** The page's own words for a key, in its language, `{name}`s filled. */
async function say(page: Page, key: string, vars: Record<string, string | number> = {}): Promise<string> {
  return page.evaluate(({ key, vars }) => (window as unknown as { __pos: Pos }).__pos.t(key, vars), { key, vars });
}

/** A button pressed by its name, as a guest finds it. */
async function press(page: Page, key: string, vars: Record<string, string | number> = {}): Promise<void> {
  const button = page.getByRole("button", { name: await say(page, key, vars), exact: true }).first();
  await expect(button).toBeEnabled({ timeout: 10_000 });
  await button.click();
}

/** Everything drawn and still: no toast passing, nothing loading, fonts in, then placed and two frames painted. */
async function still(page: Page, place: "top" | string): Promise<void> {
  await page.mouse.move(0, 0);
  await page.waitForTimeout(300);
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 10_000 });
  await page.waitForFunction(() => (window as unknown as { __pos: Pos }).__pos.guests.getState().toast === null, undefined, { timeout: 10_000 });
  await page.evaluate(
    async ({ place }) => {
      await document.fonts.ready;
      // The page scrolls in its column (`.pos-scroll`: main, footer, legal band), not in the window.
      if (place === "top") document.querySelectorAll(".pos-scroll, main").forEach((m) => m.scrollTo(0, 0));
      else document.querySelector(place)?.scrollIntoView({ block: "center", inline: "nearest" });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    },
    { place },
  );
}

// ── the moves ───────────────────────────────────────────────────────────────

/** The first free time of the evening, picked. */
async function picked(page: Page): Promise<void> {
  const time = page.locator('[role="radiogroup"][aria-labelledby="guest-time"] [role="radio"]:not([aria-disabled="true"])').first();
  await time.click();
  await expect(time).toHaveAttribute("aria-checked", "true");
}

/** On to the guest's details with that time. */
async function details(page: Page): Promise<void> {
  await picked(page);
  await press(page, "guest.continue");
  await expect(page.locator("#guest-name")).toBeVisible();
}

/** The details filled as the card fills them (Ada Park, her mobile and e-mail). */
async function filled(page: Page): Promise<void> {
  await details(page);
  await play(page, "prefill-guest");
  await expect(page.locator("#guest-name")).toHaveValue("Ada Park");
}

/** The booking made. */
async function booked(page: Page): Promise<void> {
  await filled(page);
  await press(page, "guest.confirm");
  await expect(page.getByRole("heading", { level: 2, name: await say(page, "guest.booked"), exact: true })).toBeVisible({ timeout: 15_000 });
}

/** MR-4829 found by its code and the mobile it was booked with. */
async function found(page: Page): Promise<void> {
  await play(page, "prefill-code");
  await press(page, "guest.find");
  await expect(page.getByRole("button", { name: await say(page, "guest.changeBooking"), exact: true })).toBeVisible({ timeout: 15_000 });
}

/** The gift card's balance read by its code. */
async function balance(page: Page): Promise<void> {
  await page.locator("[data-card-balance-form] input").fill("GC-DAYB-RK25-7Q4M");
  await press(page, "guest.cardCheck");
  await expect(page.locator("[data-card-figure]")).toBeVisible({ timeout: 15_000 });
}

// ── the table ───────────────────────────────────────────────────────────────

interface State {
  id: string;
  /** The guest page the address opens. */
  view: "book" | "manage" | "balance";
  /** More of the address (`card=off`: a café without gift cards). */
  query?: Record<string, string>;
  /** One of the till's screens instead of a guest page (`?screen=`): the Guest pages screen (A4-lite). */
  till?: string;
  /** What a guest (or the card) does once it is open. */
  drive?: (page: Page) => Promise<void>;
  /** The selector or heading key that proves the state was reached. */
  proof: string | { h2: string; vars?: Record<string, string | number> };
  /** The looks beyond `BASE`. */
  more?: Look[];
  /** Instead of `[BASE, ...more]`. */
  looks?: Look[];
  /** A part lower down, scrolled into the middle of the viewport. */
  at?: string;
  /** A page with nothing to press, where axe's `target-size` has nothing to look at. */
  noTargets?: boolean;
}

const SHEET = '[role="dialog"]';

const STATES: State[] = [
  { id: "book", view: "book", proof: { h2: "guest.reserveTitle" }, more: [DARK, PHONE, PHONE_AR, PHONE_DARK] },
  { id: "book-picked", view: "book", drive: picked, proof: { h2: "guest.reserveTitle" }, at: '[aria-labelledby="guest-time"]', more: [PHONE, PHONE_AR] },
  { id: "book-details", view: "book", drive: details, proof: "#guest-name", more: [DARK, PHONE, PHONE_AR] },
  { id: "book-filled", view: "book", drive: filled, proof: "#guest-name", at: "#guest-request", more: [PHONE, PHONE_DARK] },
  { id: "book-confirmed", view: "book", drive: booked, proof: { h2: "guest.booked" }, more: [DARK, PHONE, PHONE_AR, PHONE_DARK] },
  { id: "manage", view: "manage", proof: { h2: "guest.findTitle" }, more: [DARK, PHONE, PHONE_AR] },
  {
    id: "manage-no-match",
    view: "manage",
    drive: async (page) => {
      await page.locator("#manage-code").fill("MR-0000");
      await page.locator("#manage-mobile").fill("(415) 555-0100");
      await press(page, "guest.find");
      await expect(page.getByRole("alert")).toBeVisible();
    },
    proof: '[role="alert"]',
    more: [PHONE_AR],
  },
  { id: "manage-booking", view: "manage", drive: found, proof: "main dl", more: [DARK, PHONE, PHONE_AR, PHONE_DARK] },
  {
    id: "manage-late",
    view: "manage",
    drive: async (page) => {
      await play(page, "timing-soon");
      await found(page);
    },
    proof: "main dl",
    at: "main button:last-of-type",
    more: [PHONE],
  },
  {
    id: "manage-change",
    view: "manage",
    drive: async (page) => {
      await found(page);
      await press(page, "guest.changeBooking");
      await expect(page.locator('[aria-labelledby="guest-time"]')).toBeVisible();
    },
    proof: '[aria-labelledby="guest-party"]',
    more: [PHONE, PHONE_AR],
  },
  {
    id: "manage-changed",
    view: "manage",
    drive: async (page) => {
      await found(page);
      await press(page, "guest.changeBooking");
      await picked(page);
      await press(page, "guest.confirmChange");
    },
    proof: { h2: "guest.changedTitle" },
    more: [PHONE],
  },
  {
    id: "manage-cancel-sheet",
    view: "manage",
    drive: async (page) => {
      await found(page);
      await press(page, "guest.cancelBooking");
      await expect(page.locator(SHEET)).toBeVisible();
    },
    proof: SHEET,
    more: [DARK, PHONE, PHONE_AR],
  },
  {
    id: "manage-cancelled",
    view: "manage",
    drive: async (page) => {
      await found(page);
      await press(page, "guest.cancelBooking");
      await press(page, "guest.yesCancel");
    },
    proof: { h2: "guest.cancelledTitle" },
    more: [PHONE, PHONE_AR],
  },
  { id: "balance", view: "balance", proof: "[data-card-balance-form]", more: [DARK, PHONE, PHONE_AR, PHONE_DARK] },
  {
    id: "balance-invalid",
    view: "balance",
    drive: async (page) => {
      await page.locator("[data-card-balance-form] input").fill("GC-1234");
      await press(page, "guest.cardCheck");
    },
    proof: '[data-card-said="invalid"]',
    more: [PHONE, PHONE_AR],
  },
  { id: "balance-card", view: "balance", drive: balance, proof: "[data-card-figure]", more: [DARK, PHONE, PHONE_AR, PHONE_DARK] },
  { id: "not-found", view: "balance", query: { card: "off" }, proof: "[data-guest-not-found]", more: [PHONE, PHONE_AR] },
  // The café's legal pages (LW), open over the booking page as their address opens them: the legal notice with the
  // business under it, the privacy notice; the band after the footer links both, the open one current.
  { id: "legal-notice", view: "book", query: { page: "legal-notice" }, proof: '[data-legal="business"]', more: [DARK, PHONE, PHONE_AR] },
  { id: "legal-privacy", view: "book", query: { page: "privacy" }, proof: '[data-legal="privacy"]', more: [PHONE, PHONE_DARK] },
  // The booking form's privacy line (W5 / Art. 13) with its link, above "Confirm booking".
  { id: "book-privacy-line", view: "book", drive: filled, proof: '[data-legal="privacy-line"]', at: '[data-legal="privacy-line"]', more: [PHONE_AR] },
  // F4: the guests' pages behind their surface's gate (`gate=`, as Adminium would put them): closed, and for invited
  // guests only; the band stays, and a legal page still opens behind the gate.
  { id: "gated-closed", view: "book", query: { gate: "closed" }, proof: '[data-screen="Gated"]', noTargets: false, more: [PHONE, PHONE_AR] },
  { id: "gated-invited", view: "manage", query: { gate: "not-member" }, proof: '[data-screen="Gated"]', looks: [PHONE] },
  { id: "gated-legal", view: "book", query: { gate: "closed", page: "privacy" }, proof: '[data-legal="privacy"]', looks: [PHONE] },
  // A4-lite: the till's Guest pages screen (a manager's), and its Preview shown in place in the demo, marked "not live".
  { id: "till-guest-look", view: "book", till: "guestlook", proof: '[data-screen="GuestLook"]', looks: [BASE, PHONE] },
  {
    id: "look-preview",
    view: "book",
    till: "guestlook",
    drive: async (page) => {
      await page.getByRole("group", { name: await say(page, "look.look") }).getByRole("button", { name: await say(page, "look.corner") }).click();
      await page.locator("#gl-accent").fill("#0f766e");
      await press(page, "look.preview");
    },
    proof: "[data-preview-band]",
    looks: [BASE, PHONE],
  },
  // The built-in looks (A3, tokens only), each on a reduced table: the booking page, its form filled, the booking
  // made, a booking found, a gift card's balance, a legal page; light and dark, a phone, Arabic.
  ...(["editorial", "corner"] as const).flatMap((look): State[] => [
    { id: `${look}-book`, view: "book", query: { look }, proof: { h2: "guest.reserveTitle" }, more: [DARK, PHONE_AR] },
    { id: `${look}-book-filled`, view: "book", query: { look }, drive: filled, proof: "#guest-name", at: '[data-legal="privacy-line"]', looks: [PHONE, PHONE_DARK] },
    { id: `${look}-book-confirmed`, view: "book", query: { look }, drive: booked, proof: { h2: "guest.booked" }, looks: [PHONE, DARK] },
    { id: `${look}-manage-booking`, view: "manage", query: { look }, drive: found, proof: "main dl", looks: [PHONE, PHONE_AR] },
    { id: `${look}-balance-card`, view: "balance", query: { look }, drive: balance, proof: "[data-card-figure]", looks: [PHONE, PHONE_DARK] },
    { id: `${look}-legal-notice`, view: "book", query: { look, page: "legal-notice" }, proof: '[data-legal="business"]', looks: [PHONE_AR] },
  ]),
];

// ── axe ─────────────────────────────────────────────────────────────────────

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

interface Allowed {
  rule: string;
  /** The node's axe target, joined with a space; a pattern matches any part of it. */
  target: RegExp;
  /** Only when axe's summary of the node says this. */
  summary?: RegExp;
  /** Only at this width; both when absent. */
  width?: 390 | 1280;
  /** Only in these states; every state when absent. */
  states?: string[];
  /** Only in this theme; both when absent. */
  theme?: Theme;
  why: string;
}

/**
 * TODAY'S VIOLATIONS, EACH ONE NAMED. Point of Sale 0.3.3 as it is; A0 fixes nothing.
 * Delete an entry when the app is fixed; never widen one to let a new element through.
 */
const ALLOWED: Allowed[] = [];

/** The two rules this run exists for: each must have looked at something, or the run proves nothing about it. */
const MUST_RUN = ["color-contrast", "target-size"];

function allowed(f: { rule: string; target: string; summary: string }, state: string, l: Look): boolean {
  return ALLOWED.some(
    (a) =>
      a.rule === f.rule &&
      a.target.test(f.target) &&
      (a.summary === undefined || a.summary.test(f.summary)) &&
      (a.width === undefined || a.width === l.width) &&
      (a.states === undefined || a.states.includes(state)) &&
      (a.theme === undefined || a.theme === l.theme),
  );
}

/** `VISUAL_AXE_DUMP=<dir>`: every state's violations written there too, to read the list from (never in CI). */
const DUMP = process.env["VISUAL_AXE_DUMP"];

// ── the run ─────────────────────────────────────────────────────────────────

async function proofOf(page: Page, proof: State["proof"]) {
  if (typeof proof === "string") return page.locator(proof).first();
  return page.getByRole("heading", { level: 2, name: await say(page, proof.h2, proof.vars ?? {}), exact: true });
}

for (const state of STATES) {
  test.describe(state.id, () => {
    for (const l of state.looks ?? [BASE, ...(state.more ?? [])]) {
      const name = `${state.id}--${l.theme}-${String(l.width)}-${l.lang}`;
      test(name, async ({ page }, info) => {
        const outside: string[] = [];
        const errors: string[] = [];
        page.on("pageerror", (e) => errors.push(e.message));
        page.on("request", (r) => {
          const url = new URL(r.url());
          if (url.protocol !== "data:" && url.protocol !== "blob:" && url.host !== new URL(info.project.use.baseURL!).host) outside.push(r.url());
        });

        await open(page, l, state.view, state.query, state.till);
        if (state.drive !== undefined) await state.drive(page);
        await expect(await proofOf(page, state.proof), `never reached ${JSON.stringify(state.proof)}`).toBeVisible({ timeout: 15_000 });
        await still(page, state.at ?? "top");

        await expect(page).toHaveScreenshot(`${name}.png`);

        // Every guest page is a rules screen: no slot inside its main, and no legal part inside a slot. (The till's own
        // screens are not the guests' pages: nothing of the skin contract is theirs.)
        expect(await page.locator("main [data-slot]").count(), "a slot inside a screen's main").toBe(0);
        expect(await page.locator("[data-legal] [data-slot], [data-slot] [data-legal]").count(), "a legal part inside a slot").toBe(0);

        // The kit's own checks, on the drawn page: no slot inside a rules screen's main (each main is marked), and no
        // contract button anywhere it should not be.
        if (state.till === undefined || (await page.locator("main[data-kit-rules-main]").count()) > 0) expect(await page.locator("main[data-kit-rules-main]").count(), "the main marked a rules screen's").toBe(1);
        await page.addScriptTag({ content: await KIT_CHECKS });
        const kitProblems = await page.evaluate(() => {
          const k = (window as unknown as { __kitChecks: { contractButtonProblems(r: ParentNode): string[]; rulesScreenProblems(r: ParentNode): string[] } }).__kitChecks;
          return { contract: k.contractButtonProblems(document), rules: k.rulesScreenProblems(document) };
        });
        expect(kitProblems).toEqual({ contract: [], rules: [] });

        const result = await new AxeBuilder({ page })
          .withTags(TAGS)
          .options({ rules: { "color-contrast": { enabled: true }, "target-size": { enabled: true } } })
          .analyze();
        const nodes = (rules: typeof result.violations) => rules.flatMap((v) => v.nodes.map((n) => ({ rule: v.id, impact: v.impact ?? "?", target: n.target.join(" "), summary: n.failureSummary ?? "" })));
        const found = nodes(result.violations);
        if (DUMP !== undefined) {
          mkdirSync(DUMP, { recursive: true });
          writeFileSync(join(DUMP, `${name}.json`), JSON.stringify(found, null, 1));
        }
        // What axe could not decide (text over a picture, a gradient) is kept for a reader, not failed on.
        await info.attach("axe.json", { body: JSON.stringify({ violations: found, incomplete: nodes(result.incomplete) }, null, 2), contentType: "application/json" });
        expect(result.passes.length, "axe examined nothing").toBeGreaterThan(0);
        const looked = new Set([...result.passes, ...result.violations, ...result.incomplete].map((r) => r.id));
        for (const rule of MUST_RUN.filter((r) => !(state.noTargets === true && r === "target-size"))) expect(looked.has(rule), `${rule} never ran`).toBe(true);
        expect(
          found.filter((f) => !allowed(f, state.id, l)).map((f) => `${f.rule} (${f.impact}): ${f.target}`),
          `${name}: axe found violations not in ALLOWED`,
        ).toEqual([]);

        expect(outside, "the page reached outside the static server").toEqual([]);
        expect(errors, "the page threw").toEqual([]);
      });
    }
  });
}

// The kit's check refuses what the page must never do: a slot drawn inside a rules screen's main. Proved on the
// booking form, changed in place after it is drawn (no shot).
test("the kit's checks refuse a slot inside a guest page's main", async ({ page }) => {
  await open(page, BASE, "book");
  await page.addScriptTag({ content: await KIT_CHECKS });
  const problems = await page.evaluate(() => {
    const k = (window as unknown as { __kitChecks: { rulesScreenProblems(r: ParentNode): string[] } }).__kitChecks;
    const before = k.rulesScreenProblems(document);
    const slot = document.querySelector("[data-slot]")!;
    document.querySelector("main[data-kit-rules-main]")!.appendChild(slot.cloneNode(true));
    return { before, after: k.rulesScreenProblems(document).length };
  });
  expect(problems.before).toEqual([]);
  expect(problems.after).toBeGreaterThan(0);
});
