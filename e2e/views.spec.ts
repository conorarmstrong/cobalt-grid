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

test.describe('editing a Gantt chart', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/#/multiview');
    await page.getByRole('button', { name: 'Gantt', exact: true }).click();
    await expect(page.locator('[data-gantt-bar="L1"]')).toBeVisible();
  });
  const bar = (page: Page, id: string) => page.locator(`[data-gantt-bar="${id}"]`);
  const width = async (page: Page, id: string) => (await bar(page, id).boundingBox())!.width;

  test('the end of a task changes with Alt and Shift and the arrows, and the bar keeps the focus', async ({ page }) => {
    const before = await width(page, 'L1');
    await bar(page, 'L1').focus();
    await page.keyboard.press('Alt+Shift+ArrowRight');
    await expect.poll(() => width(page, 'L1')).toBeCloseTo(before + 34, 0);
    await expect(bar(page, 'L1')).toBeFocused();
    await page.keyboard.press('Control+Alt+Shift+ArrowRight');
    await expect.poll(() => width(page, 'L1')).toBeCloseTo(before, 0);
  });

  test('an edge of a bar is dragged', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'Playwright cannot drive a native pointer drag reliably in WebKit. The keyboard path covers it.');
    const before = await width(page, 'P1');
    await bar(page, 'P1').scrollIntoViewIfNeeded();
    const grip = (await page.locator('[data-gantt-bar="P1"] [data-edge="end"]').boundingBox())!;
    const y = grip.y + grip.height / 2;
    await page.mouse.move(grip.x + 3, y);
    await page.mouse.down();
    await page.mouse.move(grip.x + 3 + 34 * 2 + 6, y, { steps: 6 });
    await page.mouse.up();
    await expect.poll(() => width(page, 'P1')).toBeCloseTo(before + 68, 0);
  });

  test('a link is made from the Link to box, refused when it makes a loop, and removed with Delete', async ({ page }) => {
    const dialog = page.getByRole('dialog');
    await bar(page, 'L1').focus();
    await page.keyboard.press('l');
    await dialog.getByLabel('Task').selectOption({ label: 'Hypercare rota' });
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('[data-link="L1>L4"]')).toHaveCount(1);
    // Hypercare rota comes after Support runbooks through the rollout plan, so it cannot come before it
    await bar(page, 'L4').focus();
    await page.keyboard.press('l');
    await dialog.getByLabel('Task').selectOption({ label: 'Support runbooks' });
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog.getByRole('alert')).toContainText('That link would make a loop');
    await page.keyboard.press('Escape');
    const link = page.locator('[data-link-item="L1>L4"]');
    await link.focus();
    await page.keyboard.press('Delete');
    await expect(page.locator('[data-link="L1>L4"]')).toHaveCount(0);
    await expect(bar(page, 'L4')).toBeFocused();
  });

  test('a link is dragged from the end of one bar to the start of another', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'Playwright cannot drive a native pointer drag reliably in WebKit. The keyboard path covers it.');
    await bar(page, 'P2').scrollIntoViewIfNeeded();
    await bar(page, 'P2').hover();
    const handle = (await page.locator('[data-from="P2"][data-link-handle="end"]').boundingBox())!;
    const target = (await bar(page, 'P3').boundingBox())!;
    await page.mouse.move(handle.x + 5, handle.y + 5);
    await page.mouse.down();
    await page.mouse.move(target.x + 3, target.y + target.height / 2, { steps: 8 });
    await page.mouse.up();
    await expect(page.locator('[data-link="P2>P3"]')).toHaveCount(1);
  });

  test('the task box has the resources and the links', async ({ page }) => {
    await page.getByRole('button', { name: 'Security review', exact: true }).click();
    await expect(page.getByRole('dialog').getByLabel('Depends on')).toHaveValue('P2');
    await page.getByRole('dialog').getByLabel('Depends on').fill('P2, L1FF+2');
    await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('[data-link="L1>L2"]')).toHaveAttribute('data-link-type', 'FF');
  });
});
