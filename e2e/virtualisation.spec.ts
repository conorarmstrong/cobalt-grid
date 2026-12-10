import { expect, test } from '@playwright/test';
import { cell, header, openDemo, renderedRows, scrollGrid, textOf, viewport } from './helpers';

test.describe('virtualisation on the one million row demo', () => {
  test.beforeEach(async ({ page }) => {
    await openDemo(page, 'million');
  });

  test('renders a small window of rows, not a million', async ({ page }) => {
    await expect(viewport(page)).toHaveAttribute('aria-rowcount', '1000001');
    const rows = await renderedRows(page);
    expect(rows.length).toBeGreaterThan(5);
    expect(rows.length).toBeLessThan(80);
    expect(rows[0]).toBe(0);
  });

  test('moves the rendered window as the grid scrolls', async ({ page }) => {
    const before = await renderedRows(page);
    await scrollGrid(page, { top: 36 * 500 });
    await expect.poll(async () => (await renderedRows(page))[0]).toBeGreaterThan(before[before.length - 1]);
    const after = await renderedRows(page);
    expect(after.length).toBeLessThan(80);
    // Every rendered row is a contiguous run
    expect(after[after.length - 1] - after[0]).toBe(after.length - 1);
  });

  test('scales the scroll height so a million rows fit the browser limit', async ({ page }) => {
    const { scrollHeight, clientHeight } = await viewport(page).evaluate((el) => ({
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    }));
    // 1,000,000 rows at 36px would be 36,000,000px, past what Firefox and WebKit can lay out.
    expect(scrollHeight).toBeLessThan(33_000_000);
    expect(scrollHeight).toBeGreaterThan(clientHeight * 100);
  });

  test('reaches the last row at the bottom of the scroll range', async ({ page }) => {
    await scrollGrid(page, { top: 1e9 });
    await expect.poll(async () => (await renderedRows(page)).at(-1)).toBe(999_999);
    // The ID column holds ri + 1
    await expect(cell(page, 999_999, 0)).toHaveText('1000000');
    // The last rendered row is fully reachable: its bottom edge is inside the viewport
    const rowBox = await page.locator('.cg-body .cg-row[data-ri="999999"]').boundingBox();
    const vpBox = await viewport(page).boundingBox();
    expect(rowBox).not.toBeNull();
    expect(rowBox!.y + rowBox!.height).toBeLessThanOrEqual(vpBox!.y + vpBox!.height + 1);
  });

  test('lands near the matching row when dragging to the middle of the scroll range', async ({ page }) => {
    const max = await viewport(page).evaluate((el) => el.scrollHeight - el.clientHeight);
    await scrollGrid(page, { top: max / 2 });
    await expect.poll(async () => (await renderedRows(page))[0]).toBeGreaterThan(450_000);
    const rows = await renderedRows(page);
    expect(rows[0]).toBeLessThan(550_000);
  });

  test('the jump buttons land on the requested row', async ({ page }) => {
    await page.getByRole('button', { name: 'Scroll to middle' }).click();
    await expect.poll(async () => (await renderedRows(page)).includes(500_000)).toBe(true);
    await page.getByRole('button', { name: 'Scroll to last' }).click();
    await expect.poll(async () => (await renderedRows(page)).includes(999_999)).toBe(true);
    await page.getByRole('button', { name: 'Scroll to first' }).click();
    await expect.poll(async () => (await renderedRows(page))[0]).toBe(0);
    expect(await textOf(page, 0, 0)).toBe('1');
  });

  test('renders only the columns near the horizontal scroll position', async ({ page }) => {
    const total = 21;
    const centreCols = async () =>
      page
        .locator('.cg-body .cg-row[data-ri="0"] .cg-cell-center-zone[data-ci]')
        .evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-ci'))));
    const first = await centreCols();
    expect(first.length).toBeGreaterThan(3);
    expect(first.length).toBeLessThan(total - 1);
    await expect(header(page, 'score')).toHaveCount(0);

    await scrollGrid(page, { left: 1e6 });
    await expect(header(page, 'score')).toHaveCount(1);
    await expect.poll(async () => (await centreCols()).includes(total - 1)).toBe(true);
    const last = await centreCols();
    expect(last.length).toBeLessThan(total - 1);
    expect(last).not.toContain(1);
    await expect(header(page, 'orderNo')).toHaveCount(0);
  });
});

test.describe('pinned columns', () => {
  test('stay aligned with the viewport edge while scrolling both ways', async ({ page }) => {
    await openDemo(page, 'million');
    const vpBox = (await viewport(page).boundingBox())!;
    const idHeader = header(page, 'id');

    for (const pos of [{ left: 0, top: 0 }, { left: 500, top: 36 * 40 }, { left: 1e6, top: 36 * 4000 }]) {
      await scrollGrid(page, pos);
      const idCell = page.locator('.cg-body .cg-row[data-ri] .cg-pinned-left[data-ci="0"]').first();
      const [hb, cb] = [await idHeader.boundingBox(), await idCell.boundingBox()];
      expect(hb).not.toBeNull();
      expect(cb).not.toBeNull();
      expect(Math.abs(hb!.x - vpBox.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(cb!.x - vpBox.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(hb!.x - cb!.x)).toBeLessThanOrEqual(1);
    }
  });

  test('stay aligned in the overview grid and keep a row together', async ({ page }) => {
    await openDemo(page, '');
    await scrollGrid(page, { left: 400 });
    const vpBox = (await viewport(page).boundingBox())!;
    const pinned = cell(page, 3, 0);
    const neighbour = cell(page, 3, 4);
    const [p, n] = [await pinned.boundingBox(), await neighbour.boundingBox()];
    // The pinned company cell sits after the select-row checkbox column, and the row's other cells slide under it
    expect(p!.x).toBeGreaterThanOrEqual(vpBox.x);
    expect(p!.x).toBeLessThan(vpBox.x + 80);
    expect(p!.y).toBeCloseTo(n!.y, 0);
    const before = p!.x;
    await scrollGrid(page, { left: 800 });
    expect((await pinned.boundingBox())!.x).toBeCloseTo(before, 0);
  });
});
