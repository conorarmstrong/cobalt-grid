import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../index.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Rec = { id: number; name: string; parent?: number };
const live: Root[] = [];
afterEach(() => {
  for (const r of live.splice(0)) act(() => r.unmount());
  document.body.innerHTML = '';
});

const rows: Rec[] = [
  { id: 1, name: 'a' },
  { id: 2, name: 'b', parent: 1 },
  { id: 3, name: 'c' },
];

function mount(props: Partial<CobaltGridProps<Rec>>) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  live.push(root);
  const apiRef = { current: null } as React.MutableRefObject<CobaltGridApi<Rec> | null>;
  const render = (p: Partial<CobaltGridProps<Rec>>) =>
    act(() => root.render(<CobaltGrid<Rec> rows={rows} columns={[{ key: 'name', title: 'Name' }]} apiRef={apiRef} {...p} />));
  render(props);
  return { api: apiRef, render };
}

it('turns tree data on and off after mount, and ignores an inline copy', () => {
  const { api, render } = mount({});
  const state = () => api.current!.engine.getState();
  expect(state().treeData.enabled).toBe(false);
  render({ treeData: { enabled: true, parentIdField: 'parent', idField: 'id' } });
  expect(state().treeData.enabled).toBe(true);
  expect(state().visibleRows.length).toBe(3);
  render({ treeData: { enabled: true, parentIdField: 'parent', idField: 'id', defaultExpanded: false } });
  expect(state().visibleRows.length).toBe(2);
  render({});
  expect(state().treeData.enabled).toBe(false);
});

it('turns master-detail on after mount', () => {
  const { api, render } = mount({});
  render({ masterDetail: { enabled: true, detailHeight: 100 } });
  expect(api.current!.engine.getState().masterDetail.enabled).toBe(true);
  expect(api.current!.engine.getState().masterDetail.detailHeight).toBe(100);
});

it('follows a changed compound filter and clears it when removed', () => {
  const { api, render } = mount({});
  const cf = (v: string) => ({ logic: 'AND' as const, conditions: [{ colKey: 'name', operator: 'equals', value: v }] });
  render({ compoundFilter: cf('a') as never });
  expect(api.current!.engine.getState().visibleRows.map((r) => r.id)).toEqual([1]);
  render({ compoundFilter: cf('a') as never });
  render({ compoundFilter: cf('c') as never });
  expect(api.current!.engine.getState().visibleRows.map((r) => r.id)).toEqual([3]);
  render({});
  expect(api.current!.engine.getState().visibleRows.length).toBe(3);
});

it('ignores a new server data source while one is set, and follows it on and off', async () => {
  const getRows = vi.fn(async () => ({ rows: [{ id: 'x', name: 'x' }], total: 1 }));
  const { api, render } = mount({ rows: undefined, serverSide: { blockSize: 10, getRows } as never });
  await act(async () => {});
  const calls = getRows.mock.calls.length;
  const swap = vi.spyOn(api.current!.engine, 'setServerSide');
  // An inline object is new on every render
  render({ rows: undefined, serverSide: { blockSize: 10, getRows: async () => ({ rows: [{ id: 'y', name: 'y' }], total: 1 }) } as never });
  await act(async () => {});
  expect(swap).not.toHaveBeenCalled();
  expect(getRows.mock.calls.length).toBe(calls);
  expect(api.current!.engine.getState().visibleRows.map((r) => r.id)).toEqual(['x']);
  render({ rows });
  expect(swap).toHaveBeenCalledWith(null);
});

it('keeps tree state when only an inline function is new, and calls the latest one', () => {
  let seen = '';
  const tree = (tag: string) => ({
    enabled: true,
    idField: 'id',
    getDataPath: (d: Rec) => {
      seen = tag;
      return d.parent ? [String(d.parent), String(d.id)] : [String(d.id)];
    },
  });
  const { api, render } = mount({ treeData: tree('a') as never });
  const set = vi.spyOn(api.current!.engine, 'setTreeData');
  render({ treeData: tree('b') as never });
  expect(set).not.toHaveBeenCalled();
  act(() => api.current!.engine.invalidateCaches());
  expect(seen).toBe('b');
  const detail = vi.spyOn(api.current!.engine, 'setMasterDetail');
  render({ treeData: tree('b') as never, masterDetail: { enabled: true, isRowMaster: () => true } });
  render({ treeData: tree('b') as never, masterDetail: { enabled: true, isRowMaster: () => true } });
  expect(detail).toHaveBeenCalledTimes(1);
});
