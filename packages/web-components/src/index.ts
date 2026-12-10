import {
  FormulaEngine,
  GridEngine,
  createEnterprisePipelineHook,
  exportToCSV,
  exportToJSON,
  exportToPdfBytes,
  exportToXlsxBytes,
  formatCellValue,
  getCellValue,
  isTreeAggregateCell,
  isFormulaError,
  type ColumnDef,
  type GridRow,
} from '@cobalt-grid/core';

export type WebComponentTheme =
  | 'obsidian'
  | 'auto'
  | 'alpine'
  | 'liquid-glass'
  | 'compact-terminal'
  | 'high-contrast';

const SHADOW_STYLES = `
:host {
  display: block;
  font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  font-size: 13px;
  --cg-bg: #0c0f17;
  --cg-surface: #121724;
  --cg-header: #161d2f;
  --cg-border: rgba(148, 163, 184, 0.18);
  --cg-text: #e2e8f0;
  --cg-muted: #94a3b8;
  --cg-accent: #6366f1;
  --cg-hover: rgba(99, 102, 241, 0.12);
}
:host([theme="alpine"]) {
  --cg-bg: #ffffff;
  --cg-surface: #f8fafc;
  --cg-header: #f1f5f9;
  --cg-border: #e2e8f0;
  --cg-text: #0f172a;
  --cg-muted: #64748b;
  --cg-accent: #2563eb;
  --cg-hover: rgba(37, 99, 235, 0.08);
}
@media (prefers-color-scheme: light) {
  :host([theme="auto"]) {
    --cg-bg: #ffffff;
    --cg-surface: #f8fafc;
    --cg-header: #f1f5f9;
    --cg-border: #e2e8f0;
    --cg-text: #0f172a;
    --cg-muted: #64748b;
    --cg-accent: #2563eb;
    --cg-hover: rgba(37, 99, 235, 0.08);
  }
}
:host([theme="liquid-glass"]) {
  --cg-bg: rgba(15, 23, 42, 0.52);
  --cg-surface: rgba(15, 23, 42, 0.62);
  --cg-header: rgba(30, 41, 59, 0.72);
  --cg-border: rgba(255, 255, 255, 0.22);
  --cg-text: #f8fafc;
  --cg-muted: #cbd5e1;
  --cg-accent: #38bdf8;
  --cg-hover: rgba(56, 189, 248, 0.16);
}
:host([theme="compact-terminal"]) {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11.5px;
  --cg-bg: #05070a;
  --cg-surface: #0a0e14;
  --cg-header: #0d121a;
  --cg-border: rgba(245, 158, 11, 0.2);
  --cg-text: #f1f5f9;
  --cg-muted: #94a3b8;
  --cg-accent: #f59e0b;
  --cg-hover: rgba(245, 158, 11, 0.14);
}
:host([theme="high-contrast"]) {
  --cg-bg: #000;
  --cg-surface: #000;
  --cg-header: #000;
  --cg-border: #fff;
  --cg-text: #fff;
  --cg-muted: #e5e5e5;
  --cg-accent: #ff0;
  --cg-hover: #1a1a00;
}
.wrap {
  display: flex;
  flex-direction: column;
  background: var(--cg-bg);
  color: var(--cg-text);
  border: 1px solid var(--cg-border);
  border-radius: 10px;
  overflow: hidden;
  backdrop-filter: blur(18px);
}
.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  background: var(--cg-surface);
  border-bottom: 1px solid var(--cg-border);
  flex-wrap: wrap;
}
.toolbar input {
  background: var(--cg-bg);
  color: var(--cg-text);
  border: 1px solid var(--cg-border);
  border-radius: 6px;
  padding: 5px 10px;
  font-size: 12px;
  outline: none;
  width: 210px;
}
.toolbar button {
  background: var(--cg-header);
  color: var(--cg-text);
  border: 1px solid var(--cg-border);
  border-radius: 6px;
  padding: 5px 9px;
  font-size: 12px;
  cursor: pointer;
}
.toolbar button:hover {
  border-color: var(--cg-accent);
}
.scroller {
  overflow: auto;
  flex: 1;
}
table {
  width: 100%;
  border-collapse: collapse;
}
thead {
  position: sticky;
  top: 0;
  background: var(--cg-header);
  z-index: 2;
}
th {
  text-align: left;
  padding: 9px 12px;
  font-weight: 600;
  font-size: 12px;
  border-bottom: 1px solid var(--cg-border);
  border-right: 1px solid var(--cg-border);
  cursor: pointer;
  white-space: nowrap;
  user-select: none;
}
th:hover {
  background: var(--cg-hover);
}
td {
  padding: 8px 12px;
  border-bottom: 1px solid var(--cg-border);
  border-right: 1px solid var(--cg-border);
  white-space: nowrap;
}
tbody tr:hover {
  background: var(--cg-hover);
}
.num {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.cell-input {
  width: 100%;
  background: var(--cg-bg);
  color: var(--cg-text);
  border: 1px solid var(--cg-accent);
  border-radius: 3px;
  padding: 2px 5px;
  font: inherit;
}
.status {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  font-size: 11.5px;
  color: var(--cg-muted);
  background: var(--cg-surface);
  border-top: 1px solid var(--cg-border);
}
`;

/**
 * Framework-agnostic <cobalt-grid> Custom Element.
 * Works natively in HTMX, Angular, Vue, Svelte, Solid, and plain HTML/JS.
 */
export class CobaltGridElement<T extends Record<string, unknown> = Record<string, unknown>> extends HTMLElement {
  public static get observedAttributes(): string[] {
    return ['theme', 'height', 'quick-search', 'pagination', 'page-size', 'editable', 'src'];
  }

  private shadow: ShadowRoot;
  private engine: GridEngine<T>;
  private formulaEngine = new FormulaEngine();
  private unsub: (() => void) | null = null;
  private unsubRows: (() => void) | null = null;
  private editing: { rowIndex: number; colIndex: number } | null = null;
  private shellMounted = false;
  private wrapEl: HTMLDivElement | null = null;
  private searchInputEl: HTMLInputElement | null = null;
  private scrollerEl: HTMLDivElement | null = null;
  private statusEl: HTMLDivElement | null = null;

  constructor() {
    super();
    this.shadow = this.attachShadow({ mode: 'open' });
    this.engine = new GridEngine<T>({ columns: [], rows: [] });
    this.engine.registerPipelineHook(createEnterprisePipelineHook<T>());
  }

  public connectedCallback(): void {
    this.unsub = this.engine.subscribe(() => this.render());
    this.unsubRows = this.engine.onRowsChanged((event) => this.emit('cobalt-rows-changed', { ...event }));

    // HTMX / Progressive Enhancement: hydrate declarative child <table> if present
    const childTable = this.querySelector('table');
    if (childTable && this.engine.getState().columns.length === 0) {
      this.hydrateFromHtmlTable(childTable);
      childTable.style.display = 'none';
    }

    // Hydrate from <script type="application/json"> if present
    const jsonScript = this.querySelector('script[type="application/json"]');
    if (jsonScript && jsonScript.textContent) {
      try {
        const parsed = JSON.parse(jsonScript.textContent);
        if (Array.isArray(parsed.columns)) this.engine.setColumns(parsed.columns);
        if (Array.isArray(parsed.rows)) this.engine.setRows(parsed.rows);
      } catch {
        // Ignore malformed inline JSON
      }
    }

    this.syncAttributes();
    this.render();

    const src = this.getAttribute('src');
    if (src && src !== this.loadedSrc) {
      this.loadFromUrl(src);
    }
  }

  public disconnectedCallback(): void {
    this.unsub?.();
    this.unsub = null;
    this.unsubRows?.();
    this.unsubRows = null;
  }

  public attributeChangedCallback(name: string, oldVal: string | null, newVal: string | null): void {
    if (oldVal === newVal) return;
    if (name === 'src' && newVal) {
      // Attributes set in markup fire before connectedCallback; load only once connected
      if (this.isConnected && newVal !== this.loadedSrc) this.loadFromUrl(newVal);
      return;
    }
    this.syncAttributes();
    this.render();
  }

  private appliedQs: string | null = null;
  private appliedPagination = '';

  private syncAttributes(): void {
    // Apply an attribute only when it changed, so runtime state is not reverted
    const qs = this.getAttribute('quick-search');
    if (qs !== this.appliedQs) {
      this.appliedQs = qs;
      if (qs !== null && qs !== this.engine.getState().quickSearch) {
        this.engine.setQuickSearch(qs);
      }
    }
    const pag = this.hasAttribute('pagination');
    const pageSize = Number(this.getAttribute('page-size')) || 50;
    const pagKey = `${pag}:${pageSize}`;
    if (pagKey !== this.appliedPagination) {
      this.appliedPagination = pagKey;
      const curPag = this.engine.getState().pagination;
      if (curPag.enabled !== pag || curPag.pageSize !== pageSize) {
        this.engine.setPagination({ enabled: pag, pageSize });
      }
    }
  }

  /** Parses a server-rendered HTML <table> (ideal for HTMX!) into Cobalt Grid columns & rows. */
  public hydrateFromHtmlTable(table: HTMLTableElement): void {
    const editable = this.hasAttribute('editable');
    const headerCells = Array.from(table.querySelectorAll('thead th, tr:first-child th'));
    const columns: ColumnDef<T>[] = headerCells.map((th, i) => {
      const title = th.textContent?.trim() || `Col ${i + 1}`;
      const key =
        th.getAttribute('data-key') ||
        title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') ||
        `col_${i}`;
      const dataType = (th.getAttribute('data-type') as ColumnDef<T>['dataType']) || 'text';
      return { key, title, dataType, sortable: true, filterable: true, editable };
    });

    const bodyRows = Array.from(table.querySelectorAll('tbody tr')).filter((tr) => tr.querySelector('td'));
    const rows = bodyRows.map((tr, rIdx) => {
      const cells = Array.from(tr.querySelectorAll('td'));
      const rec: Record<string, unknown> = {
        id: tr.getAttribute('data-id') ?? `row-${rIdx + 1}`,
      };
      columns.forEach((col, cIdx) => {
        const text = cells[cIdx]?.textContent?.trim() ?? '';
        if (text !== '' && (col.dataType === 'number' || col.dataType === 'currency')) {
          const n = Number(text.replace(/[$,\s]/g, ''));
          rec[col.key] = Number.isNaN(n) ? text : n;
        } else {
          rec[col.key] = text;
        }
      });
      return rec as T;
    });

    if (columns.length > 0) this.engine.setColumns(columns);
    if (rows.length > 0) this.engine.setRows(rows);
  }

  private loadedSrc: string | null = null;
  private autoColumns = false;

  public async loadFromUrl(url: string): Promise<void> {
    this.loadedSrc = url;
    try {
      const res = await fetch(url);
      const data = await res.json();
      if (Array.isArray(data)) {
        if (data.length > 0 && (this.autoColumns || this.engine.getState().columns.length === 0)) {
          const editable = this.hasAttribute('editable');
          const cols: ColumnDef<T>[] = Object.keys(data[0]).map((k) => ({
            key: k,
            title: k.charAt(0).toUpperCase() + k.slice(1),
            sortable: true,
            filterable: true,
            editable,
          }));
          this.engine.setColumns(cols);
          this.autoColumns = true;
        }
        this.engine.setRows(data);
      } else if (data && Array.isArray(data.rows)) {
        if (Array.isArray(data.columns)) {
          this.engine.setColumns(data.columns);
          this.autoColumns = false;
        }
        this.engine.setRows(data.rows);
      }
    } catch {
      // Network error ignored gracefully
    }
  }

  // ==================== PUBLIC JS / FRAMEWORK API ====================

  public get gridEngine(): GridEngine<T> {
    return this.engine;
  }

  public set columns(cols: ColumnDef<T>[]) {
    this.autoColumns = false;
    this.engine.setColumns(cols);
  }

  public get columns(): ColumnDef<T>[] {
    return this.engine.getState().columns;
  }

  public set rows(rows: Array<T | GridRow<T>>) {
    this.engine.setRows(rows);
  }

  public get rows(): GridRow<T>[] {
    return this.engine.getState().rawRows;
  }

  public setQuickSearch(query: string): void {
    this.engine.setQuickSearch(query);
    this.emit('cobalt-filter-change', {
      quickSearch: query,
      filters: this.engine.getState().filters,
    });
  }

  public exportCSV(): string {
    const s = this.engine.getState();
    return exportToCSV(s.processedRows, s.visibleColumns, { formatted: true });
  }

  public exportJSON(): string {
    const s = this.engine.getState();
    return exportToJSON(s.processedRows, s.visibleColumns);
  }

  public exportXLSX(): Uint8Array {
    const s = this.engine.getState();
    return exportToXlsxBytes(s.processedRows, s.visibleColumns, 'CobaltGrid');
  }

  public exportPDF(): Uint8Array {
    const s = this.engine.getState();
    return exportToPdfBytes(s.processedRows, s.visibleColumns, 'Cobalt Grid Report');
  }

  private emit(name: string, detail: Record<string, unknown>): void {
    this.dispatchEvent(
      new CustomEvent(name, {
        detail,
        bubbles: true,
        composed: true, // Crosses Shadow DOM boundary for HTMX / Angular / Vue / Svelte
      })
    );
  }

  private evaluateCell(rowIndex: number, colIndex: number): unknown {
    const s = this.engine.getState();
    const row = s.visibleRows[rowIndex];
    const col = s.visibleColumns[colIndex];
    if (!row || !col) return undefined;
    const raw = getCellValue(row, col);
    if (typeof raw === 'string' && raw.startsWith('=')) {
      const res = this.formulaEngine.evaluate(
        raw,
        {
          getRawCellValue: (r, c) => {
            const rr = s.visibleRows[r];
            const cc = s.visibleColumns[c];
            return rr && cc ? getCellValue(rr, cc) : undefined;
          },
        },
        { row: rowIndex, col: colIndex }
      );
      return isFormulaError(res) ? res.code : res;
    }
    return raw;
  }

  private mountShell(): void {
    if (this.shellMounted) return;
    this.shellMounted = true;

    const wrap = document.createElement('div');
    wrap.className = 'wrap';
    this.wrapEl = wrap;

    const toolbar = document.createElement('div');
    toolbar.className = 'toolbar';

    const search = document.createElement('input');
    search.type = 'search';
    search.placeholder = 'Search grid...';
    search.addEventListener('input', () => this.setQuickSearch(search.value));
    this.searchInputEl = search;
    toolbar.appendChild(search);

    const actions = document.createElement('div');
    actions.style.display = 'flex';
    actions.style.gap = '6px';

    const csvBtn = document.createElement('button');
    csvBtn.textContent = 'CSV';
    csvBtn.addEventListener('click', () => {
      const csv = this.exportCSV();
      this.emit('cobalt-export', { format: 'csv', content: csv });
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = 'cobalt-grid.csv';
        a.click();
        URL.revokeObjectURL(url);
      }
    });
    actions.appendChild(csvBtn);

    const xlsxBtn = document.createElement('button');
    xlsxBtn.textContent = 'XLSX';
    xlsxBtn.addEventListener('click', () => {
      const bytes = this.exportXLSX();
      this.emit('cobalt-export', { format: 'xlsx', byteLength: bytes.length });
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        const url = URL.createObjectURL(
          new Blob([bytes.buffer as ArrayBuffer], {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          })
        );
        const a = document.createElement('a');
        a.href = url;
        a.download = 'cobalt-grid.xlsx';
        a.click();
        URL.revokeObjectURL(url);
      }
    });
    actions.appendChild(xlsxBtn);

    const pdfBtn = document.createElement('button');
    pdfBtn.textContent = 'PDF';
    pdfBtn.addEventListener('click', () => {
      const bytes = this.exportPDF();
      this.emit('cobalt-export', { format: 'pdf', byteLength: bytes.length });
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        const url = URL.createObjectURL(
          new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' })
        );
        const a = document.createElement('a');
        a.href = url;
        a.download = 'cobalt-grid.pdf';
        a.click();
        URL.revokeObjectURL(url);
      }
    });
    actions.appendChild(pdfBtn);

    toolbar.appendChild(actions);
    wrap.appendChild(toolbar);

    const scroller = document.createElement('div');
    scroller.className = 'scroller';
    this.scrollerEl = scroller;
    wrap.appendChild(scroller);

    const status = document.createElement('div');
    status.className = 'status';
    this.statusEl = status;
    wrap.appendChild(status);

    this.shadow.innerHTML = `<style>${SHADOW_STYLES}</style>`;
    this.shadow.appendChild(wrap);
  }

  private render(): void {
    this.mountShell();
    const state = this.engine.getState();
    const height = this.getAttribute('height') || '380px';
    const isEditableAttr = this.hasAttribute('editable');

    if (this.wrapEl) this.wrapEl.style.height = height;
    if (this.searchInputEl && this.searchInputEl.value !== state.quickSearch) {
      this.searchInputEl.value = state.quickSearch;
    }

    const table = document.createElement('table');
    const thead = document.createElement('thead');
    const headTr = document.createElement('tr');

    state.visibleColumns.forEach((col) => {
      const th = document.createElement('th');
      const sortItem = state.sortModel.find((s) => s.colKey === col.key);
      th.textContent = `${col.title}${sortItem ? (sortItem.direction === 'asc' ? ' ▲' : ' ▼') : ''}`;
      th.addEventListener('click', (e) => {
        if (col.sortable !== false) {
          this.engine.toggleSort(col.key, e.shiftKey);
          this.emit('cobalt-sort-change', { sortModel: this.engine.getState().sortModel });
        }
      });
      headTr.appendChild(th);
    });
    thead.appendChild(headTr);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    const maxRender = Math.min(state.visibleRows.length, 500);
    for (let rIdx = 0; rIdx < maxRender; rIdx++) {
      const row = state.visibleRows[rIdx];
      const tr = document.createElement('tr');
      tr.addEventListener('click', () => {
        this.emit('cobalt-row-click', { rowId: row.id, row: row.data });
      });

      state.visibleColumns.forEach((col, cIdx) => {
        const td = document.createElement('td');
        if (col.dataType === 'number' || col.dataType === 'currency' || col.dataType === 'percent') {
          td.className = 'num';
        }

        const isEd = this.editing?.rowIndex === rIdx && this.editing?.colIndex === cIdx;
        if (isEd) {
          const inp = document.createElement('input');
          inp.className = 'cell-input';
          const raw = getCellValue(row, col);
          inp.value = raw == null ? '' : String(raw);
          let finished = false;
          const commit = () => {
            // Enter re-renders, which removes the input and fires blur: commit once only
            if (finished) return;
            finished = true;
            this.editing = null;
            const raw0 = getCellValue(row, col);
            if (inp.value === (raw0 == null ? '' : String(raw0))) {
              this.render();
              return;
            }
            const numeric = ['number', 'currency', 'percent', 'progress', 'rating'].includes(col.dataType ?? '');
            const bool = inp.value.trim().toLowerCase();
            const nextVal =
              numeric && inp.value.trim() !== '' && !Number.isNaN(Number(inp.value))
                ? Number(inp.value)
                : col.dataType === 'boolean' && (bool === 'true' || bool === 'false')
                  ? bool === 'true'
                  : inp.value;
            this.engine.updateCell(row.id, col.key, nextVal);
            this.emit('cobalt-cell-edit', { rowId: row.id, colKey: col.key, value: nextVal });
          };
          inp.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') commit();
            if (e.key === 'Escape') {
              finished = true;
              this.editing = null;
              this.render();
            }
          });
          inp.addEventListener('blur', commit);
          td.appendChild(inp);
          queueMicrotask(() => inp.focus());
        } else {
          const val = this.evaluateCell(rIdx, cIdx);
          td.textContent = formatCellValue(val, row, col);
          if (!isTreeAggregateCell(col, row, state.treeData) && (isEditableAttr || col.editable)) {
            td.addEventListener('dblclick', () => {
              this.editing = { rowIndex: rIdx, colIndex: cIdx };
              this.render();
            });
          }
        }
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    }

    table.appendChild(tbody);
    if (this.scrollerEl) {
      this.scrollerEl.replaceChildren(table);
    }
    if (this.statusEl) {
      this.statusEl.innerHTML = `<span>Rows: <strong>${state.filteredRowCount.toLocaleString()}</strong> / ${state.totalRowCount.toLocaleString()}</span><span>&lt;cobalt-grid&gt; Web Component</span>`;
    }
  }
}

export function defineCobaltGridElement(tagName = 'cobalt-grid'): void {
  if (typeof customElements !== 'undefined' && !customElements.get(tagName)) {
    customElements.define(tagName, CobaltGridElement);
  }
}

// Auto-register when imported in a browser environment
defineCobaltGridElement();
