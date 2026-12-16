import { expect, type Locator, type Page } from '@playwright/test';

/** Hash route of every demo page, in the order the sidebar lists them. */
export const DEMO_ROUTES = [
  '',
  'trading',
  'million',
  'server',
  'spreadsheet',
  'import-export',
  'pivot',
  'pivot-panel',
  'tree',
  'multiview',
  'themes',
  'theme-builder',
  'workbook',
  'ai',
  'server-edit',
  'totals',
  'wrap',
  'rows',
  'rtl',
  'columns',
  'editing',
  'records',
  'mail',
  'touch',
] as const;

/** Open a demo and wait for its first grid to paint a data row. */
export async function openDemo(page: Page, id = ''): Promise<void> {
  await page.goto(`/#/${id}`);
  await page.locator('.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri]').first().waitFor({ timeout: 90_000 });
}

/** The scrolling element of the first grid on the page. */
export const viewport = (page: Page): Locator => page.locator('.cg-viewport').first();

/** A body cell by row index and column index (the indexes the grid writes to data-ri and data-ci). */
export const cell = (page: Page, ri: number, ci: number): Locator =>
  page.locator(`.cg-viewport .cg-body .cg-row[data-ri="${ri}"] [data-ci="${ci}"]`).first();

/** A column header cell by column key. */
export const header = (page: Page, key: string): Locator => page.locator(`.cg-header-cell[data-col-key="${key}"]`).first();

/** Row indexes currently in the DOM, ascending. */
export async function renderedRows(page: Page): Promise<number[]> {
  const raw = await page
    .locator('.cg-viewport .cg-body .cg-row[data-ri]')
    .evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-ri'))));
  return raw.sort((a, b) => a - b);
}

/** Set the scroll position of the first grid and wait for the renderer to catch up (it renders on a frame). */
export async function scrollGrid(page: Page, pos: { top?: number; left?: number }): Promise<void> {
  await viewport(page).evaluate((el, p) => {
    if (p.top !== undefined) el.scrollTop = p.top;
    if (p.left !== undefined) el.scrollLeft = p.left;
  }, pos);
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
}

/** Click a cell so it becomes the active cell and the grid has focus. */
export async function activate(page: Page, ri: number, ci: number): Promise<Locator> {
  const c = cell(page, ri, ci);
  await c.click();
  await expect(c).toHaveClass(/cg-cell-active/);
  return c;
}

/** Text of a body cell. */
export async function textOf(page: Page, ri: number, ci: number): Promise<string> {
  return ((await cell(page, ri, ci).innerText()) ?? '').trim();
}

/** Row and column index of the active cell. */
export async function activePos(page: Page): Promise<{ ri: number; ci: number }> {
  return page.locator('.cg-viewport .cg-cell-active').first().evaluate((el) => ({
    ri: Number(el.closest('[data-ri]')?.getAttribute('data-ri')),
    ci: Number(el.getAttribute('data-ci')),
  }));
}

/** Drag from one element to another with real mouse events in small steps. */
export async function mouseDrag(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
  steps = 12
): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps });
  await page.mouse.up();
}

/** Centre of a locator's box, failing the test if it is not laid out. */
export async function centre(loc: Locator): Promise<{ x: number; y: number }> {
  const box = await loc.boundingBox();
  if (!box) throw new Error('element has no box');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/**
 * Fire a paste event at the grid with the given plain text. The clipboard data is attached by hand because
 * Firefox ignores the clipboardData option of the ClipboardEvent constructor.
 */
export async function pasteText(page: Page, text: string): Promise<void> {
  await viewport(page).evaluate((el, value) => {
    const dt = new DataTransfer();
    dt.setData('text/plain', value);
    const ev = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'clipboardData', { value: dt });
    el.dispatchEvent(ev);
  }, text);
}
