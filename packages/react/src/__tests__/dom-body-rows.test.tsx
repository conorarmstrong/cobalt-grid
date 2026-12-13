import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';

// The row features of the shared body: groups and totals, trees, detail rows, full-width rows, row numbers, frozen rows, column
// footers, loading rows and captions, drawn by the view and the features and not by React.

type Rec = Record<string, unknown>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

const ROWS: Rec[] = [
  { id: 1, name: 'Ada', team: 'A', qty: 1, parent: null },
  { id: 2, name: 'Bea', team: 'A', qty: 2, parent: 1 },
  { id: 3, name: 'Cal', team: 'B', qty: 3, parent: null },
  { id: 4, name: 'Dee', team: 'B', qty: 4, parent: 3 },
];
const COLUMNS: CobaltGridColumn<Rec>[] = [
  { key: 'name', title: 'Name', width: 140 },
  { key: 'team', title: 'Team', width: 100 },
  { key: 'qty', title: 'Qty', width: 100, dataType: 'number', aggFunc: 'sum' },
];

function mount(props: Partial<CobaltGridProps<Rec>> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() => root.render(<CobaltGrid<Rec> rows={ROWS} columns={COLUMNS} getRowId={(d) => d.id as number} height={300} onGridReady={(a) => (api = a)} {...props} />));
  live.push({ root, container });
  return { container, api: () => api as CobaltGridApi<Rec>, drawn: () => container.querySelector('.cg-body-rows .cg-row') !== null };
}
const click = (el: Element) => act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
const q = (c: ParentNode, s: string) => c.querySelector<HTMLElement>(s);
const qa = (c: ParentNode, s: string) => Array.from(c.querySelectorAll<HTMLElement>(s));

describe('group rows and totals', () => {
  it('draws the label over the row, and closes the group on a click', () => {
    const m = mount({ grouping: { columns: ['team'] } });
    expect(m.drawn()).toBe(true);
    const groups = qa(m.container, '.cg-row-group');
    expect(groups.map((g) => q(g, '.cg-group-value')!.textContent)).toEqual(['A', 'B']);
    expect(groups[0].getAttribute('aria-expanded')).toBe('true');
    expect(groups[0].getAttribute('aria-level')).toBe('1');
    expect(q(groups[0], '.cg-group-field')!.textContent).toBe('Team');
    expect(qa(m.container, '.cg-body [data-ri]')).toHaveLength(6);
    click(q(groups[0], '.cg-group-overlay-inner')!);
    expect(qa(m.container, '.cg-row-group')[0].getAttribute('aria-expanded')).toBe('false');
    expect(qa(m.container, '.cg-body [data-ri]')).toHaveLength(4);
  });

  it('draws a totals row with its label, and no box to tick', () => {
    const m = mount({ grouping: { columns: ['team'] }, groupTotals: 'bottom', enableRowSelection: true });
    expect(m.drawn()).toBe(true);
    const total = q(m.container, '.cg-row-total-group')!;
    expect(q(total, '.cg-total-label')!.textContent).toBe('Total A');
    expect(total.querySelector('.cg-checkbox')).toBeNull();
  });

  it('draws the label with groupRowRenderer and the whole row with renderGroupRow', () => {
    const label = mount({ grouping: { columns: ['team'] }, groupRowRenderer: ({ value, count }) => <b className="mine">{`${String(value)}:${count}`}</b> });
    expect(label.drawn()).toBe(true);
    expect(qa(label.container, '.cg-group-overlay-inner .mine').map((n) => n.textContent)).toEqual(['A:2', 'B:2']);
    const whole = mount({ grouping: { columns: ['team'] }, renderGroupRow: ({ value }) => <i className="whole">{String(value)}</i> });
    expect(whole.drawn()).toBe(true);
    const rows = qa(whole.container, '.cg-row-fullwidth.cg-row-group');
    expect(rows.map((r) => q(r, '.whole')!.textContent)).toEqual(['A', 'B']);
    expect(rows[0].getAttribute('aria-expanded')).toBe('true');
    expect(rows[0].querySelector('.cg-center')).toBeNull();
  });

  it('writes the group rows on a server too', () => {
    const html = renderToString(<CobaltGrid<Rec> rows={ROWS} columns={COLUMNS} getRowId={(d) => d.id as number} height={300} grouping={{ columns: ['team'] }} />);
    expect(html).toContain('cg-group-overlay');
    expect(html).toContain('cg-group-count');
  });
});

describe('tree cells', () => {
  it('draws a button on a parent that opens and closes it, and indents the leaves', () => {
    const m = mount({ treeData: { enabled: true, parentIdField: 'parent' } });
    expect(m.drawn()).toBe(true);
    const rows = qa(m.container, '.cg-body-rows > .cg-row');
    expect(rows).toHaveLength(4);
    const first = q(rows[0], '[data-ci="0"] .cg-expand-btn')!;
    expect(first.getAttribute('aria-expanded')).toBe('true');
    expect(q(rows[1], '[data-ci="0"] .cg-tree-cell')!.style.paddingInlineStart).toBe('40px');
    click(first);
    expect(qa(m.container, '.cg-body-rows > .cg-row')).toHaveLength(3);
  });
});

describe('detail rows and full-width rows', () => {
  it('draws the detail row under a master row with the app content, and opens it from the button', () => {
    const m = mount({ masterDetail: { enabled: true, detailHeight: 60 }, renderDetailRow: (r) => <div className="probe">{`detail ${String(r.masterRowId ?? r.id)}`}</div> });
    expect(m.drawn()).toBe(true);
    expect(qa(m.container, '.cg-row-detail')).toHaveLength(0);
    click(q(m.container, '[data-ri="1"] .cg-expand-btn')!);
    const detail = q(m.container, '.cg-row-detail')!;
    expect(detail.getAttribute('aria-rowindex')).toBeNull();
    expect(q(detail, '.cg-detail-inner .probe')!.textContent).toBe('detail 2');
    expect(detail.style.height).toBe('60px');
  });

  it('shows the data as text in a detail row when the app draws none', () => {
    const m = mount({ masterDetail: { enabled: true, detailHeight: 60 }, expandedDetailRows: [1] });
    expect(q(m.container, '.cg-detail-json')!.textContent).toContain('"name": "Ada"');
  });

  it('draws a full-width row in place of the cells', () => {
    const m = mount({ isFullWidthRow: (r) => r.id === 2, renderFullWidthRow: ({ row }) => <div className="fw">{`full ${String(row.id)}`}</div> });
    expect(m.drawn()).toBe(true);
    const row = q(m.container, '.cg-row-fullwidth')!;
    expect(q(row, '.cg-fullwidth-inner .fw')!.textContent).toBe('full 2');
    expect(row.querySelector('.cg-cell')).toBeNull();
    expect(row.getAttribute('data-ri')).toBe('1');
  });
});

describe('row numbers, frozen rows and footers', () => {
  it('numbers the rows and leaves the number of a group or a pinned row empty', () => {
    const m = mount({ rowNumbers: true, grouping: { columns: ['team'] }, pinnedTopRows: [{ id: 'p', name: 'Top', team: 'T', qty: 0 }] });
    expect(m.drawn()).toBe(true);
    const nums = qa(m.container, '.cg-body-rows .cg-cell-rownum').map((c) => [c.getAttribute('data-rn') !== null, c.textContent]);
    expect(nums).toEqual([[false, ''], [true, '1'], [true, '2'], [false, ''], [true, '3'], [true, '4']]);
    expect(q(m.container, '.cg-pinned-rows-top .cg-cell-rownum')!.hasAttribute('data-rn')).toBe(false);
  });

  it('draws the first rows in a block of their own', () => {
    const m = mount({ frozenRows: 2 });
    expect(m.drawn()).toBe(true);
    expect(qa(m.container, '.cg-frozen-rows .cg-row')).toHaveLength(2);
    expect(qa(m.container, '.cg-body-rows .cg-row')).toHaveLength(2);
  });

  it('draws the column footers below the pinned rows', () => {
    const m = mount({ columns: [COLUMNS[0], { ...COLUMNS[2], footer: 'sum' as never }] });
    expect(m.drawn()).toBe(true);
    expect(q(m.container, '.cg-pinned-rows-bottom .cg-row-footer')).not.toBeNull();
  });

  it('draws a row caption through the framework', () => {
    const m = mount({ rowCaption: (r) => (r.id === 1 ? 'note' : null) });
    expect(m.drawn()).toBe(true);
    const row = q(m.container, '.cg-row-caption')!.closest('.cg-row') as HTMLElement;
    expect(row.className).toContain('cg-row-caption-below');
    expect(row.getAttribute('data-ri')).toBe('0');
  });
});

describe('the marks and cells the app draws in rows', () => {
  it('draws the expand mark of groups, tree nodes and detail rows with renderExpandIcon', () => {
    const group = mount({ grouping: { columns: ['team'] }, renderExpandIcon: ({ kind, expanded, defaultNode }) => <b className="mark" data-kind={kind} data-open={String(expanded)}>{defaultNode}</b> });
    expect(group.drawn()).toBe(true);
    const marks = qa(group.container, '.cg-group-overlay .cg-expand-btn .mark');
    expect(marks.map((n) => n.getAttribute('data-kind'))).toEqual(['group', 'group']);
    expect(marks[0].querySelector('svg')).not.toBeNull();
    const tree = mount({ treeData: { enabled: true, parentIdField: 'parent' }, renderExpandIcon: ({ kind }) => <i className="mark">{kind}</i> });
    expect(tree.drawn()).toBe(true);
    expect(qa(tree.container, '[data-ci="0"] .cg-expand-btn .mark').map((n) => n.textContent)).toEqual(['tree', 'tree']);
    const detail = mount({ masterDetail: { enabled: true }, renderExpandIcon: ({ kind }) => <i className="mark">{kind}</i> });
    expect(detail.drawn()).toBe(true);
    expect(q(detail.container, '[data-ri="0"] .cg-expand-btn .mark')!.textContent).toBe('detail');
  });
});

describe('the marks the app draws with cells it draws itself', () => {
  const mark = ({ kind, expanded }: { kind: string; expanded: boolean }) => <i className="mark" data-kind={kind} data-open={String(expanded)} />;

  it('keeps the mark of renderExpandIcon in the button of a first column the app draws, with the cell content beside it', () => {
    const cols: CobaltGridColumn<Rec>[] = [{ key: 'name', title: 'Name', width: 140, cellRenderer: ({ value }) => <em className="own">{String(value)}</em> }, COLUMNS[1]];
    const tree = mount({ columns: cols, treeData: { enabled: true, parentIdField: 'parent' }, renderExpandIcon: mark });
    expect(tree.drawn()).toBe(true);
    const marks = qa(tree.container, '[data-ci="0"] .cg-expand-btn .mark');
    expect(marks.map((n) => n.getAttribute('data-kind'))).toEqual(['tree', 'tree']);
    expect(qa(tree.container, '[data-ci="0"] .own').length).toBeGreaterThan(2);
    // The button holds the mark and nothing the app's renderer draws
    expect(q(tree.container, '[data-ci="0"] .cg-expand-btn .own')).toBeNull();
    // Opening a node draws the mark again with the new state
    act(() => tree.api().engine.toggleTreeNodeExpanded('1'));
    expect(q(tree.container, '[data-ri="0"] [data-ci="0"] .cg-expand-btn .mark')!.getAttribute('data-open')).toBe('false');
    expect(qa(tree.container, '[data-ci="0"] .cg-expand-btn .mark')).toHaveLength(2);
  });

  it('keeps the cells the app draws between the plain cells in column order, so a screen reader reads the row in order', () => {
    const own = ({ value }: { value: unknown }) => <em className="own">{String(value)}</em>;
    const cols: CobaltGridColumn<Rec>[] = [
      { key: 'name', title: 'Name', width: 100 },
      { key: 'team', title: 'Team', width: 100, cellRenderer: own },
      { key: 'qty', title: 'Qty', width: 100 },
      { key: 'id', title: 'Id', width: 100, cellRenderer: own, pinned: 'right' },
    ];
    const m = mount({ columns: cols });
    for (const row of qa(m.container, '.cg-body-rows > .cg-row')) {
      expect(qa(row, '[data-ci]').map((c) => c.getAttribute('data-ci'))).toEqual(['0', '1', '2', '3']);
    }
  });

  it('does the same for the cell renderer of the whole grid and for detail rows', () => {
    const detail = mount({ masterDetail: { enabled: true }, renderCell: ({ value }) => <em className="own">{String(value)}</em>, renderExpandIcon: mark });
    expect(qa(detail.container, '[data-ci="0"] .cg-expand-btn .mark').map((n) => n.getAttribute('data-kind'))).toEqual(['detail', 'detail', 'detail', 'detail']);
    expect(qa(detail.container, '[data-ci="0"] .own').length).toBe(4);
  });

  it('draws the app\'s checkbox and handle cells, and keeps them as rows scroll', () => {
    const m = mount({
      enableRowSelection: true,
      enableRowDrag: true,
      rowSelectColumn: { render: ({ row, selected, toggle }) => <button className="my-pick" onClick={() => toggle()}>{`${String(row.id)}:${selected ? 'on' : 'off'}`}</button> },
      rowDragColumn: { render: ({ draggable }) => <span className="my-grip">{draggable ? 'grab' : 'no'}</span> },
    });
    expect(qa(m.container, '.cg-body .cg-cell-util [data-cg-util="select"] .my-pick').map((n) => n.textContent)).toEqual(['1:off', '2:off', '3:off', '4:off']);
    expect(qa(m.container, '.cg-body .cg-cell-util [data-cg-util="drag"] .my-grip').map((n) => n.textContent)).toEqual(['grab', 'grab', 'grab', 'grab']);
    click(qa(m.container, '.my-pick')[1]);
    expect(qa(m.container, '.my-pick').map((n) => n.textContent)).toEqual(['1:off', '2:on', '3:off', '4:off']);
    expect(m.api().engine.getState().selectedRowIds.has(2)).toBe(true);
    // A click on the app's box is not a click on a cell
    expect(m.api().engine.getState().activeCell).toBeNull();
  });

  it('writes the app\'s checkbox and handle cells on a server too', () => {
    const html = renderToString(
      <CobaltGrid<Rec>
        rows={ROWS}
        columns={COLUMNS}
        getRowId={(d) => d.id as number}
        height={300}
        enableRowSelection
        rowSelectColumn={{ render: ({ row }) => <b className="my-pick">{String(row.id)}</b> }}
      />
    );
    expect(html).toContain('<b class="my-pick">1</b>');
    expect(html).toContain('data-cg-util="select"');
  });
});

describe('loading rows', () => {
  it('draws a grey bar in each column of the rows a server has not sent', async () => {
    const m = mount({
      rows: undefined,
      serverSide: { blockSize: 4, getRows: ((req: { startRow: number }) => (req.startRow === 0 ? Promise.resolve({ rows: ROWS, totalRows: 40 }) : new Promise<never>(() => undefined))) as never },
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 150));
    });
    expect(m.drawn()).toBe(true);
    expect(qa(m.container, '.cg-row-loading').length).toBeGreaterThan(0);
    const bar = q(m.container, '.cg-row-loading .cg-skeleton')!;
    expect(bar.style.width).toMatch(/%$/);
    expect(q(m.container, '.cg-row-loading')!.getAttribute('aria-busy')).toBe('true');
  });

  it('draws the cells of those rows with renderLoadingCell', async () => {
    const m = mount({
      rows: undefined,
      serverSide: { blockSize: 4, getRows: ((req: { startRow: number }) => (req.startRow === 0 ? Promise.resolve({ rows: ROWS, totalRows: 40 }) : new Promise<never>(() => undefined))) as never },
      renderLoadingCell: ({ rowIndex, column }) => <i className="mine">{`${rowIndex}:${column.key}`}</i>,
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 150));
    });
    expect(m.drawn()).toBe(true);
    expect(q(m.container, '.cg-row-loading .mine')!.textContent).toMatch(/^\d+:name$/);
    expect(q(m.container, '.cg-row-loading .cg-skeleton')).toBeNull();
  });
});

describe('pinned rows with framework cells', () => {
  const own = ({ value, rowIndex }: { value: unknown; rowIndex: number }) => <em className="own">{`${String(value)}|${rowIndex}`}</em>;
  const cols: CobaltGridColumn<Rec>[] = [{ key: 'name', title: 'Name', width: 140, cellRenderer: own }, COLUMNS[1]];
  const pins = { pinnedTopRows: [{ id: 'pt', name: 'Top', team: 'T', qty: 0 }], pinnedBottomRows: [{ id: 'pb', name: 'Bottom', team: 'T', qty: 0 }] };

  it('gives the pinned row its own value and row index -1, live', () => {
    const m = mount({ columns: cols, ...pins });
    expect(m.drawn()).toBe(true);
    expect(qa(m.container, '.cg-pinned-rows .own').map((n) => n.textContent)).toEqual(['Top|-1', 'Bottom|-1']);
  });

  it('does the same in the static markup', () => {
    const html = renderToString(<CobaltGrid<Rec> rows={ROWS} columns={cols} getRowId={(d) => d.id as number} height={300} {...pins} />);
    const doc = document.createElement('div');
    doc.innerHTML = html;
    expect(qa(doc, '.cg-pinned-rows .own').map((n) => n.textContent)).toEqual(['Top|-1', 'Bottom|-1']);
  });
});

describe('framework cells keep their state when a neighbour stops being drawn by the app', () => {
  // Needs the view to keep a host by the first cell it holds (packages/dom, slotRuns), as it keys hosts by their place in the row today. Enable it once that lands.
  it.skip('does not mount the cell of a later run again', () => {
    const mounts: string[] = [];
    function Probe({ id }: { id: string }) {
      React.useEffect(() => {
        mounts.push(id);
      }, [id]);
      return <em className="probe">{id}</em>;
    }
    const first = ({ row }: { row: Rec }) => <Probe id={`n${String(row.id)}`} />;
    const last = ({ row }: { row: Rec }) => <Probe id={`q${String(row.id)}`} />;
    const mk = (named: boolean): CobaltGridColumn<Rec>[] => [{ ...COLUMNS[0], cellRenderer: named ? first : undefined }, COLUMNS[1], { ...COLUMNS[2], cellRenderer: last }];
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const draw = (named: boolean) => act(() => root.render(<CobaltGrid<Rec> rows={ROWS} columns={mk(named)} getRowId={(d) => d.id as number} height={300} />));
    live.push({ root, container });
    draw(true);
    const before = mounts.filter((m) => m.startsWith('q')).length;
    expect(before).toBe(4);
    draw(false);
    expect(mounts.filter((m) => m.startsWith('q')).length).toBe(before);
  });
});

describe('turning an app renderer on or off alone', () => {
  const draw = (extra: Partial<CobaltGridProps<Rec>>) => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const render = (more: Partial<CobaltGridProps<Rec>>) =>
      act(() => root.render(<CobaltGrid<Rec> rows={ROWS} columns={COLUMNS} getRowId={(d) => d.id as number} height={300} grouping={{ columns: ['team'] }} {...more} />));
    live.push({ root, container });
    render(extra);
    return { container, render };
  };

  it('draws the group rows of renderGroupRow when it is added, and the plain ones when it goes', () => {
    const m = draw({});
    expect(qa(m.container, '.cg-row-fullwidth.cg-row-group')).toHaveLength(0);
    m.render({ renderGroupRow: ({ value }) => <i className="whole">{String(value)}</i> });
    expect(qa(m.container, '.cg-row-fullwidth.cg-row-group .whole').map((n) => n.textContent)).toEqual(['A', 'B']);
    m.render({});
    expect(qa(m.container, '.cg-row-fullwidth.cg-row-group')).toHaveLength(0);
    expect(qa(m.container, '.cg-row-group')).toHaveLength(2);
  });

  it('draws the expand mark of the app when renderExpandIcon is added', () => {
    const m = draw({ masterDetail: { enabled: true }, grouping: undefined });
    expect(qa(m.container, '.cg-expand-btn .mark')).toHaveLength(0);
    m.render({ masterDetail: { enabled: true }, grouping: undefined, renderExpandIcon: () => <b className="mark" /> });
    expect(qa(m.container, '.cg-expand-btn .mark').length).toBeGreaterThan(0);
  });
});
