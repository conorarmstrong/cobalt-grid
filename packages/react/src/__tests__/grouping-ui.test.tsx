import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';

type Rec = Record<string, unknown>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  document.body.innerHTML = '';
});

const ROWS: Rec[] = Array.from({ length: 6 }, (_, i) => ({ id: i + 1, team: i % 2 ? 'a' : 'b', qty: i * 10 }));
const COLUMNS = [
  { key: 'team', title: 'Team', width: 100 },
  { key: 'qty', title: 'Qty', dataType: 'number' as const, width: 100, aggFunc: 'sum' as const },
];
const wait = async (ms = 30) => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
};

function mount(props: Partial<CobaltGridProps<Rec>> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={ROWS}
        columns={COLUMNS}
        getRowId={(d) => d.id as number}
        rowHeight={30}
        {...props}
        onGridReady={(a) => {
          api = a;
        }}
      />
    )
  );
  live.push({ root, container });
  return { container, get api() { return api as CobaltGridApi<Rec>; } };
}
const q = (c: ParentNode, sel: string) => c.querySelector<HTMLElement>(sel);

describe('group panel visibility', () => {
  it('follows showGroupPanel as before', () => {
    expect(q(mount().container, '.cg-group-panel')).toBeNull();
    expect(q(mount({ showGroupPanel: true }).container, '.cg-group-panel')).not.toBeNull();
  });

  it('shows with always, hides with never, whatever showGroupPanel says', () => {
    expect(q(mount({ groupPanelShow: 'always' }).container, '.cg-group-panel')).not.toBeNull();
    expect(q(mount({ showGroupPanel: true, groupPanelShow: 'never' }).container, '.cg-group-panel')).toBeNull();
  });

  it('onlyWhenGrouping follows the grouping', () => {
    const m = mount({ groupPanelShow: 'onlyWhenGrouping' });
    expect(q(m.container, '.cg-group-panel')).toBeNull();
    act(() => m.api.engine.setGrouping({ columns: ['team'] }));
    expect(q(m.container, '.cg-group-panel')).not.toBeNull();
    act(() => m.api.engine.setGrouping({ columns: [] }));
    expect(q(m.container, '.cg-group-panel')).toBeNull();
  });

  it('moves to the side bar as a Row groups panel', async () => {
    const m = mount({ groupPanelPosition: 'sideBar', sideBar: true });
    await wait();
    expect(q(m.container, '.cg-group-panel')).toBeNull();
    const tab = q(m.container, '[data-panel="groups"]')!;
    expect(tab).not.toBeNull();
    act(() => tab.click());
    expect(q(m.container, '.cg-groups-panel')).not.toBeNull();
    const select = q(m.container, '.cg-groups-panel select') as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.value)).toEqual(['', 'team', 'qty']);
    act(() => m.api.engine.setGrouping({ columns: ['team'] }));
    expect(q(m.container, '.cg-groups-panel .cg-chip')?.textContent).toBe('Team');
    act(() => q(m.container, '.cg-groups-panel .cg-chip-remove')!.click());
    expect(m.api.engine.getState().grouping.columns).toEqual([]);
  });

  it('side bar placement with onlyWhenGrouping adds the tab while grouped, and never leaves it out', async () => {
    const m = mount({ groupPanelPosition: 'sideBar', groupPanelShow: 'onlyWhenGrouping', sideBar: true });
    await wait();
    expect(q(m.container, '[data-panel="groups"]')).toBeNull();
    act(() => m.api.engine.setGrouping({ columns: ['team'] }));
    expect(q(m.container, '[data-panel="groups"]')).not.toBeNull();
    const n = mount({ groupPanelPosition: 'sideBar', groupPanelShow: 'never', sideBar: { panels: ['columns', 'groups'] } });
    await wait();
    expect(q(n.container, '[data-panel="groups"]')).toBeNull();
  });

  it('keeps the groups tab out of the default side bar', async () => {
    const m = mount({ sideBar: true });
    await wait();
    expect(q(m.container, '[data-panel="groups"]')).toBeNull();
    expect(q(m.container, '[data-panel="columns"]')).not.toBeNull();
  });
});

describe('render props', () => {
  it('renderGroupRow draws the whole group row', () => {
    const m = mount({
      grouping: { columns: ['team'], expandedGroups: {}, defaultExpanded: false },
      renderGroupRow: ({ value, count, toggle, expanded }) => (
        <button type="button" className="mine-full" data-open={String(expanded)} onClick={toggle}>
          {`${String(value)}:${count}`}
        </button>
      ),
    });
    const full = Array.from(m.container.querySelectorAll<HTMLElement>('.mine-full'));
    expect(full.map((f) => f.textContent)).toEqual(['b:3', 'a:3']);
    expect(q(m.container, '.cg-group-overlay')).toBeNull();
    expect(q(m.container, '.cg-row-fullwidth.cg-row-group [role="gridcell"]')?.getAttribute('aria-colspan')).toBe('2');
    act(() => full[0].click());
    expect(full[0].dataset.open).toBe('true');
    expect(m.container.querySelectorAll('.cg-row-fullwidth.cg-row-group')).toHaveLength(2);
    expect(m.container.querySelectorAll('.cg-row:not(.cg-row-group)')).toHaveLength(3);
  });

  it('renderExpandIcon draws the mark for groups, tree nodes and detail rows', () => {
    const kinds: string[] = [];
    const m = mount({
      grouping: { columns: ['team'], expandedGroups: {}, defaultExpanded: false },
      renderExpandIcon: ({ kind, expanded, defaultNode }) => {
        kinds.push(kind);
        return <span className="mine-mark" data-open={String(expanded)}>{defaultNode}</span>;
      },
    });
    expect(m.container.querySelectorAll('.mine-mark')).toHaveLength(2);
    expect(q(m.container, '.mine-mark svg')).not.toBeNull();
    expect(new Set(kinds)).toEqual(new Set(['group']));
    const tree = mount({
      rows: [{ id: 1, team: 'a', parent: null }, { id: 2, team: 'b', parent: 1 }],
      treeData: { enabled: true, parentIdField: 'parent' },
      renderExpandIcon: ({ kind }) => <i className="tree-mark">{kind}</i>,
    });
    expect(q(tree.container, '.tree-mark')?.textContent).toBe('tree');
    const detail = mount({ masterDetail: { enabled: true }, renderExpandIcon: ({ kind }) => <i className="detail-mark">{kind}</i> });
    expect(q(detail.container, '.detail-mark')?.textContent).toBe('detail');
  });

  it('renderFindBar replaces the find bar and drives the find', async () => {
    const m = mount({
      enableFind: true,
      renderFindBar: ({ query, onQuery, count, onClose }) => (
        <div className="mine-find">
          <input className="mine-find-input" value={query} onChange={(e) => onQuery(e.target.value)} />
          <span className="mine-find-count">{count}</span>
          <button type="button" className="mine-find-close" onClick={onClose} />
        </div>
      ),
    });
    act(() => void q(m.container, '.cg-viewport')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true })));
    await wait();
    expect(q(m.container, '.cg-find-bar')).toBeNull();
    const input = q(m.container, '.mine-find-input') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set as (v: string) => void;
    act(() => {
      setter.call(input, 'b');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await wait();
    expect(q(m.container, '.mine-find-count')?.textContent).toBe('3');
    act(() => q(m.container, '.mine-find-close')!.click());
    await wait();
    expect(q(m.container, '.mine-find')).toBeNull();
  });

  it('renderFloatingFilter replaces the box of a column, and can set the filter', () => {
    const m = mount({
      showFloatingFilters: true,
      renderFloatingFilter: ({ column, setFilter, filter, defaultNode }) =>
        column.key === 'team' ? (
          <button type="button" className="mine-ff" data-has={String(filter !== undefined)} onClick={() => setFilter({ colKey: 'team', operator: 'equals', value: 'a' })} />
        ) : (
          defaultNode
        ),
    });
    expect(q(m.container, '[data-filter-col="team"] .mine-ff')).not.toBeNull();
    expect(q(m.container, '[data-filter-col="qty"] .cg-floating-filter-input')).not.toBeNull();
    act(() => q(m.container, '.mine-ff')!.click());
    expect(m.api.engine.getState().filters).toHaveLength(1);
    expect(q(m.container, '.mine-ff')?.dataset.has).toBe('true');
  });
});

describe('tree rows', () => {
  it('marks the grid for guide lines, and the depth of each row, only with guideLines', () => {
    const rows = [{ id: 1, team: 'a', parent: null }, { id: 2, team: 'b', parent: 1 }, { id: 3, team: 'c', parent: 2 }];
    const off = mount({ rows, treeData: { enabled: true, parentIdField: 'parent' } });
    expect(q(off.container, '.cg-root')?.classList.contains('cg-tree-guided')).toBe(false);
    const on = mount({ rows, treeData: { enabled: true, parentIdField: 'parent', guideLines: true } });
    expect(q(on.container, '.cg-root')?.classList.contains('cg-tree-guided')).toBe(true);
    expect(Array.from(on.container.querySelectorAll<HTMLElement>('.cg-tree-cell')).map((c) => c.style.getPropertyValue('--cg-d'))).toEqual(['0', '1', '2']);
  });

  it('shows a spinner while children load, then the rows, and an error mark that retries', async () => {
    let fail = true;
    let release: () => void = () => undefined;
    const m = mount({
      rows: [{ id: 1, team: 'a', parent: null }],
      treeData: {
        enabled: true,
        parentIdField: 'parent',
        getChildren: () =>
          new Promise((resolve, reject) => {
            release = () => (fail ? reject(new Error('x')) : resolve([{ id: 2, team: 'kid' }]));
          }),
      },
    });
    const open = () => act(() => q(m.container, '.cg-expand-btn')!.click());
    open();
    expect(q(m.container, '.cg-spinner')).not.toBeNull();
    await wait();
    await act(async () => release());
    await wait();
    expect(q(m.container, '.cg-expand-btn')?.getAttribute('title')).toBe('Could not load. Select to try again.');
    fail = false;
    open();
    open();
    await wait();
    await act(async () => release());
    await wait();
    expect(q(m.container, '.cg-spinner')).toBeNull();
    expect(m.container.textContent).toContain('kid');
  });
});
