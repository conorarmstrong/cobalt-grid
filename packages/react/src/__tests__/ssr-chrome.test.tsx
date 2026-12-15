// @vitest-environment node
import React, { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';
import { CobaltGrid, type CobaltGridProps } from '../index';

// The chrome of the grid (toolbar, pager, status bar, formula bar, pills, group panel, side bar and the columns the row features add)
// is part of what a server writes. These goldens pin that markup, so moving the code that draws it into lazily loaded parts changes
// nothing a page can see.
type Row = { id: number; name: string; team: string; qty: number };
const ROWS: Row[] = [
  { id: 1, name: 'Ann', team: 'red', qty: 4 },
  { id: 2, name: 'Bob', team: 'blue', qty: 7 },
  { id: 3, name: 'Cy', team: 'red', qty: 1 },
];
const COLUMNS = [
  { key: 'name', title: 'Name', width: 120 },
  { key: 'team', title: 'Team', width: 100 },
  { key: 'qty', title: 'Qty', dataType: 'number' as const, width: 90 },
];
const base = { rows: ROWS, columns: COLUMNS, getRowId: (r: Row) => r.id, rowHeight: 30, initialViewportSize: { width: 600, height: 200 } };

const CASES: Record<string, Partial<CobaltGridProps<Row>>> = {
  'no chrome': { showToolbar: false, showStatusBar: false },
  toolbar: { showToolbar: true },
  'toolbar items': { showToolbar: true, toolbarItems: ['search', 'fill', 'undo', 'redo', { key: 'mine', render: () => <b>mine</b> }] },
  pager: { pagination: { enabled: true, pageSize: 2 } },
  'pager with sizes and buttons': { pagination: { enabled: true, pageSize: 2, pageIndex: 1 }, pageSizes: [2, 5, 'all'], pageButtons: true },
  'status bar': { showStatusBar: true },
  'status bar items': { showStatusBar: true, statusBarItems: ['rows', 'stats', 'pager', { key: 'mine', render: () => <i>mine</i> }] },
  'formula bar': { showFormulaBar: true },
  'filter pills': { filterPills: true },
  'filter pills with a filter': { filterPills: ['filters', 'columns'], filters: [{ colKey: 'qty', operator: 'gt', value: 2 }] },
  'group panel': { showGroupPanel: true },
  'group panel with grouping': { showGroupPanel: true, grouping: { columns: ['team'], defaultExpanded: true } },
  'side bar': { sideBar: true },
  'side bar open': { sideBar: { open: 'columns', position: 'start' } },
  'floating filters': { showFloatingFilters: true },
  'row numbers': { rowNumbers: true },
  'row drag': { enableRowDrag: true },
  'row selection': { enableRowSelection: true },
  'row resize': { enableRowResize: true },
  'pinned rows': { enableRowPinning: true },
  'detail rows': { masterDetail: { enabled: true, detailHeight: 60 }, renderDetailRow: () => <i>detail</i> },
  'notes merges formats': {
    cellNotes: [{ rowId: 2, colKey: 'qty', text: 'Check' }],
    mergedCells: [{ rowId: 1, colKey: 'name', rowSpan: 1, colSpan: 2 }],
    conditionalFormats: [{ id: 'r', columns: ['qty'], operator: 'gt', value: 3, style: { backgroundColor: '#ffc7ce' } }],
  },
  'calculated column': { defaultCalculatedColumns: [{ key: 'dbl', title: 'Double', expression: '{qty} * 2' }] },
  'all chrome': {
    showToolbar: true,
    showFormulaBar: true,
    showFloatingFilters: true,
    showStatusBar: true,
    showGroupPanel: true,
    filterPills: true,
    pagination: { enabled: true, pageSize: 2 },
    rowNumbers: true,
    enableRowSelection: true,
    sideBar: true,
  },
};

afterEach(async () => {
  // Work that React has scheduled needs the page it was made for
  await new Promise((r) => setTimeout(r, 100));
  for (const k of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'Element', 'MutationObserver', 'MouseEvent', 'Event', 'requestAnimationFrame', 'cancelAnimationFrame']) {
    delete (globalThis as Record<string, unknown>)[k];
  }
  vi.restoreAllMocks();
});

/**
 * The markup as lines, one tag to a line and indented, so a change shows in review. An icon keeps its size and its paths, and the
 * body keeps its first row and a count of the rest: the rows are pinned by the DOM contract tests.
 */
function lines(html: string): string {
  const dom = new JSDOM(`<!doctype html><body>${html}</body>`);
  const { document } = dom.window;
  const rows = document.querySelector('.cg-body-rows');
  if (rows) {
    const all = [...rows.children];
    all.slice(1).forEach((r) => r.remove());
    rows.setAttribute('data-test-rows', String(all.length));
  }
  for (const svg of document.querySelectorAll('svg')) {
    const mark = document.createElement('icon');
    mark.setAttribute('class', svg.getAttribute('class') ?? '');
    mark.setAttribute('size', svg.getAttribute('width') ?? '');
    mark.setAttribute('paths', [...svg.querySelectorAll('path')].map((p) => p.getAttribute('d')).join(' '));
    svg.replaceWith(mark);
  }
  let depth = 0;
  // React 19 writes ids as _R_0_ and React 18 as :R0:
  return document.body.innerHTML
    .replace(/_R_[0-9a-z]*_|:R[0-9a-z]*:/g, 'ID')
    .replace(/(<[^>]+>)/g, '\n$1\n')
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((tag) => {
      if (/^<\//.test(tag)) depth = Math.max(0, depth - 1);
      const out = '  '.repeat(depth) + tag;
      if (/^<[a-z]/i.test(tag) && !/^<(input|br|img|hr|col)\b/i.test(tag)) depth++;
      return out;
    })
    .join('\n');
}

describe('static markup of the chrome props', () => {
  it.each(Object.entries(CASES))('%s', (_name, props) => {
    expect(lines(renderToStaticMarkup(<CobaltGrid<Row> {...base} {...props} />))).toMatchSnapshot();
  });

  it('is the same on every render', () => {
    for (const props of Object.values(CASES)) {
      expect(renderToStaticMarkup(<CobaltGrid<Row> {...base} {...props} />)).toBe(renderToStaticMarkup(<CobaltGrid<Row> {...base} {...props} />));
    }
  });
});

// A page that has loaded nothing: modules are made again, so no part has arrived
async function coldPage() {
  vi.resetModules();
  return import('../index');
}

// A page that has loaded the remote cursors code writes a live region for them, and a cold page does not. Hydrating one with the other
// is a mismatch that React repairs by drawing the grid again, so the pairs below leave the region out. It is reported apart.
const withoutCursorRegion = (html: string) => html.replace('<div class="cg-sr-only" aria-live="polite" data-remote-cursor-announcer=""></div>', '');

describe('a page with no part loaded writes the markup of a page with every part loaded', () => {
  it('for the cases with no chrome from a part, and the list of those where it does not yet', async () => {
    const lib = await coldPage();
    const differ: string[] = [];
    for (const [name, props] of Object.entries(CASES)) {
      const warm = renderToStaticMarkup(<CobaltGrid<Row> {...base} {...props} />);
      const cold = renderToStaticMarkup(<lib.CobaltGrid<Row> {...base} {...props} />);
      if (cold !== withoutCursorRegion(warm)) differ.push(name);
    }
    // A server that has not loaded a part writes the first frame of its feature, and one that has writes the feature. The first
    // frame becomes the same as the feature when the parts are drawn from the first commit, and this list then goes empty.
    expect(differ).toMatchInlineSnapshot(`
      [
        "filter pills",
        "filter pills with a filter",
        "group panel with grouping",
        "side bar",
        "side bar open",
        "detail rows",
        "notes merges formats",
        "calculated column",
        "all chrome",
      ]
    `);
  });
});

function openDom(html: string) {
  const dom = new JSDOM(`<!doctype html><body><div id="root">${html}</div></body>`, { pretendToBeVisual: true });
  const g = globalThis as Record<string, unknown>;
  g.window = dom.window;
  g.document = dom.window.document;
  g.HTMLElement = dom.window.HTMLElement;
  g.Node = dom.window.Node;
  g.Element = dom.window.Element;
  g.MouseEvent = dom.window.MouseEvent;
  g.Event = dom.window.Event;
  g.MutationObserver = dom.window.MutationObserver;
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
  g.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
  g.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
  g.IS_REACT_ACT_ENVIRONMENT = true;
  return dom.window.document.getElementById('root')!;
}

const CHROME = '.cg-toolbar, .cg-formula-bar, .cg-pill-bar, .cg-group-panel, .cg-pagination, .cg-status-bar, .cg-sidebar';

/** An element as a string that ignores what hydration and the serialiser alter: attribute order, comments and the selected flag */
function canon(el: Element): string {
  const attrs = [...el.attributes]
    .filter((a) => a.name !== 'selected')
    .map((a) => `${a.name}="${a.value}"`)
    .sort()
    .join(' ');
  const kids = [...el.childNodes]
    .map((n) => (n.nodeType === 1 ? canon(n as Element) : n.nodeType === 3 ? n.textContent : ''))
    .join('');
  return `<${el.localName} ${attrs}>${kids}</${el.localName}>`;
}
const chromeOf = (el: Element) => [...el.querySelectorAll(CHROME)].map(canon);

async function hydrateCold(name: string) {
  const props = CASES[name]!;
  const html = withoutCursorRegion(renderToString(<CobaltGrid<Row> {...base} {...props} />));
  const server = chromeOf(openDom(html));
  expect(server.length).toBeGreaterThan(0);
  const lib = await coldPage();
  const errors: unknown[] = [];
  vi.spyOn(console, 'error').mockImplementation((...a) => void errors.push(a));
  const container = openDom(html);
  const root = await act(async () => hydrateRoot(container, <lib.CobaltGrid<Row> {...base} {...props} />, { onRecoverableError: (e) => errors.push(e) }));
  const first = chromeOf(container);
  // The parts that arrive from here on are loaded by the grid in its own time, which act has no part in
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  await new Promise((r) => setTimeout(r, 300));
  const later = chromeOf(container);
  root.unmount();
  return { server, first, later, errors };
}

describe('hydrating the chrome on a page where no part has loaded', () => {
  it.each(['toolbar items', 'pager with sizes and buttons', 'status bar items', 'formula bar'])(
    '%s keeps the markup the server wrote, with nothing on console.error',
    async (name) => {
      const { server, first, later, errors } = await hydrateCold(name);
      // Straight after hydration, before any part has arrived, the chrome is as the server wrote it, and it stays so
      expect(first).toEqual(server);
      expect(later).toEqual(server);
      expect(errors).toEqual([]);
    }
  );

  // Server markup written by a page that has the part, hydrated by a page that lacks it, is a mismatch today for these: the page that lacks
  // the part draws the first frame of the feature in its place, and React draws the whole grid again. They are listed so they are not lost.
  it.todo('filter pills keep the markup the server wrote while their part has not loaded');
  it.todo('the group panel with grouping keeps the markup the server wrote while its part has not loaded');
  it.todo('the side bar keeps the markup the server wrote while its part has not loaded');
});
