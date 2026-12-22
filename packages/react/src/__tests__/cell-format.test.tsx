import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { preload, setCellFormats, workbookToXlsxBytes, Workbook } from '@cobalt-grid/core';
import { cellFormatsPart } from '@cobalt-grid/core/internal';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import { CobaltWorkbook, type CobaltWorkbookApi } from '../components/CobaltWorkbook.js';
import { formatBarPart } from '../components/lazyParts.js';

type Rec = Record<string, unknown>;

beforeAll(async () => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await Promise.all([preload('formulas'), cellFormatsPart.load(), formatBarPart.load()]);
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

async function mount(props: Partial<CobaltGridProps<Rec>> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  live.push({ root, container });
  let api: CobaltGridApi<Rec> | null = null;
  const draw = (more: Partial<CobaltGridProps<Rec>> = {}) =>
    act(async () =>
      root.render(
        <CobaltGrid<Rec>
          rows={[{ id: 1, a: 1, b: 'x' }, { id: 2, a: 2, b: 'y' }, { id: 3, a: 3, b: 'z' }]}
          columns={[{ key: 'a', title: 'A', dataType: 'number', editable: true }, { key: 'b', title: 'B', editable: true }, { key: 'c', title: 'Locked' }]}
          getRowId={(d) => d.id as number}
          enableCellFormatting
          {...props}
          {...more}
          onGridReady={(a) => {
            api = a;
          }}
        />
      )
    );
  await draw();
  const cell = (ri: number, ci: number) => container.querySelector(`.cg-body [data-ri="${ri}"] [data-ci="${ci}"]`) as HTMLElement;
  const select = (r0: number, c0: number, r1 = r0, c1 = c0) =>
    act(() => {
      api!.engine.setActiveCell({ rowIndex: r0, colIndex: c0 });
      api!.engine.setSelectionRanges([{ start: { rowIndex: r0, colIndex: c0 }, end: { rowIndex: r1, colIndex: c1 } }]);
    });
  const press = (label: string) => act(() => container.querySelector<HTMLElement>(`.cg-fmt-bar [aria-label="${label}"]`)!.click());
  const choose = (label: string, value: string) =>
    act(() => {
      const s = container.querySelector<HTMLSelectElement>(`.cg-fmt-bar select[aria-label="${label}"]`)!;
      s.value = value;
      s.dispatchEvent(new Event('change', { bubbles: true }));
    });
  const formats = (id: number) => api!.engine.getRowById(id)?.formats;
  return { container, api: () => api!, cell, select, press, choose, formats, draw };
}
type M = Awaited<ReturnType<typeof mount>>;

const clip = (m: M, type: 'copy' | 'paste', data: Record<string, string> = {}) => {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(e, { clipboardData: { setData: (k: string, v: string) => (data[k] = v), getData: (k: string) => data[k] ?? '' } });
  act(() => void m.container.querySelector('.cg-viewport')!.dispatchEvent(e));
  return data;
};

describe('the formatting toolbar', () => {
  it('formats the selection, shows the active cell, and undoes in one step', async () => {
    const m = await mount();
    m.select(0, 0, 1, 1);
    m.press('Bold');
    expect(m.cell(0, 0).style.fontWeight).toBe('700');
    expect(m.cell(1, 1).style.fontWeight).toBe('700');
    expect(m.cell(2, 0).style.fontWeight).toBe('');
    expect(m.container.querySelector('[aria-label="Bold"]')!.getAttribute('aria-pressed')).toBe('true');
    act(() => m.api().undo());
    expect(m.cell(0, 0).style.fontWeight).toBe('');
    expect(m.cell(1, 1).style.fontWeight).toBe('');
    act(() => m.api().redo());
    m.press('Bold');
    expect(m.formats(1)).toEqual({});
  });

  it('picks a fill, keeps the text readable, and clears', async () => {
    const m = await mount();
    m.select(0, 1);
    m.press('Fill colour');
    const pop = m.container.querySelector('.cg-fmt-pop')!;
    act(() => pop.querySelector<HTMLElement>('[aria-label="Yellow"]')!.click());
    expect(m.container.querySelector('.cg-fmt-pop')).toBeNull();
    expect(m.cell(0, 1).style.backgroundColor).toBe('rgb(255, 255, 0)');
    expect(m.cell(0, 1).style.color).toBe('rgb(0, 0, 0)');
    m.press('Clear formatting');
    expect(m.cell(0, 1).style.backgroundColor).toBe('');
  });

  it('sets number formats, borders and alignment', async () => {
    const m = await mount();
    m.select(0, 0, 1, 1);
    m.choose('Number format', 'percent');
    expect(m.cell(0, 0).textContent).toBe('100.00%');
    expect(m.cell(0, 1).textContent).toBe('x');
    m.choose('Borders', 'outer');
    expect(Object.keys(m.formats(1)!.a).filter((k) => k.startsWith('border'))).toEqual(['borderTop', 'borderLeft']);
    expect(Object.keys(m.formats(2)!.b).filter((k) => k.startsWith('border'))).toEqual(['borderRight', 'borderBottom']);
    m.press('Align centre');
    expect(m.cell(0, 0).style.justifyContent).toBe('center');
  });

  it('leaves cells the user cannot edit alone, and hides in a read-only grid', async () => {
    const m = await mount();
    m.select(0, 1, 0, 2);
    m.press('Italic');
    expect(Object.keys(m.formats(1)!)).toEqual(['b']);
    await m.draw({ readOnly: true });
    expect(m.container.querySelector<HTMLElement>('.cg-fmt-bar')!.hidden).toBe(true);
    // The formats are still drawn
    expect(m.cell(0, 1).style.fontStyle).toBe('italic');
  });

  it('takes Ctrl+B, and moves between its controls with the arrow keys', async () => {
    const m = await mount();
    m.select(0, 0);
    act(() => void m.container.querySelector('.cg-viewport')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true, cancelable: true })));
    expect(m.formats(1)).toEqual({ a: { bold: true } });
    const bold = m.container.querySelector<HTMLElement>('[aria-label="Bold"]')!;
    bold.focus();
    bold.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Italic');
    expect(m.container.querySelectorAll('.cg-fmt-bar [tabindex="0"]')).toHaveLength(1);
  });
});

describe('formats travel with the cells', () => {
  it('through copy and paste, as one undo step with the values', async () => {
    const m = await mount();
    act(() => void setCellFormats(m.api().engine, [{ rowId: 1, colKey: 'a', format: { fill: '#ff0000', bold: true } }]));
    m.select(0, 0);
    const data = clip(m, 'copy');
    expect(data['text/html']).toContain('background-color:#ff0000');
    act(() => void setCellFormats(m.api().engine, [{ rowId: 3, colKey: 'a', format: { italic: true } }]));
    m.select(2, 0);
    clip(m, 'paste', data);
    expect(m.cell(2, 0).textContent).toBe('1');
    expect(m.formats(3)).toEqual({ a: { fill: '#ff0000', bold: true } });
    act(() => m.api().undo());
    expect(m.cell(2, 0).textContent).toBe('3');
    expect(m.formats(3)).toEqual({ a: { italic: true } });
  });

  it('but not when the pasted text came from elsewhere', async () => {
    const m = await mount();
    act(() => void setCellFormats(m.api().engine, [{ rowId: 1, colKey: 'a', format: { bold: true } }]));
    m.select(0, 0);
    clip(m, 'copy');
    m.select(1, 0);
    clip(m, 'paste', { 'text/plain': '77' });
    expect(m.formats(2)).toBeUndefined();
  });

  it('through sorting, and through new rows from an app that keeps them', async () => {
    const m = await mount();
    act(() => void setCellFormats(m.api().engine, [{ rowId: 1, colKey: 'a', format: { bold: true } }]));
    act(() => m.api().engine.setSortModel([{ colKey: 'a', direction: 'desc' }]));
    await vi.waitFor(() => expect(m.cell(2, 0).style.fontWeight).toBe('700'));
    await m.draw({ rows: [{ id: 1, a: 50, b: 'x' }] });
    expect(m.cell(0, 0).textContent).toBe('50');
    expect(m.cell(0, 0).style.fontWeight).toBe('700');
  });
});

describe('a paste or fill writes formats only where it wrote values', () => {
  const bold = (m: M, id: number, key = 'a') => act(() => void setCellFormats(m.api().engine, [{ rowId: id, colKey: key, format: { bold: true } }]));

  it('follows its row when the paste sorts the grid', async () => {
    const m = await mount();
    act(() => m.api().engine.setSortModel([{ colKey: 'a', direction: 'asc' }]));
    await vi.waitFor(() => expect(m.cell(0, 0).textContent).toBe('1'));
    bold(m, 3);
    m.select(2, 0);
    const data = clip(m, 'copy');
    act(() => m.api().engine.updateCell(3, 'a', 9));
    data['text/plain'] = '3';
    m.select(0, 0);
    clip(m, 'paste', data);
    expect(m.formats(1)).toEqual({ a: { bold: true } });
    expect(m.formats(2)).toBeUndefined();
  });

  it('leaves cells that refuse the paste as they are', async () => {
    const m = await mount({
      columns: [{ key: 'a', title: 'A', dataType: 'number', editable: true }, { key: 'b', title: 'B', editable: true, pasteable: false }, { key: 'c', title: 'C', editable: true }],
      onBeforeCellChange: (e: { column: { key: string } }) => (e.column.key === 'c' ? false : undefined),
    } as never);
    bold(m, 1);
    m.select(0, 0);
    const data = clip(m, 'copy');
    m.select(1, 1);
    clip(m, 'paste', data);
    m.select(1, 2);
    clip(m, 'paste', data);
    expect(m.formats(2)).toBeUndefined();
  });

  it('leaves formats alone when the app takes the edits over', async () => {
    const onCellEditRequest = vi.fn();
    const m = await mount({ onCellEditRequest } as never);
    bold(m, 1);
    m.select(0, 0);
    const data = clip(m, 'copy');
    m.select(1, 0);
    clip(m, 'paste', data);
    expect(onCellEditRequest).toHaveBeenCalled();
    expect(m.formats(2)).toBeUndefined();
  });

  it('joins its own undo step when the app edits another cell in answer', async () => {
    let derived = false;
    const m: M = await mount({
      onCellValueChanged: () => {
        if (derived) return;
        derived = true;
        m.api().engine.pushUndoAction('App step', { undo: () => undefined, redo: () => undefined });
      },
    } as never);
    bold(m, 1);
    m.select(0, 0);
    const data = clip(m, 'copy');
    m.select(1, 0);
    clip(m, 'paste', data);
    expect(m.formats(2)).toEqual({ a: { bold: true } });
    act(() => m.api().undo());
    expect(m.formats(2)).toEqual({ a: { bold: true } });
    act(() => m.api().undo());
    expect(m.formats(2)).toEqual({});
  });

  it('gives rows the paste added their formats, and again on redo', async () => {
    const m = await mount({ pasteAddsRows: true });
    act(() => void setCellFormats(m.api().engine, [{ rowId: 1, colKey: 'a', format: { fill: '#ffff00' } }, { rowId: 2, colKey: 'a', format: { italic: true } }]));
    m.select(0, 0, 1, 0);
    const data = clip(m, 'copy');
    m.select(2, 0);
    clip(m, 'paste', data);
    const added = () => m.api().engine.getState().rawRows[3];
    expect(m.formats(3)).toEqual({ a: { fill: '#ffff00' } });
    expect(added().formats).toEqual({ a: { italic: true } });
    act(() => m.api().undo());
    expect(added()).toBeUndefined();
    act(() => m.api().redo());
    expect(added().formats).toEqual({ a: { italic: true } });
    expect(m.formats(3)).toEqual({ a: { fill: '#ffff00' } });
  });
});

it('draws outside borders on the outer edges in a right-to-left grid', async () => {
  const m = await mount({ dir: 'rtl' });
  m.container.querySelector<HTMLElement>('.cg-fmt-bar')!.style.direction = 'rtl';
  m.select(0, 0, 0, 1);
  m.choose('Borders', 'outer');
  expect(m.formats(1)!.a.borderRight).toBeDefined();
  expect(m.formats(1)!.a.borderLeft).toBeUndefined();
  expect(m.formats(1)!.b.borderLeft).toBeDefined();
});

it('keeps the toolbar when localeText is a new object with the same words', async () => {
  const m = await mount({ localeText: { fmtBold: 'Gras' } });
  const bar = m.container.querySelector('.cg-fmt-bar');
  await m.draw({ localeText: { fmtBold: 'Gras' } });
  expect(m.container.querySelector('.cg-fmt-bar')).toBe(bar);
});

it('a workbook tells the app about merges it keeps itself', async () => {
  const onMergedCellsChange = vi.fn();
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  live.push({ root, container });
  const ref = { current: null as CobaltWorkbookApi | null };
  await act(async () => root.render(<CobaltWorkbook apiRef={ref as never} gridProps={{ enableMergeCells: true, onMergedCellsChange }} />));
  const sheet = ref.current!.workbook.sheets[0];
  const cell = (c: number) => container.querySelector<HTMLElement>(`.cg-body [data-ri="0"] [data-ci="${c}"]`)!;
  act(() => sheet.engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 0, colIndex: 1 } }]));
  await act(async () => void cell(0).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })));
  const item = await vi.waitFor(() => {
    const found = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((e) => e.textContent?.includes('Merge cells'));
    expect(found).toBeDefined();
    return found!;
  });
  await act(async () => item.click());
  expect(onMergedCellsChange).toHaveBeenCalledTimes(1);
  expect(ref.current!.workbook.sheets[0].merges).toHaveLength(1);
});

it('a workbook shows the colours of an Excel file it opens', async () => {
  const source = new Workbook({
    sheets: [{
      name: 'S',
      columns: [{ key: 'A', title: 'A', headerStyle: { backgroundColor: '#1f3864', color: '#ffffff' } }, { key: 'B', title: 'B' }],
      rows: [{ id: 1, data: { A: 1234.5, B: 'wide' }, formats: { A: { fill: '#ffff00', numberFormat: '#,##0.00' } } }],
    }],
  });
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  live.push({ root, container });
  const ref = { current: null as CobaltWorkbookApi | null };
  await act(async () => root.render(<CobaltWorkbook apiRef={ref as never} />));
  await act(async () => void (await ref.current!.importXlsx(workbookToXlsxBytes(source))));
  const cell = container.querySelector<HTMLElement>('.cg-body [data-ri="0"] [data-ci="0"]')!;
  expect(cell.textContent).toBe('1,234.50');
  expect(cell.style.backgroundColor).toBe('rgb(255, 255, 0)');
  await vi.waitFor(() => expect(container.querySelector<HTMLElement>('.cg-header-cell[data-col-key="A"]')!.style.backgroundColor).toBe('rgb(31, 56, 100)'));
});
