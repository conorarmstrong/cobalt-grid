import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { savePivotLayout, type PivotChangedEvent } from '@cobalt-grid/core';
import { CobaltGrid, type CobaltGridApi } from '../index.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

const rows = [
  { id: 1, region: 'EMEA', revenue: 10 },
  { id: 2, region: 'AMER', revenue: 20 },
];
const columns = [
  { key: 'region', title: 'Region' },
  { key: 'revenue', title: 'Revenue', dataType: 'number' as const },
];

describe('onPivotChanged prop', () => {
  it('is told when the pivot settings change and when a layout is saved', async () => {
    const seen: PivotChangedEvent[] = [];
    const api = { current: null } as React.MutableRefObject<CobaltGridApi<(typeof rows)[number]> | null>;
    const host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(<CobaltGrid rows={rows} columns={columns} apiRef={api} onPivotChanged={(e) => seen.push(e)} />);
    });
    await act(async () => new Promise((r) => setTimeout(r, 80)));
    act(() => api.current!.engine.setPivot({ enabled: true, rowGroupColumns: ['region'], valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }] }));
    expect(seen.at(-1)).toMatchObject({ type: 'config', pivot: { enabled: true, rowGroupColumns: ['region'] }, layouts: [] });
    act(() => savePivotLayout(api.current!.engine, 'mine'));
    expect(seen.at(-1)).toMatchObject({ type: 'layouts', layouts: ['mine'] });
    const count = seen.length;
    expect(vi.isMockFunction(seen)).toBe(false);
    act(() => root!.unmount());
    root = null;
    act(() => void api.current?.engine.setPivot({ enabled: false }));
    expect(seen.length).toBe(count);
  });
});
