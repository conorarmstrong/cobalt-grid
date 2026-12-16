import { readFileSync } from 'node:fs';
import { expect, test, type Page, type Route } from '@playwright/test';

// The React grid loads much of itself as lazy parts. This spec holds those parts back for two seconds and checks that
// the grid does not move when they arrive, and that each feature works afterwards.

const DELAY_MS = 2000;

// The file of every part, read from the places that declare them, so a new part is delayed with no change here.
function partFiles(): string[] {
  const sources = ['packages/react/src/components/lazyParts.ts', 'packages/react/src/components/partRegistry.ts', 'packages/core/src/internal/lazy-parts.ts', 'packages/core/src/lazy.ts'];
  const names = new Set<string>();
  for (const file of sources) {
    for (const match of readFileSync(file, 'utf8').matchAll(/import\('(?:\.\.?\/)+(?:[\w-]+\/)*([\w-]+)\.js'\)/g)) names.add(match[1]);
  }
  return [...names];
}

const partUrl = (names: string[]) => new RegExp(`/(${names.join('|')})\\.(?:tsx?|jsx?)(?:\\?.*)?$`);
const PART_URL = partUrl(partFiles());

interface Delay {
  /** Part requests held back so far. */
  count: () => number;
  /** Part requests still held back. A part that imports another asks for it only once it has arrived. */
  pending: () => number;
}

async function delayParts(page: Page): Promise<Delay> {
  let delayed = 0;
  let pending = 0;
  await page.route(PART_URL, async (route: Route) => {
    delayed += 1;
    pending += 1;
    await new Promise((resolve) => setTimeout(resolve, DELAY_MS));
    pending -= 1;
    await route.continue().catch(() => undefined);
  });
  return { count: () => delayed, pending: () => pending };
}

// Waits until no part is on its way, and none has been for a while
async function settled(page: Page, delay: Delay): Promise<void> {
  let quiet = 0;
  await expect
    .poll(
      async () => {
        quiet = delay.pending() === 0 ? quiet + 1 : 0;
        await page.waitForTimeout(100);
        return quiet;
      },
      { timeout: 60_000 }
    )
    .toBeGreaterThanOrEqual(10);
}

// Runs before the page's own scripts. It keeps every box the first grid viewport has had, and the layout shifts after the first paint.
const RECORDER = `
  window.__boxes = [];
  window.__shifts = [];
  window.__rowHeights = [];
  window.__paint = Infinity;
  const same = (a, b) => a && b && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
  const tick = () => {
    const el = document.querySelector('.cg-viewport');
    if (el) {
      const r = el.getBoundingClientRect();
      const box = { x: r.x, y: r.y, w: r.width, h: r.height };
      if (!same(box, window.__boxes[window.__boxes.length - 1])) window.__boxes.push(box);
    }
    const row = document.querySelector('.cg-body .cg-row[data-ri="0"]');
    if (row) {
      const h = row.getBoundingClientRect().height;
      if (h !== window.__rowHeights[window.__rowHeights.length - 1]) window.__rowHeights.push(h);
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if (e.name === 'first-contentful-paint') window.__paint = Math.min(window.__paint, e.startTime);
    }).observe({ type: 'paint', buffered: true });
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) window.__shifts.push({ value: e.value, at: e.startTime, recent: e.hadRecentInput });
    }).observe({ type: 'layout-shift', buffered: true });
  } catch {}
`;

interface Box { x: number; y: number; w: number; h: number }
const boxes = (page: Page) => page.evaluate(() => (window as unknown as { __boxes: Box[] }).__boxes);
const rowHeights = (page: Page) => page.evaluate(() => (window as unknown as { __rowHeights: number[] }).__rowHeights);
const shiftTotal = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __shifts: { value: number; at: number; recent: boolean }[]; __paint: number };
    return w.__shifts.filter((s) => s.at > w.__paint && !s.recent).reduce((sum, s) => sum + s.value, 0);
  });

async function open(page: Page, feature: string): Promise<Delay> {
  await page.addInitScript(RECORDER);
  const delay = await delayParts(page);
  await page.goto(`/e2e-react-parts.html?f=${feature}`);
  await page.locator('.cg-viewport').first().waitFor();
  return delay;
}

// Waits for the live body, which is the last thing to arrive, then lets any late part land
async function live(page: Page): Promise<void> {
  await page.locator('.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri]').first().waitFor({ timeout: 60_000 });
}

// Layout shifts today, by feature, in Chromium. A feature may shift no more than this: the number must only fall.
// Every feature is 0 today unless a number is given.
// The wrapped first row is measured when the live body arrives, which is a shift of about 0.037 today.
const SHIFT_LIMIT: Record<string, number> = { autoheight: 0.04 };

// How many different boxes the viewport has had by the time every part is in. One means it never moved. The side bar
// shows as a narrow strip first and takes its width when its part arrives, so the viewport narrows once. Today's value:
// it may only fall.
const BOX_LIMIT: Record<string, number> = { sidebar: 2 };

// How many different heights the first row has had by the time every part is in. The number may only fall. Only the features named here are checked. Today the first row is drawn at the row height until the live body arrives,
// and is measured when it does: that is two heights, and the grid's own box does not move because its height is fixed.
const ROW_LIMIT: Record<string, number> = { autoheight: 2 };

interface Feature {
  name: string;
  /** The grid shows the feature and it works. */
  works: (page: Page) => Promise<void>;
}

const FEATURES: Feature[] = [
  {
    name: 'toolbar',
    works: async (page) => {
      await expect(page.locator('.cg-toolbar')).toBeVisible();
      await page.getByRole('button', { name: 'Columns' }).first().click();
      // The list of columns comes from a part, which may need more than one trip
      await expect(page.locator('.cg-popover')).toBeVisible({ timeout: 30_000 });
    },
  },
  {
    name: 'pager',
    works: async (page) => {
      await expect(page.locator('.cg-page-btn[aria-current="page"]')).toHaveText('1');
      await page.getByRole('button', { name: 'Go to page 3' }).click();
      await expect(page.locator('.cg-page-btn[aria-current="page"]')).toHaveText('3');
      await expect(page.locator('.cg-viewport .cg-body .cg-row[data-ri]').first()).toContainText('Name 21');
    },
  },
  {
    name: 'statusbar',
    works: async (page) => {
      await expect(page.locator('.cg-status-bar')).toContainText('Rows: 60');
    },
  },
  {
    name: 'sidebar',
    works: async (page) => {
      await expect(page.locator('.cg-sidebar')).toBeVisible();
      await expect(page.locator('.cg-sidebar-tab').first()).toBeVisible();
    },
  },
  {
    name: 'menus',
    works: async (page) => {
      const button = page.locator('.cg-header-cell').first().locator('.cg-header-menu-btn');
      await page.locator('.cg-header-cell').first().hover();
      await expect(async () => {
        await button.click({ force: true });
        await expect(page.locator('.cg-popover')).toBeVisible({ timeout: 1500 });
      }).toPass({ timeout: 15_000 });
    },
  },
  {
    name: 'find',
    works: async (page) => {
      await page.locator('.cg-body .cg-row[data-ri="0"] [data-ci="0"]').first().click();
      await expect(async () => {
        await page.keyboard.press('ControlOrMeta+f');
        await expect(page.locator('.cg-find-input')).toBeFocused({ timeout: 1500 });
      }).toPass({ timeout: 15_000 });
      await page.locator('.cg-find-input').fill('Name 7');
      await expect(page.locator('.cg-find-count')).toContainText(/^1 of \d+/);
    },
  },
  {
    name: 'export',
    works: async (page) => {
      const download = page.waitForEvent('download');
      await page.evaluate(() => (window as unknown as { gridApi: { exportAs: (f: string, name: string) => Promise<void> } }).gridApi.exportAs('xlsx', 'parts'));
      expect((await download).suggestedFilename()).toBe('parts.xlsx');
    },
  },
  {
    name: 'rowdrag',
    works: async (page) => {
      const handle = page.locator('.cg-body .cg-row[data-ri="0"] .cg-drag-handle');
      await expect(handle).toBeVisible();
      const target = page.locator('.cg-body .cg-row[data-ri="4"]');
      const tb = (await target.boundingBox())!;
      await handle.dragTo(target, { targetPosition: { x: 40, y: tb.height - 3 } });
      await expect(page.locator('.cg-body .cg-row[data-ri="4"] [data-ci="0"]').first()).toContainText('Name 1');
    },
  },
  {
    name: 'detail',
    works: async (page) => {
      await expect(page.locator('.e2e-detail')).toHaveText('Detail of Name 2');
    },
  },
  {
    name: 'chart',
    works: async (page) => {
      await page.getByRole('button', { name: 'Chart', exact: true }).click();
      await expect(page.locator('.cg-chart-drawer, .cg-chart-stack').first()).toBeVisible({ timeout: 30_000 });
    },
  },
  {
    name: 'autoheight',
    works: async (page) => {
      // The wrapped names are taller than the 30 px row height
      const height = (await page.locator('.cg-body .cg-row[data-ri="0"]').boundingBox())!.height;
      expect(height).toBeGreaterThan(30);
    },
  },
  {
    name: 'formulabar',
    works: async (page) => {
      await expect(page.locator('.cg-formula-bar')).toBeVisible();
      await page.locator('.cg-body .cg-row[data-ri="1"] [data-ci="2"]').first().click();
      await expect(page.locator('.cg-formula-input')).toHaveValue('3');
    },
  },
];

test.describe('React parts arrive late', () => {
  for (const feature of FEATURES) {
    test(`${feature.name}: the grid does not move, and the feature works`, async ({ page, browserName }) => {
      const started = Date.now();
      const delay = await open(page, feature.name);
      await live(page);
      // The parts were held back, so the live body came late and the first paint was before it
      expect(delay.count()).toBeGreaterThan(0);
      expect(Date.now() - started).toBeGreaterThanOrEqual(DELAY_MS - 200);
      await settled(page, delay);
      const seen = await boxes(page);
      const shifts = browserName === 'chromium' ? await shiftTotal(page) : 0;
      // The feature works after that, and a click may move the grid on purpose, so the reads come first
      await feature.works(page);
      expect(seen.length).toBeGreaterThan(0);
      expect(seen.length, `the viewport box changed ${seen.length - 1} times: ${JSON.stringify(seen)}`).toBeLessThanOrEqual(BOX_LIMIT[feature.name] ?? 1);
      if (ROW_LIMIT[feature.name] !== undefined) {
        const heights = await rowHeights(page);
        expect(heights.length, `the first row had heights ${JSON.stringify(heights)}`).toBeLessThanOrEqual(ROW_LIMIT[feature.name]);
      }
      expect(shifts, 'layout shift after first paint').toBeLessThanOrEqual(SHIFT_LIMIT[feature.name] ?? 0);
    });
  }

  test('a part that cannot load shows the grid notice, and the grid keeps working', async ({ page }) => {
    await page.addInitScript(RECORDER);
    await page.route(/\/Menus\.tsx?(\?.*)?$/, (route) => route.abort());
    await page.goto('/e2e-react-parts.html?f=menus');
    await live(page);
    await page.locator('.cg-header-cell').first().hover();
    await page.locator('.cg-header-cell').first().locator('.cg-header-menu-btn').click({ force: true });
    const notice = page.locator('.cg-notice');
    await expect(notice).toContainText('Part of the grid could not be loaded');
    await expect(page.locator('.cg-popover')).toHaveCount(0);
    // Today a failed menu part shows the notice with a close button and no Retry button
    await expect(notice.getByRole('button', { name: 'Retry' })).toHaveCount(0);
    await expect(page.locator('.cg-viewport .cg-body .cg-row[data-ri]').first()).toBeVisible();
  });
});
