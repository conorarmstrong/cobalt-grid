import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { serveElementPage } from './element-fixture';

/**
 * WCAG 2.2 criterion 2.4.11, Focus Not Obscured (Minimum): moving the active cell with the arrow keys never leaves it hidden behind a
 * pinned column. The grid has two pinned columns on the left, one on the right and twelve between, in a viewport that shows five of them.
 * The element needs its bundle: npm run build:packages
 */
const ELEMENT_PAGE = path.join(process.cwd(), 'e2e/fixtures/element-a11y.html');

const targets = {
  react: async (page: Page) => {
    await page.goto('/e2e-a11y.html');
    await page.locator('.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri="0"]').waitFor();
  },
  element: async (page: Page) => {
    await serveElementPage(page, '**/wc/**', readFileSync(ELEMENT_PAGE));
    await page.goto('/wc/index.html');
    await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
    await page.locator('cobalt-grid .cg-body .cg-row[data-ri="0"]').waitFor();
  },
};

/** Where the active cell sits against the pinned columns, from the rects of the real elements. */
async function clearance(page: Page) {
  return page.evaluate(() => {
    const find = (root: ParentNode, sel: string): HTMLElement[] => {
      const found = Array.from(root.querySelectorAll<HTMLElement>(sel));
      for (const host of Array.from(root.querySelectorAll('*'))) if (host.shadowRoot) found.push(...find(host.shadowRoot, sel));
      return found;
    };
    const active = find(document, '.cg-cell-active')[0];
    if (!active) return null;
    const row = active.closest<HTMLElement>('.cg-row')!;
    const rect = active.getBoundingClientRect();
    const pinned = (cls: string) => Array.from(row.querySelectorAll<HTMLElement>(`.${cls}`)).map((e) => e.getBoundingClientRect());
    const leftEdge = Math.max(...pinned('cg-pinned-left').map((r) => r.right));
    const rightEdge = Math.min(...pinned('cg-pinned-right').map((r) => r.left));
    const viewport = row.closest<HTMLElement>('.cg-viewport')!.getBoundingClientRect();
    const isPinned = active.classList.contains('cg-pinned-left') || active.classList.contains('cg-pinned-right');
    return { ci: Number(active.getAttribute('data-ci')), left: rect.left, right: rect.right, leftEdge, rightEdge, vpLeft: viewport.left, vpRight: viewport.right, isPinned };
  });
}

const settle = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

for (const [name, open] of Object.entries(targets)) {
  test.describe(`focus not obscured by pinned columns, ${name}`, () => {
    test('arrowing right across the centre columns keeps the active cell clear of both pinned areas', async ({ page }) => {
      await open(page);
      // Start on the first centre column of the first row, then walk to the last column and back
      await page.locator('.cg-row[data-ri="0"] .cg-cell[data-ci="2"]').first().click();
      await expect(page.locator('.cg-cell-active').first()).toBeVisible();
      const seen: number[] = [];
      let farthest = 0;
      for (let step = 0; step < 14; step++) {
        await settle(page);
        const c = await clearance(page);
        expect(c, `step ${step}`).not.toBeNull();
        if (!c!.isPinned) {
          expect(c!.left, `step ${step}: the cell starts before the left pinned area ends`).toBeGreaterThanOrEqual(c!.leftEdge - 1);
          expect(c!.right, `step ${step}: the cell ends after the right pinned area starts`).toBeLessThanOrEqual(c!.rightEdge + 1);
        }
        expect(c!.left).toBeGreaterThanOrEqual(c!.vpLeft - 1);
        expect(c!.right).toBeLessThanOrEqual(c!.vpRight + 1);
        seen.push(Math.round(c!.left));
        farthest = Math.max(farthest, c!.ci);
        await page.keyboard.press('ArrowRight');
      }
      // The view did move: the cell did not stay in one place
      expect(new Set(seen).size).toBeGreaterThan(1);
      // And it went all the way to the last column between the pinned areas
      expect(farthest).toBeGreaterThanOrEqual(13);
    });

    test('arrowing left back across the centre columns keeps the active cell clear too', async ({ page }) => {
      await open(page);
      await page.locator('.cg-row[data-ri="0"] .cg-cell[data-ci="2"]').first().click();
      for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowRight');
      await settle(page);
      for (let step = 0; step < 12; step++) {
        await settle(page);
        const c = await clearance(page);
        expect(c, `step ${step}`).not.toBeNull();
        if (!c!.isPinned) {
          expect(c!.left, `step ${step}: left`).toBeGreaterThanOrEqual(c!.leftEdge - 1);
          expect(c!.right, `step ${step}: right`).toBeLessThanOrEqual(c!.rightEdge + 1);
        }
        await page.keyboard.press('ArrowLeft');
      }
    });
  });
}
