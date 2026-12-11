import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it } from 'vitest';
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

it('swaps the server data source after mount', async () => {
  const src = (tag: string) => ({ blockSize: 10, getRows: async () => ({ rows: [{ id: tag, name: tag }], total: 1 }) });
  const { api, render } = mount({ rows: undefined, serverSide: src('x') as never });
  await act(async () => {});
  render({ rows: undefined, serverSide: src('y') as never });
  await act(async () => {});
  expect(api.current!.engine.getState().visibleRows.map((r) => r.id)).toEqual(['y']);
});
