import { formatCellValue, getCellValue, isCellEditable, validationCellKey, type ColumnDef, type GridRow } from '@cobalt-grid/core';
import type { ColumnLayout } from '../layout.js';
import type { CellContent, CellModel, CellParams } from '../contracts/model.js';
import type { VNode } from '../contracts/vnode.js';
import { alignOf, createModelEnv, type ModelEnv, type ModelEnvInput } from './env.js';
import { px, zoneOf } from './header-zone.js';

// The env and `alignOf` are in env.ts, which the first load holds. This file builds cell models, which the slow path needs.
export { alignOf, createModelEnv, type ModelEnv, type ModelEnvInput };

const UTILITY_ROLE = 'gridcell' as const;

/** Where a zone's cells sit, as the header does, so the two line up */
function zoneName<T>(layout: ColumnLayout<T>, ci: number): 'left' | 'center' | 'right' {
  return ci < layout.leftCount ? 'left' : ci >= layout.centerEnd ? 'right' : 'center';
}

const SEP = '\u0001';
/** Gives each model of a `dom` cell its own key part: what its renderer draws is not in the model, so no key can say it is unchanged */
let domBinds = 0;

/** What a node says to the reader: its tag, class, text, attributes and children, so a changed label or title changes the key */
function nodeSig(n: VNode): string {
  const attrs = n.attrs ? Object.keys(n.attrs).map((k) => `${k}=${String(n.attrs![k] ?? '')}`).join(SEP) : '';
  return `${n.tag}.${n.cls ?? ''}#${n.key ?? ''}[${n.text ?? ''}${SEP}${attrs}]${n.children ? `(${n.children.map(nodeSig).join(',')})` : ''}`;
}

/** The key is built from the finished model, so a feature that changes the output changes the key even when it adds no part of its own. */
function keyOf(m: CellModel, parts: string[]): string {
  const attrs = Object.keys(m.attrs)
    .map((k) => `${k}=${m.attrs[k] ?? ''}`)
    .join(SEP);
  const style = Object.keys(m.style)
    .map((k) => `${k}:${m.style[k] ?? ''}`)
    .join(SEP);
  const c = m.content;
  const content = c.kind === 'text' ? c.text : c.kind === 'slot' ? c.slotKind : c.kind === 'editor' ? c.placement : c.kind === 'nodes' ? c.nodes.map(nodeSig).join(',') : '';
  const mark = (n: VNode) => `${n.tag}.${n.cls ?? ''}#${n.key ?? ''}`;
  return [m.zone, m.role, m.cls.join(' '), attrs, style, c.kind, content, m.span ? `${m.span.colSpan}x${m.span.rowSpan}` : '', m.before.map(mark).join(','), m.after.map(mark).join(','), ...parts].join(SEP);
}

/** The default content of a boolean cell: a box that sets the value when the column can be edited, and is disabled when it cannot */
function checkbox(col: ColumnDef<unknown>, value: unknown, editable: boolean): VNode {
  return { tag: 'input', cls: 'cg-checkbox', attrs: { type: 'checkbox', disabled: !editable, tabindex: -1, 'aria-label': col.title, checked: value === true, 'data-cg-part': editable ? 'cellCheckbox' : undefined } };
}

/**
 * The model of one data cell. Feature hooks run in feature order after the core model is built: `cellContent` picks the content,
 * then every `cellModel` hook decorates the cell and returns a key part.
 */
export function buildCellModel<T>(env: ModelEnv<T>, row: GridRow<T>, ri: number, ci: number, rowKind: 'data' | 'loading' | 'group' | 'total' = 'data', pinned = false): CellModel {
  const { layout, state, options } = env;
  const col = layout.columns[ci];
  const zone = zoneName(layout, ci);
  const z = zoneOf(layout, ci);
  const active = state.activeCell;
  // A pinned row is not among the rows, so the active cell, the edit and the ranges, which count rows, are not in it
  const isActive = !pinned && active !== null && active.rowIndex === ri && active.colIndex === ci;
  const editing = state.editingCell;
  const isEditing = !pinned && editing !== null && editing.rowIndex === ri && (editing.colIndex === ci || (!pinned && options.rowEdit?.(row, col) === true));

  const cls = ['cg-cell', ...z.cls.trim().split(' ')];
  for (const r of pinned ? [] : env.rects) {
    if (ri < r.r0 || ri > r.r1 || ci < r.c0 || ci > r.c1) continue;
    cls.push('cg-cell-in-range');
    if (ri === r.r0) cls.push('cg-range-top');
    if (ri === r.r1) cls.push('cg-range-bottom');
    if (ci === r.c0) cls.push('cg-range-left');
    if (ci === r.c1) cls.push('cg-range-right');
  }
  if (isActive) cls.push('cg-cell-active');
  if (isEditing) cls.push('cg-cell-editing');
  const align = alignOf(col);
  if (align === 'right') cls.push('cg-cell-right');
  else if (align === 'center') cls.push('cg-cell-center');

  // A pinned row is not in the visible rows, so the adapter's evaluated value does not apply to it
  const value = options.cellValue && !pinned ? options.cellValue(ri, ci) : getCellValue(row, col);
  const formatted = formatCellValue(value, row, col);
  const params: CellParams<T> = { value, formattedValue: formatted, row, column: col, rowIndex: ri, colIndex: ci, context: options.context };

  const attrs: CellModel['attrs'] = {
    'aria-colindex': String(ci + 1),
    id: isActive ? `${options.gridId}-active` : undefined,
    'aria-selected': isActive ? 'true' : undefined,
    'data-ci': pinned ? undefined : String(ci),
    'data-col-key': options.testIds ? col.key : undefined,
  };
  const style: CellModel['style'] = { width: layout.widths[ci] };
  for (const k of Object.keys(z.style)) if (k !== 'width') style[k] = z.style[k];

  let content: CellContent;
  let boxEditable = false;
  if (rowKind === 'loading') content = env.slots?.wantsCell('loadingCell', col) ? { kind: 'slot', slotKind: 'loadingCell' } : { kind: 'skeleton' };
  else if (isEditing) content = { kind: 'editor', placement: ((col as { editorPlacement?: 'cell' | 'popup' | 'dialog' }).editorPlacement ?? 'cell') };
  else if (env.slots?.wantsCell(rowKind === 'group' ? 'groupCell' : 'cell', col)) content = { kind: 'slot', slotKind: rowKind === 'group' ? 'groupCell' : 'cell' };
  else if (env.renderCell) content = { kind: 'dom', render: () => env.renderCell!(params) };
  else {
    let builder = env.contentBuilders.get(col.key);
    if (builder === undefined) {
      builder = null;
      for (const h of env.hooks) {
        builder = h.cellContent?.(col) ?? null;
        if (builder) break;
      }
      env.contentBuilders.set(col.key, builder);
    }
    if (builder) content = builder.build(params, true);
    else if (col.dataType === 'boolean') {
      boxEditable = options.cellEditable ? options.cellEditable(row, col) : isCellEditable(col, row, { enabled: state.treeData.enabled, aggregate: state.treeData.aggregate }, state.readOnly);
      content = pinned ? { kind: 'text', text: value ? '\u2713' : '' } : { kind: 'nodes', nodes: [checkbox(col as ColumnDef<unknown>, value, boxEditable)] };
    }
    else content = { kind: 'text', text: formatted };
  }

  // A cell the validation rules mark
  const validation = state.validationErrors[validationCellKey(row.id, col.key)];
  if (validation) {
    cls.push(validation.severity === 'warning' ? 'cg-cell-warning' : 'cg-cell-invalid');
    if (validation.severity !== 'warning') attrs['aria-invalid'] = 'true';
    if (validation.message) attrs.title = validation.message;
  }
  // Changes a server has not accepted, or has refused
  const change = pinned || rowKind !== 'data' ? undefined : options.change?.(row, col);
  if (change?.pending) cls.push('cg-cell-pending', ...(change.held ? ['cg-cell-held'] : []));
  if (change?.rejection) cls.push('cg-cell-rejected');
  if (change?.elsewhere) cls.push('cg-cell-elsewhere');
  if (change?.pending && !change.held) attrs['aria-busy'] = 'true';
  if (!attrs.title) {
    const title = change?.rejection?.message ?? (change?.elsewhere ? options.t('changedElsewhere') : undefined);
    if (title) attrs.title = title;
  }
  // The framework draws what is inside a slot cell, so events from it are told apart from the grid's own by this mark
  if (content.kind === 'slot') attrs['data-cg-slot'] = '';
  const after: VNode[] = [];
  if (change?.pending) after.push({ tag: 'span', cls: 'cg-sr-only', text: options.t(change.held ? 'changeUnsaved' : 'changePending'), key: 'pending' });
  if (change?.rejection) after.push({ tag: 'span', cls: 'cg-reject-marker', attrs: { role: 'img', 'aria-label': options.t('changeRejected', { message: change.rejection.message }) }, key: 'rejected' });
  if (change?.elsewhere) after.push({ tag: 'span', cls: 'cg-elsewhere-marker', attrs: { role: 'img', 'aria-label': options.t('changedElsewhere') }, key: 'elsewhere' });
  const last = env.rects[env.rects.length - 1];
  if (options.fillHandle && !isEditing && rowKind === 'data' && last && ri === last.r1 && ci === last.c1) {
    after.push({ tag: 'span', cls: options.fillHandle === 'range' ? 'cg-fill-handle cg-range-handle' : 'cg-fill-handle', attrs: { 'data-fill': '1', 'data-cg-part': 'fillHandle', title: options.t(options.fillHandle === 'range' ? 'rangeHandle' : 'fillHandle') } });
  }
  const m: CellModel = {
    ci,
    colKey: col.key,
    role: (col as { rowHeader?: boolean }).rowHeader ? 'rowheader' : UTILITY_ROLE,
    zone,
    cls,
    attrs,
    style,
    before: [],
    content,
    after,
    key: '',
  };
  const parts: string[] = [];
  const builder = env.contentBuilders.get(col.key);
  if (builder && content.kind === 'nodes') parts.push(builder.key(params));
  // The state of a box is in its node, which the key does not see, so a cell whose value or editability changed is written again
  if (col.dataType === 'boolean' && content.kind === 'nodes') parts.push(`${value === true}${boxEditable}`);
  if (content.kind === 'dom') parts.push(`d${domBinds++}`);
  for (const h of env.hooks) {
    const part = h.cellModel?.(m, params, ri);
    if (part) parts.push(part);
  }
  m.key = keyOf(m, parts);
  return m;
}

/** The grip a drag handle shows, as the React `Icon` draws it */
const GRIP: VNode = {
  tag: 'svg',
  ns: 'svg',
  cls: 'cg-icon',
  attrs: { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false' },
  children: [{ tag: 'path', ns: 'svg', attrs: { d: 'M6 3.5v.01M6 8v.01M6 12.5v.01M10 3.5v.01M10 8v.01M10 12.5v.01' } }],
  key: 'grip',
};

/** Whether the row can be picked up by its drag handle or itself */
export function rowDraggable<T>(env: Pick<ModelEnv<T>, 'options'>, row: GridRow<T>, pinned: boolean): boolean {
  return env.options.rowDrag && row.kind !== 'group' && !row.total && !pinned && (env.options.rowDraggable?.(row) ?? true);
}

const UTILITY_CLS: Record<'drag' | 'select' | 'rowNumber', string> = { drag: 'cg-cell-util', select: 'cg-cell-util', rowNumber: 'cg-cell-util cg-cell-rownum' };

/** The cells before and after the columns of a row: drag handle, row checkbox, row number. */
export function buildUtilityCells<T>(env: ModelEnv<T>, row: GridRow<T>, ri: number, pinned = false): CellModel[] {
  const { layout, options } = env;
  const out: CellModel[] = [];
  // A totals row has no box, and a group has one only when it stands for the rows under it
  const total = row.total !== undefined;
  const groupSel = !total ? env.engine.getGroupSelection(row) : null;
  // The number of a row of records. A pinned row, a group and a detail row have none.
  const number = pinned ? undefined : options.rowNumberAt ? options.rowNumberAt(ri) : ri + 1;
  const box = total || (row.kind === 'group' && !groupSel) || (pinned && env.engine.getRowPin(row.id) === undefined) ? null : selectBox(env, row, groupSel, pinned);
  const draggable = layout.hasRowDrag && rowDraggable(env, row, pinned);
  const wholeRow = draggable && env.options.dragWholeRow === true && env.state.editingCell?.rowIndex !== ri;
  // The app draws the box or the handle: the cell holds a mark the adapter finds and draws into, and the mark names the row
  const mark = (util: 'drag' | 'select'): VNode => ({ tag: 'span', cls: 'cg-util-slot', attrs: { 'data-cg-util': util, 'data-cg-row': String(row.id), 'data-cg-pin': pinned ? '' : undefined }, style: { display: 'contents' }, key: 'util' });
  const add = (util: 'drag' | 'select' | 'rowNumber', right: boolean, width: number, inset: number, node: VNode | null) => {
    const m: CellModel = {
      ci: -1,
      colKey: null,
      utility: util,
      role: util === 'rowNumber' ? 'rowheader' : UTILITY_ROLE,
      zone: right ? 'right' : 'left',
      cls: ['cg-cell', ...UTILITY_CLS[util].split(' '), right ? 'cg-pinned-right' : 'cg-pinned-left'],
      attrs: { ...(util === 'rowNumber' && number !== undefined ? { 'data-rn': '' } : {}), ...(util === 'drag' ? { draggable: draggable && !wholeRow ? 'true' : 'false', title: draggable ? options.t('dragRow') : undefined } : {}) },
      // A column of no width shows no edge either
      style: { width, [right ? 'inset-inline-end' : 'inset-inline-start']: px(inset), ...(width === 0 ? { 'border-inline-end-width': '0' } : {}) },
      before: [],
      content: node ? { kind: 'nodes', nodes: [node] } : number !== undefined && util === 'rowNumber' ? { kind: 'nodes', nodes: [{ tag: '#text', text: number.toLocaleString(options.locale, { useGrouping: false }) }] } : { kind: 'empty' },
      after: [],
      key: '',
    };
    if (util === 'drag' && draggable) m.cls.push('cg-drag-handle');
    m.key = keyOf(m, [util === 'select' ? String(env.selectedRowIds.has(row.id)) : '', util === 'select' ? `${groupSel ?? ''}${box ? 'b' : ''}` : '', util === 'rowNumber' ? String(number ?? '') : '', node?.key === 'util' ? String(row.id) : '']);
    out.push(m);
  };
  const leadingSelect = layout.hasRowSelect && !layout.selectRight;
  if (layout.hasRowDrag && !layout.dragRight) add('drag', false, layout.dragWidth, 0, options.rowDragSlot ? mark('drag') : draggable ? GRIP : null);
  if (leadingSelect) add('select', false, layout.selectWidth, layout.hasRowDrag && !layout.dragRight ? layout.dragWidth : 0, box && options.rowSelectSlot ? mark('select') : box);
  if (layout.rowNumberWidth > 0) add('rowNumber', false, layout.rowNumberWidth, layout.rowNumberStart, null);
  if (layout.hasRowSelect && layout.selectRight) add('select', true, layout.selectWidth, layout.hasRowDrag && layout.dragRight ? layout.dragWidth : 0, box && options.rowSelectSlot ? mark('select') : box);
  if (layout.hasRowDrag && layout.dragRight) add('drag', true, layout.dragWidth, 0, options.rowDragSlot ? mark('drag') : draggable ? GRIP : null);
  return out;
}

function selectBox<T>(env: ModelEnv<T>, row: GridRow<T>, groupSel: 'none' | 'some' | 'all' | null = null, pinned = false): VNode {
  return {
    tag: 'input',
    cls: 'cg-checkbox',
    attrs: { type: 'checkbox', 'aria-label': env.options.t('selectRow'), tabindex: -1, checked: groupSel ? groupSel === 'all' : env.selectedRowIds.has(row.id), indeterminate: groupSel === 'some', disabled: groupSel === null && !pinned && env.engine.isRowSelectable(row) === false, 'data-cg-part': 'rowSelect' },
    key: 'select',
  };
}
