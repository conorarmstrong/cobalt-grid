import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { DEMO_ROUTES, header } from './helpers';

/*
 * Every demo page has at least one real axe violation today, so the clean scan for each page is test.fixme.
 * A second test per page pins the set of rule ids, so a new kind of violation still fails the run.
 *
 * BUG A11Y-1 (demo site): the muted text colour --ink-3 (#6b7486 on #0d1017) is 4.04:1, under the 4.5:1 minimum.
 *   Hits the sidebar ("MIT licensed", section headings, blurbs) on every page, plus overview stats and demo blurbs.
 * BUG A11Y-2 (grid): the floating filter row puts input and select elements inside the role="grid" header, which
 *   axe reports as aria-required-children on .cg-viewport and .cg-header.
 * BUG A11Y-3 (grid): rows set aria-expanded and aria-level, which are not allowed on role="row" inside role="grid".
 *   They need role="treegrid" (aria-conditional-attr). Hits tree and pivot.
 * BUG A11Y-4 (grid): group rows put the expand button directly inside role="row", not inside a gridcell
 *   (aria-required-children on the row). Hits pivot.
 * BUG A11Y-5 (demo site): scrollable code boxes (pre.code-box, and the multiview side pane) are not keyboard
 *   focusable (scrollable-region-focusable). Hits overview, themes, ai and multiview.
 * BUG A11Y-6 (grid): the badge colour #6366f1 on the dark rows is 3.7:1 (color-contrast). Hits million.
 * BUG A11Y-7 (demo site): multiview progress text #6366f1 on #1a1f39 is 3.61:1 (color-contrast).
 * BUG A11Y-8 (demo site): spreadsheet row numbers use opacity 0.45 and measure 2.89:1 (color-contrast).
 */
const KNOWN: Record<string, string[]> = {
  '': ['aria-required-children', 'color-contrast', 'scrollable-region-focusable'],
  trading: ['aria-required-children', 'color-contrast'],
  million: ['aria-required-children', 'color-contrast'],
  server: ['aria-required-children', 'color-contrast'],
  spreadsheet: ['color-contrast'],
  'import-export': ['color-contrast'],
  pivot: ['aria-conditional-attr', 'aria-required-children', 'color-contrast'],
  tree: ['aria-conditional-attr', 'color-contrast'],
  multiview: ['color-contrast', 'scrollable-region-focusable'],
  themes: ['color-contrast', 'scrollable-region-focusable'],
  ai: ['color-contrast', 'scrollable-region-focusable'],
};

const GRIDLESS = new Set(['multiview', 'themes', 'pivot', 'import-export']);

async function scan(page: Page, route: string) {
  await page.goto(`/#/${route}`);
  await expect(page.locator('main.content > *').first()).toBeVisible();
  await expect(page.locator('.demo-loading')).toHaveCount(0, { timeout: 30_000 });
  // Grid demos build their data first, so wait for a painted row when the grid shows straight away
  if (!GRIDLESS.has(route)) await page.locator('.cg-body .cg-row[data-ri]').first().waitFor({ timeout: 90_000 });
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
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
  await page.locator('.cg-body .cg-row[data-ri]').first().waitFor();
  await header(page, 'arr').hover();
  await header(page, 'arr').locator('.cg-header-menu-btn').click();
  await expect(page.locator('.cg-popover')).toBeVisible();
  const results = await new AxeBuilder({ page })
    .include('.cg-popover')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
});

test('axe finds no violations in the open cell menu', async ({ page }) => {
  await page.goto('/#/');
  await page.locator('.cg-body .cg-row[data-ri]').first().waitFor();
  await page.locator('.cg-body [data-ci="3"]').first().click({ button: 'right' });
  await expect(page.locator('.cg-popover')).toBeVisible();
  const results = await new AxeBuilder({ page })
    .include('.cg-popover')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
});
