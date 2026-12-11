import { expect, test } from '@playwright/test';
import { cell, openDemo, viewport } from './helpers';

const count = (page: import('@playwright/test').Page) => page.locator('.cg-find-count');

test.describe('find on the overview demo', () => {
  test.beforeEach(async ({ page }) => {
    await openDemo(page, '');
  });

  test('Ctrl+F opens the bar, marks hits, steps with Enter and closes with Escape', async ({ page }) => {
    const first = ((await cell(page, 0, 1).innerText()) || '').trim();
    expect(first.length).toBeGreaterThan(1);
    const word = first.slice(0, 3);
    await cell(page, 0, 1).click();
    await page.keyboard.press('ControlOrMeta+f');
    const input = page.locator('.cg-find-input');
    await expect(input).toBeFocused();
    await input.fill(word);
    await expect(count(page)).toContainText(/^1 of \d+/);
    await expect(page.locator('.cg-find-hit').first()).toBeVisible();
    await expect(page.locator('.cg-find-current')).toHaveCount(1);
    const before = await count(page).innerText();
    await page.keyboard.press('Enter');
    await expect(count(page)).not.toHaveText(before);
    await expect(page.locator('.cg-cell-active')).toHaveCount(1);
    // the find box keeps focus while the active cell moves
    await expect(input).toBeFocused();
    await page.keyboard.press('Shift+Enter');
    await expect(count(page)).toHaveText(before);
    await page.keyboard.press('Escape');
    await expect(page.locator('.cg-find-bar')).toHaveCount(0);
    await expect(page.locator('.cg-find-hit')).toHaveCount(0);
    await expect(viewport(page)).toBeFocused();
  });

  test('says when there is no match', async ({ page }) => {
    await cell(page, 0, 1).click();
    await page.keyboard.press('ControlOrMeta+f');
    await page.locator('.cg-find-input').fill('zzzqqq');
    await expect(count(page)).toHaveText('No matches');
  });
});

test('find in a million rows leaves the page responsive', async ({ page }) => {
  await openDemo(page, 'million');
  await cell(page, 0, 1).click();
  await page.keyboard.press('ControlOrMeta+f');
  const input = page.locator('.cg-find-input');
  await input.fill('zzzqqq');
  // While the search runs, frames keep coming
  const gap = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let last = performance.now();
        let worst = 0;
        const end = last + 1500;
        const loop = (now: number) => {
          worst = Math.max(worst, now - last);
          last = now;
          if (now < end) requestAnimationFrame(loop);
          else resolve(worst);
        };
        requestAnimationFrame(loop);
      })
  );
  expect(gap).toBeLessThan(400);
  await expect(count(page)).toHaveText('No matches', { timeout: 120_000 });
});
