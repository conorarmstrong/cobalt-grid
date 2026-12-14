import { expect, test, type Page } from '@playwright/test';
import { header } from './helpers';

async function open(page: Page, query = ''): Promise<void> {
  await page.goto(`/e2e-columns.html${query}`);
  await page.locator('.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri]').first().waitFor({ timeout: 90_000 });
}

test.describe('column header sizing', () => {
  test('headerHeight auto grows the row for wrapped and vertical labels', async ({ page }) => {
    await open(page);
    // The measuring code loads on demand, so the header grows once it has arrived
    await expect.poll(async () => (await header(page, 'name').boundingBox())!.height).toBeGreaterThan(50);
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

  // No browser gives a key event during a native drag, and Playwright cannot press Escape in one: a drag that is let go is a drop.
  // What every browser does give is a drop event when the page has taken the drag, and none when Escape ended it.
  test('the page takes a header held outside the grid, and a drop is told from a cancel', async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      (window as unknown as { __drops: number }).__drops = 0;
      document.addEventListener('drop', () => (window as unknown as { __drops: number }).__drops++);
    });
    await header(page, 'note').dragTo(page.locator('#outside'));
    await expect(page.locator('.cg-header-cell[data-col-key="note"]')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __drops: number }).__drops)).toBe(1);
  });

  test('a drag that ends with no drop after the page took it does not hide the column', async ({ page }) => {
    await open(page);
    const taken = await page.evaluate(() => {
      const head = document.querySelector('.cg-header-cell[data-col-key="note"]')!;
      const out = document.querySelector('#outside')!;
      const fire = (t: Element, type: string, x: number, y: number) => {
        // A real header drag carries its column type, which is how the page tells it from a file or text
        const dataTransfer = new DataTransfer();
        dataTransfer.setData('application/x-cg-column', 'note');
        const e = new DragEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer });
        t.dispatchEvent(e);
        return e.defaultPrevented;
      };
      const h = head.getBoundingClientRect();
      const o = out.getBoundingClientRect();
      fire(head, 'dragstart', h.x + 5, h.y + 5);
      const over = fire(out, 'dragover', o.x + 20, o.y + 10);
      fire(head, 'dragend', o.x + 20, o.y + 10);
      return over;
    });
    expect(taken).toBe(true);
    await expect(header(page, 'note')).toHaveCount(1);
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
