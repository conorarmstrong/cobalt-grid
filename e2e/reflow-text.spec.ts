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
 *   A side bar in a grid narrower than 520 pixels puts its panel over the rows, so the strip and a margin of rows stay in view.
 * - Text spacing: row heights are fixed, but a row of 24 pixels or more holds the text at line height 1.5. Cell text that is wider than
 *   its column is cut with an ellipsis, and spacing makes more of it wider. Width is set by the app, and the full text stays in the DOM
 *   and in the accessible name. A header title takes two lines while the spacing applies, and the header row grows to hold them.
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

/** Runs in the page: each header title with whether all of its text shows, shadow roots included. */
const TITLES = `
() => {
  const find = (root) => {
    const found = Array.from(root.querySelectorAll('.cg-header-cell:not(.cg-header-band) .cg-header-label'));
    for (const host of Array.from(root.querySelectorAll('*'))) if (host.shadowRoot) found.push(...find(host.shadowRoot));
    return found;
  };
  return find(document).map((e) => {
    const range = document.createRange();
    range.selectNodeContents(e);
    const r = e.getBoundingClientRect();
    const shows = Array.from(range.getClientRects()).every((q) => q.bottom <= r.bottom + 1 && q.right <= r.right + 1 && q.left >= r.left - 1);
    const cell = e.closest('.cg-header-cell').getBoundingClientRect();
    return { lines: Math.round(r.height / (parseFloat(getComputedStyle(e).lineHeight) || r.height)), text: (e.textContent || '').trim(), shows: shows && e.scrollWidth <= e.clientWidth + 1, inCell: r.top >= cell.top - 1 && r.bottom <= cell.bottom + 1 };
  });
}`;
type Title = { lines: number; text: string; shows: boolean; inCell: boolean };
const titles = (page: Page): Promise<Title[]> => page.evaluate(`(${TITLES})()`) as Promise<Title[]>;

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

    test('with the side bar open at 320 pixels the panel overlays the rows, which keep their width, and Escape and the close button shut it', async ({ page }) => {
      await open(page, '?fluid');
      const [shut] = await measure(page, ['.cg-viewport']);
      const tab = page.locator('.cg-sidebar-strip button, .cg-sb-tab').first();
      await tab.click();
      const panel = page.locator('.cg-sidebar-panel, .cg-sb-panel').first();
      await expect(panel).toBeVisible();
      const [opened] = await measure(page, ['.cg-viewport']);
      const [box] = await measure(page, ['.cg-sidebar-panel, .cg-sb-panel']);
      // The rows keep the width they had, and the panel leaves the strip and some rows in view
      expect(opened.cw).toBe(shut.cw);
      expect(opened.cw).toBeGreaterThan(200);
      const [strip] = await measure(page, ['.cg-sidebar-strip, .cg-sb-strip']);
      const panelWidth = box.right - box.left;
      expect(panelWidth).toBeGreaterThan(150);
      expect(panelWidth).toBeLessThanOrEqual(320 - strip.width - 40);
      // The panel sits against the strip, over the rows, and the strip stays in view
      expect(strip.left).toBeGreaterThanOrEqual(0);
      expect(strip.right).toBeLessThanOrEqual(320);
      expect(Math.abs(box.right - strip.left)).toBeLessThanOrEqual(2);
      // The close button is in the panel head and works
      const close = panel.locator('.cg-sidebar-head button, .cg-sb-head button');
      await expect(close).toBeVisible();
      await close.click();
      await expect(panel).toHaveCount(0);
      // Escape from inside the panel shuts it and puts the focus back on the tab
      await tab.click();
      await expect(panel).toBeVisible();
      await panel.locator('button').first().focus();
      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);
      await expect(tab).toBeFocused();
    });
  });
}

for (const [name, open] of Object.entries(targets)) {
  test.describe(`side bar on a wide grid, ${name}`, () => {
    test('a grid of 1000 pixels keeps the panel beside the rows, which give up its width', async ({ page }) => {
      await page.setViewportSize({ width: 1000, height: 700 });
      await open(page, '?fluid');
      const [shut] = await measure(page, ['.cg-viewport']);
      await page.locator('.cg-sidebar-strip button, .cg-sb-tab').first().click();
      await expect(page.locator('.cg-sidebar-panel, .cg-sb-panel').first()).toBeVisible();
      const [opened] = await measure(page, ['.cg-viewport']);
      const [box] = await measure(page, ['.cg-sidebar-panel, .cg-sb-panel']);
      expect(opened.cw).toBeLessThan(shut.cw - 200);
      expect(box.left).toBeGreaterThanOrEqual(opened.right - 1);
    });

    test('a grid in a 400 pixel box on a wide screen overlays the panel too, since the grid decides and not the screen', async ({ page }) => {
      await page.setViewportSize({ width: 1000, height: 700 });
      await open(page, '?fluid');
      await page.evaluate(() => {
        const host = document.querySelector('.cg-root') ?? document.querySelector('cobalt-grid');
        const box = host?.closest('cobalt-grid') ?? host;
        if (box) (box as HTMLElement).style.cssText += ';display:block;width:400px;max-width:400px';
      });
      await settle(page);
      const [shut] = await measure(page, ['.cg-viewport']);
      await page.locator('.cg-sidebar-strip button, .cg-sb-tab').first().click();
      await expect(page.locator('.cg-sidebar-panel, .cg-sb-panel').first()).toBeVisible();
      const [opened] = await measure(page, ['.cg-viewport']);
      expect(opened.cw).toBe(shut.cw);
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
      // A title that needed more than two lines was cut before and is cut after, with the ellipsis of the second line. That is the known limit.
      const cutTitles = new Set((await titles(page)).filter((t) => !t.shows).map((t) => t.text));
      for (const box of [...cells, ...texts]) {
        if (cutTitles.has(box.text)) continue;
        expect(box.sh, `${box.sel} "${box.text}" is taller than its box`).toBeLessThanOrEqual(box.ch + 1);
        expect(box.out, `${box.sel} "${box.text}" reaches out of its cell`).toBeLessThanOrEqual(1);
      }
      // A text wider than its box is cut with an ellipsis, so the cut shows
      for (const t of texts.filter((x) => x.sw > x.cw + 1)) {
        expect(t.textOverflow, `"${t.text}" is cut without an ellipsis`).toBe('ellipsis');
      }
    });

    test('a header title that showed in full still shows in full under the spacing, on two lines, and the full text needs no hover', async ({ page }) => {
      await open(page);
      const before = await titles(page);
      const fitted = before.filter((t) => t.shows).map((t) => t.text);
      // The fixture has titles that fit and one that is cut with an ellipsis, so the test means something
      expect(fitted.length).toBeGreaterThan(5);
      expect(before.some((t) => !t.shows)).toBe(true);
      await applySpacing(page);
      const after = await titles(page);
      for (const text of fitted) {
        const t = after.find((x) => x.text === text)!;
        expect(t.shows, `"${text}" is cut under the spacing`).toBe(true);
        expect(t.inCell, `"${text}" reaches out of its header cell`).toBe(true);
      }
      // The spacing made some of them wrap, so the test covers the case it is about, and none takes more than two lines
      expect(after.some((t) => t.lines === 2)).toBe(true);
      expect(after.every((t) => t.lines <= 2)).toBe(true);
      expect(before.every((t) => t.lines === 1)).toBe(true);
      const [head] = await measure(page, ['.cg-header-row']);
      expect(head.ch).toBeGreaterThanOrEqual(36);
    });

    test('a header title is back to one line with an ellipsis when the spacing goes', async ({ page }) => {
      await open(page);
      const before = await titles(page);
      await applySpacing(page);
      await page.evaluate(() => {
        for (const s of Array.from(document.head.querySelectorAll('style'))) if (s.textContent?.includes('letter-spacing:0.12em')) s.remove();
        for (const host of Array.from(document.querySelectorAll('*'))) if (host.shadowRoot) host.shadowRoot.adoptedStyleSheets = host.shadowRoot.adoptedStyleSheets.slice(0, -1);
      });
      await settle(page);
      await settle(page);
      expect(await titles(page)).toEqual(before);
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
