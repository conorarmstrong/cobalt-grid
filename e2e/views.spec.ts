import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const day = (page: Page, d: string) => page.locator(`[data-day="${d}"]`);
const dialog = (page: Page) => page.getByRole('dialog');

test.describe('editing in the calendar, Kanban and Gantt views', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/#/multiview');
    await page.getByRole('button', { name: 'Calendar', exact: true }).click();
    await expect(day(page, '2026-12-14')).toBeVisible();
  });

  test('an event is dragged, changed, added and deleted', async ({ page }) => {
    await day(page, '2026-12-14').getByText('Support runbooks').dragTo(day(page, '2026-12-16'), { targetPosition: { x: 20, y: 12 } });
    await expect(day(page, '2026-12-16').getByText('Support runbooks')).toBeVisible();

    await day(page, '2026-12-16').getByText('Support runbooks').click();
    await dialog(page).getByLabel('Title').fill('Runbooks');
    await dialog(page).getByRole('button', { name: 'Save' }).click();
    await expect(day(page, '2026-12-16').getByText('Runbooks')).toBeVisible();

    await page.getByRole('button', { name: 'Add item on December 30, 2026' }).click();
    await dialog(page).getByLabel('Title').fill('Party');
    await page.keyboard.press('Enter');
    await expect(day(page, '2026-12-30').getByText('Party')).toBeVisible();

    // The same list is behind the other views
    await page.getByRole('button', { name: 'Kanban', exact: true }).click();
    await page.getByText('Party', { exact: true }).click();
    await dialog(page).getByRole('button', { name: 'Delete' }).click();
    await dialog(page).getByRole('button', { name: 'Confirm delete' }).click();
    await expect(page.getByText('Party', { exact: true })).toHaveCount(0);

    await page.getByRole('button', { name: 'Gantt', exact: true }).click();
    await page.getByRole('button', { name: 'Runbooks', exact: true }).click();
    await expect(dialog(page).getByLabel('Title')).toHaveValue('Runbooks');
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
  });

  test('keyboard focus stays with an event that moves', async ({ page }) => {
    const ev = day(page, '2026-12-14').getByText('Support runbooks');
    await ev.focus();
    await page.keyboard.press('Alt+ArrowRight');
    await expect(day(page, '2026-12-15').getByText('Support runbooks')).toBeFocused();
  });

  test('axe finds no violations in the calendar and its edit box', async ({ page }) => {
    const check = async () => {
      const r = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(r.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
    };
    await check();
    await page.getByRole('button', { name: 'Add item on December 30, 2026' }).click();
    await check();
  });
});
