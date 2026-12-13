import { expect, test, type Page } from '@playwright/test';
import { header } from './helpers';

async function open(page: Page, query = ''): Promise<void> {
  await page.goto(`/e2e-columns.html${query}`);
  await page.locator('.cg-viewport .cg-body .cg-row[data-ri]').first().waitFor({ timeout: 90_000 });
}

test.describe('column header sizing', () => {
  test('headerHeight auto grows the row for wrapped and vertical labels', async ({ page }) => {
    await open(page);
    // The measuring code loads on demand, so the header grows once it has arrived
    await expect.poll(async () => (await header(page, 'name').boundingBox())!.height).toBeGreaterThan(50);
    const box = (await header(page, 'name').boundingBox())!;
    // The wrapped title shows in full, on more than one line
    const label = page.locator('.cg-header-cell[data-col-key="team"] .cg-header-label');
    const lh = await label.evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight, width: el.scrollWidth <= el.clientWidth }));
    expect(lh.scroll).toBeLessThanOrEqual(lh.client + 1);
    expect(lh.width).toBe(true);
    // The vertical title fits inside the header cell
    const v = page.locator('.cg-header-cell[data-col-key="qty"] .cg-header-label');
    const vb = (await v.boundingBox())!;
    const cb = (await header(page, 'qty').boundingBox())!;
    expect(vb.height).toBeLessThanOrEqual(cb.height);
    expect(vb.height).toBeGreaterThan(vb.width);
  });
});

test.describe('dragging a header to pin or hide', () => {
  test('dropping on the start edge pins, and on the end edge pins right', async ({ page }) => {
    await open(page);
    const viewport = (await page.locator('.cg-viewport').first().boundingBox())!;
    const h = header(page, 'team');
    await h.dragTo(page.locator('.cg-viewport').first(), { targetPosition: { x: 12, y: 120 } });
    await expect(header(page, 'team')).toHaveClass(/cg-pinned-left/);
    await header(page, 'note').dragTo(page.locator('.cg-viewport').first(), { targetPosition: { x: viewport.width - 12, y: 120 } });
    await expect(header(page, 'note')).toHaveClass(/cg-pinned-right/);
  });

  test('a column with lockPinned is not pinned by the drag', async ({ page }) => {
    await open(page, '?lock');
    const viewport = page.locator('.cg-viewport').first();
    await header(page, 'note').dragTo(viewport, { targetPosition: { x: 12, y: 120 } });
    await expect(header(page, 'note')).not.toHaveClass(/cg-pinned/);
  });

  test('dropping outside the grid hides the column, inside it does not', async ({ page }) => {
    await open(page);
    await header(page, 'note').dragTo(page.locator('.cg-body .cg-row[data-ri="3"]').first());
    await expect(header(page, 'note')).toHaveCount(1);
    await header(page, 'note').dragTo(page.locator('#outside'));
    await expect(page.locator('.cg-header-cell[data-col-key="note"]')).toHaveCount(0);
  });
});

test.describe('selecting a column from its header', () => {
  test('a click selects the column and does not sort; Ctrl+Space selects from the keyboard', async ({ page }) => {
    await open(page, '?select');
    await header(page, 'name').click();
    await expect(header(page, 'name')).toHaveAttribute('aria-sort', 'none');
    const selected = page.locator('.cg-body .cg-row[data-ri="0"] [data-ci="0"]');
    await expect(selected).toHaveClass(/cg-cell-in-range/);
    await page.locator('.cg-body .cg-row[data-ri="2"] [data-ci="3"]').click();
    await page.keyboard.press('Control+Space');
    await expect(page.locator('.cg-body .cg-row[data-ri="0"] [data-ci="3"]')).toHaveClass(/cg-cell-in-range/);
  });
});

test.describe('multiSortKey', () => {
  test('with ctrl only, Shift does not add a sort column', async ({ page }) => {
    await open(page, '?ctrl');
    await header(page, 'name').click();
    await header(page, 'note').click({ modifiers: ['Shift'] });
    await expect(header(page, 'name')).toHaveAttribute('aria-sort', 'none');
    await expect(header(page, 'note')).toHaveAttribute('aria-sort', 'ascending');
    await header(page, 'name').click({ modifiers: ['Meta'] });
    await expect(header(page, 'note')).toHaveAttribute('aria-sort', 'ascending');
    await expect(header(page, 'name')).toHaveAttribute('aria-sort', 'ascending');
  });
});
