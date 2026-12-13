import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { activate, activePos, cell, centre, header, mouseDrag, openDemo, viewport } from './helpers';
import { S } from './element-selectors';

const reset = (page: Page) => page.locator('.cg-zoom button').first();

/** Moves the slider of the first grid to a percentage. */
async function zoomTo(page: Page, percent: number): Promise<void> {
  await page.locator('.cg-zoom input').first().fill(String(percent));
  await expect(reset(page)).toHaveText(`${percent}%`);
  await page.waitForTimeout(150);
}

test.describe('zoom', () => {
  test.beforeEach(async ({ page }) => openDemo(page, ''));

  for (const percent of [50, 150, 200]) {
    test(`the sheet works at ${percent}%`, async ({ page }) => {
      const before = (await cell(page, 0, 1).boundingBox())!;
      const menu = (await page.locator('.cg-toolbar').first().boundingBox())!;
      const outer = (await page.locator('.cg-viewport').first().locator('xpath=..').boundingBox())!;
      await zoomTo(page, percent);
      const after = (await cell(page, 0, 1).boundingBox())!;
      expect(Math.abs(after.height / before.height - percent / 100)).toBeLessThan(0.06);
      // The grid keeps its place, and the toolbar its size
      expect((await page.locator('.cg-toolbar').first().boundingBox())!.height).toBeCloseTo(menu.height, 0);
      const frame = (await page.locator('.cg-viewport').first().locator('xpath=..').boundingBox())!;
      expect(Math.abs(frame.height - outer.height)).toBeLessThan(2);
      const inner = (await viewport(page).boundingBox())!;
      expect(Math.abs(inner.width - frame.width)).toBeLessThan(2);
      expect(Math.abs(inner.height - frame.height)).toBeLessThan(2);

      await activate(page, 2, 2);
      await mouseDrag(page, await centre(cell(page, 1, 1)), await centre(cell(page, 2, 2)));
      await expect(page.locator('.cg-cell-in-range')).toHaveCount(4);

      // A column edge follows the pointer
      const head = header(page, 'segment');
      const width = (await head.boundingBox())!.width;
      const grip = await centre(head.locator('[class*="resize"]').first());
      await mouseDrag(page, grip, { x: grip.x + 60, y: grip.y });
      await expect.poll(async () => Math.abs((await head.boundingBox())!.width - width - 60)).toBeLessThan(3);

      await activate(page, 1, 1);
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+End' : 'Control+End');
      await expect.poll(async () => (await activePos(page)).ri).toBe(39);
      await expect
        .poll(async () => {
          const g = (await viewport(page).boundingBox())!;
          const a = await page.locator('.cg-cell-active').boundingBox();
          return !!a && a.y >= g.y && a.y + a.height <= g.y + g.height + 1 && a.x + a.width <= g.x + g.width + 1;
        })
        .toBe(true);
    });
  }

  test('ctrl and the wheel zoom the sheet and not the page', async ({ page }) => {
    const c = await centre(cell(page, 1, 1));
    await page.mouse.move(c.x, c.y);
    const prevented = await viewport(page).evaluate((el) => {
      const e = new WheelEvent('wheel', { ctrlKey: true, deltaY: -100, bubbles: true, cancelable: true });
      el.dispatchEvent(e);
      return e.defaultPrevented;
    });
    expect(prevented).toBe(true);
    await expect(reset(page)).toHaveText('111%');
    await reset(page).click();
    await expect(reset(page)).toHaveText('100%');
  });

  test('a menu opens at the pointer', async ({ page }) => {
    await zoomTo(page, 150);
    const c = await centre(cell(page, 0, 1));
    await page.mouse.click(c.x, c.y, { button: 'right' });
    const box = (await page.locator('.cg-popover').first().boundingBox())!;
    expect(Math.abs(box.x - c.x)).toBeLessThan(3);
  });
});

test('a million rows stay in place and reach the end at 200%', async ({ page }) => {
  await openDemo(page, 'million');
  const first = async () => Number(await viewport(page).evaluate((el) => {
    const top = el.getBoundingClientRect().top + (el.querySelector('.cg-header') as HTMLElement).getBoundingClientRect().height;
    const row = [...el.querySelectorAll('.cg-body .cg-row[data-ri]')].find((r) => r.getBoundingClientRect().bottom > top + 1);
    return row?.getAttribute('data-ri');
  }));
  await viewport(page).evaluate((el) => (el.scrollTop = el.scrollHeight / 2));
  await page.waitForTimeout(300);
  const before = await first();
  expect(before).toBeGreaterThan(400_000);
  await zoomTo(page, 200);
  await expect.poll(async () => Math.abs((await first()) - before)).toBeLessThan(20);
  await viewport(page).evaluate((el) => (el.scrollTop = 1e9));
  await expect(page.locator('.cg-body .cg-row[data-ri="999999"]').first()).toBeVisible();
  const view = (await viewport(page).boundingBox())!;
  const head = (await page.locator('.cg-header').first().boundingBox())!;
  expect(Math.abs(head.y - view.y)).toBeLessThan(4);
});

test('the custom element zooms, and reaches the last of a million rows', async ({ page }) => {
  const bundle = path.join(process.cwd(), 'packages/web-components/dist/cobalt-grid.bundle.js');
  await page.route('**/wc/**', (route) =>
    route.request().url().endsWith('.js')
      ? route.fulfill({ body: readFileSync(bundle), contentType: 'text/javascript' })
      : route.fulfill({
          contentType: 'text/html',
          body: `<!doctype html><body><cobalt-grid height="300px" zoom="2" zoom-control></cobalt-grid><script type="module">
            import './cobalt-grid.bundle.js';
            const g = document.querySelector('cobalt-grid');
            g.columns = [{ key: 'id', title: 'ID', dataType: 'number' }, { key: 'b', title: 'B' }];
            g.rows = Array.from({ length: 1000000 }, (_, i) => ({ id: i, b: 'x' }));
            window.__ready = true;
          </script>`,
        })
  );
  await page.goto('/wc/index.html');
  await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
  const row = page.locator(`cobalt-grid ${S.body} ${S.row}[data-ri="0"]`);
  await expect.poll(async () => (await row.boundingBox())?.height).toBeCloseTo(72, 0);
  await page.locator(`cobalt-grid ${S.viewport}`).evaluate((el) => (el.scrollTop = 1e9));
  const last = page.locator(`cobalt-grid ${S.body} ${S.row}[data-ri="999999"]`);
  await expect(last).toBeVisible();
  const view = (await page.locator(`cobalt-grid ${S.viewport}`).boundingBox())!;
  const box = (await last.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(view.y + view.height + 2);

  const head = page.locator(`cobalt-grid ${S.headerRow}:first-child [data-col-key="id"]`);
  const before = (await head.boundingBox())!.width;
  const grip = await centre(head.locator(S.resizer));
  await mouseDrag(page, grip, { x: grip.x + 50, y: grip.y });
  await expect.poll(async () => Math.abs((await head.boundingBox())!.width - before - 50)).toBeLessThan(3);
});
