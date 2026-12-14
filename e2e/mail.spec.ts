import { expect, test, type Locator, type Page } from '@playwright/test';

const folderRow = (page: Page, name: string): Locator => page.locator('.mail-folders .cg-row[data-ri]').filter({ has: page.locator('.mail-name', { hasText: new RegExp(`^${name}$`) }) });
const listRows = (page: Page): Locator => page.locator('.mail-list .cg-row[data-ri]');
const badge = (page: Page, name: string): Locator => folderRow(page, name).locator('.mail-badge');

async function open(page: Page): Promise<void> {
  await page.goto('/#/mail');
  await listRows(page).first().waitFor({ timeout: 90_000 });
}

const count = async (loc: Locator): Promise<number> => Number((await loc.textContent())!.replace(/[^0-9]/g, ''));

test.describe('mail demo', () => {
  test('draws the folder tree with unread counts', async ({ page }) => {
    await open(page);
    await expect(folderRow(page, 'Inbox')).toBeVisible();
    await expect(folderRow(page, 'Atlas')).toBeVisible();
    expect(await count(badge(page, 'Inbox'))).toBeGreaterThan(0);
    expect(await count(badge(page, 'Receipts'))).toBeGreaterThan(0);
    // Folders with nothing unread carry no badge
    await expect(badge(page, 'Sent')).toHaveCount(0);
  });

  test('selecting a folder filters the list', async ({ page }) => {
    await open(page);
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
    await open(page);
    const titles = page.locator('.mail-list .mail-group-title');
    await expect(titles.first()).toBeVisible();
    const first = (await titles.first().textContent())!;
    expect(['Today', 'Yesterday', 'Earlier this week', 'Last week', 'Earlier this month', 'Older']).toContain(first);
  });

  test('opening a message shows it in the reading pane and marks it read', async ({ page }) => {
    await open(page);
    const before = await count(badge(page, 'Inbox'));
    const row = page.locator('.mail-list .cg-row.mail-unread').first();
    const subject = (await row.locator('.mail-subject').textContent())!;
    await row.locator('.mail-sender').click();
    await expect(page.locator('.mail-reading h2')).toHaveText(subject);
    await expect.poll(() => count(badge(page, 'Inbox'))).toBe(before - 1);
  });

  test('hover actions flag a conversation and mark it read', async ({ page }) => {
    await open(page);
    const row = page.locator('.mail-list .cg-row.mail-unread').first();
    const flagged = await row.locator('.mail-flag-on').count();
    await row.hover();
    await row.locator('[data-mail-action="flag"]').click();
    await expect(row.locator('.mail-flag-on')).toHaveCount(flagged === 0 ? 1 : 0);
    const before = await count(badge(page, 'Inbox'));
    await row.hover();
    await row.locator('[data-mail-action="read"]').click();
    await expect.poll(() => count(badge(page, 'Inbox'))).toBeLessThan(before);
  });

  test('drags a message onto another folder and moves it', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'Playwright does not drive native drag and drop in WebKit');
    await open(page);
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
    await open(page);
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
    await open(page);
    await folderRow(page, 'Inbox').locator('.mail-name').click();
    await page.keyboard.press('ArrowDown');
    const target = (await page.locator('.mail-folders [id$="-active"] .mail-name').textContent())!;
    expect(target).not.toBe('Inbox');
    await page.keyboard.press('Enter');
    await expect(page.locator('.mail-list .mail-pane-head h3')).toHaveText(target);
  });

  test('the keyboard opens a message with Enter, and the reading pane announces it', async ({ page }) => {
    await open(page);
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
    await open(page);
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
