import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { serveElementPage } from './element-fixture';
import { DEMO_ROUTES, header } from './helpers';

/** The axe tags every scan uses: WCAG 2.0, 2.1 and 2.2 at levels A and AA. axe-core 4.14 has no wcag22a tag, so wcag22aa is the only 2.2 tag. */
export const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** Axe rule ids a demo is known to break. A page listed here skips the clean scan and may break only those rules. */
const KNOWN: Record<string, string[]> = {};

const GRIDLESS = new Set(['multiview', 'themes', 'pivot', 'import-export']);

async function scan(page: Page, route: string) {
  await page.goto(`/#/${route}`);
  await expect(page.locator('main.content > *').first()).toBeVisible();
  await expect(page.locator('.demo-loading')).toHaveCount(0, { timeout: 30_000 });
  // Grid demos build their data first, so wait for a painted row when the grid shows straight away
  if (!GRIDLESS.has(route)) await page.locator('.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri]').first().waitFor({ timeout: 90_000 });
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  return results.violations.map((v) => ({
    id: v.id,
    text: `${v.id} (${v.impact}): ${v.nodes.length} node(s), e.g. ${v.nodes[0]?.target.join(' ')}`,
  }));
}

for (const route of DEMO_ROUTES) {
  const name = route === '' ? 'overview' : route;
  const known = KNOWN[route] ?? [];
  const clean = known.length ? test.fixme : test;

  clean(`axe finds no violations on the ${name} demo`, async ({ page }) => {
    const found = await scan(page, route);
    expect(found.map((f) => f.text), found.map((f) => f.text).join('\n')).toEqual([]);
  });

  if (known.length) {
    test(`axe finds only the documented kinds of violation on the ${name} demo`, async ({ page }) => {
      const found = await scan(page, route);
      const unexpected = found.filter((f) => !known.includes(f.id));
      expect(unexpected.map((f) => f.text), unexpected.map((f) => f.text).join('\n')).toEqual([]);
    });
  }
}

test('axe finds no violations in the open column menu', async ({ page }) => {
  await page.goto('/#/');
  await page.locator('.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri]').first().waitFor();
  await header(page, 'arr').hover();
  await header(page, 'arr').locator('.cg-header-menu-btn').click();
  await expect(page.locator('.cg-popover')).toBeVisible();
  // The menu fades in, and faint text part way through is not a fault
  await page.locator('.cg-popover').evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const results = await new AxeBuilder({ page })
    .include('.cg-popover')
    .withTags(TAGS)
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
});

test('axe finds no violations in the open cell menu', async ({ page }) => {
  await page.goto('/#/');
  await page.locator('.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri]').first().waitFor();
  await page.locator('.cg-body [data-ci="3"]').first().click({ button: 'right' });
  await expect(page.locator('.cg-popover')).toBeVisible();
  // The menu fades in, and faint text part way through is not a fault
  await page.locator('.cg-popover').evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const results = await new AxeBuilder({ page })
    .include('.cg-popover')
    .withTags(TAGS)
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
});

// ---------------------------------------------------------------------------
// Open states of the React demos. Each scan covers the whole page, not just the part that opened.
// ---------------------------------------------------------------------------

/** Let every running transition and animation finish, so faint text part way through a fade is not scanned. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
}

/** Scan the whole page and return one line for each violated rule, with its node count. */
async function scanOpen(page: Page): Promise<string[]> {
  await settle(page);
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  return results.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.length} node(s), e.g. ${v.nodes[0]?.target.join(' ')} ${v.nodes[0]?.html.slice(0, 200)}`);
}

const openOverview = async (page: Page) => {
  await page.goto('/#/');
  await page.locator('.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri]').first().waitFor({ timeout: 90_000 });
};
const openColumnMenu = async (page: Page, key: string) => {
  await header(page, key).hover();
  await header(page, key).locator('.cg-header-menu-btn').click();
  await expect(page.locator('.cg-popover')).toBeVisible();
};

test.describe('axe on the open states of the React demos', () => {
  // Column indexes of the overview demo: 0 company, 1 segment (badge), 3 owner, 4 ARR, 9 renewal (date)
  for (const [name, ci] of [['a text cell editor', 3], ['a select (badge) cell editor', 1], ['a currency cell editor', 4], ['a date cell editor', 9]] as const) {
    test(name, async ({ page }) => {
      await openOverview(page);
      // The date column is past the first screen, so scroll until its cell is drawn
      if (ci === 9) await page.locator('.cg-viewport').first().evaluate((el) => { el.scrollLeft = 1000; });
      const cell = page.locator(`.cg-body .cg-row[data-ri="1"] [data-ci="${ci}"]`).first();
      await cell.waitFor();
      await cell.dblclick();
      await expect(page.locator('.cg-cell-editor, .cg-cell-editor-check, [role="combobox"]').first()).toBeVisible();
      expect(await scanOpen(page)).toEqual([]);
    });
  }

  test('the column filter panel, condition tab', async ({ page }) => {
    await openOverview(page);
    await openColumnMenu(page, 'arr');
    await page.locator('.cg-popover').getByRole('tab', { name: 'Filter', exact: true }).click();
    await page.getByRole('tab', { name: 'Condition' }).click();
    await page.locator('.cg-filter-condition select').selectOption({ label: 'Greater than' });
    expect(await scanOpen(page)).toEqual([]);
  });

  test('the column filter panel, values tab (set filter)', async ({ page }) => {
    await openOverview(page);
    await openColumnMenu(page, 'region');
    await page.locator('.cg-popover').getByRole('tab', { name: 'Filter', exact: true }).click();
    await page.getByRole('tab', { name: 'Values' }).click();
    await expect(page.locator('.cg-filter-values input[type="checkbox"]').first()).toBeVisible();
    expect(await scanOpen(page)).toEqual([]);
  });

  test('a floating filter with a value in it', async ({ page }) => {
    await openOverview(page);
    await page.getByLabel('Filter ARR').fill('>200000');
    await expect(page.locator('.cg-header-btn-active').first()).toBeVisible();
    expect(await scanOpen(page)).toEqual([]);
  });

  test('the find bar with hits', async ({ page }) => {
    await openOverview(page);
    await page.locator('.cg-body [data-ci="1"]').first().click();
    await page.keyboard.press('ControlOrMeta+f');
    await page.locator('.cg-find-input').fill('a');
    await expect(page.locator('.cg-find-hit').first()).toBeVisible();
    expect(await scanOpen(page)).toEqual([]);
  });

  for (const theme of ['Obsidian', 'Alpine', 'Midnight', 'Paper', 'Terminal', 'High contrast']) {
    test(`the overview grid in the ${theme} theme`, async ({ page }) => {
      await openOverview(page);
      await page.getByRole('button', { name: theme, exact: true }).click();
      await expect(page.getByRole('button', { name: theme, exact: true })).toHaveAttribute('aria-pressed', 'true');
      expect(await scanOpen(page)).toEqual([]);
    });
  }

  test('the context menu in the whole page', async ({ page }) => {
    await openOverview(page);
    await page.locator('.cg-body [data-ci="3"]').first().click({ button: 'right' });
    await expect(page.locator('.cg-popover')).toBeVisible();
    expect(await scanOpen(page)).toEqual([]);
  });

  test('the side bar with its columns panel open', async ({ page }) => {
    // The demos do not use a side bar, so this is the browser test page that does
    await page.goto('/e2e-panels.html?open=1');
    await page.locator('.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri]').first().waitFor({ timeout: 90_000 });
    await expect(page.locator('.cg-sidebar-tab').first()).toBeVisible();
    await expect(page.locator('.cg-sidebar-panel, .cg-sidebar [role="tabpanel"]').first()).toBeVisible();
    expect(await scanOpen(page)).toEqual([]);
  });

  test('the chart view of the pivot and chart demo', async ({ page }) => {
    await page.goto('/#/pivot');
    await expect(page.locator('.demo-loading')).toHaveCount(0, { timeout: 30_000 });
    await page.locator('.ctrl-btn', { hasText: /^Chart$/ }).click();
    await expect(page.locator('main.content svg').first()).toBeVisible();
    expect(await scanOpen(page)).toEqual([]);
  });

  test('a chart drawn from the grid with the toolbar Chart button', async ({ page }) => {
    await page.goto('/#/pivot');
    await expect(page.locator('.demo-loading')).toHaveCount(0, { timeout: 30_000 });
    await page.locator('.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri]').first().waitFor({ timeout: 90_000 });
    await page.locator('.cg-body .cg-row[data-ri="1"] [data-ci="3"]').first().click();
    await page.locator('.cg-body .cg-row[data-ri="3"] [data-ci="5"]').first().click({ modifiers: ['Shift'] });
    await page.getByRole('toolbar', { name: 'Grid toolbar' }).getByRole('button', { name: 'Chart' }).click();
    await expect(page.locator('.cg-chart-drawer svg').first()).toBeVisible();
    expect(await scanOpen(page)).toEqual([]);
  });

  test('the toolbar search box with text in it', async ({ page }) => {
    await openOverview(page);
    await page.getByRole('searchbox').first().fill('north');
    await expect(page.locator('.cg-clear-btn').first()).toBeVisible();
    expect(await scanOpen(page)).toEqual([]);
  });

  test('the pivot demo with the pivot on', async ({ page }) => {
    await page.goto('/#/pivot');
    await expect(page.locator('.demo-loading')).toHaveCount(0, { timeout: 30_000 });
    await page.locator('.ctrl-btn', { hasText: /^Pivot$/ }).click();
    await page.locator('.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri]').first().waitFor({ timeout: 90_000 });
    expect(await scanOpen(page)).toEqual([]);
  });

  test('the pivot panel with the pivot on', async ({ page }) => {
    await page.goto('/#/pivot-panel');
    await expect(page.locator('.cg-pivot-panel .cg-pivot-field').first()).toBeVisible({ timeout: 30_000 });
    await page.locator('.cg-toolbar button', { hasText: 'Pivot' }).click();
    await expect(page.locator('.cg-row-group').first()).toBeVisible();
    expect(await scanOpen(page)).toEqual([]);
  });

  for (const view of ['Kanban', 'Gantt', 'Calendar', 'Transposed', 'Grid']) {
    test(`the ${view} view of the multiview demo`, async ({ page }) => {
      await page.goto('/#/multiview');
      await expect(page.locator('main.content > *').first()).toBeVisible();
      await page.getByRole('button', { name: view, exact: true }).click();
      await expect(page.getByRole('button', { name: view, exact: true })).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('[data-lane], [data-task-bar], [data-day], [data-view-mode], .cg-viewport[data-cg-live] .cg-row[data-ri]').first()).toBeVisible();
      expect(await scanOpen(page)).toEqual([]);
    });
  }

  test('the item box over the calendar', async ({ page }) => {
    await page.goto('/#/multiview');
    await page.getByRole('button', { name: 'Calendar', exact: true }).click();
    await page.getByRole('button', { name: 'Add item on 30 December 2026' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(await scanOpen(page)).toEqual([]);
  });

  test('the item box over the Gantt chart', async ({ page }) => {
    await page.goto('/#/multiview');
    await page.getByRole('button', { name: 'Gantt', exact: true }).click();
    await page.getByRole('button', { name: 'Security review', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(await scanOpen(page)).toEqual([]);
  });

  test('the theme designer, every tab', async ({ page }) => {
    await page.goto('/#/theme-builder');
    const tabs = page.getByRole('tab');
    await expect(tabs.first()).toBeVisible({ timeout: 30_000 });
    const n = await tabs.count();
    expect(n).toBeGreaterThan(1);
    const found: string[] = [];
    for (let i = 0; i < n; i++) {
      await tabs.nth(i).click();
      const name = (await tabs.nth(i).innerText()).trim();
      found.push(...(await scanOpen(page)).map((f) => `${name}: ${f}`));
    }
    expect(found).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// The <cobalt-grid> element. It draws inside an open shadow root, and axe-core flattens open shadow roots when it scans the page, so a scan
// with no `include` covers the element. The first test proves that by planting a fault inside the shadow root. Build the bundle first:
//   npm run build:packages
// ---------------------------------------------------------------------------

const fixture = (name: string) => readFileSync(path.join(process.cwd(), 'e2e/fixtures', name));

/** A plain element page with the features that open something: cell editing, the context menu, find, floating filters. */
const ELEMENT_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>cobalt-grid accessibility</title>
<style>body{margin:0;padding:16px;font-family:system-ui,sans-serif;background:#fff}cobalt-grid{display:block}</style></head>
<body><cobalt-grid id="grid" height="420px" row-selection context-menu floating-filters enable-find editable></cobalt-grid>
<script type="module">
import './cobalt-grid.bundle.js';
const grid = document.getElementById('grid');
grid.columns = [
  { key: 'name', title: 'Name', width: 180, editable: true },
  { key: 'status', title: 'Status', dataType: 'select', width: 130, editable: true, options: [{ label: 'Open', value: 'open' }, { label: 'Done', value: 'done' }] },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 100, editable: true },
  { key: 'due', title: 'Due', dataType: 'date', width: 130, editable: true },
];
grid.rows = Array.from({ length: 40 }, (_, i) => ({ id: i + 1, name: 'Item ' + (i + 1), status: i % 2 ? 'open' : 'done', qty: i + 1, due: '2026-12-' + String(1 + (i % 28)).padStart(2, '0') }));
window.grid = grid;
window.__ready = true;
</script></body></html>`;

async function openElement(page: Page, html: string | Buffer, query = ''): Promise<void> {
  await serveElementPage(page, '**/wc/**', html);
  await page.goto(`/wc/index.html${query}`);
  await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
  await page.locator('cobalt-grid').first().waitFor();
}

const gridPage = (page: Page) => openElement(page, ELEMENT_PAGE);
const elementHeader = (page: Page, key: string) => page.locator(`cobalt-grid .cg-header-cell[data-col-key="${key}"]`).first();
const elementRows = (page: Page) => page.locator('cobalt-grid .cg-viewport .cg-body .cg-row[data-ri]').first();

/** Wait for the element's animations too: they live in the shadow root, which document.getAnimations covers. */
async function scanElement(page: Page): Promise<string[]> {
  return scanOpen(page);
}

test.describe('axe on the <cobalt-grid> element', () => {
  test('axe reaches inside the shadow root', async ({ page }) => {
    await gridPage(page);
    await elementRows(page).waitFor();
    expect(await page.locator('cobalt-grid').evaluate((el) => el.shadowRoot?.mode)).toBe('open');
    // A button with no name, put inside the shadow root, must be reported
    await page.locator('cobalt-grid').evaluate((el) => {
      const b = document.createElement('button');
      b.id = 'canary';
      el.shadowRoot!.append(b);
    });
    const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    const hit = results.violations.find((v) => v.id === 'button-name');
    expect(hit?.nodes.some((n) => n.target.some((t) => String(t).includes('canary')))).toBe(true);
  });

  test('the grid at rest', async ({ page }) => {
    await gridPage(page);
    await elementRows(page).waitFor();
    expect(await scanElement(page)).toEqual([]);
  });

  test('the open column menu', async ({ page }) => {
    await gridPage(page);
    await elementRows(page).waitFor();
    await elementHeader(page, 'qty').hover();
    await elementHeader(page, 'qty').locator('.cg-header-menu-btn').click();
    await expect(page.locator('cobalt-grid .popover')).toBeVisible();
    expect(await scanElement(page)).toEqual([]);
  });

  test('the open context menu', async ({ page }) => {
    await gridPage(page);
    await elementRows(page).waitFor();
    await page.locator('cobalt-grid .cg-body .cg-row[data-ri="1"] [data-ci="1"]').first().click({ button: 'right' });
    await expect(page.locator('cobalt-grid .popover')).toBeVisible();
    expect(await scanElement(page)).toEqual([]);
  });

  for (const [name, ci] of [['a text cell editor', 0], ['a select cell editor', 1], ['a number cell editor', 2], ['a date cell editor', 3]] as const) {
    test(name, async ({ page }) => {
      await gridPage(page);
      await elementRows(page).waitFor();
      await page.locator(`cobalt-grid .cg-body .cg-row[data-ri="1"] [data-ci="${ci}"]`).first().click();
      // The editor loads on first use, and a key pressed before it has loaded is dropped, so press again until it is open
      const editor = page.locator('cobalt-grid .cg-cell-editor');
      await expect(async () => {
        if ((await editor.count()) === 0) await page.keyboard.press('Enter');
        await expect(editor).toBeVisible({ timeout: 1000 });
      }).toPass({ timeout: 15_000 });
      expect(await scanElement(page)).toEqual([]);
    });
  }

  test('the column filter menu', async ({ page }) => {
    await gridPage(page);
    await elementRows(page).waitFor();
    await elementHeader(page, 'qty').hover();
    await elementHeader(page, 'qty').locator('.cg-header-menu-btn').click();
    const filterTab = page.locator('cobalt-grid .popover').getByRole('tab', { name: 'Filter', exact: true });
    if (await filterTab.count()) await filterTab.click();
    expect(await scanElement(page)).toEqual([]);
  });

  test('a floating filter with a value in it', async ({ page }) => {
    await gridPage(page);
    await elementRows(page).waitFor();
    await page.locator('cobalt-grid .cg-floating-filter-input').nth(2).fill('>5');
    expect(await scanElement(page)).toEqual([]);
  });

  test('the find bar with hits', async ({ page }) => {
    await gridPage(page);
    await elementRows(page).waitFor();
    await page.locator('cobalt-grid .cg-body .cg-row[data-ri="1"] [role="gridcell"]').first().click();
    await page.keyboard.press('ControlOrMeta+f');
    await page.locator('cobalt-grid .cg-find-input').fill('1');
    await expect(page.locator('cobalt-grid .cg-find-hit').first()).toBeVisible();
    expect(await scanElement(page)).toEqual([]);
  });

  for (const panel of ['columns', 'filters']) {
    test(`the side bar with its ${panel} panel open`, async ({ page }) => {
      await openElement(page, fixture('element-side-bar.html'), `?open=${panel}`);
      await expect(page.locator('cobalt-grid .cg-sb-panel')).toBeVisible();
      expect(await scanElement(page)).toEqual([]);
    });
  }

  test('a chart, and the pivot panel', async ({ page }) => {
    await openElement(page, fixture('element-pivot-charts.html'));
    await page.locator('cobalt-grid .cg-pivot-panel').waitFor();
    await page.evaluate(() => (document.getElementById('grid') as unknown as { createChart(m: unknown): Promise<unknown> }).createChart({ type: 'bar', title: 'By region', category: 'region', series: ['amount'], aggregation: 'sum', crossFilter: true }));
    await expect(page.locator('cobalt-grid .cg-chart-drawer svg').first()).toBeVisible();
    expect(await scanElement(page)).toEqual([]);
  });

  test('the Kanban board', async ({ page }) => {
    await openElement(page, fixture('element-boards.html'));
    await page.locator('cobalt-grid .cg-kb-lane').first().waitFor();
    expect(await scanElement(page)).toEqual([]);
  });

  for (const [name, query] of [['month', '?board=calendar'], ['week', '?board=calendar&view=week'], ['day', '?board=calendar&view=day'], ['week with resources', '?board=calendar&view=week&resources=1']] as const) {
    test(`the calendar, ${name} view`, async ({ page }) => {
      await openElement(page, fixture('element-boards.html'), query);
      await page.locator('cobalt-grid [data-day], cobalt-grid [data-time-grid]').first().waitFor();
      expect(await scanElement(page)).toEqual([]);
    });
  }

  test('the Gantt chart', async ({ page }) => {
    await openElement(page, fixture('element-gantt.html'));
    await page.locator('cobalt-grid .cg-gantt-scroll').waitFor();
    await expect(page.locator('cobalt-grid [data-task-bar]').first()).toBeVisible();
    expect(await scanElement(page)).toEqual([]);
  });

  test('the item box over the Kanban board', async ({ page }) => {
    await openElement(page, fixture('element-boards.html'));
    await page.locator('cobalt-grid .cg-kb-card[data-item-id="1"]').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('cobalt-grid [role="dialog"]')).toBeVisible();
    expect(await scanElement(page)).toEqual([]);
  });

  test('the developer tools panel', async ({ page }) => {
    await openElement(page, fixture('element-devtools-designer.html'), '?mode=devtools');
    await page.locator('cobalt-grid .cg-dt-btn').click();
    await expect(page.locator('cobalt-grid .cg-dt-panel')).toBeVisible();
    expect(await scanElement(page)).toEqual([]);
  });

  test('the theme designer, every tab', async ({ page }) => {
    await openElement(page, fixture('element-devtools-designer.html'), '?mode=designer');
    const tabs = page.locator('cobalt-theme-designer').getByRole('tab');
    await expect(tabs.first()).toBeVisible();
    const found: string[] = [];
    for (let i = 0; i < (await tabs.count()); i++) {
      await tabs.nth(i).click();
      const name = (await tabs.nth(i).innerText()).trim();
      found.push(...(await scanElement(page)).map((f) => `${name}: ${f}`));
    }
    expect(found).toEqual([]);
  });
});

test.describe('axe on the mail demo on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the folder drawer is open', async ({ page }) => {
    await page.goto('/#/mail');
    await page.locator('.mail-list .cg-row[data-ri]').first().waitFor({ timeout: 90_000 });
    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: 'Folders', exact: true }).click();
    await expect(page.locator('.mail-folders')).toBeVisible();
    expect(await scanOpen(page)).toEqual([]);
  });

  test('the reading pane is open', async ({ page }) => {
    await page.goto('/#/mail');
    await page.locator('.mail-list .cg-row[data-ri]').first().waitFor({ timeout: 90_000 });
    await page.waitForLoadState('networkidle');
    await page.locator('.mail-list .cg-row[data-ri] .mail-sender').first().click();
    await expect(page.locator('.mail-reading h2')).toBeVisible();
    expect(await scanOpen(page)).toEqual([]);
  });
});
