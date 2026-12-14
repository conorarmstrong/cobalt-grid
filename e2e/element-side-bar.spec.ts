import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { serveElementPage } from './element-fixture';
import { S } from './element-selectors';

/**
 * The side bar of the <cobalt-grid> element in a real browser: the strip and its panels, the columns panel (show, hide, move by keyboard and
 * by drag, pin, group), the filters panel (the column editors, saved filters and the expression box), the position and the direction.
 * Build the bundle first:
 *   npm run build:packages
 */
const PAGE = path.join(process.cwd(), 'e2e/fixtures/element-side-bar.html');

async function open(page: Page, query = ''): Promise<void> {
  await serveElementPage(page, '**/wc/**', readFileSync(PAGE));
  await page.goto(`/wc/index.html${query}`);
  await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
}
const tab = (page: Page, key: string): Locator => page.locator(`cobalt-grid .cg-sb-tab[data-panel="${key}"]`);
const k = (page: Page, key: string): Locator => page.locator(`cobalt-grid [data-k="${key}"]`);
const headers = (page: Page) => page.locator(`cobalt-grid ${S.header} ${S.headerCell}`).evaluateAll((els) => els.map((e) => e.textContent?.trim().replace(/\s+/g, ' ')));
const rowCount = (page: Page) => page.evaluate(() => (document.querySelector('cobalt-grid') as unknown as { gridEngine: { getState(): { processedRows: unknown[] } } }).gridEngine.getState().processedRows.length);
const state = <R>(page: Page, fn: string): Promise<R> => page.evaluate((f) => new Function('engine', `return (${f})`)((document.querySelector('cobalt-grid') as unknown as { gridEngine: unknown }).gridEngine) as never, fn);

test.describe('element side bar', () => {
  test('a strip of toggle buttons opens a panel beside the rows and Escape closes it', async ({ page }) => {
    await open(page);
    await expect(tab(page, 'columns')).toBeVisible();
    await expect(page.locator('cobalt-grid .cg-sb-strip')).toHaveAttribute('role', 'toolbar');
    const before = (await page.locator('cobalt-grid .gridbox').boundingBox())!.width;
    await tab(page, 'columns').click();
    await expect(tab(page, 'columns')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('cobalt-grid .cg-sb-panel')).toBeVisible();
    // The rows narrow by the width of the panel
    const after = (await page.locator('cobalt-grid .gridbox').boundingBox())!.width;
    expect(before - after).toBeGreaterThan(250);
    // Keyboard: the tab button toggles with Enter, and Escape inside the panel gives the focus back
    await k(page, 'show:team').focus();
    await page.keyboard.press('Escape');
    await expect(page.locator('cobalt-grid .cg-sb-panel')).toHaveCount(0);
    await expect(tab(page, 'columns')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('cobalt-grid .cg-sb-panel')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.locator('cobalt-grid .cg-sb-panel')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { changes: unknown[] }).changes)).toEqual(['columns', null, 'columns', null]);
  });

  test('the columns panel hides and shows columns, moves them by keyboard and by drag, pins and groups', async ({ page, browserName }) => {
    await open(page, '?open=columns');
    await expect(k(page, 'show:team')).toBeVisible();
    expect(await headers(page)).toEqual(['Name', 'Team', 'Qty']);
    await k(page, 'show:team').uncheck();
    await expect.poll(() => headers(page)).toEqual(['Name', 'Qty']);
    await k(page, 'show:team').check();
    await expect.poll(() => headers(page)).toEqual(['Name', 'Team', 'Qty']);
    // Keyboard: the Move down button, pressed with Enter, keeps its focus as the list is drawn again
    await k(page, 'down:name').focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => headers(page)).toEqual(['Team', 'Name', 'Qty']);
    await expect(k(page, 'down:name')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(() => headers(page)).toEqual(['Team', 'Qty', 'Name']);
    // Drag: Name goes to the top of the list. Playwright does not drive native drag and drop reliably in WebKit,
    // as element-draw.spec.ts notes, so there the keyboard moves it back instead.
    if (browserName === 'webkit') {
      await k(page, 'up:name').focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
    } else {
      await page.locator('cobalt-grid .cg-sb-item[data-col="name"]').dragTo(page.locator('cobalt-grid .cg-sb-item[data-col="team"]'), { targetPosition: { x: 40, y: 2 } });
    }
    await expect.poll(() => headers(page)).toEqual(['Name', 'Team', 'Qty']);
    // Pin and group
    await k(page, 'pin:qty').click();
    await expect(k(page, 'pin:qty')).toHaveAttribute('aria-pressed', 'true');
    expect(await state(page, "engine.getState().pinnedColumns.qty")).toBe('left');
    await k(page, 'group:team').click();
    await expect(page.locator('cobalt-grid .cg-sb-area').first()).toContainText('Team');
    expect(await state(page, 'engine.getState().grouping.columns')).toEqual(['team']);
  });

  test('pivot mode adds the Values and Column labels areas', async ({ page }) => {
    await open(page, '?open=columns');
    await k(page, 'pivot-mode').check();
    await expect(page.locator('cobalt-grid .cg-sb-area-title')).toHaveText(['Row groups', 'Values', 'Column labels']);
    await k(page, 'group:team').click();
    await k(page, 'value:qty').click();
    expect(await state(page, 'engine.getState().pivot.valueColumns')).toEqual([{ colKey: 'qty', aggFunc: 'sum' }]);
    await k(page, 'agg:qty').selectOption('max');
    expect(await state(page, 'engine.getState().pivot.valueColumns[0].aggFunc')).toBe('max');
  });

  test('the filters panel filters by a condition and by the value list, and Clear filters removes them', async ({ page }) => {
    await open(page, '?open=filters');
    await k(page, 'toggle:qty').click();
    await expect(k(page, 'toggle:qty')).toHaveAttribute('aria-expanded', 'true');
    const input = page.getByRole('spinbutton', { name: 'Filter' });
    await expect(k(page, 'rm:qty')).toBeHidden();
    await input.fill('7');
    await expect.poll(() => rowCount(page)).toBe(1);
    await expect(input).toHaveValue('7');
    await expect(k(page, 'rm:qty')).toBeVisible();
    await k(page, 'rm:qty').click();
    await expect.poll(() => rowCount(page)).toBe(40);
    // The value list of a column
    await k(page, 'toggle:qty').click();
    await k(page, 'toggle:team').click();
    await page.locator('cobalt-grid .cg-sb-fbody [role=tab]', { hasText: 'Values' }).click();
    await page.locator('cobalt-grid .cg-sb-fbody .list label', { hasText: 'South' }).locator('input').uncheck();
    await expect.poll(() => rowCount(page)).toBe(20);
    await page.locator('cobalt-grid .cg-sb-row button', { hasText: 'Clear filters' }).click();
    await expect.poll(() => rowCount(page)).toBe(40);
  });

  test('saved filters save, apply and delete, and the expression box filters', async ({ page }) => {
    await open(page, '?open=filters');
    await page.locator('cobalt-grid .fbar .xin').fill('[Qty] > 30');
    await page.locator('cobalt-grid .fbar .xin').press('Enter');
    await expect.poll(() => rowCount(page)).toBe(9);
    await page.locator('cobalt-grid .fbar .srow input').fill('High');
    await page.locator('cobalt-grid .fbar .srow .plabel').click();
    await expect(page.locator('cobalt-grid .fbar .sname')).toHaveText('High');
    await page.locator('cobalt-grid .cg-sb-row button', { hasText: 'Clear filters' }).click();
    await expect.poll(() => rowCount(page)).toBe(40);
    await page.locator('cobalt-grid .fbar .sname').click();
    await expect.poll(() => rowCount(page)).toBe(9);
    await page.locator('cobalt-grid .fbar .sx').click();
    await expect(page.locator('cobalt-grid .fbar .sname')).toHaveCount(0);
  });

  test('the pivot panel is drawn in the side bar', async ({ page }) => {
    await open(page, '?open=pivot');
    await expect(page.locator('cobalt-grid .cg-sb-body .cg-pivot-panel')).toBeVisible();
    await expect(page.locator('cobalt-grid .cg-sb-body .cg-pivot-panel select').first()).toBeVisible();
  });

  test('the strip is at the end of the rows by default', async ({ page }) => {
    await open(page);
    const rows = (await page.locator('cobalt-grid .gridbox').boundingBox())!;
    const bar = (await page.locator('cobalt-grid .cg-sb').boundingBox())!;
    expect(bar.x).toBeGreaterThan(rows.x);
  });

  test('position start puts it before the rows', async ({ page }) => {
    await open(page, '?position=start');
    const rows = (await page.locator('cobalt-grid .gridbox').boundingBox())!;
    const bar = (await page.locator('cobalt-grid .cg-sb').boundingBox())!;
    expect(bar.x).toBeLessThan(rows.x);
  });

  test('right to left turns it round: the end is on the left', async ({ page }) => {
    await open(page, '?dir=rtl');
    await tab(page, 'columns').click();
    await expect(page.locator('cobalt-grid .cg-sb-panel')).toBeVisible();
    const rows = (await page.locator('cobalt-grid .gridbox').boundingBox())!;
    const bar = (await page.locator('cobalt-grid .cg-sb-strip').boundingBox())!;
    const panel = (await page.locator('cobalt-grid .cg-sb-panel').boundingBox())!;
    // Strip, then panel, then the rows, from the left edge
    expect(bar.x + bar.width).toBeLessThanOrEqual(panel.x + 1);
    expect(panel.x + panel.width).toBeLessThanOrEqual(rows.x + 1);
  });
});
