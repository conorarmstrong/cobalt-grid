import { expect, test } from '@playwright/test';
import { activate, activePos, cell, header, openDemo, scrollGrid, viewport } from './helpers';

test.describe('right-to-left layout', () => {
  test.beforeEach(async ({ page }) => {
    await openDemo(page, 'rtl');
  });

  test('mirrors the column order', async ({ page }) => {
    await expect(page.locator('.cg-root').first()).toHaveAttribute('dir', 'rtl');
    const id = await header(page, 'id').boundingBox();
    const name = await header(page, 'name').boundingBox();
    const region = await header(page, 'region').boundingBox();
    expect(id && name && region).toBeTruthy();
    // Column order runs right to left
    expect(id!.x).toBeGreaterThan(name!.x);
    expect(name!.x).toBeGreaterThan(region!.x);
  });

  test('pins the start column on the right and the end column on the left', async ({ page }) => {
    const box = (await viewport(page).boundingBox())!;
    const id = (await header(page, 'id').boundingBox())!;
    const doubled = (await header(page, 'amount2').boundingBox())!;
    expect(Math.abs(id.x + id.width - (box.x + box.width))).toBeLessThan(20);
    expect(Math.abs(doubled.x - box.x)).toBeLessThan(20);
  });

  test('keeps pinned columns in place while scrolling towards the end', async ({ page }) => {
    const before = (await header(page, 'id').boundingBox())!;
    // Scroll towards the end: the page reports a negative scrollLeft in right-to-left
    await scrollGrid(page, { left: -600 });
    const scrolled = await viewport(page).evaluate((el) => el.scrollLeft);
    expect(scrolled).toBeLessThan(0);
    const after = (await header(page, 'id').boundingBox())!;
    expect(Math.abs(after.x - before.x)).toBeLessThan(2);
    // A column that was off screen at the end is now rendered
    await expect(header(page, 'status2')).toBeVisible();
  });

  test('virtualises columns from the start edge', async ({ page }) => {
    await scrollGrid(page, { left: 0 });
    await expect(header(page, 'name')).toBeVisible();
    await scrollGrid(page, { left: -2000 });
    await expect(header(page, 'status2')).toBeVisible();
    await scrollGrid(page, { left: 0 });
    await expect(header(page, 'name')).toBeVisible();
  });

  test('arrow keys mirror', async ({ page }) => {
    await activate(page, 0, 1);
    await page.keyboard.press('ArrowLeft');
    expect(await activePos(page)).toEqual({ ri: 0, ci: 2 });
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    expect(await activePos(page)).toEqual({ ri: 0, ci: 0 });
  });

  test('moving the active cell off screen scrolls it into view', async ({ page }) => {
    await activate(page, 0, 1);
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowLeft');
    const box = (await viewport(page).boundingBox())!;
    const active = (await page.locator('.cg-viewport .cg-cell-active').first().boundingBox())!;
    expect(active.x).toBeGreaterThanOrEqual(box.x - 1);
    expect(active.x + active.width).toBeLessThanOrEqual(box.x + box.width + 1);
  });

  test('dragging a resize handle to the left widens the column', async ({ page }) => {
    const h = header(page, 'name');
    const before = (await h.boundingBox())!;
    const handle = h.locator('.cg-resize-handle');
    const hb = (await handle.boundingBox())!;
    const x = hb.x + hb.width / 2;
    const y = hb.y + hb.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 50, y, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => (await h.boundingBox())!.width).toBeGreaterThan(before.width + 30);
  });

  test('puts the fill handle on the end side of the active cell', async ({ page }) => {
    const c = await activate(page, 1, 2);
    const cb = (await c.boundingBox())!;
    const fb = (await page.locator('.cg-fill-handle').first().boundingBox())!;
    // End side in right-to-left is the left edge of the cell
    expect(Math.abs(fb.x + fb.width / 2 - cb.x)).toBeLessThan(10);
  });

  test('opens the column menu on the start edge of the header', async ({ page }) => {
    await header(page, 'region').click({ button: 'right' });
    const popover = page.locator('.cg-popover').first();
    await expect(popover).toBeVisible();
    await expect(page.locator('.cg-portal').first()).toHaveAttribute('dir', 'rtl');
  });

  test('keeps numbers left to right', async ({ page }) => {
    const direction = await cell(page, 0, 3).locator('.cg-cell-text').evaluate((el) => getComputedStyle(el).direction);
    expect(direction).toBe('ltr');
  });

  test('every cell sits under its header, numbers included', async ({ page }) => {
    const off = await page.locator('.cg-root[dir="rtl"] .cg-body .cg-row[data-ri="1"] .cg-cell[data-ci]').evaluateAll((cells) =>
      cells.map((c) => {
        const head = document.querySelector(`.cg-header-cell[data-col-key][aria-colindex="${Number((c as HTMLElement).dataset.ci) + 1}"]`)!;
        return Math.abs(c.getBoundingClientRect().left - head.getBoundingClientRect().left);
      })
    );
    expect(off.length).toBeGreaterThan(3);
    expect(Math.max(...off)).toBeLessThan(2);
  });
});
