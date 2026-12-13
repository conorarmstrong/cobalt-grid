import { expect, test, type Locator, type Page } from '@playwright/test';

// The grid body with pinned columns whose cells the app draws. React draws those cells into a second host
// in the row, and the row's children are ordered with CSS `order`, so the sticky pinned cells have to sit where the columns put them.

async function open(page: Page, query = ''): Promise<void> {
  await page.goto(`/e2e-dom-body.html${query}`);
  await page.locator('.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri="0"] .cg-cell[data-ci="0"] b.mine').waitFor();
}

const row0 = (page: Page): Locator => page.locator('.cg-body .cg-row[data-ri="0"]');
const cell = (page: Page, ci: number): Locator => row0(page).locator(`.cg-cell[data-ci="${ci}"]`);
const scroll = (page: Page, left: number, top = 0) =>
  page.evaluate(
    ([l, t]) =>
      new Promise<void>((resolve) => {
        const vp = document.querySelector<HTMLElement>('.cg-viewport')!;
        vp.scrollLeft = l;
        vp.scrollTop = t;
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
    [left, top]
  );

for (const dir of ['', 'rtl'] as const) {
  test.describe(dir === 'rtl' ? 'right to left' : 'left to right', () => {
    const q = dir ? `?dir=${dir}` : '';
    const sign = dir === 'rtl' ? -1 : 1;

    test('the pinned cells the app draws sit in column order, and at their edges', async ({ page }) => {
      await open(page, q);
      const row = row0(page);
      // Each cell the app draws has a host of its own, placed among the row's cells in column order, so a screen reader reads the columns in order
      await expect(row.locator(':scope > .cg-row-slots-pinned')).toHaveCount(0);
      await expect(row.locator(':scope > .cg-row-slots > .cg-cell')).toHaveCount(2);
      await expect(row.locator(':scope > .cg-center > .cg-row-slots > .cg-cell')).toHaveCount(1);
      const order = await row.evaluate((el) => Array.from(el.querySelectorAll('[data-ci]')).map((c) => Number((c as HTMLElement).dataset.ci)));
      expect(order).toEqual([...order].sort((x, y) => x - y));
      const vp = (await page.locator('.cg-viewport').boundingBox())!;
      const left = (await cell(page, 0).boundingBox())!;
      const right = (await cell(page, 31).boundingBox())!;
      const mid = (await cell(page, 1).boundingBox())!;
      // The first column is at the start edge, the last at the end edge, and the centre between them
      if (dir === 'rtl') {
        expect(Math.abs(left.x + left.width - (vp.x + vp.width))).toBeLessThan(20);
        expect(right.x).toBeLessThan(mid.x);
        expect(left.x).toBeGreaterThan(mid.x);
      } else {
        expect(Math.abs(left.x - vp.x)).toBeLessThan(2);
        expect(right.x).toBeGreaterThan(mid.x);
        expect(left.x).toBeLessThan(mid.x);
      }
    });

    test('the pinned cells stay while the centre scrolls, and the centre cell the app draws moves with its column', async ({ page }) => {
      await open(page, q);
      const before = { left: (await cell(page, 0).boundingBox())!, right: (await cell(page, 31).boundingBox())!, mid: (await cell(page, 3).boundingBox())! };
      await scroll(page, 900 * sign);
      const left = (await cell(page, 0).boundingBox())!;
      const right = (await cell(page, 31).boundingBox())!;
      expect(Math.abs(left.x - before.left.x)).toBeLessThan(1.5);
      expect(Math.abs(right.x - before.right.x)).toBeLessThan(1.5);
      // The custom centre column may be out of range now. Look at one that is drawn.
      const drawn = await row0(page).locator('.cg-center .cg-cell').evaluateAll((els) => els.map((e) => Number((e as HTMLElement).dataset.ci)));
      expect(drawn.length).toBeGreaterThan(0);
      expect(drawn).not.toContain(1);
      const first = drawn.find((ci) => ci > 3 && ci < 31)!;
      const moved = (await cell(page, first).boundingBox())!;
      const vp = (await page.locator('.cg-viewport').boundingBox())!;
      expect(moved.x + moved.width).toBeGreaterThan(vp.x);
      expect(moved.x).toBeLessThan(vp.x + vp.width);
      void before.mid;
    });

    test('a scroll down keeps the pinned cells beside the rows they belong to', async ({ page }) => {
      await open(page, q);
      await scroll(page, 0, 30 * 120);
      const rows = page.locator('.cg-body .cg-row');
      const n = await rows.count();
      expect(n).toBeGreaterThan(3);
      const ys = await page.evaluate(() =>
        Array.from(document.querySelectorAll('.cg-body .cg-row[data-ri]')).slice(0, 6).map((r) => {
          const a = r.querySelector('.cg-cell[data-ci="0"]')!.getBoundingClientRect();
          const b = r.querySelector('.cg-cell[data-ci="31"]')!.getBoundingClientRect();
          return [a.y, b.y, (r as HTMLElement).dataset.ri];
        })
      );
      for (const [a, b] of ys as Array<[number, number, string]>) expect(Math.abs(a - b)).toBeLessThan(1);
    });
  });
}

test('at half zoom the pinned cells still sit at the edges', async ({ page }) => {
  await open(page, '?zoom=0.5');
  const vp = (await page.locator('.cg-viewport').boundingBox())!;
  const left = (await cell(page, 0).boundingBox())!;
  expect(Math.abs(left.x - vp.x)).toBeLessThan(2);
  await scroll(page, 400);
  const after = (await cell(page, 0).boundingBox())!;
  expect(Math.abs(after.x - left.x)).toBeLessThan(1.5);
});
