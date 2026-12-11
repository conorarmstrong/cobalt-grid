import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it } from 'vitest';
import { CobaltGrid, getGridCell, getGridCellText, getGridHeaderCell, getGridRow, getRenderedRowIds } from '../index.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const live: Root[] = [];
afterEach(() => {
  for (const r of live.splice(0)) act(() => r.unmount());
  document.body.innerHTML = '';
});

function mount(testIds?: boolean) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  live.push(root);
  act(() =>
    root.render(
      <CobaltGrid
        rows={[{ id: 7, name: 'Ada' }, { id: 'x', name: 'Bo' }]}
        columns={[{ key: 'name', title: 'Name' }]}
        testIds={testIds}
      />
    )
  );
  return el;
}

it('finds rows, cells and headers by key', () => {
  const el = mount(true);
  expect(getRenderedRowIds(el)).toEqual(['7', 'x']);
  expect(getGridRow(el, 7)).not.toBeNull();
  expect(getGridCell(el, 'x', 'name')?.getAttribute('role')).toBe('gridcell');
  expect(getGridCellText(el, 7, 'name')).toBe('Ada');
  expect(getGridCellText(el, 99, 'name')).toBeNull();
  expect(getGridHeaderCell(el, 'name')?.textContent).toContain('Name');
});

it('adds nothing without testIds', () => {
  const el = mount();
  expect(el.querySelector('[data-row-id]')).toBeNull();
  expect(el.querySelector('.cg-row [data-col-key]')).toBeNull();
});
