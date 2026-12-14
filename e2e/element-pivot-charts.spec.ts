import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { serveElementPage } from './element-fixture';

/**
 * The pivot panel, the pivot switch, the tree map, the records dialog and the charts of the <cobalt-grid> element in a real browser.
 * Build the bundle first: npm run build:packages
 */
const PAGE = path.join(process.cwd(), 'e2e/fixtures/element-pivot-charts.html');

async function open(page: Page): Promise<void> {
  await serveElementPage(page, '**/wc/**', readFileSync(PAGE));
  await page.goto('/wc/index.html');
  await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
  await page.locator('cobalt-grid .cg-pivot-panel').waitFor();
}

/** A drag that Chromium starts: a short move first, then steps to the target */
async function drag(page: Page, from: Locator, to: Locator): Promise<void> {
  await to.scrollIntoViewIfNeeded();
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;
  await page.mouse.move(a.x + 200, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + 210, a.y + a.height / 2 + 10, { steps: 5 });
  await page.mouse.move(b.x + 200, b.y + b.height / 2, { steps: 10 });
  await page.mouse.up();
}

test.describe('element pivot panel and charts', () => {
  test('drags fields into the areas, turns the pivot on with the toolbar switch and shows the tree map', async ({ page, browserName }) => {
    await open(page);
    const panel = page.locator('cobalt-grid .cg-pivot-panel');
    const field = (title: string) => panel.locator('.cg-pivot-list').first().locator('.cg-pivot-field', { hasText: title });
    const area = (title: string) => panel.locator('.cg-pivot-area', { has: page.locator('.cg-pivot-title', { hasText: new RegExp(`^${title}$`) }) });
    // Playwright does not drive native drag and drop in WebKit, so there the field's area box, the keyboard way, puts it in
    const place = async (title: string, to: string): Promise<void> => {
      if (browserName === 'webkit') await field(title).locator('select').selectOption({ label: to });
      else await drag(page, field(title), area(to));
    };
    await place('Region', 'Rows');
    await expect(area('Rows').locator('.cg-pivot-name')).toHaveText('Region');
    await place('Amount', 'Values');
    await expect(area('Values').locator('.cg-pivot-name')).toHaveText('Amount');
    const toggle = page.locator('cobalt-grid .toolbar button', { hasText: 'Pivot' });
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('cobalt-grid .cg-row-group').first()).toBeVisible();
    await expect(page.locator('cobalt-grid .cg-pivot-treemap-cell[role=button]')).toHaveCount(3);
    await page.screenshot({ path: test.info().outputPath('pivot-panel.png') });
  });

  test('shows the records behind a pivot cell from the cell menu and writes an edit back', async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      const g = document.getElementById('grid') as unknown as { gridEngine: { setPivot(p: unknown): void } };
      g.gridEngine.setPivot({ enabled: true, rowGroupColumns: ['region'], pivotColumns: [], valueColumns: [{ colKey: 'amount', aggFunc: 'sum' }] });
    });
    const cell = page.locator('cobalt-grid .cg-body .cg-row[data-ri="1"]').getByRole('gridcell').last();
    await cell.click({ button: 'right' });
    await page.locator('cobalt-grid .mi', { hasText: 'Show records' }).click();
    const dialog = page.locator('cobalt-grid .cg-pivot-drill');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('tbody tr')).toHaveCount(8);
    const input = dialog.locator('tbody tr').first().locator('input').last();
    const before = await input.inputValue();
    await input.fill('999');
    await input.press('Enter');
    await expect.poll(() => page.evaluate(() => {
      const g = document.getElementById('grid') as unknown as { gridEngine: { getState(): { rawRows: Array<{ data: { amount: number } }> } } };
      return g.gridEngine.getState().rawRows.some((r) => r.data.amount === 999);
    })).toBe(true);
    expect(before).not.toBe('999');
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toHaveCount(0);
  });

  test('draws a chart, switches its type and filters the grid from a point', async ({ page }) => {
    await open(page);
    await page.evaluate(() => (document.getElementById('grid') as unknown as { createChart(m: unknown): Promise<unknown> }).createChart({ type: 'bar', title: 'By region', category: 'region', series: ['amount'], aggregation: 'sum', crossFilter: true }));
    const drawer = page.locator('cobalt-grid .cg-chart-drawer');
    await expect(drawer.locator('svg rect[data-i]')).toHaveCount(3);
    const box = (await drawer.locator('svg').boundingBox())!;
    expect(box.width).toBeGreaterThan(300);
    const count = () => page.evaluate(() => (document.getElementById('grid') as unknown as { gridEngine: { getState(): { visibleRows: unknown[] } } }).gridEngine.getState().visibleRows.length);
    const rowsBefore = await count();
    await drawer.locator('svg rect[data-i="1"]').click();
    await expect.poll(count).toBeLessThan(rowsBefore);
    await expect(drawer.locator('svg rect[data-i]')).toHaveCount(3);
    await page.screenshot({ path: test.info().outputPath('chart.png') });
    await drawer.getByRole('button', { name: 'Clear chart filter' }).click();
    await expect.poll(count).toBe(rowsBefore);
    await drawer.getByRole('button', { name: 'pie', exact: true }).click();
    await expect(drawer.locator('svg path[data-i]')).toHaveCount(3);
  });

  test('charts the selected range from the toolbar button and sets up a chart in the builder', async ({ page }) => {
    await open(page);
    await page.locator('cobalt-grid .toolbar button', { hasText: 'Chart' }).click();
    await expect(page.locator('cobalt-grid .cg-chart-drawer svg')).toBeVisible();
    await page.locator('cobalt-grid .cg-chart-drawer').getByRole('button', { name: 'Chart settings' }).click();
    const builder = page.locator('cobalt-grid .cg-chart-builder');
    await expect(builder).toBeVisible();
    await builder.getByRole('button', { name: 'Add chart' }).click();
    await expect(builder).toHaveCount(0);
    await expect(page.locator('cobalt-grid .cg-chart-drawer')).toHaveCount(2);
  });
});
