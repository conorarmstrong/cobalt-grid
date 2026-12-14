import { expect, test, type Page } from '@playwright/test';

// A grid grouped two levels deep, with sticky group rows and sticky totals. Scrolling a cell into view must leave it clear of both
// stacks, which are drawn over the rows and take no room of their own.

async function open(page: Page): Promise<void> {
  await page.goto('/e2e-sticky.html');
  await page.locator('.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri="0"]').waitFor();
}

const scrollTop = (page: Page, top: number) =>
  page.evaluate(
    (t) =>
      new Promise<void>((resolve) => {
        document.querySelector<HTMLElement>('.cg-viewport')!.scrollTop = t;
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
    top
  );

/** Scroll the row into view with the grid's own call, then say where it ended up between the two sticky stacks. */
async function reveal(page: Page, ri: number) {
  await page.evaluate((r) => (window as unknown as { __api: { current: { scrollToCell(r: number, c: number): void } } }).__api.current.scrollToCell(r, 0), ri);
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  return page.evaluate((r) => {
    const rowEl = document.querySelector<HTMLElement>(`.cg-body .cg-row[data-ri="${r}"]`);
    const sticky = document.querySelector<HTMLElement>('.cg-sticky-groups');
    const totals = document.querySelector<HTMLElement>('.cg-sticky-totals');
    const vp = document.querySelector<HTMLElement>('.cg-viewport')!.getBoundingClientRect();
    const rect = rowEl?.getBoundingClientRect();
    const floor = Math.max(...Array.from(sticky?.children ?? [], (c) => c.getBoundingClientRect().bottom), 0);
    const ceil = Math.min(...Array.from(totals?.children ?? [], (c) => c.getBoundingClientRect().top), vp.bottom);
    return { found: !!rect, top: rect?.top ?? 0, bottom: rect?.bottom ?? 0, floor, ceil, stack: sticky?.children.length ?? 0, foot: totals?.children.length ?? 0 };
  }, ri);
}

test.describe('scrolling a cell into view with sticky groups and totals', () => {
  test('a row hidden under two sticky group rows is brought clear of them', async ({ page }) => {
    await open(page);
    await scrollTop(page, 600);
    // The rows at the top of the view are under the two sticky group rows
    const hidden = await page.evaluate(() => {
      const sticky = document.querySelector<HTMLElement>('.cg-sticky-groups')!;
      const floor = Math.max(...Array.from(sticky.children, (c) => c.getBoundingClientRect().bottom));
      const rows = Array.from(document.querySelectorAll<HTMLElement>('.cg-body .cg-row[data-ri]'));
      const head = document.querySelector<HTMLElement>('.cg-header')!.getBoundingClientRect().bottom;
      const under = rows.find((r) => r.getBoundingClientRect().top >= head - 1 && r.getBoundingClientRect().bottom <= floor + 1);
      return { ri: under ? Number(under.dataset.ri) : -1, stack: sticky.children.length };
    });
    expect(hidden.stack).toBe(2);
    expect(hidden.ri).toBeGreaterThanOrEqual(0);
    const r = await reveal(page, hidden.ri);
    expect(r.found).toBe(true);
    expect(r.top).toBeGreaterThanOrEqual(r.floor - 0.5);
    expect(r.bottom).toBeLessThanOrEqual(r.ceil + 0.5);
  });

  test('a row hidden under the sticky totals is brought clear of them', async ({ page }) => {
    await open(page);
    await scrollTop(page, 600);
    const hidden = await page.evaluate(() => {
      const totals = document.querySelector<HTMLElement>('.cg-sticky-totals')!;
      const ceil = Math.min(...Array.from(totals.children, (c) => c.getBoundingClientRect().top));
      const rows = Array.from(document.querySelectorAll<HTMLElement>('.cg-body .cg-row[data-ri]'));
      const under = rows.find((r) => r.getBoundingClientRect().top >= ceil - 1);
      return { ri: under ? Number(under.dataset.ri) : -1, foot: totals.children.length };
    });
    expect(hidden.foot).toBeGreaterThan(0);
    expect(hidden.ri).toBeGreaterThanOrEqual(0);
    const r = await reveal(page, hidden.ri);
    expect(r.found).toBe(true);
    expect(r.top).toBeGreaterThanOrEqual(r.floor - 0.5);
    expect(r.bottom).toBeLessThanOrEqual(r.ceil + 0.5);
  });

  test('scrollToRow at the start puts the row just under the sticky group rows', async ({ page }) => {
    await open(page);
    await scrollTop(page, 600);
    await page.evaluate(() => (window as unknown as { __api: { current: { scrollToRow(r: number, a: 'start'): void } } }).__api.current.scrollToRow(90, 'start'));
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const r = await page.evaluate(() => {
      const rowEl = document.querySelector<HTMLElement>('.cg-body .cg-row[data-ri="90"]')!.getBoundingClientRect();
      const floor = Math.max(...Array.from(document.querySelector('.cg-sticky-groups')!.children, (c) => c.getBoundingClientRect().bottom));
      return { top: rowEl.top, floor };
    });
    expect(r.top).toBeGreaterThanOrEqual(r.floor - 0.5);
  });
});
