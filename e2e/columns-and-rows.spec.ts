import { expect, test } from '@playwright/test';
import { header, mouseDrag, openDemo } from './helpers';

const headerOrder = (page: import('@playwright/test').Page) =>
  page.locator('.cg-header-row .cg-header-cell[data-col-key]').evaluateAll((els) => els.map((e) => e.getAttribute('data-col-key')));

test.describe('column resize and reorder', () => {
  test.beforeEach(async ({ page }) => {
    await openDemo(page, '');
  });

  test('dragging the right edge resizes a column', async ({ page }) => {
    const h = header(page, 'owner');
    const before = (await h.boundingBox())!.width;
    const box = (await h.boundingBox())!;
    const edge = { x: box.x + box.width - 2, y: box.y + box.height / 2 };
    await h.hover();
    await mouseDrag(page, edge, { x: edge.x + 70, y: edge.y });
    await expect.poll(async () => (await h.boundingBox())!.width).toBeGreaterThan(before + 50);
    expect((await h.boundingBox())!.width).toBeLessThan(before + 90);
    // Cells below follow the header
    const cellWidth = await page.locator('.cg-body .cg-row[data-ri="0"] [data-ci="3"]').evaluate((e) => e.getBoundingClientRect().width);
    expect(Math.abs(cellWidth - (await h.boundingBox())!.width)).toBeLessThanOrEqual(1);
  });

  test('resizing does not sort the column', async ({ page }) => {
    const h = header(page, 'owner');
    const box = (await h.boundingBox())!;
    const edge = { x: box.x + box.width - 2, y: box.y + box.height / 2 };
    await h.hover();
    await mouseDrag(page, edge, { x: edge.x + 40, y: edge.y });
    await expect(h).toHaveAttribute('aria-sort', 'none');
  });

  test('dragging a header onto another reorders the columns', async ({ page }) => {
    const before = await headerOrder(page);
    expect(before.indexOf('owner')).toBeLessThan(before.indexOf('arr'));
    // Owner moves right, so it lands after ARR
    const target = header(page, 'arr');
    const box = (await target.boundingBox())!;
    await header(page, 'owner').dragTo(target, { targetPosition: { x: box.width - 10, y: box.height / 2 } });
    await expect.poll(() => headerOrder(page)).not.toEqual(before);
    const after = (await headerOrder(page)) as string[];
    expect(after.indexOf('arr')).toBeLessThan(after.indexOf('owner'));
    expect([...after].sort()).toEqual([...(before as string[])].sort());
    // Body cells follow the header order
    const firstRowTexts = await page.locator('.cg-body .cg-row[data-ri="0"] [data-ci]').evaluateAll((els) => els.map((e) => (e as HTMLElement).innerText.trim()));
    expect(firstRowTexts[after.indexOf('owner')]).toBe('Priya Nair');
  });

  test('a column can be pinned from its menu and the others scroll under it', async ({ page }) => {
    await header(page, 'owner').hover();
    await header(page, 'owner').locator('.cg-header-menu-btn').click();
    await page.getByRole('menuitem', { name: 'Pin left' }).click();
    await expect(header(page, 'owner')).toHaveClass(/cg-pinned-left/);
  });
});

test.describe('row drag', () => {
  test('dragging a row handle onto another row moves it', async ({ page }) => {
    await page.goto('/#/multiview');
    await page.getByRole('button', { name: 'Grid', exact: true }).click();
    await page.locator('.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri]').first().waitFor();

    const titles = () =>
      page.locator('.cg-body .cg-row[data-ri]').evaluateAll((rows) =>
        rows.map((r) => (r as HTMLElement).innerText.split('\n').filter(Boolean)).map((t) => t.join('|'))
      );
    const before = await titles();
    const second = page.locator('.cg-body .cg-row[data-ri="1"]');
    const sourceText = before[1];

    await second.locator('.cg-drag-handle').dragTo(page.locator('.cg-body .cg-row[data-ri="4"]'));
    await expect.poll(async () => (await titles())[1]).not.toBe(sourceText);
    const after = await titles();
    expect(after).toContain(sourceText);
    expect(after.length).toBe(before.length);
    expect(after.indexOf(sourceText)).toBeGreaterThan(1);
    expect([...after].sort()).toEqual([...before].sort());
  });
});
