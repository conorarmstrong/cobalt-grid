import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { serveElementPage } from './element-fixture';

/**
 * WCAG 1.4.1 Use of Color, for the React grid and the <cobalt-grid> element: each state that would be colour only has a default cue
 * besides colour, and `cg-no-cues` (stateMarks false) takes the cues away. States are drawn as probes with the classes the grid
 * gives them, and the check is the computed style, so no screenshot is needed. The element needs its bundle: npm run build:packages
 */
const ELEMENT_PAGE = path.join(process.cwd(), 'e2e/fixtures/element-a11y.html');

type Target = 'react' | 'element';

async function open(page: Page, target: Target): Promise<void> {
  if (target === 'react') {
    await page.goto('/e2e-a11y.html');
    await page.locator('.cg-viewport[data-cg-live] .cg-body .cg-row[data-ri="0"]').waitFor();
    return;
  }
  await serveElementPage(page, '**/wc/**', readFileSync(ELEMENT_PAGE));
  await page.goto('/wc/index.html');
  await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
  await page.locator('cobalt-grid .cg-body .cg-row[data-ri="0"]').waitFor();
  // The cues of invalid, pending and selected cells come with the editing code, which loads for an editable grid
  // and the flash arrows with the cell features, which load for a column that flashes
  await page.evaluate(() => {
    const grid = document.querySelector('cobalt-grid') as unknown as { columns: Array<Record<string, unknown>>; setAttribute(n: string, v: string): void };
    grid.setAttribute('editable', '');
    grid.columns = grid.columns.map((c, i) => (i === 2 ? { ...c, flashOnChange: true } : c));
  });
  await expect
    .poll(() =>
      page.evaluate(() => {
        const root = document.querySelector('cobalt-grid')!.shadowRoot!;
        const css = Array.from(root.adoptedStyleSheets).map((s) => Array.from(s.cssRules).map((r) => r.cssText).join('')).join('') + Array.from(root.querySelectorAll('style')).map((s) => s.textContent).join('');
        return css.includes('cg-no-cues') && css.includes('cg-flash-up');
      })
    )
    .toBe(true);
}

/** Puts one probe of each state under the grid's root, and returns what the browser computes for each. `off` puts cg-no-cues on the root first. */
async function probe(page: Page, target: Target, off: boolean) {
  return page.evaluate(
    ({ target, off }) => {
      const host = target === 'react' ? document.querySelector('.cg-root')! : document.querySelector('cobalt-grid')!.shadowRoot!.querySelector('.wrap')!;
      host.classList.toggle('cg-no-cues', off);
      const holder = document.createElement('div');
      holder.innerHTML = `
        <div class="cg-row" id="p-sel"><div class="cg-cell cg-cell-util"><input class="cg-checkbox" type="checkbox"></div><div class="cg-cell">x</div></div>
        <div class="cg-row cg-row-selected" id="p-selected"><div class="cg-cell">x</div><div class="cg-cell">y</div></div>
        <div class="cg-row cg-row-selected" id="p-ticked"><div class="cg-cell cg-cell-util"><input class="cg-checkbox" type="checkbox" checked></div><div class="cg-cell">y</div></div>
        <div class="cg-cell cg-cell-invalid"><span class="cg-cell-text" id="p-invalid">v</span></div>
        <div class="cg-cell cg-cell-rejected"><span class="cg-cell-text" id="p-rejected">v</span></div>
        <div class="cg-cell cg-cell-warning"><span class="cg-cell-text" id="p-warning">v</span></div>
        <div class="cg-cell cg-cell-pending"><span class="cg-cell-text" id="p-pending">v</span></div>
        <div class="cg-cell"><span class="cg-cell-text" id="p-plain">v</span></div>
        <div class="cg-cell" style="position:relative;height:30px"><div class="cg-flash cg-flash-up" id="p-up"></div><div class="cg-flash cg-flash-down" id="p-down"></div></div>
        <div class="cg-header-cell"><button class="cg-header-btn cg-header-btn-active" id="p-filter">f</button><button class="cg-header-btn" id="p-nofilter">f</button></div>`;
      host.append(holder);
      const style = (id: string, pseudo?: string) => getComputedStyle(holder.querySelector(`#${id}`)!, pseudo);
      const first = (id: string) => getComputedStyle(holder.querySelector(`#${id} > .cg-cell:first-child`)!);
      const out = {
        invalid: [style('p-invalid').textDecorationLine, style('p-invalid').textDecorationStyle],
        rejected: [style('p-rejected').textDecorationLine, style('p-rejected').textDecorationStyle],
        warning: [style('p-warning').textDecorationLine, style('p-warning').textDecorationStyle],
        pending: style('p-pending').fontStyle,
        plain: [style('p-plain').textDecorationLine, style('p-plain').fontStyle],
        selectedBar: first('p-selected').boxShadow,
        tickedBar: first('p-ticked').boxShadow,
        unselectedBar: first('p-sel').boxShadow,
        up: style('p-up', '::before').content,
        down: style('p-down', '::before').content,
        filter: style('p-filter').boxShadow,
        noFilter: style('p-nofilter').boxShadow,
      };
      holder.remove();
      return out;
    },
    { target, off }
  );
}

for (const target of ['react', 'element'] as const) {
  test.describe(`default state cues, ${target}`, () => {
    test('each state has a cue besides colour', async ({ page }) => {
      await open(page, target);
      const got = await probe(page, target, false);
      expect(got.invalid).toEqual(['underline', 'wavy']);
      expect(got.rejected).toEqual(['underline', 'wavy']);
      expect(got.warning).toEqual(['underline', 'dotted']);
      expect(got.pending).toBe('italic');
      expect(got.plain).toEqual(['none', 'normal']);
      expect(got.selectedBar).not.toBe('none');
      expect(got.tickedBar, 'a ticked check box already says selected').toBe('none');
      expect(got.unselectedBar).toBe('none');
      expect(got.up).toContain('▲');
      expect(got.down).toContain('▼');
      expect(got.filter).not.toBe('none');
      expect(got.noFilter).toBe('none');
    });

    test('cg-no-cues takes them all away', async ({ page }) => {
      await open(page, target);
      const got = await probe(page, target, true);
      expect(got.invalid[0]).toBe('none');
      expect(got.rejected[0]).toBe('none');
      expect(got.warning[0]).toBe('none');
      // The React grid italicises a pending cell in its base style, which stateMarks false leaves alone
      if (target === 'element') expect(got.pending).toBe('normal');
      expect(got.selectedBar).toBe('none');
      expect(got.up === 'none' || got.up === 'normal').toBe(true);
      expect(got.down === 'none' || got.down === 'normal').toBe(true);
      expect(got.filter).toBe('none');
    });
  });
}

test('the stronger set turns on under prefers-contrast: more when stateMarks is unset (React)', async ({ page }) => {
  await page.emulateMedia({ contrast: 'more' });
  await open(page, 'react');
  await expect(page.locator('.cg-root').first()).toHaveClass(/cg-state-marks/);
});
