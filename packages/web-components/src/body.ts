import { formatCellValue, getCellValue, validationCellKey, type CellAddress, type ColumnDef, type GridRow, type GridState } from '@cobalt-grid/core';
import type { GridContext } from './context.js';
import { el, setAttr, setClass, setStyle, syncChildren } from './dom.js';
import { toBoolean } from './editor.js';
import { isNumericColumn, type ColInfo, type GridLayout, type Rect, type RowScale } from './layout.js';

/** What a formula cell shows while formulas are loading */
export const FORMULA_LOADING = '\u2026';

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
}

interface RowRec<T> {
  el: HTMLElement;
  l: HTMLElement;
  c: HTMLElement;
  r: HTMLElement;
  cells: Map<number, CellRec<T>>;
}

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
  private byIndex = new Map<number, RowRec<T>>();
  private pool: RowRec<T>[] = [];

  constructor(
    private ctx: GridContext<T>,
    private makeEditor: (row: GridRow<T>, col: ColumnDef<T>, rowIndex: number, colIndex: number, initial?: string) => HTMLElement
  ) {
    this.el.appendChild(this.rowsEl);
  }

  /** Number of row elements currently attached. */
  public get renderedRowCount(): number {
    return this.byIndex.size;
  }

  public getCellEl(rowIndex: number, colIndex: number): HTMLElement | null {
    const cell = this.byIndex.get(rowIndex)?.cells.get(colIndex)?.el;
    return cell && cell.isConnected ? cell : null;
  }

  public update(input: BodyInput<T>): void {
    const { scale, rowItems } = input;
    setStyle(this.el, 'height', `${scale.canvasHeight}px`);
    setStyle(this.el, 'width', `${input.rowWidth}px`);
    setStyle(this.rowsEl, 'transform', scale.shift ? `translateY(${scale.shift}px)` : '');

    const wanted = new Set<number>();
    for (const item of rowItems) wanted.add(item.index);
    for (const [index, rec] of this.byIndex) {
      if (!wanted.has(index)) {
        this.byIndex.delete(index);
        this.pool.push(rec);
      }
    }
    const nodes: HTMLElement[] = [];
    for (const item of rowItems) {
      let rec = this.byIndex.get(item.index);
      if (!rec) {
        rec = this.pool.pop() ?? this.createRow();
        this.byIndex.set(item.index, rec);
      }
      this.updateRow(rec, item, input);
      nodes.push(rec.el);
    }
    syncChildren(this.rowsEl, nodes);
    if (this.pool.length > MAX_POOL) this.pool.length = MAX_POOL;
  }

  private createRow(): RowRec<T> {
    const row = el('div', 'row', { role: 'row' });
    const l = el('div', 'pl', { role: 'presentation' });
    const c = el('div', 'pc', { role: 'presentation' });
    const r = el('div', 'pr', { role: 'presentation' });
    row.append(l, c, r);
    return { el: row, l, c, r, cells: new Map() };
  }

  private updateRow(rec: RowRec<T>, item: { index: number; offset: number; size: number }, input: BodyInput<T>): void {
    const { state, layout, scale } = input;
    const row = state.visibleRows[item.index] as GridRow<T> | undefined;
    const kind = row?.kind;
    const loading = !row || kind === 'loading';
    const total = row?.total !== undefined;
    const group = kind === 'group' && !total;
    setClass(rec.el, `row${item.index % 2 ? ' odd' : ''}${group ? ' group' : ''}${total ? ' total' : ''}${loading ? ' loading' : ''}`);
    setStyle(rec.el, 'top', `${item.offset - scale.rebase}px`);
    setStyle(rec.el, 'height', `${item.size}px`);
    setStyle(rec.el, 'width', `${input.rowWidth}px`);
    setAttr(rec.el, 'aria-rowindex', item.index + 2);
    setAttr(rec.el, 'aria-busy', loading ? 'true' : null);
    setAttr(rec.el, 'aria-expanded', row && (group || row.hasChildren) ? String(row.isExpanded ?? true) : null);
    setAttr(rec.el, 'aria-level', row && row.depth !== undefined ? row.depth + 1 : null);
    rec.el.dataset.ri = String(item.index);
    setStyle(rec.l, 'width', `${layout.leftWidth}px`);
    setStyle(rec.c, 'width', `${layout.centerWidth}px`);
    setStyle(rec.r, 'width', `${layout.rightWidth}px`);
    setClass(rec.l, layout.left.length ? 'pl edge' : 'pl');
    setClass(rec.r, layout.right.length ? 'pr edge' : 'pr');

    const live = new Set<number>();
    const zone = (infos: ColInfo<T>[], node: HTMLElement, center: boolean) => {
      const cells = infos.map((info) => {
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
          };
          cell.el.dataset.ci = String(info.ci);
          rec.cells.set(info.ci, cell);
        }
        this.updateCell(cell, info, center, row, item.index, input);
        return cell.el;
      });
      syncChildren(node, cells);
    };
    zone(layout.left, rec.l, false);
    zone(input.centerVisible, rec.c, true);
    zone(layout.right, rec.r, false);
    for (const key of Array.from(rec.cells.keys())) if (!live.has(key)) rec.cells.delete(key);
  }

  private updateCell(
    cell: CellRec<T>,
    info: ColInfo<T>,
    center: boolean,
    row: GridRow<T> | undefined,
    rowIndex: number,
    input: BodyInput<T>
  ): void {
    const { col } = info;
    const { state, rects, active, editing } = input;
    const node = cell.el;
    node.id = `${this.ctx.uid}-c-${rowIndex}-${info.ci}`;
    setAttr(node, 'aria-colindex', info.ci + 1);
    setStyle(node, 'width', `${info.width}px`);
    if (center) setStyle(node, 'inset-inline-start', `${info.offset}px`);

    // Selection classes
    let cls = 'cell';
    if (isNumericColumn(col)) cls += ' num';
    else if (col.align === 'right') cls += ' right';
    if (col.dataType === 'boolean') cls += ' bool';
    for (const r of rects) {
      if (rowIndex < r.r0 || rowIndex > r.r1 || info.ci < r.c0 || info.ci > r.c1) continue;
      cls += ' sel';
      if (rowIndex === r.r0) cls += ' st';
      if (rowIndex === r.r1) cls += ' sb';
      if (info.ci === r.c0) cls += ' sl';
      if (info.ci === r.c1) cls += ' sr';
    }
    const isActive = active !== null && active.rowIndex === rowIndex && active.colIndex === info.ci;
    if (isActive) cls += ' active';
    const validation = row ? state.validationErrors[validationCellKey(row.id, col.key)] : undefined;
    if (validation && validation.severity !== 'warning') cls += ' invalid';
    setAttr(node, 'title', validation?.message ?? null);
    setAttr(node, 'aria-selected', isActive ? 'true' : null);
    setAttr(node, 'aria-invalid', validation && validation.severity !== 'warning' ? 'true' : null);

    if (!row || row.kind === 'loading') {
      setClass(node, cls);
      if (cell.shape !== 'empty') {
        node.replaceChildren();
        cell.shape = 'empty';
        cell.row = null;
        cell.editor = null;
      }
      return;
    }

    const isEditing = editing !== null && editing.rowIndex === rowIndex && editing.colIndex === info.ci;
    if (isEditing) {
      if (!cell.editor) {
        cell.editor = this.makeEditor(row, col, rowIndex, info.ci, editing.initial);
        node.replaceChildren(cell.editor);
        cell.shape = 'editor';
      }
      setClass(node, cls);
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
      cell.formula = typeof raw === 'string' && raw.startsWith('=');
      const value = cell.formula ? this.ctx.evaluateCell(rowIndex, info.ci) : raw;
      // A formula still loading is shown as it is, not read as a number, a date or a tick
      cell.loading = cell.formula && value === FORMULA_LOADING;
      text = cell.loading ? FORMULA_LOADING : group && info.ci !== 0 && !col.aggFunc ? '' : formatCellValue(value, row, col);
      // A totals row names itself in the first column that shows no total of its own
      if (total && info.ci === Math.max(0, state.visibleColumns.findIndex((c) => c.aggFunc === undefined))) text = String(row.groupValue ?? '');
      cell.row = row;
      cell.col = col;
      cell.dv = state.dataVersion;
      cell.ver = state.version;
      cell.text = text;
    }

    const toggles = info.ci === 0 && (group || row.hasChildren === true);
    if (toggles) {
      const expanded = row.isExpanded ?? true;
      const label = group ? `${String(row.groupValue ?? row.groupKey ?? '')} (${row.groupChildCount ?? 0})` : text;
      const shape = `t|${expanded}|${row.depth ?? 0}|${label}`;
      if (cell.shape !== shape) {
        const tog = el('button', 'tog', { type: 'button', tabindex: '-1', 'aria-label': this.ctx.t('toggleGroup'), 'aria-expanded': String(expanded) });
        tog.textContent = expanded ? '▾' : '▸';
        const span = el('span');
        span.textContent = label;
        setStyle(node, 'padding-inline-start', `calc(var(--cg-cell-padding) + ${(row.depth ?? 0) * 18}px)`);
        node.replaceChildren(tog, span);
        cell.shape = shape;
      }
    } else if (col.dataType === 'boolean' && !group && !cell.loading) {
      const checked = toBoolean(cell.formula ? this.ctx.evaluateCell(rowIndex, info.ci) : getCellValue(row, col));
      const editable = this.ctx.isEditable(col, row);
      const shape = `b|${checked}|${editable}`;
      if (cell.shape !== shape) {
        const box = el('input', 'cell-check', { type: 'checkbox', tabindex: '-1', 'aria-label': col.title });
        box.checked = checked;
        box.disabled = !editable;
        // The cell record is current for whichever row and column it shows now
        box.addEventListener('change', () => {
          if (cell.row && cell.col) this.ctx.setCellValue(cell.row, cell.col, box.checked);
          this.ctx.focusGrid();
        });
        if (node.style.getPropertyValue('padding-inline-start')) node.style.removeProperty('padding-inline-start');
        node.replaceChildren(box);
        cell.shape = shape;
      }
    } else if (cell.shape !== `p|${text}`) {
      if (node.style.getPropertyValue('padding-inline-start')) node.style.removeProperty('padding-inline-start');
      node.textContent = text;
      cell.shape = `p|${text}`;
    }
  }
}
