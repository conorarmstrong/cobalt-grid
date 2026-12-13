import { expect, test, type Page } from '@playwright/test';
import { cell, header, mouseDrag, centre } from './helpers';

async function open(page: Page, query = ''): Promise<void> {
  await page.goto(`/e2e-events.html${query}`);
  await page.locator('.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri]').first().waitFor({ timeout: 90_000 });
}

const log = (page: Page) => page.evaluate(() => (window as unknown as { __log: Array<Record<string, unknown>> }).__log);

test.describe('events', () => {
  test('a cell click sends row, column and value', async ({ page }) => {
    await open(page);
    await cell(page, 2, 2).click();
    expect(await log(page)).toContainEqual({ type: 'click', row: 3, col: 'qty', value: 6 });
  });

  test('a resize drag ends with one finished event', async ({ page }) => {
    await open(page);
    const handle = header(page, 'name').locator('.cg-resize-handle');
    const from = await centre(handle);
    await mouseDrag(page, from, { x: from.x + 40, y: from.y });
    const events = (await log(page)).filter((e) => e.type === 'resized');
    expect(events.filter((e) => e.finished)).toHaveLength(1);
    expect(events[events.length - 1].finished).toBe(true);
    expect(events.length).toBeGreaterThan(1);
  });
});

for (const dir of ['ltr', 'rtl'] as const) {
  test.describe(`submenu (${dir})`, () => {
    test('opens with the arrow that points inwards, stays on screen and closes with the other', async ({ page }) => {
      await open(page, `?dir=${dir}`);
      // The last column is at the window edge in left-to-right, and the first is in right-to-left
      await cell(page, 1, dir === 'ltr' ? 2 : 0).click({ button: 'right' });
      const parent = page.getByRole('menuitem', { name: 'More' });
      await expect(parent).toBeFocused();
      await page.keyboard.press(dir === 'ltr' ? 'ArrowRight' : 'ArrowLeft');
      const sub = page.locator('.cg-submenu');
      await expect(sub).toBeVisible();
      await expect(page.getByRole('menuitem', { name: 'Option A' })).toBeFocused();
      const box = (await sub.boundingBox())!;
      const size = page.viewportSize()!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(size.width);
      expect(box.y + box.height).toBeLessThanOrEqual(size.height);
      await page.keyboard.press(dir === 'ltr' ? 'ArrowLeft' : 'ArrowRight');
      await expect(sub).toHaveCount(0);
      await expect(parent).toBeFocused();
    });

    test('a submenu entry runs', async ({ page }) => {
      await open(page, `?dir=${dir}`);
      await cell(page, 1, 1).click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'More' }).click();
      await page.getByRole('menuitem', { name: 'Option A' }).click();
      await expect(page.locator('.cg-popover')).toHaveCount(0);
      expect((await log(page)).some((e) => e.type === 'a')).toBe(true);
    });
  });
}

test.describe('pager', () => {
  const sizeOf = (page: Page) => page.locator('.cg-viewport').evaluate((el) => {
    const rows = el.querySelectorAll('.cg-body .cg-row[data-ri]').length;
    return rows;
  });

  test('numbered buttons mark the current page', async ({ page }) => {
    await open(page);
    await expect(page.locator('.cg-page-btn[aria-current="page"]')).toHaveText('1');
    await page.getByRole('button', { name: 'Go to page 3' }).click();
    await expect(page.locator('.cg-page-btn[aria-current="page"]')).toHaveText('3');
    await expect(page.locator('.cg-page-gap').first()).toBeVisible();
  });

  test('autoPageSize fits the rows, follows the height and ignores scrolling', async ({ page }) => {
    await open(page, '?auto=1&h=400');
    const fit = async () => {
      const body = await page.locator('.cg-viewport').evaluate((el) => {
        const header = el.querySelector('.cg-header') as HTMLElement;
        return el.clientHeight - header.offsetHeight;
      });
      return Math.floor(body / 30);
    };
    await expect.poll(() => sizeOf(page)).toBe(await fit());
    const before = await sizeOf(page);
    await page.locator('.cg-root').evaluate((el) => ((el as HTMLElement).style.height = '600px'));
    await expect.poll(() => sizeOf(page)).toBe(await fit());
    expect(await sizeOf(page)).toBeGreaterThan(before);
    const settled = await sizeOf(page);
    await page.locator('.cg-viewport').evaluate((el) => (el.scrollTop = 40));
    await page.waitForTimeout(200);
    expect(await sizeOf(page)).toBe(settled);
  });
});
