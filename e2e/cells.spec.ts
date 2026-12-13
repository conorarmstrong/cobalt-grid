import { expect, test, type Page } from '@playwright/test';
import { cell, header, scrollGrid, viewport } from './helpers';

async function open(page: Page): Promise<void> {
  await page.goto('/e2e-cells.html');
  await page.locator('.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri]').first().waitFor({ timeout: 90_000 });
}

const footer = (page: Page) => page.locator('.cg-row-footer');
const flashCells = (page: Page, cells: Array<{ rowId: number; colKey: string }>, options?: object) =>
  page.evaluate(([c, o]) => (window as unknown as { __api: { current: { flashCells: (c: unknown, o: unknown) => void } } }).__api.current.flashCells(c, o), [cells, options] as const);

test.describe('column footers', () => {
  test('sit at the bottom of the grid while the rows scroll', async ({ page }) => {
    await open(page);
    await expect(footer(page).locator('.cg-footer-cell').first()).toHaveText('Total');
    const grid = (await viewport(page).boundingBox())!;
    const before = (await footer(page).boundingBox())!;
    expect(before.y + before.height).toBeGreaterThan(grid.y + grid.height - 6);
    await scrollGrid(page, { top: 2000 });
    const after = (await footer(page).boundingBox())!;
    expect(Math.abs(after.y - before.y)).toBeLessThan(2);
  });

  test('add up every row, and line up with the column under a sideways scroll', async ({ page }) => {
    await open(page);
    // 0 + 1 + ... + 199
    await expect(footer(page).locator('.cg-footer-cell').nth(1)).toHaveText('19,900');
    await scrollGrid(page, { left: 100000 });
    const lastHead = (await header(page, 'c11').boundingBox())!;
    const lastFoot = (await footer(page).locator('.cg-footer-cell', { hasText: 'End' }).boundingBox())!;
    expect(Math.abs(lastHead.x - lastFoot.x)).toBeLessThan(2);
    expect(Math.abs(lastHead.width - lastFoot.width)).toBeLessThan(2);
  });
});

test.describe('flash from code', () => {
  test('flashes the chosen cell for about the time asked, then stops', async ({ page }) => {
    await open(page);
    await flashCells(page, [{ rowId: 3, colKey: 'qty' }], { duration: 700, tone: 'up' });
    const flash = cell(page, 2, 1).locator('.cg-flash');
    await expect(flash).toHaveCount(1);
    await expect(flash).toHaveCSS('animation-duration', '0.7s');
    await expect(cell(page, 1, 1).locator('.cg-flash')).toHaveCount(0);
    await expect(flash).toHaveCount(0, { timeout: 3000 });
  });
});

test.describe('content cells', () => {
  test('draw tags, masked text, safe links and Markdown', async ({ page }) => {
    await open(page);
    await expect(cell(page, 0, 3).locator('.cg-tag')).toHaveText(['Alpha', 'b', 'c']);
    await expect(cell(page, 0, 4)).not.toContainText('secret');
    await expect(cell(page, 0, 4)).toContainText('-0');
    await expect(cell(page, 1, 5).locator('a')).toHaveAttribute('href', 'https://example.com/');
    await expect(cell(page, 0, 5).locator('a')).toHaveCount(0);
    await expect(cell(page, 0, 6).locator('strong')).toHaveText('bold');
  });

  test('Enter on a link cell moves focus to the link, and Escape gives it back', async ({ page }) => {
    await open(page);
    await cell(page, 1, 4).click();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await expect(cell(page, 1, 5).locator('a')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(viewport(page)).toBeFocused();
  });
});

test.describe('calculated columns', () => {
  test('the form adds a column that is worked out for every row', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'Add calculated column' }).click();
    const panel = page.locator('.cg-calc-panel');
    await expect(panel).toBeVisible();
    await panel.getByRole('textbox', { name: 'Name' }).fill('Value');
    await panel.getByRole('textbox', { name: 'Expression' }).fill('{Qty} * {Price}');
    await panel.getByRole('button', { name: 'Add column' }).click();
    await page.keyboard.press('Escape');
    await scrollGrid(page, { left: 100000 });
    const col = page.locator('.cg-header-cell', { hasText: 'Value' });
    await expect(col).toBeVisible();
    const key = (await col.getAttribute('data-col-key'))!;
    expect(key).toBe('calc_value');
    const idx = await col.evaluate((el) => Number(el.getAttribute('aria-colindex')) - 1);
    await expect(cell(page, 4, idx)).toHaveText('10');
  });

  test('says why an expression was refused', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'Add calculated column' }).click();
    const panel = page.locator('.cg-calc-panel');
    await panel.getByRole('textbox', { name: 'Name' }).fill('Bad');
    await panel.getByRole('textbox', { name: 'Expression' }).fill('{nope} + 1');
    await panel.getByRole('button', { name: 'Add column' }).click();
    await expect(panel.getByRole('alert')).toHaveText('There is no column called nope.');
  });
});
