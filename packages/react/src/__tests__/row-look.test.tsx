import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import { densityRowHeight } from '../components/grid/density.js';

type Rec = Record<string, unknown>;
type Props = CobaltGridProps<Rec>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

const ROWS: Rec[] = Array.from({ length: 6 }, (_, i) => ({ id: i + 1, name: `n${i + 1}` }));

function mount(props: Partial<Props> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  let current = props;
  const render = () =>
    root.render(
      <CobaltGrid<Rec>
        rows={ROWS}
        columns={[{ key: 'name', title: 'Name', width: 120 }]}
        getRowId={(d) => d.id as number}
        rowHeight={40}
        {...current}
        onGridReady={(a) => (api = a)}
      />
    );
  act(render);
  live.push({ root, container });
  return {
    container,
    api: () => api as CobaltGridApi<Rec>,
    rerender: (next: Partial<Props>) => {
      current = { ...current, ...next };
      act(render);
    },
  };
}
const root = (c: HTMLElement) => c.querySelector('.cg-root') as HTMLElement;

describe('stripes and lines', () => {
  it('adds no class until a prop is set', () => {
    const cls = root(mount().container).className;
    expect(cls).not.toMatch(/cg-stripes|cg-no-/);
  });
  it('adds a class for each switch', () => {
    const m = mount({ stripedRows: true, showRowLines: false, showColumnLines: false });
    expect(root(m.container).className).toContain('cg-stripes');
    expect(root(m.container).className).toContain('cg-no-row-lines');
    expect(root(m.container).className).toContain('cg-no-column-lines');
    m.rerender({ stripedRows: false, showRowLines: true, showColumnLines: true });
    expect(root(m.container).className).toContain('cg-no-stripes');
    expect(root(m.container).className).not.toContain('cg-no-row-lines');
  });
});

describe('density', () => {
  const height = (m: { api: () => CobaltGridApi<Rec> }) => m.api().engine.getVirtualizer().getRowHeight(0);

  it('scales the row height', () => {
    expect(densityRowHeight(40, 'standard')).toBe(40);
    expect(densityRowHeight(40, 'compact')).toBe(30);
    expect(densityRowHeight(40, 'comfortable')).toBe(50);
    expect(densityRowHeight(12, 'compact')).toBe(16);
    expect(height(mount())).toBe(40);
    expect(height(mount({ density: 'compact' }))).toBe(30);
  });

  it('steps through the densities from the toolbar and says so', () => {
    const onDensityChange = vi.fn();
    const m = mount({ showDensityToggle: true, onDensityChange });
    const btn = () => [...m.container.querySelectorAll<HTMLButtonElement>('.cg-toolbar .cg-btn')].find((b) => b.textContent?.startsWith('Density')) as HTMLButtonElement;
    expect(btn().textContent).toBe('Density: Standard');
    act(() => btn().click());
    expect(btn().textContent).toBe('Density: Compact');
    expect(height(m)).toBe(30);
    expect(onDensityChange).toHaveBeenCalledWith('compact');
    expect(m.container.textContent).toContain('Row density: Compact');
    act(() => btn().click());
    expect(height(m)).toBe(50);
  });

  it('follows the prop when it is controlled', () => {
    const m = mount({ density: 'compact', onDensityChange: () => undefined, showDensityToggle: true });
    const btn = m.container.querySelector('.cg-toolbar .cg-btn[title="Density"]') as HTMLButtonElement;
    act(() => btn.click());
    expect(height(m)).toBe(30);
    m.rerender({ density: 'comfortable' });
    expect(height(m)).toBe(50);
  });

  it('a value alone is applied again when it changes, and the toggle still works between', () => {
    const m = mount({ density: 'compact', showDensityToggle: true });
    expect(height(m)).toBe(30);
    const btn = m.container.querySelector('.cg-toolbar .cg-btn[title="Density"]') as HTMLButtonElement;
    act(() => btn.click());
    expect(height(m)).toBe(50);
    m.rerender({ density: 'compact' });
    expect(height(m)).toBe(50);
    m.rerender({ density: 'standard' });
    expect(height(m)).toBe(40);
  });
});

describe('full-width rows', () => {
  it('draws one panel in place of the cells, and leaves the data alone', () => {
    const m = mount({
      isFullWidthRow: (r) => r.id === 3,
      renderFullWidthRow: ({ row, rowIndex }) => <b className="banner">{`banner ${String(row.id)} at ${rowIndex}`}</b>,
    });
    const el = m.container.querySelector('.cg-body [data-ri="2"]') as HTMLElement;
    expect(el.className).toContain('cg-row-fullwidth');
    expect(el.querySelector('.banner')?.textContent).toBe('banner 3 at 2');
    expect(el.querySelector('[data-ci]')).toBeNull();
    expect(m.container.querySelector('.cg-body [data-ri="1"] [data-ci]')).not.toBeNull();
    expect(m.api().engine.getState().visibleRows).toHaveLength(6);
  });

  it('does nothing without the renderer', () => {
    const m = mount({ isFullWidthRow: () => true });
    expect(m.container.querySelector('.cg-row-fullwidth')).toBeNull();
  });
});

describe('overscan', () => {
  const many: Rec[] = Array.from({ length: 200 }, (_, i) => ({ id: i + 1, name: `n${i + 1}` }));
  const drawn = (m: { container: HTMLElement }) => m.container.querySelectorAll('.cg-body [data-ri]').length;

  it('draws every row with rowOverscan all, and fewer with a small number', () => {
    const all = mount({ rows: many, rowOverscan: 'all' });
    expect(drawn(all)).toBe(200);
    const m = mount({ rows: many, rowOverscan: 0 });
    const small = drawn(m);
    m.rerender({ rowOverscan: 10 });
    expect(drawn(m)).toBeGreaterThan(small);
    expect(drawn(m)).toBeLessThan(200);
  });

  it('draws every column with columnOverscan all', () => {
    const wide = Array.from({ length: 30 }, (_, i) => ({ key: `c${i}`, title: `C${i}`, width: 120 }));
    const row = Object.fromEntries(wide.map((c) => [c.key, 1]));
    const plain = mount({ columns: wide, rows: [{ id: 1, ...row }] });
    const full = mount({ columns: wide, rows: [{ id: 1, ...row }], columnOverscan: 'all' });
    const cells = (m: { container: HTMLElement }) => m.container.querySelectorAll('.cg-body [data-ri="0"] [data-ci]').length;
    expect(cells(full)).toBe(30);
    expect(cells(plain)).toBeLessThan(30);
  });
});
