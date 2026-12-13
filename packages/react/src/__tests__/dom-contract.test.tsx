/**
 * DOM contract snapshots (roadmap 3.9, design step 0a).
 *
 * Each fixture mounts the React grid and writes the normalised HTML of `.cg-viewport` (header, pinned areas, body and
 * footer) to `__snapshots__/dom-contract/<name>.html`. The files are the contract the shared DOM renderer has to
 * honour: the same classes, roles, ARIA attributes and structure. When the renderer replaces a region, its output is
 * compared with these files, and every difference is either a bug or an entry in a reviewed list of allowed changes.
 *
 * Normalisation makes the files stable and diff-friendly: generated ids become `GID`, attributes, class tokens and style
 * declarations are sorted, SVG interiors are collapsed, and one node is written per line.
 *
 * Limits: jsdom has no layout, so sizes come from the 960 by 420 starting viewport, and it drops the CSS `zoom`
 * property, so the two zoom fixtures match the plain grid until a browser-level check replaces them (e2e/zoom.spec.ts).
 *
 * Update the files with `npx vitest run packages/react/src/__tests__/dom-contract.test.tsx -u`.
 */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { CellRange, GridEngine } from '@cobalt-grid/core';
import { CobaltGrid, type CobaltGridProps } from '../components/CobaltGrid.js';
import { preload, type GridPart } from '../components/lazyParts.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';

type Rec = Record<string, unknown>;
type Props = Partial<CobaltGridProps<Rec>>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  document.body.innerHTML = '';
});

// ---------- normalised serialiser ----------

const VOID = new Set(['input', 'br', 'img', 'hr']);

// With the shared body (`CG_RENDERER_BODY=dom`) the output is held to the same files apart from the reviewed list in
// `__snapshots__/dom-contract/ALLOWED.md`: the marks `data-cg-part` and `data-cg-slot`, the `order` of a row's flex children, and
// framework cells sitting after the plain ones in the centre. The first two are dropped here, and the centre is read in column order.
const BODY_DOM = process.env.CG_RENDERER_BODY === 'dom';
const ALLOWED_ATTRS = new Set(['data-cg-part', 'data-cg-slot', 'data-cg-action']);

function attrsOf(el: Element): string {
  return Array.from(el.attributes)
    .filter((a) => a.name !== 'data-cg-cell' && !(BODY_DOM && ALLOWED_ATTRS.has(a.name)))
    .map((a): [string, string] => {
      let v = a.value.replace(/_r_[0-9a-z]+_|:r[0-9a-z]+:/g, 'GID');
      if (a.name === 'class') v = v.split(/\s+/).filter(Boolean).sort().join(' ');
      else if (a.name === 'style') v = v.split(';').map((s) => s.trim()).filter((x) => x && !(BODY_DOM && x.startsWith('order:'))).sort().join('; ');
      return [a.name, v];
    })
    .sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0))
    .map(([k, v]) => (v === '' ? ` ${k}` : ` ${k}="${v.replace(/"/g, '&quot;')}"`))
    .join('');
}

function dump(node: Node, depth: number, out: string[]): void {
  const pad = '  '.repeat(depth);
  if (node.nodeType === Node.TEXT_NODE) {
    const t = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (t) out.push(`${pad}${t}`);
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const el = node as Element;
  const tag = el.localName;
  if (tag === 'svg') {
    out.push(`${pad}<svg${attrsOf(el)}>…</svg>`);
    return;
  }
  let kids = Array.from(el.childNodes).filter((n) => n.nodeType === Node.ELEMENT_NODE || (n.textContent ?? '').trim() !== '');
  if (BODY_DOM && el.classList.contains('cg-center') && !el.closest('.cg-header')) {
    const flat = (n: Node): Node[] =>
      n instanceof Element && (n.classList.contains('cg-row-slots') || n.classList.contains('cg-row-slots-pinned')) ? Array.from(n.childNodes).flatMap(flat) : [n];
    const col = (n: Node) => Number((n as Element).getAttribute?.('aria-colindex') ?? 0);
    kids = kids.flatMap(flat).sort((a, b) => col(a) - col(b));
  }
  // The shared renderer draws into hosts that take no box of their own. Their children count as the parent's.
  if (el.hasAttribute('data-cg-header-host') || el.hasAttribute('data-cg-header-slot') || el.hasAttribute('data-cg-bottom-slot') || el.classList.contains('cg-slot-row') || el.classList.contains('cg-row-slots') || el.classList.contains('cg-row-slots-pinned')) {
    for (const k of kids) dump(k, depth, out);
    return;
  }
  if (VOID.has(tag) || kids.length === 0) {
    out.push(`${pad}<${tag}${attrsOf(el)}></${tag}>`);
    return;
  }
  out.push(`${pad}<${tag}${attrsOf(el)}>`);
  for (const k of kids) dump(k, depth + 1, out);
  out.push(`${pad}</${tag}>`);
}

/**
 * The opening tags of the ancestors up to the grid's root, then the viewport. The ancestors carry direction, zoom,
 * stripes and theme classes, so a fixture for those would otherwise look the same as a plain grid.
 */
export function normalise(el: Element, top: Element): string {
  const chain: Element[] = [];
  for (let p = el.parentElement; p && p !== top.parentElement; p = p.parentElement) chain.unshift(p);
  const out: string[] = chain.map((p, i) => `${'  '.repeat(i)}<${p.localName}${attrsOf(p)}>`);
  dump(el, chain.length, out);
  return out.join('\n') + '\n';
}

// ---------- mount ----------

const COLS: CobaltGridColumn<Rec>[] = [
  { key: 'name', title: 'Name', width: 120 },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 90 },
  { key: 'pct', title: 'Pct', dataType: 'percent', width: 90 },
  { key: 'done', title: 'Done', dataType: 'boolean', width: 80 },
  { key: 'team', title: 'Team', width: 100 },
];

const makeRows = (n = 6): Rec[] =>
  Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    name: ['Alice', 'Bob', 'Carol', 'Dave', 'Eve', 'Frank'][i % 6],
    qty: [10, 30, 20, 50, 40, 60][i % 6],
    pct: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6][i % 6],
    done: i % 2 === 1,
    team: i % 2 === 0 ? 'A' : 'B',
    parent: i === 0 ? null : i < 3 ? 1 : 2,
  }));

interface Fixture {
  name: string;
  props?: Props;
  /** Lazy parts the fixture needs, loaded before the snapshot */
  parts?: GridPart[];
  /** Runs after mount, with the engine */
  act?: (engine: GridEngine<Rec>) => void;
  /** Extra time for async data, in ms */
  waitMs?: number;
}

async function render(f: Fixture): Promise<string> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  live.push({ root, container });
  let engine!: GridEngine<Rec>;
  for (const p of f.parts ?? []) await preload(p);
  await act(async () => {
    root.render(
      <CobaltGrid<Rec>
        rows={makeRows()}
        columns={COLS}
        getRowId={(d) => d.id as number}
        {...f.props}
        onGridReady={(api) => {
          engine = api.engine as GridEngine<Rec>;
        }}
      />
    );
  });
  if (f.act) await act(async () => f.act!(engine));
  // Lazy parts and their re-render
  await act(async () => {
    await new Promise((r) => setTimeout(r, f.waitMs ?? 30));
  });
  const viewport = container.querySelector('.cg-viewport');
  if (!viewport) throw new Error(`${f.name}: no .cg-viewport`);
  const rootEl = viewport.closest('.cg-root') ?? container;
  return normalise(viewport, rootEl);
}

const range = (r0: number, c0: number, r1: number, c1: number): CellRange => ({
  start: { rowIndex: r0, colIndex: c0 },
  end: { rowIndex: r1, colIndex: c1 },
});

const pinned = (cols: CobaltGridColumn<Rec>[]): CobaltGridColumn<Rec>[] => cols;
const fixtures: Fixture[] = [
  { name: 'plain' },
  { name: 'empty', props: { rows: [] } },
  { name: 'one-row', props: { rows: makeRows(1) } },
  { name: 'pinned-left', props: { columns: pinned(COLS.map((c, i) => (i === 0 ? { ...c, pinned: 'left' as const } : c))) } },
  { name: 'pinned-right', props: { columns: pinned(COLS.map((c, i) => (i === 4 ? { ...c, pinned: 'right' as const } : c))) } },
  {
    name: 'pinned-both',
    props: { columns: pinned(COLS.map((c, i) => (i === 0 ? { ...c, pinned: 'left' as const } : i === 4 ? { ...c, pinned: 'right' as const } : c))) },
  },
  { name: 'pinned-top-rows', props: { pinnedTopRows: [{ id: 'pt', name: 'Top', qty: 1 }] } },
  { name: 'pinned-bottom-rows', props: { pinnedBottomRows: [{ id: 'pb', name: 'Bottom', qty: 2 }] } },
  { name: 'grouped', props: { grouping: { columns: ['team'] } } },
  {
    name: 'grouped-aggregates',
    props: { grouping: { columns: ['team'] }, columns: COLS.map((c) => (c.key === 'qty' ? { ...c, aggFunc: 'sum' as const } : c)) },
  },
  { name: 'tree', props: { treeData: { enabled: true, parentIdField: 'parent' } } },
  { name: 'detail-collapsed', props: { masterDetail: { enabled: true, detailHeight: 80 }, renderDetailRow: (r) => <div className="probe">detail {String(r.id)}</div> } },
  {
    name: 'detail-expanded',
    props: { masterDetail: { enabled: true, detailHeight: 80 }, expandedDetailRows: [2], renderDetailRow: (r) => <div className="probe">detail {String(r.id)}</div> },
  },
  {
    name: 'col-span',
    props: { columns: COLS.map((c) => (c.key === 'name' ? { ...c, colSpan: (_row: unknown, ri: number) => (ri === 1 ? 2 : 1) } : c)) },
  },
  {
    name: 'row-span',
    props: { columns: COLS.map((c) => (c.key === 'team' ? { ...c, rowSpan: (_row: unknown, ri: number) => (ri === 0 ? 2 : 1) } : c)) },
  },
  { name: 'auto-merge', props: { autoMergeColumns: ['team'], rows: makeRows(4).map((r) => ({ ...r, team: 'A' })) } },
  { name: 'loading', props: { loading: true } },
  {
    name: 'server-loading-rows',
    waitMs: 150,
    props: {
      rows: undefined,
      serverSide: {
        blockSize: 5,
        getRows: ((req: { startRow: number }) =>
          req.startRow === 0
            ? Promise.resolve({ rows: makeRows(5), totalRows: 200 })
            : new Promise<never>(() => undefined)) as never,
      },
    },
  },
  { name: 'rtl', props: { dir: 'rtl' } },
  { name: 'rtl-pinned', props: { dir: 'rtl', columns: pinned(COLS.map((c, i) => (i === 0 ? { ...c, pinned: 'left' as const } : c))) } },
  { name: 'hidden-header', props: { hideHeader: true } },
  { name: 'zoom-half', props: { zoom: 0.5 } },
  { name: 'zoom-one-and-a-half', props: { zoom: 1.5 } },
  { name: 'row-selection', props: { enableRowSelection: true } },
  { name: 'row-selection-checked', props: { enableRowSelection: true }, act: (e) => e.setSelectedRowIds?.([2, 3]) },
  { name: 'floating-filters', props: { showFloatingFilters: true } },
  {
    name: 'column-groups',
    props: { columns: COLS.map((c, i) => ({ ...c, groupHeader: i < 3 ? 'Stats' : 'Flags' })) },
  },
  { name: 'sorted', props: { sortModel: [{ colKey: 'qty', direction: 'desc' }] } },
  { name: 'active-cell', act: (e) => e.setActiveCell({ rowIndex: 1, colIndex: 1 }) },
  { name: 'range-selection', act: (e) => (e.setActiveCell({ rowIndex: 1, colIndex: 1 }), e.setSelectionRanges([range(1, 1, 3, 2)])) },
  {
    name: 'editing',
    props: { columns: COLS.map((c) => ({ ...c, editable: true })) },
    parts: ['editors'],
    act: (e) => (e.setActiveCell({ rowIndex: 0, colIndex: 0 }), e.setEditingCell({ rowIndex: 0, colIndex: 0 })),
  },
  { name: 'row-numbers', props: { rowNumbers: true } },
  { name: 'striped', props: { stripedRows: true } },
  { name: 'no-lines', props: { showRowLines: false, showColumnLines: false } },
  { name: 'row-height', props: { rowHeight: 48 } },
  { name: 'row-class-and-style', props: { getRowClass: (r) => (r.data.qty === 30 ? 'hot' : undefined), getRowStyle: (r) => (r.data.qty === 30 ? { color: 'red' } : undefined) } },
  {
    name: 'cell-class-and-style',
    props: {
      columns: COLS.map((c) =>
        c.key === 'qty' ? { ...c, cellClass: 'big', cellStyle: (v: unknown) => ({ color: (v as number) > 30 ? 'red' : 'blue' }) } : c
      ),
    },
  },
  {
    name: 'custom-cell-renderer',
    props: { columns: COLS.map((c) => (c.key === 'name' ? { ...c, cellRenderer: ({ value }: { value: unknown }) => <b className="mine">{String(value)}</b> } : c)) },
  },
  {
    name: 'rich-content',
    parts: ['content'],
    props: {
      rows: makeRows(3).map((r, i) => ({ ...r, status: 'open', score: 40 + i * 10, stars: i + 1, trend: [1, 3, 2] })),
      columns: [
        { key: 'status', title: 'Status', dataType: 'badge', width: 100, options: [{ label: 'Open', value: 'open', color: '#3366ff' }] },
        { key: 'score', title: 'Score', dataType: 'progress', width: 120 },
        { key: 'stars', title: 'Stars', dataType: 'rating', width: 100 },
        { key: 'trend', title: 'Trend', dataType: 'sparkline', width: 100 },
      ] as CobaltGridColumn<Rec>[],
    },
  },
  { name: 'wrap-text', props: { columns: COLS.map((c) => (c.key === 'name' ? { ...c, wrapText: true } : c)) } },
  {
    name: 'column-footer',
    parts: ['footer'],
    props: { columns: COLS.map((c) => (c.key === 'qty' ? { ...c, footer: { aggFunc: 'sum' as const, label: 'Total' } } : c)) },
  },
  { name: 'row-drag', props: { enableRowDrag: true }, parts: ['rowDrag'] },
  { name: 'full-width-row', props: { isFullWidthRow: (r) => r.data.id === 2, renderFullWidthRow: ({ row }) => <div className="fw">full {String(row.data.id)}</div> } },
  { name: 'tooltip-and-title', props: { columns: COLS.map((c) => (c.key === 'name' ? { ...c, tooltip: (v: unknown) => `tip ${String(v)}`, headerTooltip: 'Header tip' } : c)) } },
  { name: 'column-menu-off', props: { enableColumnMenu: false } },
];

describe('DOM contract snapshots', () => {
  it('has the fixtures the design lists', () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(40);
    expect(new Set(fixtures.map((f) => f.name)).size).toBe(fixtures.length);
  });

  it('writes the same HTML for the same mount twice', async () => {
    const f: Fixture = { name: 'stable', props: { enableRowSelection: true, showFloatingFilters: true } };
    expect(await render(f)).toBe(await render(f));
  });

  it.each(fixtures.map((f) => [f.name, f] as const))('%s', async (_name, f) => {
    const html = await render(f);
    await expect(html).toMatchFileSnapshot(`./__snapshots__/dom-contract/${f.name}.html`);
  });
});
