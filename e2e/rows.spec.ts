import { expect, test, type Page } from '@playwright/test';
import { mouseDrag, scrollGrid, viewport } from './helpers';

const ROW = '.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri]';

async function open(page: Page, query: string): Promise<void> {
  await page.goto(`/?${query}#/rows`);
  await page.locator(ROW).first().waitFor({ timeout: 90_000 });
}

const rowBox = async (page: Page, ri: number) => (await page.locator(`${ROW}[data-ri="${ri}"]`).boundingBox())!;

test.describe('click to select', () => {
  test('selects, extends with Shift and toggles with Ctrl, and skips locked rows', async ({ page }) => {
    await open(page, 'v=click');
    await expect(page.locator('.cg-checkbox')).toHaveCount(0);
    const cellAt = (ri: number) => page.locator(`${ROW}[data-ri="${ri}"] [data-ci="1"]`);
    await cellAt(1).click();
    await expect(page.locator('.cg-row-selected')).toHaveCount(1);
    await cellAt(5).click({ modifiers: ['Shift'] });
    // Row 3 is locked, so four of the five rows from 1 to 5 are selected
    await expect(page.locator('.cg-row-selected')).toHaveCount(4);
    await cellAt(8).click({ modifiers: [process.platform === 'darwin' ? 'Meta' : 'Control'] });
    await expect(page.locator('.cg-row-selected')).toHaveCount(5);
    await cellAt(3).click();
    await expect(page.locator('.cg-row-selected')).toHaveCount(5);
    await page.keyboard.press('ArrowDown');
    // The active row was selected, so Space takes it out
    await page.keyboard.press('Space');
    await expect(page.locator('.cg-row-selected')).toHaveCount(4);
  });

  test('single mode keeps one row', async ({ page }) => {
    await open(page, 'v=click&mode=single');
    const cellAt = (ri: number) => page.locator(`${ROW}[data-ri="${ri}"] [data-ci="1"]`);
    await cellAt(1).click();
    await cellAt(2).click();
    await expect(page.locator('.cg-row-selected')).toHaveCount(1);
    await cellAt(4).click({ modifiers: ['Shift'] });
    await expect(page.locator('.cg-row-selected')).toHaveCount(1);
  });
});

for (const dir of ['ltr', 'rtl'] as const) {
  test.describe(`row numbers, ${dir}`, () => {
    test('sit at the start edge, select rows and drag', async ({ page }) => {
      await open(page, `v=numbers&dir=${dir}`);
      const vp = (await viewport(page).boundingBox())!;
      const num0 = page.locator(`${ROW}[data-ri="0"] [data-rn]`);
      const box = (await num0.boundingBox())!;
      const sel = (await page.locator(`${ROW}[data-ri="0"] .cg-checkbox`).boundingBox())!;
      // The checkbox column is first, then the numbers, on the start side
      if (dir === 'ltr') {
        expect(box.x).toBeGreaterThanOrEqual(sel.x + sel.width - 1);
        expect(box.x - vp.x).toBeLessThan(120);
      } else {
        expect(box.x + box.width).toBeLessThanOrEqual(sel.x + 1);
        expect(vp.x + vp.width - (box.x + box.width)).toBeLessThan(120);
      }
      await expect(num0).toHaveText('1');
      await expect(page.locator(`${ROW}[data-ri="4"] [data-rn]`)).toHaveText('5');

      // The header, floating filter row and pinned row keep the same column
      const corner = (await page.locator('.cg-rn-corner').boundingBox())!;
      expect(Math.abs(corner.x - box.x)).toBeLessThan(2);
      const filterCell = (await page.locator('.cg-floating-filter-row .cg-cell-rownum').boundingBox())!;
      expect(Math.abs(filterCell.x - box.x)).toBeLessThan(2);
      const pinned = (await page.locator('.cg-pinned-rows-top .cg-cell-rownum').boundingBox())!;
      expect(Math.abs(pinned.x - box.x)).toBeLessThan(2);

      await num0.click();
      await expect(page.locator('.cg-cell-in-range')).toHaveCount(3);
      const start = await page.locator(`${ROW}[data-ri="1"] [data-rn]`).boundingBox();
      const end = await page.locator(`${ROW}[data-ri="3"] [data-rn]`).boundingBox();
      await mouseDrag(page, { x: start!.x + 8, y: start!.y + 8 }, { x: end!.x + 8, y: end!.y + 8 });
      await expect(page.locator('.cg-cell-in-range')).toHaveCount(9);
      await page.locator(`${ROW}[data-ri="6"] [data-rn]`).click({ modifiers: ['Shift'] });
      await expect(page.locator('.cg-cell-in-range')).toHaveCount(18);
      await page.locator('.cg-rn-corner').click();
      await expect(page.locator('.cg-cell-in-range').first()).toBeVisible();
      expect(await page.locator('.cg-cell-in-range').count()).toBeGreaterThan(30);
    });

    test('stay in place while scrolling sideways', async ({ page }) => {
      await open(page, `v=numbers&dir=${dir}`);
      const before = (await page.locator(`${ROW}[data-ri="0"] [data-rn]`).boundingBox())!;
      await scrollGrid(page, { left: 50 });
      const after = (await page.locator(`${ROW}[data-ri="0"] [data-rn]`).boundingBox())!;
      expect(Math.abs(after.x - before.x)).toBeLessThan(2);
    });
  });
}

test('row numbers continue across pages', async ({ page }) => {
  await open(page, 'v=numbers&page=1');
  await expect(page.locator(`${ROW}[data-ri="0"] [data-rn]`)).toHaveText('1');
  await page.getByRole('button', { name: /next page/i }).click();
  await expect(page.locator(`${ROW}[data-ri="0"] [data-rn]`)).toHaveText('11');
});

test.describe('row heights and spacing', () => {
  test('rows get their own height and a gap, and scrolling stays exact', async ({ page }) => {
    await open(page, 'v=heights&gap=6');
    // Row 2 is Blue: 54 high, others 30, with a 6px gap
    expect((await rowBox(page, 2)).height).toBeCloseTo(54, 0);
    expect((await rowBox(page, 0)).height).toBeCloseTo(30, 0);
    const gap = (await rowBox(page, 1)).y - ((await rowBox(page, 0)).y + (await rowBox(page, 0)).height);
    expect(gap).toBeGreaterThan(5);
    expect(gap).toBeLessThan(8);
    // The last row can be reached
    await scrollGrid(page, { top: 1_000_000 });
    await expect(page.locator(`${ROW}[data-ri="39"]`)).toBeVisible();
    const vp = (await viewport(page).boundingBox())!;
    const last = await rowBox(page, 39);
    expect(last.y + last.height).toBeLessThanOrEqual(vp.y + vp.height + 1);
  });

  test('work in a zoomed sheet', async ({ page }) => {
    await open(page, 'v=heights&gap=6&zoom=2');
    expect((await rowBox(page, 2)).height).toBeCloseTo(108, 0);
    expect((await rowBox(page, 0)).height).toBeCloseTo(60, 0);
  });
});

test.describe('height auto', () => {
  test('is as tall as its rows, and the page flows after it', async ({ page }) => {
    await open(page, 'v=auto&rows=5');
    const grid = (await page.locator('.cg-root').boundingBox())!;
    const after = (await page.locator('#after-grid').boundingBox())!;
    expect(grid.height).toBeLessThan(500);
    expect(after.y).toBeGreaterThanOrEqual(grid.y + grid.height - 1);
    await expect(page.locator(`${ROW}[data-ri="4"]`)).toBeVisible();
    // No scroll bar is needed
    const [client, scroll] = await viewport(page).evaluate((el) => [el.clientHeight, el.scrollHeight]);
    expect(scroll - client).toBeLessThanOrEqual(1);
  });

  test('holds at maxHeight, scrolls and keeps drawing only the rows in view', async ({ page }) => {
    await open(page, 'v=auto&rows=2000&max=420');
    const grid = (await page.locator('.cg-root').boundingBox())!;
    expect(grid.height).toBeLessThanOrEqual(421);
    expect(await page.locator(ROW).count()).toBeLessThan(40);
    await scrollGrid(page, { top: 30_000 });
    expect(await page.locator(ROW).count()).toBeLessThan(40);
    expect((await page.locator('.cg-root').boundingBox())!.height).toBeLessThanOrEqual(421);
  });

  test('never draws a huge set whole when there is no maxHeight', async ({ page }) => {
    await open(page, 'v=autohuge');
    expect(await page.locator(ROW).count()).toBeLessThan(150);
    const grid = (await page.locator('.cg-root').boundingBox())!;
    expect(grid.height).toBeLessThan(4000);
    await scrollGrid(page, { top: 20_000 });
    expect(await page.locator(ROW).count()).toBeLessThan(150);
    await expect(page.locator('#after-grid')).toBeVisible();
  });

  test('fits the rows in a zoomed sheet', async ({ page }) => {
    await open(page, 'v=auto&rows=5&zoom=2');
    const vp = viewport(page);
    const [client, scroll] = await vp.evaluate((el) => [el.clientHeight, el.scrollHeight]);
    expect(scroll - client).toBeLessThanOrEqual(1);
    const frame = (await vp.locator('xpath=..').boundingBox())!;
    const last = (await rowBox(page, 4));
    // The frame ends where the last row ends, give or take a scroll bar
    expect(frame.y + frame.height - (last.y + last.height)).toBeLessThan(40);
  });

  test('min height holds an empty grid open', async ({ page }) => {
    await open(page, 'v=auto&rows=2&min=380');
    expect((await page.locator('.cg-root').boundingBox())!.height).toBeGreaterThanOrEqual(379);
  });
});
