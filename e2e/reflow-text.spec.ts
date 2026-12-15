import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { serveElementPage } from './element-fixture';

/**
 * WCAG 2.2 criteria 1.4.10 Reflow, 1.4.12 Text Spacing and 1.4.4 Resize Text, for the React grid and the <cobalt-grid> element.
 * The element needs its bundle: npm run build:packages
 *
 * What the grid does and does not promise:
 * - Reflow: at 320 CSS pixels wide the page does not scroll sideways. The rows scroll inside the grid, which is allowed for a data table.
 *   With the side bar open, the 280 pixel panel and the 36 pixel strip leave the rows about 1 pixel, so the bar is closed to use the rows.
 * - Text spacing: row heights and the header are fixed, but a row of 24 pixels or more holds the text at line height 1.5. Text that is
 *   wider than its column is cut with an ellipsis, and spacing makes more of it wider. Width is set by the app, and the full text stays
 *   in the DOM, in the header's `title` and in the accessible name.
 * - Resize text: sizes are in pixels, not rem, so a larger root font size changes nothing. Browser zoom works, which is what 1.4.4 asks for,
 *   and an app that wants larger text sets `--cg-font-size` and a taller `rowHeight`.
 */
const ELEMENT_PAGE = path.join(process.cwd(), 'e2e/fixtures/element-a11y.html');

const targets = {
  react: async (page: Page, query = '') => {
    await page.goto(`/e2e-a11y.html${query}`);
    await page.locator('.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri="0"]').waitFor();
  },
  element: async (page: Page, query = '') => {
    await serveElementPage(page, '**/wc/**', readFileSync(ELEMENT_PAGE));
    await page.goto(`/wc/index.html${query}`);
    await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
    await page.locator('cobalt-grid .cg-body .cg-row[data-ri="0"]').waitFor();
  },
};

/** The WCAG text spacing override, as the bookmarklet applies it. A shadow root gets it as a sheet of its own, as a user agent style would. */
const SPACING = '*{line-height:1.5 !important;letter-spacing:0.12em !important;word-spacing:0.16em !important} p{margin-bottom:2em !important}';

async function applySpacing(page: Page): Promise<void> {
  await page.evaluate((css) => {
    const style = document.createElement('style');
    style.textContent = css;
    document.head.append(style);
    for (const host of Array.from(document.querySelectorAll('*'))) {
      if (!host.shadowRoot) continue;
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      host.shadowRoot.adoptedStyleSheets = [...host.shadowRoot.adoptedStyleSheets, sheet];
    }
  }, SPACING);
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
}

/** Runs in the page: every element of the selectors, shadow roots included, as measurements. */
const MEASURE = `
(selectors) => {
  const find = (root, sel) => {
    const found = Array.from(root.querySelectorAll(sel));
    for (const host of Array.from(root.querySelectorAll('*'))) if (host.shadowRoot) found.push(...find(host.shadowRoot, sel));
    return found;
  };
  return selectors.flatMap((sel) =>
    find(document, sel).map((e) => {
      const cs = getComputedStyle(e);
      const r = e.getBoundingClientRect();
      // How far the element reaches past the cell or header cell that holds it, which clips what reaches out
      const holder = e.closest('.cg-cell, .cg-header-cell');
      const h = holder ? holder.getBoundingClientRect() : r;
      return { out: Math.max(0, h.top - r.top, r.bottom - h.bottom), sel, text: (e.textContent || '').trim().slice(0, 40), sw: e.scrollWidth, cw: e.clientWidth, sh: e.scrollHeight, ch: e.clientHeight, left: r.left, right: r.right, width: r.width, fontSize: cs.fontSize, textOverflow: cs.textOverflow, overflowX: cs.overflowX, title: e.getAttribute('title') };
    })
  );
}`;
type Box = { out: number; sel: string; text: string; sw: number; cw: number; sh: number; ch: number; left: number; right: number; width: number; fontSize: string; textOverflow: string; overflowX: string; title: string | null };
const measure = (page: Page, selectors: string[]): Promise<Box[]> => page.evaluate(`(${MEASURE})(${JSON.stringify(selectors)})`) as Promise<Box[]>;

const docWidth = (page: Page) => page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
const settle = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

for (const [name, open] of Object.entries(targets)) {
  test.describe(`reflow, ${name}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 700 });
    });

    test('at 320 CSS pixels the page does not scroll sideways and the rows scroll inside the grid', async ({ page }) => {
      await open(page, '?fluid');
      const doc = await docWidth(page);
      expect(doc.scroll).toBeLessThanOrEqual(doc.client);
      const [viewport] = await measure(page, ['.cg-viewport']);
      expect(viewport.right).toBeLessThanOrEqual(320);
      // The grid keeps all its columns and scrolls them inside itself
      expect(viewport.sw).toBeGreaterThan(viewport.cw * 2);
    });

    test('the toolbar stays inside the 320 pixel screen', async ({ page }) => {
      await open(page, '?fluid');
      const controls = await measure(page, ['[role="toolbar"] button', '[role="toolbar"] input', '[role="toolbar"] select']);
      expect(controls.length).toBeGreaterThan(0);
      for (const c of controls) {
        expect(c.left, `${c.sel} ${c.text}`).toBeGreaterThanOrEqual(0);
        expect(c.right, `${c.sel} ${c.text}`).toBeLessThanOrEqual(320);
      }
      const doc = await docWidth(page);
      expect(doc.scroll).toBeLessThanOrEqual(doc.client);
    });

    test('the column menu fits the 320 pixel screen without the page scrolling sideways', async ({ page }) => {
      await open(page, '?fluid');
      const head = page.locator('.cg-header-cell[data-col-key="name"]').first();
      await head.hover();
      await head.locator('.cg-header-menu-btn').click();
      const menu = page.locator('.cg-popover, .popover').first();
      await expect(menu).toBeVisible();
      await menu.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
      const [box] = await measure(page, ['.cg-popover, .popover']);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(320);
      const doc = await docWidth(page);
      expect(doc.scroll).toBeLessThanOrEqual(doc.client);
    });

    test('the side bar opens and closes inside the 320 pixel screen without the page scrolling sideways', async ({ page }) => {
      await open(page, '?fluid');
      const tab = page.locator('.cg-sidebar-strip button, .cg-sb-tab').first();
      await tab.click();
      const panel = page.locator('.cg-sidebar-panel, .cg-sb-panel').first();
      await expect(panel).toBeVisible();
      const [box] = await measure(page, ['.cg-sidebar-panel, .cg-sb-panel']);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(320);
      const doc = await docWidth(page);
      expect(doc.scroll).toBeLessThanOrEqual(doc.client);
      // The panel can be closed from the keyboard to get the rows back
      await tab.focus();
      await page.keyboard.press('Enter');
      await expect(panel).toHaveCount(0);
      const [viewport] = await measure(page, ['.cg-viewport']);
      expect(viewport.cw).toBeGreaterThan(200);
    });
  });
}

for (const [name, open] of Object.entries(targets)) {
  test.describe(`text spacing, ${name}`, () => {
    test('header titles and cell text are not clipped vertically, and what is cut sideways is cut with an ellipsis', async ({ page }) => {
      await open(page);
      const before = await measure(page, ['.cg-header-cell .cg-header-title, .cg-header-cell > span:first-child', '.cg-cell-text']);
      await applySpacing(page);
      const cells = await measure(page, ['.cg-header-cell', '.cg-cell']);
      const texts = await measure(page, ['.cg-header-cell .cg-header-title, .cg-header-cell > span:first-child', '.cg-cell-text']);
      expect(cells.length).toBeGreaterThan(10);
      expect(texts.length).toBeGreaterThan(10);
      // The spacing took effect: the text grew
      expect(texts.some((t, i) => t.sw > (before[i]?.sw ?? Infinity))).toBe(true);
      for (const box of [...cells, ...texts]) {
        expect(box.sh, `${box.sel} "${box.text}" is taller than its box`).toBeLessThanOrEqual(box.ch + 1);
        expect(box.out, `${box.sel} "${box.text}" reaches out of its cell`).toBeLessThanOrEqual(1);
      }
      // A text wider than its box is cut with an ellipsis, so the cut shows
      for (const t of texts.filter((x) => x.sw > x.cw + 1)) {
        expect(t.textOverflow, `"${t.text}" is cut without an ellipsis`).toBe('ellipsis');
      }
    });

    test('a row of 24 pixels still holds the text at line height 1.5', async ({ page }) => {
      await open(page, '?rowHeight=24');
      await applySpacing(page);
      const texts = await measure(page, ['.cg-cell-text']);
      expect(texts.length).toBeGreaterThan(10);
      for (const t of texts) {
        expect(t.sh, `"${t.text}"`).toBeLessThanOrEqual(t.ch + 1);
        expect(t.out, `"${t.text}" reaches out of its cell`).toBeLessThanOrEqual(1);
      }
      const cells = await measure(page, ['.cg-row .cg-cell']);
      for (const c of cells) expect(c.sh, `cell "${c.text}"`).toBeLessThanOrEqual(c.ch + 1);
    });
  });
}

for (const [name, open] of Object.entries(targets)) {
  test.describe(`text spacing limit, ${name}`, () => {
    test('a row of 14 pixels is the known limit: the taller line of the spacing override does not fit', async ({ page }) => {
      await open(page, '?rowHeight=14');
      await applySpacing(page);
      const texts = await measure(page, ['.cg-cell-text']);
      // Documented, not endorsed: a fixed row height set below the line height the user asked for clips the line
      expect(texts.some((t) => t.out > 1)).toBe(true);
    });
  });
}

for (const [name, open] of Object.entries(targets)) {
  test.describe(`text size, ${name}`, () => {
    test('sizes are in pixels, so a larger root font size changes nothing', async ({ page }) => {
      await open(page);
      const [before] = await measure(page, ['.cg-cell-text']);
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '32px';
      });
      await settle(page);
      const [after] = await measure(page, ['.cg-cell-text']);
      expect(before.fontSize).toBe('13px');
      expect(after.fontSize).toBe(before.fontSize);
    });

    test('text at twice the size, with a taller row, is not clipped', async ({ page }) => {
      await open(page, '?fs=26&rowHeight=64');
      const [text] = await measure(page, ['.cg-cell-text']);
      expect(text.fontSize).toBe('26px');
      const boxes = await measure(page, ['.cg-header-cell', '.cg-header-cell .cg-header-title, .cg-header-cell > span:first-child', '.cg-cell', '.cg-cell-text']);
      expect(boxes.length).toBeGreaterThan(20);
      for (const b of boxes) {
        expect(b.sh, `${b.sel} "${b.text}"`).toBeLessThanOrEqual(b.ch + 1);
        expect(b.out, `${b.sel} "${b.text}" reaches out of its cell`).toBeLessThanOrEqual(1);
      }
    });

    test('at the width browser zoom of 200 percent leaves a 1280 pixel screen, the page does not scroll sideways', async ({ page }) => {
      await page.setViewportSize({ width: 640, height: 500 });
      await open(page, '?fluid');
      const doc = await docWidth(page);
      expect(doc.scroll).toBeLessThanOrEqual(doc.client);
      const controls = await measure(page, ['[role="toolbar"] button', '[role="toolbar"] input']);
      for (const c of controls) expect(c.right).toBeLessThanOrEqual(640);
    });
  });
}
