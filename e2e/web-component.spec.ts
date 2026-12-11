import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * Runs the <cobalt-grid> bundle in a plain HTML page. The page and the bundle are served
 * by route interception, so no bundler or dev server is involved. Build the bundle first:
 *   npm run build:packages
 */
const root = process.cwd();
const BUNDLE = path.join(root, 'packages/web-components/dist/cobalt-grid.bundle.js');
const PAGE = path.join(root, 'e2e/fixtures/web-component.html');

async function openPlain(page: Page, query = ''): Promise<void> {
  await page.route('**/wc/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/cobalt-grid.bundle.js')) {
      await route.fulfill({ body: readFileSync(BUNDLE), contentType: 'text/javascript' });
    } else {
      await route.fulfill({ body: readFileSync(PAGE), contentType: 'text/html' });
    }
  });
  await page.goto(`/wc/index.html${query}`);
  await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
  await page.locator('cobalt-grid .body .row[data-ri]').first().waitFor();
}

const viewport = (page: Page): Locator => page.locator('cobalt-grid .viewport');
const cell = (page: Page, ri: number, ci: number): Locator =>
  page.locator(`cobalt-grid .row[data-ri="${ri}"] .cell[data-ci="${ci}"]`);
const rowIndexes = (page: Page): Promise<number[]> =>
  page.locator('cobalt-grid .body .row[data-ri]').evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-ri'))).sort((a, b) => a - b));
const header = (page: Page, key: string): Locator => page.locator(`cobalt-grid .hrow:first-child [data-col-key="${key}"]`);

async function scrollTo(page: Page, pos: { top?: number; left?: number }): Promise<void> {
  await viewport(page).evaluate((el, p) => {
    if (p.top !== undefined) el.scrollTop = p.top;
    if (p.left !== undefined) el.scrollLeft = p.left;
  }, pos);
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
}

test.describe('custom element in a plain HTML page', () => {
  test.beforeEach(({ browserName }) => {
    test.skip(browserName !== 'chromium', 'The bundle checks run in Chromium');
  });

  test('registers, renders and keeps the DOM small for 100,000 rows', async ({ page }) => {
    await openPlain(page);
    const idx = await rowIndexes(page);
    expect(idx[0]).toBe(0);
    expect(idx.length).toBeLessThan(40);
    await expect(page.locator('cobalt-grid [role="grid"]')).toHaveAttribute('aria-rowcount', '100001');
    await expect(cell(page, 0, 1)).toHaveText('Item 1');

    const before = await page.locator('cobalt-grid .body .row').elementHandles();
    await scrollTo(page, { top: 36 * 60_000 });
    const idx2 = await rowIndexes(page);
    expect(idx2[0]).toBeGreaterThan(59_900);
    expect(idx2.length).toBeLessThan(40);
    await expect(cell(page, 60_010, 1)).toHaveText('Item 60011');
    expect(await page.locator('cobalt-grid .body .row').count()).toBeLessThan(40);
    expect(before.length).toBeGreaterThan(0);
  });

  test('scrolls a million rows through a capped canvas', async ({ page }) => {
    await openPlain(page, '?rows=1000000&cols=10');
    const canvas = await page.locator('cobalt-grid .body').evaluate((el) => el.getBoundingClientRect().height);
    expect(canvas).toBe(10_000_000);
    await scrollTo(page, { top: 10_000_000 });
    const idx = await rowIndexes(page);
    expect(idx.at(-1)).toBe(999_999);
    await expect(cell(page, 999_999, 1)).toHaveText('Item 1000000');
    await scrollTo(page, { top: 5_000_000 });
    const mid = await rowIndexes(page);
    expect(mid[0]).toBeGreaterThan(400_000);
    expect(mid[0]).toBeLessThan(600_000);
  });

  test('virtualises columns and keeps pinned columns in place', async ({ page }) => {
    await openPlain(page);
    const keys = () =>
      page.locator('cobalt-grid .hrow:first-child [role="columnheader"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-col-key')));
    const first = await keys();
    expect(first.length).toBeLessThan(25);
    expect(first).toContain('id');
    expect(first).toContain('total');
    expect(first).not.toContain('x20');

    await scrollTo(page, { left: 2500 });
    const later = await keys();
    expect(later).toContain('id');
    expect(later).toContain('total');
    expect(later).not.toContain('x0');
    expect(later.some((k) => k?.startsWith('x2'))).toBe(true);

    const gridBox = await viewport(page).boundingBox();
    const idBox = await header(page, 'id').boundingBox();
    expect(Math.abs(idBox!.x - gridBox!.x)).toBeLessThan(2);
    const totalBox = await header(page, 'total').boundingBox();
    expect(Math.abs(totalBox!.x + totalBox!.width - (gridBox!.x + gridBox!.width))).toBeLessThan(20);
  });

  test('draws right to left with pinned columns, scrolling and arrow keys mirrored', async ({ page }) => {
    await openPlain(page, '?dir=rtl');
    const box = (await viewport(page).boundingBox())!;
    // The column pinned to the start sits on the right, the one pinned to the end on the left
    const id = (await header(page, 'id').boundingBox())!;
    const total = (await header(page, 'total').boundingBox())!;
    expect(Math.abs(id.x + id.width - (box.x + box.width))).toBeLessThan(20);
    expect(Math.abs(total.x - box.x)).toBeLessThan(20);
    const keys = () =>
      page.locator('cobalt-grid .hrow:first-child [role="columnheader"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-col-key')));
    expect(await keys()).toContain('name');
    expect(await keys()).not.toContain('x30');

    // Scrolling towards the end gives a negative scrollLeft
    await scrollTo(page, { left: -3500 });
    expect(await viewport(page).evaluate((el) => el.scrollLeft)).toBeLessThan(0);
    expect(await keys()).not.toContain('name');
    expect(await keys()).toContain('x30');
    const after = (await header(page, 'id').boundingBox())!;
    expect(Math.abs(after.x - id.x)).toBeLessThan(2);
    await scrollTo(page, { left: 0 });

    await cell(page, 2, 3).click();
    await expect(cell(page, 2, 3)).toHaveClass(/active/);
    await page.keyboard.press('ArrowRight');
    await expect(cell(page, 2, 2)).toHaveClass(/active/);
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(cell(page, 2, 4)).toHaveClass(/active/);
  });

  test('column menu sorts, pins and hides', async ({ page }) => {
    await openPlain(page, '?rows=2000&cols=12');
    await header(page, 'qty').hover();
    await header(page, 'qty').locator('[aria-haspopup="dialog"]').click();
    const menu = page.locator('cobalt-grid .popover');
    await expect(menu).toBeVisible();
    await menu.getByRole('menuitem', { name: 'Sort descending' }).click();
    await expect(menu).toHaveCount(0);
    await expect(header(page, 'qty')).toHaveAttribute('aria-sort', 'descending');
    await expect(cell(page, 0, 3)).toHaveText('49');

    await header(page, 'name').locator('[aria-haspopup="dialog"]').click();
    await page.locator('cobalt-grid .popover').getByRole('menuitem', { name: 'Pin right' }).click();
    await expect(page.locator('cobalt-grid .hrow:first-child .pr [data-col-key="name"]')).toHaveCount(1);

    await header(page, 'status').locator('[aria-haspopup="dialog"]').click();
    await page.locator('cobalt-grid .popover').getByRole('menuitem', { name: 'Hide column' }).click();
    await expect(header(page, 'status')).toHaveCount(0);
  });

  test('set filter and condition filter narrow the rows', async ({ page }) => {
    await openPlain(page, '?rows=3000&cols=8');
    await header(page, 'status').locator('[aria-haspopup="dialog"]').click();
    const popover = page.locator('cobalt-grid .popover');
    await expect(popover.getByRole('tab', { name: 'Values' })).toHaveAttribute('aria-selected', 'true');
    await popover.locator('.list label', { hasText: 'Done' }).locator('input').uncheck();
    await popover.locator('.list label', { hasText: 'Held' }).locator('input').uncheck();
    await expect(page.locator('cobalt-grid .status')).toContainText('1,000 / 3,000');
    await expect(cell(page, 0, 2)).toHaveText('Open');
    await page.keyboard.press('Escape');

    await header(page, 'qty').locator('[aria-haspopup="dialog"]').click();
    const pop2 = page.locator('cobalt-grid .popover');
    await pop2.getByRole('combobox').selectOption('gt');
    await pop2.getByPlaceholder('Filter').fill('40');
    await expect(page.locator('cobalt-grid .status')).toContainText('/ 3,000');
    const rows = await page.evaluate(() => (window as unknown as { grid: { gridEngine: { getState(): { filteredRowCount: number } } } }).grid.gridEngine.getState().filteredRowCount);
    expect(rows).toBeLessThan(1000);
    expect(rows).toBeGreaterThan(0);
  });

  test('floating filters take quick operators', async ({ page }) => {
    await openPlain(page, '?rows=1000&cols=8');
    await page.getByLabel('Filter Qty').fill('>=45');
    const count = () =>
      page.evaluate(() => (window as unknown as { grid: { gridEngine: { getState(): { filteredRowCount: number } } } }).grid.gridEngine.getState().filteredRowCount);
    await expect.poll(count).toBe(100);
    await page.getByLabel('Filter Name').fill('^Item 1');
    await expect.poll(count).toBeLessThan(100);
    await expect(page.getByLabel('Filter Qty')).toHaveValue('>=45');
  });

  test('pagination controls move between pages', async ({ page }) => {
    await openPlain(page, '?rows=230&cols=8');
    await page.evaluate(() => {
      const g = (window as unknown as { grid: HTMLElement }).grid;
      g.setAttribute('pagination', '');
      g.setAttribute('page-size', '50');
    });
    const pager = page.locator('cobalt-grid .pager');
    await expect(pager).toContainText('Page 1 of 5');
    await pager.getByRole('button', { name: 'Next page' }).click();
    await expect(pager).toContainText('Page 2 of 5');
    await expect(cell(page, 0, 1)).toHaveText('Item 51');
    await pager.getByRole('button', { name: 'Last page' }).click();
    await expect(pager).toContainText('Page 5 of 5');
    await expect(cell(page, 0, 1)).toHaveText('Item 201');
    await expect(pager.getByRole('button', { name: 'Next page' })).toBeDisabled();
  });

  test('keyboard navigation extends a range and copies it', async ({ page }) => {
    await openPlain(page, '?rows=500&cols=8');
    await page.evaluate(() => {
      (window as unknown as { __copied: unknown[] }).__copied = [];
      document.getElementById('grid')!.addEventListener('cobalt-copy', (e) => (window as unknown as { __copied: unknown[] }).__copied.push((e as CustomEvent).detail));
    });
    await cell(page, 2, 1).click();
    await expect(cell(page, 2, 1)).toHaveClass(/active/);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowRight');
    await expect(cell(page, 3, 2)).toHaveClass(/active/);
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+ArrowRight');
    await expect(page.locator('cobalt-grid .cell.sel')).toHaveCount(4);
    await page.keyboard.press('ControlOrMeta+c');
    const copied = await page.evaluate(() => (window as unknown as { __copied: Array<{ text: string }> }).__copied);
    expect(copied).toHaveLength(1);
    expect(copied[0].text).toBe('open\t3\ndone\t4');

    await page.keyboard.press('ControlOrMeta+ArrowDown');
    await expect(cell(page, 499, 2)).toBeVisible();
    await expect(page.locator('cobalt-grid [role="grid"]')).toHaveAttribute('aria-activedescendant', /.+/);
  });

  test('editing by keyboard raises cobalt-cell-edit', async ({ page }) => {
    await openPlain(page, '?rows=50&cols=8');
    await page.evaluate(() => {
      const g = document.getElementById('grid') as HTMLElement & { columns: Array<{ editable?: boolean; key: string }> };
      g.setAttribute('editable', '');
      (window as unknown as { __edits: unknown[] }).__edits = [];
      g.addEventListener('cobalt-cell-edit', (e) => (window as unknown as { __edits: unknown[] }).__edits.push((e as CustomEvent).detail));
    });
    await cell(page, 1, 1).click();
    await page.keyboard.press('Enter');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Renamed');
    await page.keyboard.press('Enter');
    const edits = await page.evaluate(() => (window as unknown as { __edits: unknown[] }).__edits);
    expect(edits).toEqual([{ rowId: 2, colKey: 'name', value: 'Renamed' }]);
    await expect(cell(page, 1, 1)).toHaveText('Renamed');
  });

  test('all seven themes apply', async ({ page }) => {
    await openPlain(page, '?rows=50&cols=8');
    const bg = async (theme: string) => {
      await page.evaluate((t) => document.getElementById('grid')!.setAttribute('theme', t), theme);
      return page.locator('cobalt-grid .wrap').evaluate((el) => getComputedStyle(el).backgroundColor);
    };
    const seen = new Map<string, string>();
    for (const theme of ['obsidian', 'alpine', 'midnight', 'paper', 'liquid-glass', 'compact-terminal', 'high-contrast']) {
      seen.set(theme, await bg(theme));
    }
    expect(seen.get('alpine')).toBe('rgb(255, 255, 255)');
    expect(seen.get('paper')).toBe('rgb(251, 249, 244)');
    expect(seen.get('midnight')).toBe('rgb(7, 11, 26)');
    expect(seen.get('obsidian')).toBe('rgb(11, 13, 18)');
    expect(seen.get('high-contrast')).toBe('rgb(0, 0, 0)');
    expect(new Set(seen.values()).size).toBeGreaterThanOrEqual(5);
    await page.evaluate(() => document.getElementById('grid')!.setAttribute('theme', 'compact-terminal'));
    await expect.poll(() => page.locator('cobalt-grid .row').first().evaluate((el) => el.getBoundingClientRect().height)).toBe(28);
  });

  test('existing table hydration still works in the bundle', async ({ page }) => {
    await page.route('**/wc/**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('/cobalt-grid.bundle.js')) {
        await route.fulfill({ body: readFileSync(BUNDLE), contentType: 'text/javascript' });
      } else {
        await route.fulfill({
          contentType: 'text/html',
          body: `<!doctype html><body><cobalt-grid theme="alpine" height="200px"><table><thead><tr><th data-key="p">Product</th><th data-key="n" data-type="number">N</th></tr></thead><tbody><tr data-id="a"><td>Alpha</td><td>3</td></tr><tr data-id="b"><td>Beta</td><td>9</td></tr></tbody></table></cobalt-grid><script type="module" src="./cobalt-grid.bundle.js"></script></body>`,
        });
      }
    });
    await page.goto('/wc/table.html');
    await expect(page.locator('cobalt-grid .cell', { hasText: 'Alpha' })).toBeVisible();
    await page.locator('cobalt-grid [role="columnheader"]', { hasText: 'N' }).click();
    await page.locator('cobalt-grid [role="columnheader"]', { hasText: 'N' }).click();
    await expect(page.locator('cobalt-grid .row[data-ri="0"]')).toContainText('Beta');
  });
});
