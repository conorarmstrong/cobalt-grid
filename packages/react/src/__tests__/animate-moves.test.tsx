import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';

type Rec = { id: string; name: string; n: number };

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Root[] = [];
afterEach(() => {
  for (const r of live.splice(0)) act(() => r.unmount());
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  delete (HTMLElement.prototype as { animate?: unknown }).animate;
});

const animate = vi.fn();
function withAnimation(reduced = false) {
  animate.mockReset();
  (HTMLElement.prototype as unknown as { animate: unknown }).animate = animate;
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: reduced && q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {} }));
}

async function mount(props: Partial<CobaltGridProps<Rec>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  live.push(root);
  let api: CobaltGridApi<Rec> | null = null;
  const rows: Rec[] = [3, 1, 2].map((n) => ({ id: `r${n}`, name: `n${n}`, n }));
  await act(async () => {
    root.render(
      <CobaltGrid<Rec>
        rows={rows}
        getRowId={(d) => d.id}
        rowHeight={30}
        columns={[
          { key: 'name', title: 'Name', width: 100 },
          { key: 'n', title: 'N', dataType: 'number', width: 80 },
        ]}
        onGridReady={(a) => (api = a)}
        {...props}
      />
    );
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
  return { el, engine: () => api!.engine };
}
const moves = () => animate.mock.calls.map((c) => c[0][0].transform as string);

describe('animateRows', () => {
  it('slides each row from where it was after a sort', async () => {
    withAnimation();
    const m = await mount({ animateRows: true });
    expect(animate).not.toHaveBeenCalled();
    act(() => m.engine().setSortModel([{ colKey: 'n', direction: 'asc' }]));
    // Rows 3,1,2 become 1,2,3: row 1 moves up one row, row 2 up one, row 3 down two. Heights are 30.
    expect(moves().sort()).toEqual(['translateY(-60px)', 'translateY(30px)', 'translateY(30px)']);
    expect(animate.mock.calls[0][1]).toMatchObject({ duration: 200 });
  });

  it('takes the duration from animationDuration', async () => {
    withAnimation();
    const m = await mount({ animateRows: true, animationDuration: 90 });
    act(() => m.engine().setSortModel([{ colKey: 'n', direction: 'asc' }]));
    expect(animate.mock.calls[0][1]).toMatchObject({ duration: 90 });
  });

  it('does not animate when off, for a user who prefers reduced motion, or when nothing moved', async () => {
    withAnimation();
    const off = await mount({});
    act(() => off.engine().setSortModel([{ colKey: 'n', direction: 'asc' }]));
    expect(animate).not.toHaveBeenCalled();
    withAnimation(true);
    const reduced = await mount({ animateRows: true });
    act(() => reduced.engine().setSortModel([{ colKey: 'n', direction: 'asc' }]));
    expect(animate).not.toHaveBeenCalled();
    withAnimation();
    const same = await mount({ animateRows: true });
    act(() => same.engine().setSortModel([{ colKey: 'name', direction: 'desc' }]));
    act(() => same.engine().setSortModel([{ colKey: 'name', direction: 'desc' }]));
    animate.mockReset();
    act(() => same.engine().setSortModel([{ colKey: 'name', direction: 'desc' }]));
    expect(animate).not.toHaveBeenCalled();
  });

  it('does not fail where the browser has no Web Animations API', async () => {
    animate.mockReset();
    const m = await mount({ animateRows: true });
    expect(() => act(() => m.engine().setSortModel([{ colKey: 'n', direction: 'asc' }]))).not.toThrow();
  });
});

describe('animateColumns', () => {
  it('slides the header and the cells of columns that moved', async () => {
    withAnimation();
    const m = await mount({ animateColumns: true });
    expect(animate).not.toHaveBeenCalled();
    act(() => m.engine().moveColumn('n', 'name', 'before'));
    const list = moves();
    // N (80 wide) moves to the start, Name (100 wide) moves 80 along. A header and three cells each.
    expect(list.filter((t) => t === 'translateX(100px)')).toHaveLength(4);
    expect(list.filter((t) => t === 'translateX(-80px)')).toHaveLength(4);
  });

  it('leaves columns alone when only their width changes', async () => {
    withAnimation();
    const m = await mount({ animateColumns: true });
    act(() => m.engine().setColumnWidth('name', 160));
    expect(animate).not.toHaveBeenCalled();
  });
});
