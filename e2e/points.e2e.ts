/**
 * GUESTS' POINTS, FROM THE TILL INTO OFFERS, IN A REAL BROWSER ON A REAL
 * ADMINIUM. The café of `points-stand.ts` has guests with points of the till's
 * own. Its owner looks, checks the settings and moves them with one button;
 * then a cashier and a manager ask those guests, swap a reward, and take the
 * money: on a tablet and a desktop, light and dark, in English, German and
 * Arabic, each state under axe. What a screen says is read again from the
 * server.
 *
 * It needs a built Adminium with Offers (`ADMINIUM_REPO`, `ADD_ONS_REPO`);
 * without one the file is skipped. `POINTS_SHOTS` names a folder for a picture
 * of every state.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

import type { PointsStand } from './points-stand.ts';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const ADMINIUM = process.env['ADMINIUM_REPO'] ?? '';
const SHOTS = process.env['POINTS_SHOTS'] ?? '';
const why = ADMINIUM === '' ? 'ADMINIUM_REPO is not set: these screens need a built Adminium to open on' : !existsSync(join(ADMINIUM, 'apps', 'server', 'dist', 'app.js')) ? `no built server in ${ADMINIUM}` : null;

const TILL = '/apps/pos/staff/';
const TABLET = { width: 1180, height: 820 };
const DESKTOP = { width: 1440, height: 900 };
type Who = keyof PointsStand['cookies'];
type Row = Record<string, unknown>;

interface Look {
  id: string;
  who: Who;
  viewport: { width: number; height: number };
  colorScheme: 'light' | 'dark';
  locale: 'en-US' | 'de-DE' | 'ar-EG';
  /** The guest asked in this look, what they have, and the last three digits of their mobile. */
  guest: [name: string, points: number, digits: string];
}
const LOOKS: Look[] = [
  { id: 'tablet-light-en', who: 'cashier', viewport: TABLET, colorScheme: 'light', locale: 'en-US', guest: ['Dana', 1083, '132'] },
  { id: 'desktop-dark-en', who: 'manager', viewport: DESKTOP, colorScheme: 'dark', locale: 'en-US', guest: ['Theo', 214, '177'] },
  { id: 'tablet-dark-de', who: 'cashier', viewport: TABLET, colorScheme: 'dark', locale: 'de-DE', guest: ['Mina', 412, '166'] },
  { id: 'desktop-light-de', who: 'manager', viewport: DESKTOP, colorScheme: 'light', locale: 'de-DE', guest: ['Priya', 642, '128'] },
  { id: 'tablet-light-ar', who: 'cashier', viewport: TABLET, colorScheme: 'light', locale: 'ar-EG', guest: ['سلمى', 530, '188'] },
  { id: 'desktop-dark-ar', who: 'manager', viewport: DESKTOP, colorScheme: 'dark', locale: 'ar-EG', guest: ['Lena', 96, '119'] },
];

let stand: PointsStand;
let child: ChildProcess | null = null;
let scratch = '';
const tables: Record<string, string> = {};

async function signedIn(browser: Browser, who: Who, look: Pick<Look, 'viewport' | 'colorScheme' | 'locale'>): Promise<BrowserContext> {
  const { viewport, colorScheme, locale } = look;
  const context = await browser.newContext({ viewport, colorScheme, locale, deviceScaleFactor: SHOTS === '' ? 1 : 2, reducedMotion: 'reduce' });
  await context.addCookies(
    stand.cookies[who].split('; ').map((pair) => {
      const at = pair.indexOf('=');
      return { name: pair.slice(0, at), value: pair.slice(at + 1), url: stand.base };
    }),
  );
  return context;
}

/** Adminium answers a person 300 times a minute; this file is three people opening the till over and over. */
const asked: Record<Who, number[]> = { cashier: [], manager: [], owner: [] };
async function breathe(who: Who): Promise<void> {
  const recent = () => asked[who].filter((at) => Date.now() - at < 62_000);
  while (recent().length > 150) await new Promise((resolve) => setTimeout(resolve, 1_000));
}

async function openTill(context: BrowserContext, who: Who): Promise<Page> {
  await breathe(who);
  const page = await context.newPage();
  page.on('request', (request) => {
    if (request.url().includes('/api/')) asked[who].push(Date.now());
  });
  await page.goto(stand.base + TILL);
  await expect(page.locator('.ticket-aside')).toBeVisible({ timeout: 45_000 });
  return page;
}

async function rows(context: BrowserContext, table: string): Promise<Row[]> {
  const reply = await context.request.get(`${stand.base}/api/v1/data/${stand.connectionId}/${table}?limit=200`);
  expect(reply.status(), `${table}: ${await reply.text()}`).toBe(200);
  return ((await reply.json()) as { data: Row[] }).data;
}

const blocking: string[] = [];
/** A state reached: under axe, nothing cut off at the side, and its picture. */
async function state(page: Page, look: string, name: string): Promise<void> {
  const still = () => page.locator('body').evaluate(() => Promise.all(document.getAnimations().filter((one) => one.effect?.getComputedTiming().iterations !== Infinity).map((one) => one.finished.catch(() => undefined))));
  await still();
  if (SHOTS !== '') await page.screenshot({ path: join(SHOTS, `${name}--${look}.png`) });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${look} · ${name}: nothing runs out at the side`).toBeLessThanOrEqual(0);
  const scan = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations.filter((one) => one.impact === 'critical' || one.impact === 'serious');
  let found = await scan();
  if (found.length > 0) {
    // A message may have been half-way in: what counts is the screen once it stands.
    await still();
    found = await scan();
  }
  for (const violation of found) {
    blocking.push(`${look} · ${name}: ${violation.id}: ${violation.nodes.slice(0, 3).map((node) => node.html.slice(0, 160)).join(' | ')}`);
  }
}

const tile = (page: Page, name: string) => page.locator('.pos-tile', { hasText: name }).first();
const strip = (page: Page, is: string) => page.locator(`[data-member="${is}"]`);
const settled = (page: Page) => expect(page.locator('[data-estimate]')).toHaveCount(0, { timeout: 45_000 });
const go = async (page: Page, view: string) => {
  const own = page.locator(`[data-view="${view}"]`);
  if ((await own.count()) > 0 && (await own.isVisible())) return own.click();
  await page.locator('button[aria-haspopup="menu"]').click();
  await page.locator(`[data-nav="${view}"]`).click();
};

test.describe('guests’ points, from the till into Offers', () => {
  test.skip(why !== null, why ?? '');
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(900_000);
    if (SHOTS !== '') mkdirSync(SHOTS, { recursive: true });
    if (process.env['POINTS_BUILT'] !== '1') execFileSync('npm', ['run', 'build:surface'], { cwd: REPO, stdio: 'pipe' });
    scratch = mkdtempSync(join(tmpdir(), 'pos-points-'));
    const out = join(scratch, 'stand.json');
    let log = '';
    child = spawn(join(REPO, 'node_modules', '.bin', 'vite-node'), ['e2e/points-stand.ts'], { cwd: REPO, env: { ...process.env, POINTS_STAND_OUT: out }, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout?.on('data', (chunk: Buffer) => (log += chunk.toString()));
    child.stderr?.on('data', (chunk: Buffer) => (log += chunk.toString()));
    const deadline = Date.now() + 600_000;
    while (!existsSync(out)) {
      if (child.exitCode !== null) throw new Error(`the stand exited:\n${log.slice(-4000)}`);
      if (Date.now() > deadline) throw new Error(`the stand never came up:\n${log.slice(-4000)}`);
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
    stand = JSON.parse(readFileSync(out, 'utf8')) as PointsStand;
    const context = await signedIn(browser, 'cashier', LOOKS[0]!);
    const config = (await (await context.request.get(`${stand.base}${TILL}surface-config.json`)).json()) as { tables: Record<string, string>; addOns: Record<string, { tables?: Record<string, string> }> };
    Object.assign(tables, config.tables);
    for (const [key, addOn] of Object.entries(config.addOns)) for (const [short, real] of Object.entries(addOn.tables ?? {})) tables[`${key}:${short}`] = real;
    await context.close();
  });

  test.afterAll(async () => {
    const running = child;
    if (running !== null && running.exitCode === null) {
      await new Promise<void>((resolve) => {
        const hard = setTimeout(() => running.kill('SIGKILL'), 15_000);
        running.once('exit', () => {
          clearTimeout(hard);
          resolve();
        });
        running.kill('SIGTERM');
      });
    }
    if (scratch !== '') rmSync(scratch, { recursive: true, force: true });
  });

  test('before the move a cashier is shown nothing of it, and a manager is told to ask the owner', async ({ browser }) => {
    test.setTimeout(240_000);
    const cashier = await signedIn(browser, 'cashier', LOOKS[0]!);
    const till = await openTill(cashier, 'cashier');
    await expect(tile(till, 'Latte')).toBeVisible();
    await till.waitForTimeout(3_000);
    await expect(till.locator('[data-points-banner]')).toHaveCount(0);
    await cashier.close();

    const manager = await signedIn(browser, 'manager', LOOKS[0]!);
    const page = await openTill(manager, 'manager');
    await page.locator('[data-points-banner] button').last().click();
    await page.locator('[data-move-next]').click();
    await page.locator('[data-move-go]').click();
    await expect(page.locator('[data-move-note]').first()).toBeVisible({ timeout: 30_000 });
    await state(page, LOOKS[0]!.id, 'move-ask-owner');
    expect((await rows(manager, tables['settings']!))[0]!['points_in_offers']).toBeNull();
    await manager.close();
  });

  test('the owner looks, in every look, and moves the points with one button', async ({ browser }) => {
    test.setTimeout(1_200_000);
    const ORDER = [...LOOKS].reverse();
    for (const look of ORDER) {
      const context = await signedIn(browser, 'owner', look);
      const page = await openTill(context, 'owner');
      await expect(page.locator('html')).toHaveAttribute('lang', look.locale);
      const banner = page.locator('[data-points-banner]');
      await expect(banner).toBeVisible({ timeout: 30_000 });
      await state(page, look.id, 'move-banner');
      await banner.locator('button').last().click();
      await expect(page.locator('[data-move-next]')).toBeVisible({ timeout: 30_000 });
      if (look.locale === 'en-US') for (const figure of [stand.guests, stand.withPoints, stand.points]) await expect(page.locator('main, body').first()).toContainText(figure.toLocaleString('en-US'));
      // The row nobody sold anything for: listed, and not among what moves.
      await expect(page.locator('[data-doubt]')).toHaveCount(1);
      await state(page, look.id, 'move-look');
      await page.locator('[data-move-next]').click();
      await expect(page.locator('[data-move-go]')).toBeVisible();
      await state(page, look.id, 'move-settings');
      // Pressed last, by an owner reading English: the levels get their names from whoever presses.
      if (look === ORDER.at(-1)) {
        await page.locator('[data-move-go]').click();
        await expect(page.locator('[data-turn-back]')).toBeVisible({ timeout: 60_000 });
      }
      await context.close();
    }
    const context = await signedIn(browser, 'owner', LOOKS[0]!);
    expect((await rows(context, tables['settings']!))[0]!['points_in_offers']).not.toBeNull();
    const kept = await rows(context, tables['customers']!);
    expect(kept.reduce((sum, row) => sum + Number(row['points_kept'] ?? 0), 0)).toBe(stand.points);
    expect(await rows(context, tables['offers:points_members']!)).toEqual([]);
    await context.close();
    for (const look of LOOKS) {
      const again = await signedIn(browser, 'owner', look);
      const page = await openTill(again, 'owner');
      await go(page, 'loyalty');
      await page.locator('[data-open-move]').click();
      await expect(page.locator('[data-turn-back]')).toBeVisible({ timeout: 30_000 });
      await expect(page.locator('[data-doubt]')).toHaveCount(1);
      await state(page, look.id, 'move-after');
      await again.close();
    }
    // A manager sees the row and who wrote it; the word is the owner's.
    const manager = await signedIn(browser, 'manager', LOOKS[1]!);
    const seen = await openTill(manager, 'manager');
    await go(seen, 'loyalty');
    await seen.locator('[data-open-move]').click();
    await expect(seen.locator('[data-doubt]')).toHaveCount(1, { timeout: 30_000 });
    await expect(seen.locator('[data-doubts] button')).toHaveCount(0);
    await state(seen, LOOKS[1]!.id, 'move-after-manager');
    await manager.close();
    const owner = await signedIn(browser, 'owner', LOOKS[0]!);
    const page = await openTill(owner, 'owner');
    await go(page, 'loyalty');
    await page.locator('[data-open-move]').click();
    await page.locator('[data-doubt]').getByRole('button', { name: /^Leave out/ }).click();
    await expect(page.locator('[data-doubt]')).toHaveCount(0, { timeout: 30_000 });
    expect((await rows(owner, tables['loyalty_ledger']!)).filter((row) => row['review'] === 'left-out')).toHaveLength(1);
    expect((await rows(owner, tables['customers']!)).find((row) => row['name'] === 'Jonas Keller')!['points_kept'] ?? 0).toBe(0);
    await owner.close();
  });

  for (const look of LOOKS) {
    test(`a guest at the till, ${look.id}`, async ({ browser }) => {
      test.setTimeout(300_000);
      const [name, points, digits] = look.guest;
      const context = await signedIn(browser, look.who, look);
      const page = await openTill(context, look.who);
      await tile(page, 'Latte').click();
      await tile(page, 'Croissant').click();
      await settled(page);
      await strip(page, 'none').locator('button').click();
      await page.getByRole('dialog').locator('input').first().fill(name);
      await expect(page.locator('[data-found]').first()).toBeVisible({ timeout: 20_000 });
      await state(page, look.id, 'till-find');
      await page.locator('[data-found]').first().click();
      // The question stands above the lines; the sale can be paid as it is.
      await expect(strip(page, 'old')).toBeVisible({ timeout: 20_000 });
      await settled(page);
      await expect(page.locator('[data-pay]')).toBeEnabled();
      await state(page, look.id, 'till-question');
      // One with no email in the till may give it with the yes.
      if (points >= 180 && (await page.locator('[data-add-email]').count()) > 0) {
        await page.locator('[data-add-email]').click();
        await page.locator('#yes-email').fill(`${look.id}@example.com`);
        await state(page, look.id, 'till-question-email');
      }
      await page.locator('[data-said-yes]').click();
      await expect(strip(page, 'member')).toBeVisible({ timeout: 30_000 });
      await settled(page);
      await state(page, look.id, 'till-member');

      let left = points;
      if (points >= 180) {
        await page.locator('[data-swap]').click();
        const sheet = page.getByRole('dialog');
        await sheet.getByRole('radio').first().click();
        await state(page, look.id, 'till-swap');
        const pad = sheet.locator('[data-pad] button');
        const type = async (number: string) => {
          for (const one of number) await pad.nth(one === '0' ? 9 : Number(one) - 1).click();
        };
        await type('999');
        await sheet.locator('[data-swap-go]').click();
        await expect(sheet.getByRole('alert')).toBeVisible({ timeout: 20_000 });
        await state(page, look.id, 'till-swap-wrong');
        await type(digits);
        await sheet.locator('[data-swap-go]').click();
        await expect(page.locator('[data-reward-line]')).toBeVisible({ timeout: 30_000 });
        await expect(sheet).toHaveCount(0);
        await settled(page);
        left -= 180;
        await state(page, look.id, 'till-reward');
      }
      // Paid in cash; the receipt says what was earned.
      await page.locator('[data-pay]').click();
      await page.locator('[data-method="cash"]').click();
      await page.locator('[data-cash-preset]').first().click();
      await page.locator('[data-charge]').click();
      await expect(page.locator('.receipt-paper')).toBeVisible({ timeout: 30_000 });
      await state(page, look.id, 'till-receipt');
      const paid = (await rows(context, tables['tickets']!)).filter((row) => row['status'] === 'paid').sort((a, b) => Number(b['id']) - Number(a['id']))[0]!;
      const member = (await rows(context, tables['offers:points_members']!)).find((row) => String(row['name']).startsWith(name))!;
      expect(Number(member['balance'])).toBe(left + Math.floor(Number(paid['net'])));

      await page.locator('[data-new-order]').click();
      await go(page, 'loyalty');
      await page.locator('input').first().fill(name);
      await page.locator('[data-found]').first().click();
      await expect(page.locator('[data-person]')).toBeVisible({ timeout: 20_000 });
      await expect(page.locator('[data-person] [role="status"]')).toHaveCount(0, { timeout: 20_000 });
      // Who brought the points along is said to everybody; a manager can take them back from a wrong person.
      const brought = page.locator('[data-brought]');
      await expect(brought).toHaveCount(look.who === 'manager' ? 1 : 0, { timeout: 20_000 });
      await state(page, look.id, 'loyalty');
      if (look.who === 'manager') {
        await brought.locator('button[aria-expanded]').click();
        await state(page, look.id, 'loyalty-take-back');
      }
      await context.close();
    });
  }

  test('a manager takes points back from a wrong person, and they wait again', async ({ browser }) => {
    test.setTimeout(240_000);
    const look = LOOKS[1]!;
    const context = await signedIn(browser, 'manager', look);
    const page = await openTill(context, 'manager');
    await go(page, 'loyalty');
    await page.locator('input').first().fill('Lena');
    await page.locator('[data-found]').first().click();
    const brought = page.locator('[data-brought]');
    await expect(brought).toContainText('96', { timeout: 20_000 });
    await expect(brought).toContainText('Tom Reyes');
    await brought.locator('button[aria-expanded]').click();
    await brought.locator('input').fill('It was another Lena');
    await brought.locator('button[type="submit"]').click();
    await expect(brought).toHaveCount(0, { timeout: 30_000 });
    await state(page, look.id, 'loyalty-taken-back');
    const lena = (await rows(context, tables['customers']!)).find((row) => row['name'] === 'Lena Brandt')!;
    expect(Number(lena['waits'])).toBe(1);
    await context.close();
  });

  test('without a connection the ticket still earns, and nobody is asked or swapped for', async ({ browser }) => {
    test.setTimeout(240_000);
    const look = LOOKS[0]!;
    const context = await signedIn(browser, 'cashier', look);
    const page = await openTill(context, 'cashier');
    await tile(page, 'Bag of beans').click();
    await strip(page, 'none').locator('button').click();
    await page.getByRole('dialog').locator('input').first().fill('Dana');
    await page.locator('[data-found]').first().click();
    await expect(strip(page, 'member')).toBeVisible({ timeout: 20_000 });
    await settled(page);
    await context.setOffline(true);
    // The till notices with the first thing it cannot save.
    await tile(page, 'Flat White').click();
    await expect(strip(page, 'member')).toContainText('Swapping needs a connection', { timeout: 60_000 });
    await expect(page.locator('[data-swap]')).toHaveCount(0);
    await state(page, look.id, 'till-offline');
    await context.setOffline(false);
    await expect(page.locator('[data-swap]')).toBeVisible({ timeout: 90_000 });

    // Somebody new, read the sentence aloud, and on the ticket.
    await strip(page, 'member').locator('button[aria-label="Take the member off this ticket"]').click();
    await strip(page, 'none').locator('button').click();
    await page.getByRole('dialog').locator('input').first().fill('Nadia');
    await page.getByRole('dialog').getByRole('button', { name: /enroll/i }).click();
    await page.locator('#enroll-name').fill('Nadia Halim');
    await page.locator('#enroll-mobile').fill('(415) 555-0155');
    await state(page, look.id, 'till-enroll');
    await page.locator('[data-enroll-yes]').click();
    await expect(strip(page, 'member')).toContainText('Nadia Halim', { timeout: 30_000 });
    await context.close();
  });

  test('every state above is free of blocking accessibility faults', () => {
    expect(blocking.join('\n')).toBe('');
  });
});
