import { describe, it, expect, afterEach, vi } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import type { CobaltGridElement } from '../index';
import { S } from '../../../../e2e/element-selectors';

type Row = Record<string, unknown>;

afterEach(() => {
  document.body.replaceChildren();
});

// The header part is its own download. The test setup loads it first, so this test starts from fresh modules, as a page's first load does.
describe('the first draw of the header', () => {
  it('has the column titles, sort marks, widths and ARIA before the header part has loaded', async () => {
    vi.resetModules();
    const { defineCobaltGridElement } = await import('../index');
    const { headerPart } = await import('../parts');
    // The sort is drawn as rows, so the filter and sort code is in. It is a part of its own.
    await (await import('@cobalt-grid/core')).preload('pipeline', 'infer');
    defineCobaltGridElement();
    expect(headerPart.get()).toBeFalsy();
    const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
    document.body.appendChild(el);
    const columns: ColumnDef<Row>[] = [
      { key: 'a', title: 'Alpha', width: 100 },
      { key: 'b', title: 'Beta', width: 140, pinned: 'right' },
    ];
    el.columns = columns;
    el.rows = [{ id: 1, a: 'x', b: 2 }];
    el.gridEngine.setSortModel([{ colKey: 'a', direction: 'asc' }]);

    // Synchronously, in the same turn as the first body draw
    expect(headerPart.get()).toBeFalsy();
    const root = el.shadowRoot!;
    const a = root.querySelector<HTMLElement>(`${S.headerCell}[data-col-key="a"]`)!;
    const b = root.querySelector<HTMLElement>(`${S.headerCell}[data-col-key="b"]`)!;
    expect(a.querySelector('.cg-header-label')!.textContent).toBe('Alpha');
    expect(b.querySelector('.cg-header-label')!.textContent).toBe('Beta');
    expect(a.getAttribute('aria-sort')).toBe('ascending');
    expect(a.querySelector('.cg-sort-indicator')).not.toBeNull();
    expect(a.style.width).toBe('100px');
    expect(b.style.width).toBe('140px');
    expect(a.getAttribute('role')).toBe('columnheader');
    expect(a.getAttribute('aria-colindex')).toBe('1');
    expect(b.classList.contains('cg-pinned-right')).toBe(true);
    expect(root.querySelector(S.headerRow)!.getAttribute('aria-rowindex')).toBe('1');
    // The body drew in the same turn
    expect(root.querySelectorAll(`${S.body} ${S.row}`).length).toBe(1);
    // The styles for the names are in the first style sheet
    expect(root.querySelector('style')!.textContent).toContain('.cg-header-cell');

    // The interactive header takes over the same cells
    await headerPart.load();
    await new Promise<void>((r) => setTimeout(r, 0));
    const after = root.querySelector<HTMLElement>(`${S.headerCell}[data-col-key="a"]`)!;
    expect(after.querySelector('.cg-header-label')!.textContent).toBe('Alpha');
    expect(after.getAttribute('aria-sort')).toBe('ascending');
    after.click();
    expect(el.gridEngine.getState().sortModel).toEqual([{ colKey: 'a', direction: 'desc' }]);
  });
});

describe('a double click before the header part has loaded', () => {
  it('opens the rename box once the header part arrives', async () => {
    vi.resetModules();
    const { defineCobaltGridElement } = await import('../index');
    const { headerPart } = await import('../parts');
    defineCobaltGridElement();
    const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
    document.body.appendChild(el);
    el.columns = [{ key: 'a', title: 'Alpha', width: 100, renameable: true }];
    el.rows = [{ id: 1, a: 'x' }];
    expect(headerPart.get()).toBeFalsy();
    const root = el.shadowRoot!;
    const cell = root.querySelector<HTMLElement>(`${S.headerCell}[data-col-key="a"]`)!;
    cell.querySelector('.cg-header-label')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }));
    await vi.waitFor(() => expect(root.querySelector('.cg-header-rename')).not.toBeNull(), { timeout: 8000 });
  }, 15000);
});
