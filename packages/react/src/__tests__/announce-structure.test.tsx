import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';

type Rec = Record<string, unknown>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  vi.useRealTimers();
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

const ROWS: Rec[] = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, region: i % 3 ? 'Europe' : 'Asia', name: `n${i + 1}`, budget: i }));
const COLUMNS = [
  { key: 'region', title: 'Region', width: 100 },
  { key: 'name', title: 'Name', width: 100, editable: true },
  {
    key: 'budget',
    title: 'Budget',
    dataType: 'number' as const,
    width: 100,
    editable: true,
    validators: [(v: unknown) => (Number(v) >= 0 ? true : 'must be 0 or more')],
  },
];

async function mount(props: Partial<CobaltGridProps<Rec>> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  await act(async () => {
    root.render(<CobaltGrid<Rec> rows={ROWS} columns={COLUMNS} getRowId={(d) => d.id as number} rowHeight={30} {...props} onGridReady={(a) => (api = a)} />);
  });
  await act(async () => new Promise((r) => setTimeout(r, 40)));
  live.push({ root, container });
  const said = () => (container.querySelector('.cg-sr-only[aria-live]') as HTMLElement).textContent?.replace('​', '');
  return { api: () => api as CobaltGridApi<Rec>, container, said };
}

describe('an edit that is kept but invalid', () => {
  it('says the message of the cell after the new value', async () => {
    const m = await mount();
    await act(async () => void (await m.api().commitCellEdit(1, 'budget', -5)));
    expect(m.said()).toBe('Budget set to -5. Invalid: must be 0 or more');
  });

  it('says nothing more for a valid edit', async () => {
    const m = await mount();
    await act(async () => void (await m.api().commitCellEdit(1, 'budget', 5)));
    expect(m.said()).toBe('Budget set to 5');
  });

  it('reads the wording from localeText', async () => {
    const m = await mount({ localeText: { announceEditedInvalid: '{text} bad: {message}' } });
    await act(async () => void (await m.api().commitCellEdit(1, 'budget', -5)));
    expect(m.said()).toBe('Budget set to -5 bad: must be 0 or more');
  });
});

describe('opening and closing a group', () => {
  const grouping = { grouping: { columns: ['region'], expandedGroups: {}, defaultExpanded: true } };
  const button = (c: HTMLElement) => c.querySelector<HTMLElement>('.cg-expand-btn')!;

  it('says the group and its rows, then that it collapsed', async () => {
    const m = await mount(grouping);
    await act(async () => void button(m.container).click());
    expect(m.said()).toMatch(/^Region (Asia|Europe) collapsed$/);
    await act(async () => void button(m.container).click());
    expect(m.said()).toMatch(/^Region (Asia|Europe) expanded, \d+ rows$/);
  });
});

describe('opening every group at once', () => {
  it('says nothing, since no one row was meant', async () => {
    const m = await mount({ grouping: { columns: ['region'], expandedGroups: {}, defaultExpanded: true } });
    await act(async () => void m.api().engine.collapseAll());
    await act(async () => void m.api().engine.expandAll());
    expect(m.said()).toBe('');
  });
});

describe('opening and closing a tree row', () => {
  it('says the row opened and closed', async () => {
    const rows = [
      { id: 1, parent: null, region: 'Asia', name: 'root', budget: 1 },
      { id: 2, parent: 1, region: 'Japan', name: 'leaf', budget: 2 },
    ];
    const m = await mount({ rows, treeData: { enabled: true, idField: 'id', parentIdField: 'parent', defaultExpanded: true } });
    const toggle = () => act(async () => void m.container.querySelector<HTMLElement>('.cg-body [data-ri="0"] .cg-expand-btn')!.click());
    await toggle();
    expect(m.said()).toBe('Asia collapsed');
    await toggle();
    expect(m.said()).toBe('Asia expanded');
  });
});

describe('opening and closing a detail row', () => {
  it('says the master row opened and closed', async () => {
    const m = await mount({ masterDetail: { enabled: true, detailHeight: 60 }, renderDetailRow: () => <div className="probe" /> });
    const open = () => act(async () => void m.container.querySelector<HTMLElement>('.cg-body [data-ri="0"] .cg-expand-btn')!.click());
    await open();
    expect(m.said()).toBe('Asia expanded');
    await open();
    expect(m.said()).toBe('Asia collapsed');
  });

  it('says nothing until the app opens a row it controls', async () => {
    const m = await mount({
      masterDetail: { enabled: true, detailHeight: 60 },
      renderDetailRow: () => <div />,
      expandedDetailRows: [],
      onExpandedDetailRowsChange: () => undefined,
    });
    await act(async () => void m.container.querySelector<HTMLElement>('.cg-body [data-ri="0"] .cg-expand-btn')!.click());
    expect(m.said()).toBe('');
  });
});

describe('turning a page', () => {
  const paged = { pagination: { enabled: true, pageSize: 3, pageIndex: 0 } };

  it('says the page after the keys stop, and not the first one', async () => {
    const m = await mount(paged);
    expect(m.said()).toBe('');
    vi.useFakeTimers();
    act(() => m.api().engine.setPageIndex(1));
    act(() => m.api().engine.setPageIndex(2));
    expect(m.said()).toBe('');
    await act(async () => void vi.advanceTimersByTime(300));
    expect(m.said()).toBe('Page 3 of 4');
  });

  it('says nothing when the page count changed with the data', async () => {
    const m = await mount(paged);
    vi.useFakeTimers();
    act(() => m.api().engine.setPageIndex(3));
    await act(async () => void vi.advanceTimersByTime(300));
    expect(m.said()).toBe('Page 4 of 4');
    act(() => m.api().engine.setPageSize(6));
    await act(async () => void vi.advanceTimersByTime(300));
    expect(m.said()).toBe('Page 4 of 4');
  });
});
