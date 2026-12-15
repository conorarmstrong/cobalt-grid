/* eslint-disable @typescript-eslint/no-explicit-any -- the element is driven through properties its type does not carry in these tests */
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../designer';
import type { CobaltThemeDesignerElement } from '../designer';
import { createTheme } from '../theme';

vi.setConfig({ testTimeout: 30_000 });
type D = CobaltThemeDesignerElement & Record<string, any>;
const flush = (ms = 20) => new Promise<void>((r) => setTimeout(r, ms));
const q = (el: Element, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement | null;
const all = (el: Element, sel: string) => [...el.shadowRoot!.querySelectorAll<HTMLElement>(sel)];
const tab = (el: Element, name: string) => all(el, '[role=tab]').find((t) => t.textContent === name)!;
const field = (el: Element, token: string) => q(el, `#${(el as any).shadowRoot.querySelector(`label[for$="${token.slice(2)}"]`)?.getAttribute('for')}`) as HTMLInputElement;
afterEach(() => document.body.replaceChildren());

function mount(setup?: (d: D) => void): D {
  const d = document.createElement('cobalt-theme-designer') as D;
  setup?.(d);
  document.body.appendChild(d);
  return d;
}
function type(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('the theme designer element', () => {
  it('is defined, draws a labelled group with a preview grid and a tablist', () => {
    const d = mount();
    expect(customElements.get('cobalt-theme-designer')).toBeTruthy();
    expect(d.getAttribute('role')).toBe('group');
    expect(d.getAttribute('aria-label')).toBe('Theme designer');
    expect(q(d, 'cobalt-grid')).not.toBeNull();
    expect(all(d, '[role=tab]').map((t) => t.textContent)).toEqual(['Theme', 'Grid', 'Export']);
    expect(q(d, '[role=tabpanel]')).not.toBeNull();
    expect(d.theme.base).toBe('obsidian');
  });

  it('raises cobalt-theme-change once when drawn and again for each change', async () => {
    const seen: any[] = [];
    const d = mount((x) => x.addEventListener('cobalt-theme-change', (e) => seen.push((e as CustomEvent).detail)));
    expect(seen.length).toBe(1);
    const base = q(d, 'select[data-k="Base theme"]') as HTMLSelectElement;
    base.value = 'alpine';
    base.dispatchEvent(new Event('change'));
    expect(seen.length).toBe(2);
    expect(seen[1].theme.base).toBe('alpine');
    expect(d.theme.base).toBe('alpine');
    expect(q(d, 'cobalt-grid')!.getAttribute('theme')).toBe('alpine');
  });

  it('keeps focus on a select after it changes', () => {
    const d = mount();
    const base = q(d, 'select[data-k="Density"]') as HTMLSelectElement;
    base.focus();
    base.value = 'compact';
    base.dispatchEvent(new Event('change'));
    expect(d.shadowRoot!.activeElement?.getAttribute('data-k')).toBe('Density');
    expect(d.theme.density).toBe('compact');
  });

  it('edits a token, marks it, applies it to the preview and does not rebuild the field', () => {
    const d = mount();
    const input = field(d, '--cg-accent');
    input.focus();
    type(input, '#ff0000');
    expect(d.theme.tokens['--cg-accent']).toBe('#ff0000');
    expect(field(d, '--cg-accent')).toBe(input);
    expect(q(d, 'cobalt-grid')!.style.getPropertyValue('--cg-accent')).toBe('#ff0000');
    expect(input.closest('.field')!.textContent).toContain('*');
    (q(d, '[data-k="reset"]') as HTMLButtonElement).click();
    expect(d.theme.tokens['--cg-accent']).toBe(createTheme({ base: 'obsidian' }).tokens['--cg-accent']);
  });

  it('shows the contrast of the main pairs and flags a failing one', () => {
    const d = mount();
    expect(q(d, '.contrast')!.textContent).toContain('WCAG contrast');
    type(field(d, '--cg-text'), '#101010');
    type(field(d, '--cg-bg'), '#111111');
    expect(q(d, '.contrast .warn')!.textContent).toContain('below');
  });

  it('exports CSS, createTheme code, DTCG and Tokens Studio, and the code names the element package', () => {
    const d = mount((x) => (x.initial = { base: 'alpine', accent: '#336699' }));
    tab(d, 'Export').click();
    expect(q(d, 'pre code')!.textContent).toContain('.my-grid');
    const buttons = all(d, '[role=tabpanel] .bar button');
    buttons[1].click();
    const code = q(d, 'pre code')!.textContent!;
    expect(code).toContain("from '@cobalt-grid/web-components/theme'");
    expect(code).toContain("base: 'alpine'");
    expect(code).toContain("accent: '#336699'");
    buttons[2].click();
    expect(JSON.parse(q(d, 'pre code')!.textContent!)).toBeTypeOf('object');
    buttons[3].click();
    expect(JSON.parse(q(d, 'pre code')!.textContent!)).toBeTypeOf('object');
    expect(buttons[3].getAttribute('aria-pressed')).toBe('true');
  });

  it('imports a token file made by the designer and reports a bad one', () => {
    const d = mount((x) => (x.initial = { base: 'alpine', accent: '#336699' }));
    tab(d, 'Export').click();
    all(d, '[role=tabpanel] .bar button')[2].click();
    const file = q(d, 'pre code')!.textContent!;
    d.initial = { base: 'obsidian' };
    tab(d, 'Export').click();
    const area = q(d, 'textarea') as HTMLTextAreaElement;
    const run = all(d, 'button').find((b) => b.textContent === 'Import') as HTMLButtonElement;
    expect(run.disabled).toBe(true);
    area.value = file;
    area.dispatchEvent(new Event('input'));
    expect(run.disabled).toBe(false);
    run.click();
    expect(q(d, '[role=status]:not(.contrast)')!.textContent).toContain('Imported');
    expect(d.theme.base).toBe('alpine');
    tab(d, 'Export').click();
    const area2 = q(d, 'textarea') as HTMLTextAreaElement;
    area2.value = '{ not json';
    area2.dispatchEvent(new Event('input'));
    (all(d, 'button').find((b) => b.textContent === 'Import') as HTMLButtonElement).click();
    expect(q(d, '[role=status]:not(.contrast)')!.textContent).toContain('Could not import');
  });

  it('toggles grid attributes on the preview and lists them in the attributes to copy', () => {
    const d = mount();
    tab(d, 'Grid').click();
    const box = all(d, 'input[type=checkbox]')[0] as HTMLInputElement;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    expect(q(d, 'cobalt-grid')!.hasAttribute('floating-filters')).toBe(true);
    expect(d.gridAttributes).toEqual(['floating-filters']);
    expect(q(d, 'pre code')!.textContent).toContain('floating-filters');
  });

  it('moves between tabs with the arrow keys, Home and End, and sets tabindex and aria-selected', () => {
    const d = mount();
    const list = q(d, '[role=tablist]')!;
    list.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(tab(d, 'Grid').getAttribute('aria-selected')).toBe('true');
    expect(tab(d, 'Grid').getAttribute('tabindex')).toBe('0');
    expect(tab(d, 'Theme').getAttribute('tabindex')).toBe('-1');
    expect(d.shadowRoot!.activeElement).toBe(tab(d, 'Grid'));
    q(d, '[role=tablist]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(tab(d, 'Export').getAttribute('aria-selected')).toBe('true');
    q(d, '[role=tablist]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    expect(tab(d, 'Theme').getAttribute('aria-selected')).toBe('true');
  });

  it('edits a grid given by id, with no preview of its own, and puts the grid back when it is removed', async () => {
    const grid = document.createElement('cobalt-grid');
    grid.id = 'target';
    grid.setAttribute('theme', 'paper');
    document.body.append(grid);
    const d = document.createElement('cobalt-theme-designer') as D;
    d.setAttribute('for', 'target');
    document.body.append(d);
    expect(q(d, 'cobalt-grid')).toBeNull();
    expect(grid.getAttribute('theme')).toBe('paper');
    expect(d.theme.base).toBe('paper');
    const base = q(d, 'select[data-k="Base theme"]') as HTMLSelectElement;
    base.value = 'alpine';
    base.dispatchEvent(new Event('change'));
    expect(grid.getAttribute('theme')).toBe('alpine');
    tab(d, 'Grid').click();
    const box = all(d, 'input[type=checkbox]')[0] as HTMLInputElement;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    expect(grid.hasAttribute('floating-filters')).toBe(true);
    d.remove();
    await flush();
    expect(grid.getAttribute('theme')).toBe('paper');
    expect(grid.hasAttribute('floating-filters')).toBe(false);
  });

  it('takes the grid as a property', () => {
    const grid = document.createElement('cobalt-grid');
    document.body.append(grid);
    const d = mount((x) => (x.grid = grid));
    expect(q(d, 'cobalt-grid')).toBeNull();
    expect(grid.getAttribute('theme')).toBe('obsidian');
  });

  it('takes rows, columns and a height for the preview', () => {
    const d = mount((x) => {
      x.rows = [{ id: 1, a: 'x' }];
      x.columns = [{ key: 'a', title: 'A', width: 100 }];
      x.height = 200;
    });
    const g = q(d, 'cobalt-grid') as any;
    expect(g.rows.length).toBe(1);
    expect(JSON.stringify(g.rows)).toContain('"x"');
    expect(g.columns[0].key).toBe('a');
    expect(g.getAttribute('height')).toBe('200');
  });
});

describe('designer details', () => {
  it('finds a grid that is added to the page after the designer', async () => {
    const d = document.createElement('cobalt-theme-designer') as D;
    d.setAttribute('for', 'late');
    document.body.append(d);
    expect(q(d, 'cobalt-grid')).not.toBeNull();
    const grid = document.createElement('cobalt-grid');
    grid.id = 'late';
    document.body.append(grid);
    await flush(30);
    expect(q(d, 'cobalt-grid')).toBeNull();
    expect(grid.getAttribute('theme')).toBe('obsidian');
  });

  it('leaves a page change to a toggle attribute when the grid is let go', async () => {
    const grid = document.createElement('cobalt-grid');
    grid.id = 'target';
    document.body.append(grid);
    const d = document.createElement('cobalt-theme-designer') as D;
    d.setAttribute('for', 'target');
    document.body.append(d);
    grid.setAttribute('floating-filters', '');
    d.remove();
    await flush();
    expect(grid.hasAttribute('floating-filters')).toBe(true);
  });

  it('resets the first Copy button when Copy is pressed twice', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const d = mount();
    tab(d, 'Export').click();
    const copy = all(d, 'button').find((b) => b.textContent === 'Copy')!;
    copy.click();
    await flush();
    expect(copy.textContent).toBe('Copied');
    copy.click();
    await flush();
    await flush(1700);
    expect(copy.textContent).toBe('Copy');
  });
});
