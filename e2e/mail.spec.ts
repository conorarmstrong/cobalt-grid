import { expect, test, type Locator, type Page } from '@playwright/test';

const folderRow = (page: Page, name: string): Locator => page.locator('.mail-folders .cg-row[data-ri]').filter({ has: page.locator('.mail-name', { hasText: new RegExp(`^${name}$`) }) });
const listRows = (page: Page): Locator => page.locator('.mail-list .cg-row[data-ri]');
const badge = (page: Page, name: string): Locator => folderRow(page, name).locator('.mail-badge');

// The demo builds its dates from the clock, so the spec runs at several fixed times. null is the real clock.
const CLOCKS: Array<{ name: string; at: string | null }> = [
  { name: 'real clock', at: null },
  { name: 'Wed 00:05 UTC', at: '2026-12-16T00:05:00Z' },
  { name: 'Wed 06:00 UTC', at: '2026-12-16T06:00:00Z' },
  { name: 'Wed 12:00 UTC', at: '2026-12-16T12:00:00Z' },
  { name: 'Wed 23:55 UTC', at: '2026-12-16T23:55:00Z' },
  { name: 'Mon 08:00 UTC', at: '2026-12-14T08:00:00Z' },
];

async function open(page: Page, at: string | null = null): Promise<void> {
  if (at) await page.clock.setFixedTime(new Date(at));
  await page.goto('/#/mail');
  await listRows(page).first().waitFor({ timeout: 90_000 });
  // The first press loads parts of the grid on a cold dev server, and a click in that gap can be lost
  await page.waitForLoadState('networkidle');
}

const count = async (loc: Locator): Promise<number> => Number((await loc.textContent())!.replace(/[^0-9]/g, ''));

for (const { name, at } of CLOCKS) test.describe(`mail demo, ${name}`, () => {
  test('draws the folder tree with unread counts', async ({ page }) => {
    await open(page, at);
    await expect(folderRow(page, 'Inbox')).toBeVisible();
    await expect(folderRow(page, 'Atlas')).toBeVisible();
    expect(await count(badge(page, 'Inbox'))).toBeGreaterThan(0);
    expect(await count(badge(page, 'Receipts'))).toBeGreaterThan(0);
    // Folders with nothing unread carry no badge
    await expect(badge(page, 'Sent')).toHaveCount(0);
  });

  test('selecting a folder filters the list', async ({ page }) => {
    await open(page, at);
    await expect(page.locator('.mail-list .mail-pane-head h3')).toHaveText('Inbox');
    await folderRow(page, 'Newsletters').locator('.mail-name').click();
    await expect(page.locator('.mail-list .mail-pane-head h3')).toHaveText('Newsletters');
    await expect(listRows(page).first()).toBeVisible();
    // Every sender in the newsletters folder is a bulletin, and none is a person
    const senders = await page.locator('.mail-list .cg-row[data-ri] .mail-sender').allTextContents();
    expect(senders.length).toBeGreaterThan(3);
    for (const s of senders) expect(s).toMatch(/Digest|Updates|Review|Notes|Radar|Dispatch|Brief|Roundup/);
  });

  test('groups the list under date headings', async ({ page }) => {
    await open(page, at);
    const titles = page.locator('.mail-list .mail-group-title');
    await expect(titles.first()).toBeVisible();
    const first = (await titles.first().textContent())!;
    expect(['Today', 'Yesterday', 'Earlier this week', 'Last week', 'Earlier this month', 'Older']).toContain(first);
  });

  test('opening a message shows it in the reading pane and marks it read', async ({ page }) => {
    await open(page, at);
    const before = await count(badge(page, 'Inbox'));
    const row = page.locator('.mail-list .cg-row.mail-unread').first();
    const subject = (await row.locator('.mail-subject').textContent())!;
    await row.locator('.mail-sender').click();
    await expect(page.locator('.mail-reading h2')).toHaveText(subject);
    await expect.poll(() => count(badge(page, 'Inbox'))).toBe(before - 1);
  });

  test('hover actions flag a conversation and mark it read', async ({ page }) => {
    await open(page, at);
    const ri = (await page.locator('.mail-list .cg-row.mail-unread').first().getAttribute('data-ri'))!;
    const row = page.locator(`.mail-list .cg-row[data-ri="${ri}"]`);
    const flagged = await row.locator('.mail-flag-on').count();
    await row.hover();
    await row.locator('[data-mail-action="flag"]').click();
    await expect(row.locator('.mail-flag-on')).toHaveCount(flagged === 0 ? 1 : 0);
    const before = await count(badge(page, 'Inbox'));
    await row.hover();
    await row.locator('[data-mail-action="read"]').click();
    await expect.poll(() => count(badge(page, 'Inbox'))).toBeLessThan(before);
    await expect(row).not.toHaveClass(/mail-unread/);
    // The press was on a button, so it did not open the conversation as well
    await expect(page.locator('.mail-reading .mail-empty')).toBeVisible();
  });

  test('drags a message onto another folder and moves it', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'Playwright does not drive native drag and drop in WebKit');
    await open(page, at);
    const row = page.locator('.mail-list .cg-row.mail-unread').first();
    const unread = await count(badge(page, 'Inbox'));
    const moved = await count(badge(page, 'Receipts'));
    const total = async (): Promise<number> => Number((await page.locator('.mail-list .mail-pane-head .mail-sub').first().textContent())!.split(' ')[0].replace(/,/g, ''));
    const threads = await total();
    await folderRow(page, 'Receipts').locator('.mail-name').click();
    await expect(page.locator('.mail-list .mail-pane-head h3')).toHaveText('Receipts');
    const receipts = await total();
    await folderRow(page, 'Inbox').locator('.mail-name').click();
    await expect(page.locator('.mail-list .mail-pane-head h3')).toHaveText('Inbox');
    await row.locator('.mail-sender').dragTo(folderRow(page, 'Receipts'));
    await expect.poll(() => count(badge(page, 'Inbox'))).toBeLessThan(unread);
    await expect.poll(() => count(badge(page, 'Receipts'))).toBeGreaterThan(moved);
    await expect.poll(total).toBe(threads - 1);
    await folderRow(page, 'Receipts').locator('.mail-name').click();
    await expect(page.locator('.mail-list .mail-pane-head h3')).toHaveText('Receipts');
    await expect.poll(total).toBe(receipts + 1);
  });

  test('the drag handle column takes no room, and a press that becomes a drag does not click the row', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'Playwright does not drive native drag and drop in WebKit');
    await open(page, at);
    expect(await folderRow(page, 'Inbox').locator('.cg-cell-util').first().evaluate((el) => el.getBoundingClientRect().width)).toBe(0);
    // Dragging a message opens nothing in the reading pane
    await expect(page.locator('.mail-reading .mail-empty')).toBeVisible();
    await page.locator('.mail-list .cg-row.mail-unread').first().locator('.mail-sender').dragTo(folderRow(page, 'Receipts'), { targetPosition: { x: 40, y: 2 } });
    await expect(page.locator('.mail-reading .mail-empty')).toBeVisible();
    // Dragging a folder onto another does not select it, and the list stays on the folder it was on
    await folderRow(page, 'Newsletters').locator('.mail-name').dragTo(folderRow(page, 'Atlas'));
    await expect(page.locator('.mail-list .mail-pane-head h3')).toHaveText('Inbox');
    // A plain click on a folder still selects it
    await folderRow(page, 'Receipts').locator('.mail-name').click();
    await expect(page.locator('.mail-list .mail-pane-head h3')).toHaveText('Receipts');
  });

  test('the keyboard selects a folder with Enter', async ({ page }) => {
    await open(page, at);
    await folderRow(page, 'Inbox').locator('.mail-name').click();
    await page.keyboard.press('ArrowDown');
    const target = (await page.locator('.mail-folders [id$="-active"] .mail-name').textContent())!;
    expect(target).not.toBe('Inbox');
    await page.keyboard.press('Enter');
    await expect(page.locator('.mail-list .mail-pane-head h3')).toHaveText(target);
  });

  test('the keyboard opens a message with Enter, and the reading pane announces it', async ({ page }) => {
    await open(page, at);
    await expect(page.locator('.mail-reading [aria-live="polite"]')).toHaveText('');
    await page.locator('.mail-list .cg-row[data-ri] .mail-sender').first().click();
    await page.keyboard.press('ArrowDown');
    const row = page.locator('.mail-list [id$="-active"]').locator('xpath=ancestor::*[contains(@class,"cg-row")][1]');
    const subject = (await row.locator('.mail-subject').textContent())!;
    await page.keyboard.press('Enter');
    await expect(page.locator('.mail-reading h2')).toHaveText(subject);
    await expect(page.locator('.mail-reading [aria-live="polite"]')).toContainText(subject);
    // The list keeps the focus, and the pane is a tab stop of its own
    await expect(page.locator('.mail-list .cg-viewport')).toBeFocused();
    await expect(page.locator('.mail-reading')).toHaveAttribute('tabindex', '0');
  });

  test('the row buttons take focus from the keyboard and show while they have it', async ({ page }) => {
    await open(page, at);
    const row = page.locator('.mail-list .cg-row.mail-unread').first();
    const flag = row.locator('[data-mail-action="flag"]');
    // The row can be drawn again just after the page opens, so poll the style rather than read it once
    const opacity = () => flag.evaluate((el) => (el.isConnected ? getComputedStyle(el.parentElement!).opacity : ''));
    await expect.poll(opacity).toBe('0');
    await flag.focus();
    await expect(flag).toBeFocused();
    await expect.poll(opacity).toBe('1');
    await page.keyboard.press('Enter');
    await expect(row.locator('.mail-flag-on')).toHaveCount(1);
  });
});

test.describe('mail demo on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  const menu = (page: Page): Locator => page.getByRole('button', { name: 'Folders', exact: true });

  test('shows the list alone, with no sideways scroll', async ({ page }) => {
    await open(page);
    await expect(page.locator('.mail-list')).toBeVisible();
    await expect(page.locator('.mail-folders')).toBeHidden();
    await expect(page.locator('.mail-reading')).toBeHidden();
    await expect(menu(page)).toHaveAttribute('aria-expanded', 'false');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  });

  test('the menu button opens the folder drawer, and choosing a folder closes it', async ({ page }) => {
    await open(page);
    await menu(page).click();
    await expect(menu(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('.mail-folders')).toBeVisible();
    await expect(page.locator('.mail-folders .cg-viewport')).toBeFocused();
    await folderRow(page, 'Newsletters').locator('.mail-name').click();
    await expect(page.locator('.mail-list .mail-pane-head h3')).toHaveText('Newsletters');
    await expect(page.locator('.mail-folders')).toBeHidden();
    await expect(menu(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(menu(page)).toBeFocused();
  });

  test('Escape and a tap outside close the drawer and return the focus to the menu button', async ({ page }) => {
    await open(page);
    await menu(page).click();
    await expect(page.locator('.mail-folders')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.mail-folders')).toBeHidden();
    await expect(menu(page)).toBeFocused();
    await menu(page).click();
    await page.mouse.click(340, 500);
    await expect(page.locator('.mail-folders')).toBeHidden();
    await expect(menu(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(menu(page)).toBeFocused();
  });

  test('opening a message shows the reading pane, and Back returns to the same row', async ({ page }) => {
    await open(page);
    const first = page.locator('.mail-list .cg-row[data-ri] .mail-sender').first();
    await first.click();
    await expect(page.locator('.mail-reading')).toBeVisible();
    await expect(page.locator('.mail-list')).toBeHidden();
    await expect(page.locator('.mail-reading h2')).toBeVisible();
    await expect(page.locator('.mail-reading')).toBeFocused();
    const active = await page.locator('.mail-list [id$="-active"]').getAttribute('id');
    await page.getByRole('button', { name: /^Back to / }).click();
    await expect(page.locator('.mail-list')).toBeVisible();
    await expect(page.locator('.mail-reading')).toBeHidden();
    await expect(page.locator('.mail-list .cg-viewport')).toBeFocused();
    await expect(page.locator('.mail-list [id$="-active"]')).toHaveAttribute('id', active!);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  });

  test('Enter opens a message and Escape goes back, keeping the scroll position', async ({ page }) => {
    await open(page);
    const viewport = page.locator('.mail-list .cg-viewport');
    await page.locator('.mail-list .cg-row[data-ri] .mail-sender').first().click();
    await page.getByRole('button', { name: /^Back to / }).click();
    await viewport.evaluate((el) => { el.scrollTop = 900; });
    const top = await viewport.evaluate((el) => el.scrollTop);
    expect(top).toBeGreaterThan(0);
    await viewport.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.mail-reading')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.mail-list')).toBeVisible();
    await expect(viewport).toBeFocused();
    expect(await viewport.evaluate((el) => el.scrollTop)).toBe(top);
  });
});
