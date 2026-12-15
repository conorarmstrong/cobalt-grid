import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { serveElementPage } from './element-fixture';

/**
 * The developer tools panel and the theme designer of the <cobalt-grid> element in a real browser. Build the bundles first:
 *   npm run build:packages
 */
const PAGE = path.join(process.cwd(), 'e2e/fixtures/element-devtools-designer.html');

async function open(page: Page, query = ''): Promise<void> {
  await serveElementPage(page, '**/wc/**', readFileSync(PAGE));
  await page.goto(`/wc/index.html${query}`);
  await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
}

test.describe('element developer tools', () => {
  test('the button opens the panel, tabs and Escape work from the keyboard, and the log shows a change', async ({ page }) => {
    await open(page, '?mode=devtools');
    const button = page.locator('cobalt-grid .cg-dt-btn');
    await expect(button).toBeVisible();
    await button.focus();
    await page.keyboard.press('Enter');
    const panel = page.locator('cobalt-grid .cg-dt-panel');
    await expect(panel).toBeVisible();
    await expect(panel).toHaveAttribute('aria-label', 'Cobalt Grid devtools');
    await expect(panel.locator('.cg-dt-body')).toContainText('after filter and sort');
    await page.evaluate(() => (window as unknown as { grid: { gridEngine: { setQuickSearch(t: string): void } } }).grid.gridEngine.setQuickSearch('name 1'));
    await panel.getByRole('button', { name: 'timings' }).click();
    await expect(panel.locator('.cg-dt-body')).toContainText('recompute, all');
    await panel.getByRole('button', { name: 'events' }).click();
    await expect(panel.locator('.cg-dt-body')).toContainText('search');
    // WebKit does not focus a button on click, so the keyboard path starts from a focused control
    await panel.getByRole('button', { name: 'events' }).focus();
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(button).toBeFocused();
  });

  test('openDevtools and closeDevtools open and close it from code', async ({ page }) => {
    await open(page, '?mode=devtools');
    await page.evaluate(() => (window as unknown as { grid: { openDevtools(): Promise<void> } }).grid.openDevtools());
    await expect(page.locator('cobalt-grid .cg-dt-panel')).toBeVisible();
    await page.evaluate(() => (window as unknown as { grid: { closeDevtools(): Promise<void> } }).grid.closeDevtools());
    await expect(page.locator('cobalt-grid .cg-dt-panel')).toHaveCount(0);
  });

  test('the panel sits at the end corner in right to left', async ({ page }) => {
    await open(page, '?mode=devtools&dir=rtl');
    await page.locator('cobalt-grid .cg-dt-btn').click();
    const panel = (await page.locator('cobalt-grid .cg-dt-panel').boundingBox())!;
    const grid = (await page.locator('cobalt-grid').boundingBox())!;
    expect(panel.x - grid.x).toBeLessThan(grid.width / 2);
  });
});

test.describe('element theme designer', () => {
  test('edits a token, changes the preview and exports createTheme code', async ({ page }) => {
    await open(page, '?mode=designer');
    const designer = page.locator('cobalt-theme-designer');
    await expect(designer.locator('cobalt-grid')).toBeVisible();
    await expect(designer.getByRole('tab', { name: 'Theme' })).toHaveAttribute('aria-selected', 'true');
    const accent = designer.locator('input[type=text][id$="-accent"]');
    await accent.fill('#ff0000');
    await expect.poll(() => designer.locator('cobalt-grid').evaluate((g) => (g as HTMLElement).style.getPropertyValue('--cg-accent'))).toBe('#ff0000');
    await designer.getByRole('tab', { name: 'Export' }).click();
    await designer.getByRole('button', { name: 'createTheme code' }).click();
    await expect(designer.locator('pre code')).toContainText("from '@cobalt-grid/web-components/theme'");
    await expect(designer.locator('pre code')).toContainText("'--cg-accent': '#ff0000'");
  });

  test('the tabs move with the arrow keys, Home and End', async ({ page }) => {
    await open(page, '?mode=designer');
    const designer = page.locator('cobalt-theme-designer');
    await designer.getByRole('tab', { name: 'Theme' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(designer.getByRole('tab', { name: 'Grid' })).toBeFocused();
    await page.keyboard.press('End');
    await expect(designer.getByRole('tab', { name: 'Export' })).toBeFocused();
    await page.keyboard.press('Home');
    await expect(designer.getByRole('tab', { name: 'Theme' })).toBeFocused();
  });

  test('edits the grid named by for, with no preview of its own', async ({ page }) => {
    await open(page, '?mode=for');
    const designer = page.locator('cobalt-theme-designer');
    await expect(designer.locator('cobalt-grid')).toHaveCount(0);
    await expect(page.locator('#grid')).toHaveAttribute('theme', 'paper');
    await designer.locator('select[data-k="Base theme"]').selectOption('alpine');
    await expect(page.locator('#grid')).toHaveAttribute('theme', 'alpine');
    await designer.getByRole('tab', { name: 'Grid' }).click();
    await designer.getByLabel('Floating filters').check();
    await expect(page.locator('#grid')).toHaveAttribute('floating-filters', '');
    await page.evaluate(() => (window as unknown as { designer: HTMLElement }).designer.remove());
    await expect(page.locator('#grid')).toHaveAttribute('theme', 'paper');
    await expect(page.locator('#grid')).not.toHaveAttribute('floating-filters', '');
  });

  test('reads right to left and raises its change event', async ({ page }) => {
    await open(page, '?mode=designer&dir=rtl');
    const designer = page.locator('cobalt-theme-designer');
    await expect(designer).toHaveAttribute('dir', 'rtl');
    await designer.locator('select[data-k="Density"]').selectOption('compact');
    expect(await page.evaluate(() => (window as unknown as { changes: string[] }).changes)).toEqual(['alpine', 'alpine']);
  });
});
