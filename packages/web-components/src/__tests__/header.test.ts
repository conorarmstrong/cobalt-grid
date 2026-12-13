import { describe, it, expect, afterEach } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();

type Row = Record<string, unknown>;

function mount(attrs: Record<string, string> = {}): CobaltGridElement<Row> {
  const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.appendChild(el);
  return el;
}
const q = (el: CobaltGridElement, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const qa = (el: CobaltGridElement, sel: string) => Array.from(el.shadowRoot!.querySelectorAll(sel)) as HTMLElement[];

afterEach(() => {
  document.body.replaceChildren();
});

// What the element's header does now that the shared renderer draws it. Each test is a behaviour the old header did not have.
describe('the header drawn by the shared renderer', () => {
  const columns = (): ColumnDef<Row>[] => [
    { key: 'a', title: 'A', width: 100 },
    { key: 'b', title: 'B', width: 100 },
    { key: 'c', title: 'C', width: 100, pinned: 'right' },
  ];

  it('draws the public classes and the id scheme of the React grid', () => {
    const el = mount();
    el.columns = columns();
    el.rows = [{ id: 1, a: 1, b: 2, c: 3 }];
    expect(q(el, '.cg-header[role="rowgroup"]')).not.toBeNull();
    const a = q(el, `${S.headerCell}[data-col-key="a"]`);
    expect(a.className).toBe('cg-header-cell cg-cell-center-zone');
    expect(a.id).toMatch(/-hdr-header-0$/);
    expect(q(el, `${S.headerCell}[data-col-key="c"]`).classList.contains('cg-pinned-right')).toBe(true);
    expect(q(el, S.headerRow).getAttribute('aria-rowindex')).toBe('1');
  });

  it('widens a right pinned column when its handle is dragged towards the start', () => {
    const el = mount();
    el.columns = columns();
    el.rows = [{ id: 1, a: 1, b: 2, c: 3 }];
    const handle = q(el, `${S.headerCell}[data-col-key="c"] ${S.resizer}`);
    handle.dispatchEvent(new MouseEvent('mousedown', { clientX: 300, bubbles: true, cancelable: true }));
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: 260 }));
    document.dispatchEvent(new MouseEvent('mouseup'));
    expect(el.gridEngine.getColumnWidth('c')).toBe(140);
  });

  it('empties a floating filter with its clear button', () => {
    const el = mount({ 'floating-filters': '' });
    el.columns = columns();
    el.rows = [{ id: 1, a: 'x', b: 2, c: 3 }];
    expect(q(el, `${S.filterCell}[data-filter-col="a"] .cg-clear-btn`)).toBeNull();
    el.gridEngine.setColumnFilter({ colKey: 'a', operator: 'contains', value: 'x' }, 'a');
    q(el, `${S.filterCell}[data-filter-col="a"] .cg-clear-btn`).click();
    expect(el.gridEngine.getState().filters).toEqual([]);
  });

  it('shows two levels of group headers, each with its own row, and collapses by group key', () => {
    const el = mount();
    el.columns = [
      { key: 'a', title: 'A', width: 100, groupHeader: ['All', 'Left'] },
      { key: 'b', title: 'B', width: 100, groupHeader: ['All', 'Left'] },
      { key: 'c', title: 'C', width: 100, groupHeader: ['All', 'Right'] },
    ] as ColumnDef<Row>[];
    el.rows = [{ id: 1, a: 1, b: 2, c: 3 }];
    expect(qa(el, S.bandRow)).toHaveLength(2);
    expect(q(el, S.headerRow + ':not(' + S.bandRow + ')').getAttribute('aria-rowindex')).toBe('3');
    expect(q(el, '[role="row"][aria-rowindex="1"]').className).toContain('cg-header-row-bands');
    const left = qa(el, S.band).find((b) => b.textContent!.includes('Left'))!;
    left.click();
    expect(el.gridEngine.getState().visibleColumns.map((c) => c.key)).toEqual(['a', 'c']);
  });

  it('numbers the body rows after every row of group headers', () => {
    const el = mount();
    el.columns = [{ key: 'a', title: 'A', width: 100, groupHeader: ['One', 'Two'] }] as ColumnDef<Row>[];
    el.rows = [{ id: 1, a: 1 }];
    expect(q(el, `${S.row}[data-ri="0"]`).getAttribute('aria-rowindex')).toBe('4');
    expect(q(el, '[role="grid"]').getAttribute('aria-rowcount')).toBe('4');
  });
});
