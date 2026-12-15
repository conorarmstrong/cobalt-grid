import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The order in which a grid reports itself: onGridReady, the on*Change callbacks of a controlled grid and every other event callback,
// during the mount and a few interactions. Apps depend on this order, for example to read `api` before a change arrives, so it must not
// move when the code behind a callback moves into a lazily loaded part. The order is pinned for a page that has loaded every part
// (as the other tests have) and for a page that has loaded none.
vi.setConfig({ testTimeout: 30_000 });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Rec = { id: number; name: string; team: string; qty: number };
const ROWS: Rec[] = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, name: `n${i + 1}`, team: i % 2 ? 'red' : 'blue', qty: i * 3 }));
const COLUMNS = [
  { key: 'name', title: 'Name', width: 120, editable: true },
  { key: 'team', title: 'Team', width: 100 },
  { key: 'qty', title: 'Qty', dataType: 'number' as const, width: 100 },
];

/** Every callback prop the grid takes, found in the files that declare them. A callback a grid does not call adds nothing to the log. */
const DECLARED = [
  '../components/CobaltGrid.tsx',
  '../components/grid/gridEvents.ts',
  '../components/grid/scrollEvents.ts',
  '../components/grid/panelTypes.ts',
  '../components/grid/detailRows.tsx',
  '../components/grid/density.ts',
  '../hooks/useControlledGridState.ts',
  '../hooks/useColumnEvents.ts',
  '../hooks/useFilterGroupEvents.ts',
  '../hooks/useSheetTools.ts',
];
// A callback that decides something is not a notice, and a refresh waits for what it returns
const NOT_NOTICES = /^onBefore|^onRefresh$/;
function callbackNames(): string[] {
  const names = new Set<string>();
  for (const file of DECLARED) {
    const text = readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8');
    for (const m of text.matchAll(/^\s{2}(on[A-Z][A-Za-z]*)\??:/gm)) if (!NOT_NOTICES.test(m[1]!)) names.add(m[1]!);
  }
  return [...names].sort();
}

const cleanup: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0)) await fn();
  document.body.innerHTML = '';
});

/** With `isCold`, the modules are made again, so no part has loaded when the grid is drawn */
async function run(isCold: boolean): Promise<string[]> {
  if (isCold) vi.resetModules();
  const React = await import('react');
  const { createRoot } = await import('react-dom/client');
  const lib = await import('../index');
  if (isCold) {
    // The live views are what the interactions below press on
    const parts = await import('../components/lazyParts');
    await parts.domLivePart.load();
    await parts.domHeaderLivePart.load();
    await parts.inputPart.load();
  }
  const log: string[] = [];
  const names = callbackNames();
  const sleep = (ms: number) => React.act(async () => void (await new Promise((r) => setTimeout(r, ms))));

  function Controlled() {
    const [sortModel, setSortModel] = React.useState<never[]>([]);
    const [filters, setFilters] = React.useState<never[]>([]);
    const [quickSearch, setQuickSearch] = React.useState('');
    const [selectedRowIds, setSelectedRowIds] = React.useState<number[]>([]);
    const [pagination, setPagination] = React.useState({ enabled: true, pageSize: 4, pageIndex: 0 });
    const [activeCell, setActiveCell] = React.useState<{ rowId: number; colKey: string } | null>(null);
    const [grouping, setGrouping] = React.useState<{ columns: string[]; defaultExpanded: boolean }>({ columns: [], defaultExpanded: true });
    const [expandedGroups, setExpandedGroups] = React.useState<Record<string, boolean>>({});
    // Every callback logs its name. A controlled one also hands the value back, as an app that keeps the state would.
    const handlers: Record<string, (...args: unknown[]) => void> = {};
    for (const name of names) handlers[name] = () => void log.push(name);
    const control = <V,>(name: string, set: (v: V) => void) => (v: V) => {
      log.push(name);
      set(v);
    };
    return (
      <lib.CobaltGrid<Rec>
        rows={ROWS}
        columns={COLUMNS}
        getRowId={(r) => r.id}
        rowHeight={30}
        showToolbar
        enableRowSelection
        {...(handlers as object)}
        sortModel={sortModel}
        onSortModelChange={control('onSortModelChange', setSortModel as (v: unknown) => void)}
        filters={filters}
        onFiltersChange={control('onFiltersChange', setFilters as (v: unknown) => void)}
        quickSearch={quickSearch}
        onQuickSearchChange={control('onQuickSearchChange', setQuickSearch)}
        selectedRowIds={selectedRowIds}
        onSelectedRowIdsChange={control('onSelectedRowIdsChange', (v: unknown[]) => setSelectedRowIds(v as number[]))}
        pagination={pagination}
        onPaginationChange={control('onPaginationChange', (v: unknown) => setPagination(v as typeof pagination))}
        activeCell={activeCell}
        onActiveCellChange={control('onActiveCellChange', (v: unknown) => setActiveCell(v as typeof activeCell))}
        grouping={grouping}
        onGroupingChange={control('onGroupingChange', (v: unknown) => setGrouping(v as typeof grouping))}
        expandedGroups={expandedGroups}
        onExpandedGroupsChange={control('onExpandedGroupsChange', setExpandedGroups)}
        onGridReady={(api) => {
          log.push('onGridReady');
          // The api is usable the moment this is called
          log.push(`  api rows: ${api.engine.getState().rawRows.length}`);
        }}
        apiRef={apiRef as never}
      />
    );
  }
  const apiRef = { current: null as import('../index').CobaltGridApi<Rec> | null };
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  cleanup.push(() => React.act(() => root.unmount()));
  const step = (name: string) => log.push(`--- ${name}`);
  const q = (sel: string) => host.querySelector<HTMLElement>(sel)!;
  const mouse = (el: Element, type: string, init: MouseEventInit = {}) => el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init }));
  const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  const cell = (ri: number, ci: number) => q(`.cg-body [data-ri="${ri}"] [data-ci="${ci}"]`);

  step('mount');
  await React.act(async () => root.render(<Controlled />));
  await sleep(300);
  const api = apiRef.current!;

  step('click a header: sort');
  await React.act(async () => mouse(q('.cg-header-cell[data-col-key="qty"]'), 'click'));
  await sleep(100);

  step('press a cell: active cell');
  await React.act(async () => mouse(cell(1, 0), 'mousedown'));
  await React.act(async () => void window.dispatchEvent(new MouseEvent('mouseup')));
  await sleep(100);

  step('edit a cell');
  await React.act(async () => key(q('.cg-viewport'), 'F2'));
  const editor = host.querySelector<HTMLInputElement>('.cg-cell-editor');
  if (editor) {
    await React.act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(editor, 'edited');
      editor.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await React.act(async () => key(editor, 'Enter'));
  }
  await sleep(100);

  step('type in the search box');
  await React.act(async () => {
    const box = q('.cg-search-input') as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, 'n');
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await sleep(300);

  step('next page');
  const next = [...host.querySelectorAll<HTMLElement>('.cg-pagination button')].find((b) => /next/i.test(b.getAttribute('aria-label') ?? b.textContent ?? ''));
  await React.act(async () => next?.click());
  await sleep(100);

  step('select rows');
  await React.act(async () => void api.engine.setSelectedRowIds([2, 3]));
  await sleep(100);

  step('filter and group');
  await React.act(async () => void api.engine.setFilters([{ colKey: 'team', operator: 'equals', value: 'red' }]));
  await sleep(100);
  await React.act(async () => void api.engine.setGrouping({ columns: ['team'] }));
  await sleep(100);

  step('click a row');
  await React.act(async () => mouse(cell(0, 1) ?? q('.cg-body [data-ri="0"] [data-ci]'), 'click'));
  await sleep(100);

  step('resize, hide and pin a column');
  await React.act(async () => void api.engine.setColumnWidth('team', 140));
  await React.act(async () => void api.engine.setColumnPinned('name', 'left'));
  await sleep(100);

  step('unmount');
  await React.act(async () => root.unmount());
  cleanup.length = 0;
  return log;
}

describe('the order of the callbacks of a controlled grid', () => {
  // The page that has every part comes first: the page that has none makes the modules again, which the files after it would share
  it('on a page where every part has loaded', async () => {
    expect(await run(false)).toMatchSnapshot();
  });

  it('on a page where no part has loaded', async () => {
    expect(await run(true)).toMatchSnapshot();
  });
});
