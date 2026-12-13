import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../index';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

const rows = [
  { id: 1, a: 'x', b: 2 },
  { id: 2, a: 'y', b: 3 },
];
const columns = [
  { key: 'a', title: 'Alpha' },
  { key: 'b', title: 'Beta', dataType: 'number' as const },
];

async function mount(props: Partial<CobaltGridProps> = {}) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(<CobaltGrid rows={rows} columns={columns} {...props} />);
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });
}
const q = (sel: string) => host.querySelector<HTMLElement>(sel);

describe('filterPills prop', () => {
  it('draws no bar by default', async () => {
    await mount();
    expect(q('.cg-pill-bar')).toBeNull();
  });

  it('draws the pill bar above the grid and follows the engine', async () => {
    let api: CobaltGridApi | null = null;
    await mount({ filterPills: true, onGridReady: (a) => (api = a) });
    expect(q('.cg-pill-bar')).not.toBeNull();
    expect(host.querySelectorAll('.cg-pill-row')).toHaveLength(3);
    await act(async () => api!.engine.setFilters([{ colKey: 'b', operator: 'gt', value: 2 }]));
    expect(q('.cg-pill-bar')?.textContent).toContain('Beta: >2');
  });

  it('takes the rows to show', async () => {
    await mount({ filterPills: ['columns'] });
    expect(host.querySelectorAll('.cg-pill-row')).toHaveLength(1);
    expect(q('.cg-pill-bar')?.textContent).toContain('Alpha');
  });
});

describe('side bar filters panel', () => {
  it('shows saved filters and the expression box when asked', async () => {
    await mount({ sideBar: { open: 'filters', savedFilters: true, filterExpression: true } });
    expect(q('.cg-saved-filters')).not.toBeNull();
    expect(q('.cg-expr')).not.toBeNull();
  });

  it('leaves them out otherwise', async () => {
    await mount({ sideBar: { open: 'filters' } });
    expect(q('.cg-filters-panel')).not.toBeNull();
    expect(q('.cg-saved-filters')).toBeNull();
    expect(q('.cg-expr')).toBeNull();
  });
});
