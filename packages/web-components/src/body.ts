import { formatCellValue, getCellValue, validationCellKey, type CellAddress, type CellSpanInfo, type ColumnDef, type GridRow, type GridState } from '@cobalt-grid/core';
import type { GridContext } from './context.js';
import { el } from './dom.js';
import { setAttr, setClass, setStyle, syncChildren } from './dom-write.js';
import { toBoolean } from './editor.js';
import { isNumericColumn, type ColInfo, type GridLayout, type Rect, type RowScale } from './layout.js';
import type { Part } from './parts.js';
import type { CellRendererParams, Drawer, ElementColumn } from './renderers.js';

type Renderers = typeof import('./renderers.js');

const BUILT_IN = new Set(['badge', 'progress', 'rating', 'sparkline', 'select']);

/** Which renderer draws a column's cells. Plain cells return null and take the cheap text path. */
function drawerOf<T>(col: ColumnDef<T>): Drawer {
  const c = col as ElementColumn<T>;
  if (typeof c.mountCell === 'function') return 'mount';
  if (typeof c.renderCell === 'function') return 'render';
  return col.dataType !== undefined && BUILT_IN.has(col.dataType) ? 'built-in' : null;
}

/** The width of a skeleton bar, from where the cell is, as the React grid does. */
function skeletonWidth(rowIndex: number, colIndex: number): number {
  return 35 + ((rowIndex * 7 + colIndex * 13) % 50);
}

export { FORMULA_LOADING } from './loading.js';
import { FORMULA_LOADING } from './loading.js';

interface CellRec<T> {
  el: HTMLElement;
  /** What the cell content was built from, so unchanged cells are left alone */
  row: GridRow<T> | null;
  col: ColumnDef<T> | null;
  dv: number;
  ver: number;
  formula: boolean;
  loading: boolean;
  text: string;
  /** Present while the cell shows an editor */
  editor: HTMLElement | null;
  /** Key of the structure inside (plain text or toggle plus text) */
  shape: string;
  value: unknown;
  /** Counts redraws, so a custom renderer runs again when the cell shows new data */
  gen: number;
  /** Column whose `mountCell` owns `mountHost` */
  mounted: ElementColumn<T> | null;
  mountHost: HTMLElement | null;
  /** Properties the last `cellStyle` set */
  styleKeys: string[];
  tip: string | null;
  flashRow: unknown;
  flashVal: unknown;
  flash: 'up' | 'down' | null;
  spanned: boolean;
}

interface RowRec<T> {
  el: HTMLElement;
  l: HTMLElement;
  c: HTMLElement;
  r: HTMLElement;
  cells: Map<number, CellRec<T>>;
  /** Group label that stays in view while the row scrolls sideways */
  gov: HTMLElement | null;
  govKey: string;
  /** Detail panel */
  di: HTMLElement | null;
  diRow: GridRow<T> | null;
  diCleanup: (() => void) | null;
}

/** What `renderDetailRow` may return: text or a node to place, or a function that cleans up. */
export type DetailRenderer<T> = (row: GridRow<T>, el: HTMLElement) => string | Node | null | void | (() => void);

export interface EditingState {
  rowIndex: number;
  colIndex: number;
  initial?: string;
}

export interface BodyInput<T> {
  state: GridState<T>;
  layout: GridLayout<T>;
  scale: RowScale;
  rowItems: Array<{ index: number; offset: number; size: number }>;
  centerVisible: ColInfo<T>[];
  rowWidth: number;
  rects: Rect[];
  active: CellAddress | null;
  editing: EditingState | null;
  /** Merged and spanned cells, by `row:col` */
  spans?: Map<string, CellSpanInfo> | null;
  /** Rows to draw instead of the visible rows: the pinned rows */
  rows?: GridRow<T>[];
  viewWidth?: number;
  /** True when the header row is hidden, so `aria-rowindex` starts at 1. */
  hideHeader?: boolean;
  /** Rows of group headers above the column names, which come before the first row in `aria-rowindex` */
  bandRows?: number;
}

const MAX_POOL = 24;

/**
 * Draws the visible rows. Row elements are recycled: when a row scrolls out of range its
 * element is reused for a row scrolling in, so the DOM stays the same size however many
 * rows there are. Cells are recycled per column in the same way.
 */
export class BodyRenderer<T extends Record<string, unknown>> {
  public readonly el = el('div', 'body', { role: 'rowgroup' });
  public readonly rowsEl = el('div', 'rows', { role: 'presentation' });
  /** Draws the panel of an expanded master-detail row. Without it the panel shows the row as JSON. */
  public renderDetail: DetailRenderer<T> | null = null;
  #byIndex = new Map<number, RowRec<T>>();
  #pool: RowRec<T>[] = [];
  /** Draws badges, bars, stars, custom cells, `cellStyle` and the flash. It loads when a column first needs it. */
  public renderers: Part<Renderers> | null = null;
  /** Called once the renderers module has loaded, so the cells can be drawn again */
  public onRenderers: (() => void) | null = null;
  #R: Renderers | null = null;
  #asked = false;
  #idPrefix: string;
  #viewWidth = -1;

  #ctx: GridContext<T>;
  #makeEditor: (row: GridRow<T>, col: ColumnDef<T>, rowIndex: number, colIndex: number, initial?: string) => HTMLElement;
  #pinned?: 'top' | 'bottom';

  constructor(ctx: GridContext<T>, makeEditor: (row: GridRow<T>, col: ColumnDef<T>, rowIndex: number, colIndex: number, initial?: string) => HTMLElement, pinned?: 'top' | 'bottom') {
    this.#ctx = ctx;
    this.#makeEditor = makeEditor;
    this.#pinned = pinned;
    this.el.appendChild(this.rowsEl);
    this.#idPrefix = `${ctx.uid}-${pinned === 'top' ? 'pt' : pinned === 'bottom' ? 'pb' : 'c'}`;
    if (pinned) {
      this.el.className = `pbody ${pinned}`;
      this.el.setAttribute('role', 'presentation');
    }
  }

  /** Number of row elements currently attached. */
  public get renderedRowCount(): number {
    return this.#byIndex.size;
  }

  public getCellEl(rowIndex: number, colIndex: number): HTMLElement | null {
    const cell = this.#byIndex.get(rowIndex)?.cells.get(colIndex)?.el;
    return cell && cell.isConnected ? cell : null;
  }

  /** Forgets what each cell shows, so every cell is drawn again. */
  public invalidate(): void {
    for (const rec of [...this.#byIndex.values(), ...this.#pool]) {
      for (const cell of rec.cells.values()) {
        cell.row = null;
        cell.shape = '';
      }
    }
  }

  /** Asks for the renderers module, once. */
  #need(): void {
    if (this.#asked || !this.renderers) return;
    this.#asked = true;
    void this.renderers.load().then((m) => {
      if (m) this.onRenderers?.();
    });
  }

  public update(input: BodyInput<T>): void {
    const { scale, rowItems } = input;
    this.#R = this.renderers?.get() ?? null;
    if (this.#pinned) setAttr(this.el, 'role', rowItems.length > 0 ? 'rowgroup' : 'presentation');
    setStyle(this.el, 'height', `${scale.canvasHeight}px`);
    setStyle(this.el, 'width', `${input.rowWidth}px`);
    setStyle(this.rowsEl, 'transform', scale.shift ? `translateY(${scale.shift}px)` : '');
    if (input.viewWidth !== undefined && input.viewWidth !== this.#viewWidth) {
      this.#viewWidth = input.viewWidth;
      this.el.style.setProperty('--cg-vw', `${input.viewWidth}px`);
    }

    const wanted = new Set<number>();
    for (const item of rowItems) wanted.add(item.index);
    for (const [index, rec] of this.#byIndex) {
      if (!wanted.has(index)) {
        this.#byIndex.delete(index);
        if (rec.di) this.#clearDetail(rec);
        this.#pool.push(rec);
      }
    }
    const nodes: HTMLElement[] = [];
    for (const item of rowItems) {
      let rec = this.#byIndex.get(item.index);
      if (!rec) {
        rec = this.#pool.pop() ?? this.#createRow();
        this.#byIndex.set(item.index, rec);
      }
      this.#updateRow(rec, item, input);
      nodes.push(rec.el);
    }
    syncChildren(this.rowsEl, nodes);
    if (this.#pool.length > MAX_POOL) {
      for (const rec of this.#pool.splice(MAX_POOL)) this.#dropRow(rec);
    }
  }

  /** Lets go of everything framework code mounted in the cells, for when the grid is torn down. */
  public releaseAll(): void {
    for (const rec of [...this.#byIndex.values(), ...this.#pool]) this.#dropRow(rec);
  }

  #dropRow(rec: RowRec<T>): void {
    for (const cell of rec.cells.values()) this.#release(cell);
    rec.cells.clear();
    this.#clearDetail(rec);
  }

  /** Tells the framework that owns a cell's content that the cell is done with it. */
  #release(cell: CellRec<T>): void {
    const col = cell.mounted;
    if (!col) return;
    const host = cell.mountHost ?? cell.el;
    cell.mounted = null;
    cell.mountHost = null;
    cell.shape = '';
    col.unmountCell?.(host);
  }

  #clearDetail(rec: RowRec<T>): void {
    if (rec.diCleanup) {
      const done = rec.diCleanup;
      rec.diCleanup = null;
      done();
    }
    rec.diRow = null;
    if (rec.di) {
      rec.di.remove();
      rec.di = null;
    }
  }

  #createRow(): RowRec<T> {
    const row = el('div', 'row', { role: 'row' });
    const l = el('div', 'pl', { role: 'presentation' });
    const c = el('div', 'pc', { role: 'presentation' });
    const r = el('div', 'pr', { role: 'presentation' });
    row.append(l, c, r);
    return { el: row, l, c, r, cells: new Map(), gov: null, govKey: '', di: null, diRow: null, diCleanup: null };
  }

  #updateRow(rec: RowRec<T>, item: { index: number; offset: number; size: number }, input: BodyInput<T>): void {
    const { state, layout, scale } = input;
    const pinned = this.#pinned !== undefined;
    const row = (input.rows ?? state.visibleRows)[item.index] as GridRow<T> | undefined;
    const kind = row?.kind;
    const loading = !row || kind === 'loading';
    const total = row?.total !== undefined;
    const group = kind === 'group' && !total;
    const detail = kind === 'detail';
    setClass(rec.el, `row${item.index % 2 ? ' odd' : ''}${group ? ' group' : ''}${total ? ' total' : ''}${loading ? ' loading' : ''}${detail ? ' detail' : ''}`);
    setStyle(rec.el, 'top', `${item.offset - scale.rebase}px`);
    setStyle(rec.el, 'height', `${item.size}px`);
    setStyle(rec.el, 'width', `${input.rowWidth}px`);
    if (!pinned) {
      setAttr(rec.el, 'aria-rowindex', item.index + (input.hideHeader ? 1 : 2 + (input.bandRows ?? 0)));
      rec.el.dataset.ri = String(item.index);
    }
    setAttr(rec.el, 'aria-busy', loading ? 'true' : null);
    setAttr(rec.el, 'aria-expanded', row && (group || row.hasChildren) ? String(row.isExpanded ?? true) : null);
    setAttr(rec.el, 'aria-level', row && row.depth !== undefined ? row.depth + 1 : null);

    if (detail && row) {
      for (const cell of rec.cells.values()) this.#release(cell);
      rec.cells.clear();
      rec.l.replaceChildren();
      rec.c.replaceChildren();
      rec.r.replaceChildren();
      this.#updateGroupLabel(rec, undefined, input);
      this.#drawDetail(rec, row);
      return;
    }
    if (rec.di) this.#clearDetail(rec);
    this.#updateGroupLabel(rec, group && !pinned ? row : undefined, input);

    setStyle(rec.l, 'width', `${layout.leftWidth}px`);
    setStyle(rec.c, 'width', `${layout.centerWidth}px`);
    setStyle(rec.r, 'width', `${layout.rightWidth}px`);
    setClass(rec.l, layout.left.length ? 'pl edge' : 'pl');
    setClass(rec.r, layout.right.length ? 'pr edge' : 'pr');

    const live = new Set<number>();
    const spans = input.spans;
    const zone = (infos: ColInfo<T>[], node: HTMLElement, center: boolean) => {
      const cells: HTMLElement[] = [];
      for (const info of infos) {
        const span = spans ? spans.get(`${item.index}:${info.ci}`) : undefined;
        // A cell under a span is not drawn
        if (span?.covered) continue;
        live.add(info.ci);
        let cell = rec.cells.get(info.ci);
        if (!cell) {
          cell = {
            el: el('div', 'cell', { role: 'gridcell' }),
            row: null,
            col: null,
            dv: -1,
            ver: -1,
            formula: false,
            loading: false,
            text: '',
            editor: null,
            shape: '',
            value: undefined,
            gen: 0,
            mounted: null,
            mountHost: null,
            styleKeys: [],
            tip: null,
            flashRow: undefined,
            flashVal: undefined,
            flash: null,
            spanned: false,
          };
          cell.el.dataset.ci = String(info.ci);
          rec.cells.set(info.ci, cell);
        }
        this.#updateCell(cell, info, center, row, item, input, span);
        cells.push(cell.el);
      }
      syncChildren(node, cells);
    };
    zone(layout.left, rec.l, false);
    zone(input.centerVisible, rec.c, true);
    zone(layout.right, rec.r, false);
    for (const [key, cell] of Array.from(rec.cells)) {
      if (live.has(key)) continue;
      this.#release(cell);
      rec.cells.delete(key);
    }
  }

  /** The panel of a master-detail row: the host's renderer, or the row as JSON. */
  #drawDetail(rec: RowRec<T>, row: GridRow<T>): void {
    if (!rec.di) {
      rec.di = el('div', 'di', { role: 'gridcell' });
      rec.el.appendChild(rec.di);
    }
    if (rec.diRow === row) return;
    if (rec.diCleanup) {
      const done = rec.diCleanup;
      rec.diCleanup = null;
      done();
    }
    rec.diRow = row;
    rec.di.replaceChildren();
    const out = this.renderDetail?.(row, rec.di);
    if (typeof out === 'function') rec.diCleanup = out;
    else if (typeof out === 'string') rec.di.textContent = out;
    else if (out) rec.di.appendChild(out);
    else if (!this.renderDetail) {
      const pre = el('pre', 'json');
      pre.textContent = JSON.stringify(row.data, null, 2);
      rec.di.appendChild(pre);
    }
  }

  /** Draws a group row's label once, held at the start edge while the row scrolls sideways. */
  #updateGroupLabel(rec: RowRec<T>, row: GridRow<T> | undefined, input: BodyInput<T>): void {
    if (!row) {
      if (rec.gov) {
        rec.gov.remove();
        rec.gov = null;
        rec.govKey = '';
      }
      return;
    }
    const expanded = row.isExpanded ?? true;
    const field = row.groupField ? input.state.columns.find((c) => c.key === row.groupField)?.title ?? row.groupField : '';
    const blank = row.groupValue === null || row.groupValue === undefined || row.groupValue === '';
    const value = blank ? this.#ctx.t('blanks') : String(row.groupValue);
    const count = this.#ctx.num(row.groupChildCount ?? 0);
    const key = `${expanded}|${row.depth ?? 0}|${field}|${value}|${count}`;
    if (!rec.gov) {
      rec.gov = el('div', 'gov', { role: 'gridcell' });
      rec.el.insertBefore(rec.gov, rec.el.firstChild);
    }
    if (rec.govKey === key) return;
    rec.govKey = key;
    const inner = el('span', 'gin');
    inner.style.paddingInlineStart = `${(row.depth ?? 0) * 18}px`;
    const tog = el('button', 'tog', { type: 'button', tabindex: '-1', 'aria-label': this.#ctx.t('toggleGroup'), 'aria-expanded': String(expanded) });
    tog.textContent = expanded ? '▾' : '▸';
    const label = el('span', 'glabel');
    if (field) {
      const f = el('span', 'gfield');
      f.textContent = field;
      label.appendChild(f);
    }
    const v = el('span', 'gvalue');
    v.textContent = value;
    const n = el('span', 'gcount');
    n.textContent = count;
    label.append(v, n);
    inner.append(tog, label);
    rec.gov.replaceChildren(inner);
  }

  #fill(R: Renderers, host: HTMLElement, cell: CellRec<T>, drawer: Drawer, col: ColumnDef<T>, params: CellRendererParams<T>): void {
    if (drawer === 'mount') {
      if (cell.mounted !== col) {
        host.replaceChildren();
        cell.mounted = col as ElementColumn<T>;
        cell.mountHost = host;
      }
      (col as ElementColumn<T>).mountCell?.(host, params);
      return;
    }
    if (drawer === 'render' && R.fillCustom(host, col, params)) return;
    if (R.isBuiltIn(col)) R.fillBuiltIn(host, col, params.value, params.formattedValue, this.#ctx.t);
    else host.textContent = params.formattedValue;
  }

  #updateCell(
    cell: CellRec<T>,
    info: ColInfo<T>,
    center: boolean,
    row: GridRow<T> | undefined,
    item: { index: number; offset: number; size: number },
    input: BodyInput<T>,
    span: CellSpanInfo | undefined
  ): void {
    const rowIndex = item.index;
    const pinned = this.#pinned !== undefined;
    const { col } = info;
    const { state, rects, active, editing } = input;
    const node = cell.el;
    node.id = `${this.#idPrefix}-${rowIndex}-${info.ci}`;
    setAttr(node, 'aria-colindex', info.ci + 1);
    let width = info.width;
    if (span && span.colSpan > 1) for (let k = 1; k < span.colSpan; k++) width += input.layout.cols[info.ci + k]?.width ?? 0;
    setStyle(node, 'width', `${width}px`);
    if (span && span.rowSpan > 1) {
      setStyle(node, 'height', `${item.size * span.rowSpan}px`);
      cell.spanned = true;
    } else if (cell.spanned) {
      setStyle(node, 'height', '');
      cell.spanned = false;
    }
    if (center) setStyle(node, 'inset-inline-start', `${info.offset}px`);

    // Selection classes
    let cls = 'cell';
    if (cell.spanned) cls += ' spanned';
    if (isNumericColumn(col)) cls += ' num';
    else if (col.align === 'right') cls += ' right';
    if (col.dataType === 'boolean') cls += ' bool';
    if (!pinned) {
      for (const r of rects) {
        if (rowIndex < r.r0 || rowIndex > r.r1 || info.ci < r.c0 || info.ci > r.c1) continue;
        cls += ' sel';
        if (rowIndex === r.r0) cls += ' st';
        if (rowIndex === r.r1) cls += ' sb';
        if (info.ci === r.c0) cls += ' sl';
        if (info.ci === r.c1) cls += ' sr';
      }
    }
    const isActive = !pinned && active !== null && active.rowIndex === rowIndex && active.colIndex === info.ci;
    if (isActive) cls += ' active';
    const validation = row && !pinned ? state.validationErrors[validationCellKey(row.id, col.key)] : undefined;
    if (validation && validation.severity !== 'warning') cls += ' invalid';
    setAttr(node, 'aria-selected', isActive ? 'true' : null);
    setAttr(node, 'aria-invalid', validation && validation.severity !== 'warning' ? 'true' : null);

    if (!row || row.kind === 'loading') {
      setClass(node, cls);
      setAttr(node, 'title', validation?.message ?? null);
      const shape = `sk|${skeletonWidth(rowIndex, info.ci)}`;
      if (cell.shape !== shape) {
        this.#release(cell);
        const bar = el('span', 'sk');
        bar.style.width = `${skeletonWidth(rowIndex, info.ci)}%`;
        node.replaceChildren(bar);
        cell.shape = shape;
        cell.row = null;
        cell.editor = null;
      }
      return;
    }

    const isEditing = !pinned && editing !== null && editing.rowIndex === rowIndex && editing.colIndex === info.ci;
    if (isEditing) {
      if (!cell.editor) {
        this.#release(cell);
        cell.editor = this.#makeEditor(row, col, rowIndex, info.ci, editing.initial);
        node.replaceChildren(cell.editor);
        cell.shape = 'editor';
      }
      setClass(node, cls);
      setAttr(node, 'title', validation?.message ?? null);
      return;
    }
    if (cell.editor) {
      cell.editor = null;
      cell.shape = '';
      cell.row = null;
    }

    const total = row.total !== undefined;
    const group = row.kind === 'group' && !total;
    const base = typeof col.cellClass === 'function' ? col.cellClass(getCellValue(row, col), row) : col.cellClass;
    setClass(node, base ? `${cls} ${base}` : cls);

    const fresh =
      cell.row === row && cell.col === col && cell.dv === state.dataVersion && (!cell.formula || cell.ver === state.version);
    let text = cell.text;
    if (!fresh) {
      const raw = getCellValue(row, col);
      cell.formula = !pinned && typeof raw === 'string' && raw.startsWith('=');
      const value = cell.formula ? this.#ctx.evaluateCell(rowIndex, info.ci) : raw;
      // A formula still loading is shown as it is, not read as a number, a date or a tick
      cell.loading = cell.formula && value === FORMULA_LOADING;
      // A group row shows its label once, in the overlay, so the cells under it stay blank
      const blank = group && (info.ci === 0 || col.key === row.groupField || !col.aggFunc);
      text = cell.loading ? FORMULA_LOADING : blank ? '' : formatCellValue(value, row, col);
      // A totals row names itself in the first column that shows no total of its own
      if (total && info.ci === Math.max(0, state.visibleColumns.findIndex((c) => c.aggFunc === undefined))) text = String(row.groupValue ?? '');
      if (cell.col !== col) cell.shape = '';
      // Colour wash on a changed value in the same row
      cell.flash = null;
      if (col.flashOnChange && !group && !cell.loading) {
        if (!this.#R) this.#need();
        if (cell.flashRow === row.id && cell.flashVal !== value) cell.flash = Number(value) >= Number(cell.flashVal) ? 'up' : 'down';
        cell.flashRow = row.id;
        cell.flashVal = value;
      } else if (cell.flashRow !== undefined) {
        cell.flashRow = undefined;
        cell.flashVal = undefined;
      }
      const plain = group || cell.loading;
      if (col.cellStyle || cell.styleKeys.length > 0) {
        if (this.#R) cell.styleKeys = this.#R.applyCellStyle(node, cell.styleKeys, plain ? undefined : col.cellStyle?.(value, row));
        else this.#need();
      }
      cell.tip = !plain && col.tooltip ? col.tooltip(value, row) ?? null : null;
      cell.row = row;
      cell.col = col;
      cell.dv = state.dataVersion;
      cell.ver = state.version;
      cell.text = text;
      cell.value = value;
      cell.gen++;
    }
    setAttr(node, 'title', validation?.message ?? cell.tip);

    let drawer: Drawer = group || cell.loading ? null : drawerOf(col);
    const R = this.#R;
    // Until the renderers module loads, a cell that needs it shows its text
    if (drawer && !R) {
      this.#need();
      drawer = null;
    }
    if (cell.mounted && (drawer !== 'mount' || cell.mounted !== col)) this.#release(cell);

    const master = info.ci === 0 && !pinned && row.kind === 'data' && state.masterDetail.enabled && (!state.masterDetail.isRowMaster || state.masterDetail.isRowMaster(row));
    const toggles = info.ci === 0 && !pinned && !group && (row.hasChildren === true || master);
    if (toggles) {
      const expanded = master ? state.expandedMasterRows.has(row.id) : row.isExpanded ?? true;
      const shape = `t|${expanded}|${row.depth ?? 0}|${master}|${drawer ? `g${cell.gen}` : text}`;
      if (cell.shape !== shape) {
        this.#release(cell);
        const tog = el('button', 'tog', {
          type: 'button',
          tabindex: '-1',
          'aria-label': this.#ctx.t(master ? 'toggleDetail' : 'toggleGroup'),
          'aria-expanded': String(expanded),
        });
        tog.textContent = expanded ? '▾' : '▸';
        const inner = el('span');
        if (drawer) this.#fill(R as Renderers, inner, cell, drawer, col, { value: cell.value, formattedValue: text, row, column: col, rowIndex, colIndex: info.ci });
        else inner.textContent = text;
        setStyle(node, 'padding-inline-start', `calc(var(--cg-cell-padding) + ${(row.depth ?? 0) * 18}px)`);
        node.replaceChildren(tog, inner);
        cell.shape = shape;
      }
    } else if (drawer) {
      const shape = drawer === 'built-in' ? `b|${(R as Renderers).builtInKey(col, cell.value, text)}` : `${drawer}|${cell.gen}`;
      if (cell.shape !== shape) {
        if (node.style.getPropertyValue('padding-inline-start')) node.style.removeProperty('padding-inline-start');
        if (cell.shape.startsWith('t|')) this.#release(cell);
        this.#fill(R as Renderers, node, cell, drawer, col, { value: cell.value, formattedValue: text, row, column: col, rowIndex, colIndex: info.ci });
        cell.shape = shape;
      }
    } else if (col.dataType === 'boolean' && !group && !cell.loading) {
      const checked = toBoolean(cell.formula ? this.#ctx.evaluateCell(rowIndex, info.ci) : getCellValue(row, col));
      const editable = !pinned && this.#ctx.isEditable(col, row);
      const shape = `b|${checked}|${editable}`;
      if (cell.shape !== shape) {
        this.#release(cell);
        const box = el('input', 'cell-check', { type: 'checkbox', tabindex: '-1', 'aria-label': col.title });
        box.checked = checked;
        box.disabled = !editable;
        // The cell record is current for whichever row and column it shows now
        box.addEventListener('change', () => {
          if (cell.row && cell.col) this.#ctx.setCellValue(cell.row, cell.col, box.checked);
          this.#ctx.focusGrid();
        });
        if (node.style.getPropertyValue('padding-inline-start')) node.style.removeProperty('padding-inline-start');
        node.replaceChildren(box);
        cell.shape = shape;
      }
    } else if (cell.shape !== `p|${text}`) {
      this.#release(cell);
      if (node.style.getPropertyValue('padding-inline-start')) node.style.removeProperty('padding-inline-start');
      node.textContent = text;
      cell.shape = `p|${text}`;
    }
    if (cell.flash) {
      if (R) R.addFlash(node, cell.flash === 'up');
      else this.#need();
      cell.flash = null;
    }
  }
}
