import type { ColumnDef, ColumnFilter, GridState, SortDirection } from '@cobalt-grid/core';
import { groupBands, headerClassOf, headerStyleOf, headerTooltipOf } from '@cobalt-grid/core';
import { bandLevelName, type HeaderFocusTarget, type HeaderLevel } from '@cobalt-grid/core/internal';
import type { ColumnLayout } from '../layout.js';
import type { HeaderSlotHost } from '../slots.js';
import type { FilterText, HeaderFeatures } from '../features.js';

/** Columns carry a few header settings the React package adds. The renderer reads them as plain values. */
export interface HeaderColumn<T> extends ColumnDef<T> {
  headerIcon?: unknown;
  headerButtons?: Array<{ key: string; label: string; hidden?: (col: ColumnDef<T>) => boolean }>;
  headerComponent?: unknown;
  headerRenderer?: unknown;
  floatingFilterComponent?: unknown;
  wrapHeader?: boolean;
  headerOrientation?: 'horizontal' | 'vertical';
}

export type HeaderTranslate = (key: string, vars?: Record<string, string | number>) => string;

/** Id of a header cell, used by `aria-activedescendant`. A band uses its first column. */
export const headerCellId = (gridId: string, level: HeaderLevel, ci: number): string => `${gridId}-hdr-${level}-${ci}`;

export interface HeaderModelInput<T> {
  state: GridState<T>;
  layout: ColumnLayout<T>;
  /** Half-open range of centre columns to draw */
  colStart: number;
  colEnd: number;
  gridId: string;
  t: HeaderTranslate;
  showFloatingFilters: boolean;
  enableColumnMenu: boolean;
  collapsedGroups: Record<string, boolean>;
  focus: HeaderFocusTarget | null;
  /** The grid's `context`, for `headerClass`, `headerStyle` and `headerTooltip` */
  context?: unknown;
  /** The column whose title is being renamed */
  renamingKey?: string | null;
  /** The column being dragged over, and which side of it the drop would land */
  drop?: { key: string; side: 'before' | 'after' } | null;
  /** The columns under a group header, first the one that stays when it closes */
  groupKeys: (key: string, level: number) => string[];
  /** The group headers have their own content, from the `groupHeaders` prop */
  groupHeaders?: boolean;
  /** A check-all box can be drawn in the header of a boolean column */
  canCheckAll?: boolean;
  /** The select-all box of the checkbox column. Null when there is none. */
  select: { checked: boolean; indeterminate: boolean; single: boolean } | null;
  /** The row number column has a corner button */
  rowNumberCorner?: boolean;
  slots?: HeaderSlotHost<T>;
  /** What loads after the first draw: floating filters, check-all boxes and summaries */
  features?: HeaderFeatures<T>;
  /** How floating filter text is read and written */
  text?: FilterText;
}

export type Style = Record<string, string>;

interface Base {
  /** Unique among the cells of its row */
  key: string;
  cls: string;
  style: Style;
  /** Attributes the cell has. A null drops one. */
  attrs: Record<string, string | null>;
  /** The framework draws the whole cell, so the renderer leaves it to the row's portal target */
  slotted: boolean;
}

export interface UtilModel extends Base {
  type: 'util';
  util: 'drag' | 'select' | 'number';
  /** The select box or the corner button goes in this cell */
  content: 'select' | 'corner' | null;
}

export interface HeaderCellModel<T> extends Base {
  type: 'header';
  col: HeaderColumn<T>;
  ci: number;
  sort: { direction: SortDirection; order: number } | null;
  sortCount: number;
  filtered: boolean;
  menu: boolean;
  resizable: boolean;
  /** The grid draws the text itself, or hands the label to a slot */
  label: 'text' | 'slot';
  text: string;
  slotIcon: boolean;
  slotButtons: boolean;
  summary: boolean;
  checkAll: boolean;
  /** The grid's own sort mark, filter and menu buttons are left to the header component */
  custom: boolean;
  renaming: boolean;
}

export interface BandCellModel extends Base {
  type: 'band';
  name: string;
  groupKey: string;
  level: number;
  start: number;
  span: number;
  collapsible: boolean;
  collapsed: boolean;
  keys: string[];
  slot: boolean;
}

export interface FilterCellModel<T> extends Base {
  type: 'filter';
  col: HeaderColumn<T>;
  ci: number;
  filterable: boolean;
  /** `slot` hands the whole cell to the app. `locked` shows filters the box cannot edit. */
  mode: 'none' | 'slot' | 'locked' | 'select' | 'input';
  filter: ColumnFilter | undefined;
  filters: ColumnFilter[];
  lockedText: string | null;
}

export type HeaderCell<T> = HeaderCellModel<T> | BandCellModel | FilterCellModel<T> | UtilModel;

export interface HeaderRowModel<T> {
  kind: 'band' | 'header' | 'filter';
  key: string;
  cls: string;
  /** 0 when the row has none */
  ariaRowIndex: number;
  centerWidth: number;
  leading: UtilModel[];
  left: Array<HeaderCell<T>>;
  center: Array<HeaderCell<T>>;
  right: Array<HeaderCell<T>>;
  trailing: UtilModel[];
  /** Cells carry a flex `order`, so framework-drawn cells sit where the renderer-drawn ones would */
  ordered: boolean;
  centerOrder: number;
}

export interface HeaderModel<T> {
  rows: Array<HeaderRowModel<T>>;
}

export const px = (n: number): string => (n === 0 ? '0' : `${n}px`);

/** Where a column sits: its width and inset, and the classes of its zone. */
export function zoneOf<T>(layout: ColumnLayout<T>, ci: number): { style: Style; cls: string } {
  if (ci < layout.leftCount) {
    return {
      style: { width: px(layout.widths[ci]), 'inset-inline-start': px(layout.stickyLeft[ci]) },
      cls: ` ${'cg-pinned-left'}${ci === layout.leftCount - 1 ? ' cg-pinned-left-last' : ''}`,
    };
  }
  if (ci >= layout.centerEnd) {
    return {
      style: { width: px(layout.widths[ci]), 'inset-inline-end': px(layout.stickyRight[ci]) },
      cls: ` ${'cg-pinned-right'}${ci === layout.centerEnd ? ' cg-pinned-right-first' : ''}`,
    };
  }
  return { style: { width: px(layout.widths[ci]), 'inset-inline-start': px(layout.centerOffsets[ci]) }, cls: ' cg-cell-center-zone' };
}

function utilCell<T>(
  layout: ColumnLayout<T>,
  util: 'drag' | 'select' | 'number',
  role: 'columnheader' | 'gridcell',
  base: 'header' | 'filter',
  trailing: boolean
): UtilModel {
  const baseCls = base === 'header' ? 'cg-header-cell' : 'cg-floating-filter-cell';
  let style: Style;
  if (util === 'drag') style = layout.dragRight ? { width: px(layout.dragWidth), 'inset-inline-end': '0' } : { width: px(layout.dragWidth), 'inset-inline-start': '0' };
  else if (util === 'select') {
    style = layout.selectRight
      ? { width: px(layout.selectWidth), 'inset-inline-end': px(layout.hasRowDrag && layout.dragRight ? layout.dragWidth : 0) }
      : { width: px(layout.selectWidth), 'inset-inline-start': px(layout.hasRowDrag && !layout.dragRight ? layout.dragWidth : 0) };
  } else style = { width: px(layout.rowNumberWidth), 'inset-inline-start': px(layout.rowNumberStart) };
  const side = trailing ? (util === 'select' ? layout.selectRight : layout.dragRight) : false;
  const cls = `${baseCls} cg-cell-util${util === 'number' ? ' cg-cell-rownum' : ''} ${trailing ? (side ? 'cg-pinned-right' : 'cg-pinned-left') : 'cg-pinned-left'}`;
  return { type: 'util', key: `u:${util}`, util, cls, style, attrs: { role }, content: null, slotted: false };
}

/** The cells before and after the columns of one row of the header: the drag, checkbox and row number cells. */
export function utilities<T>(layout: ColumnLayout<T>, base: 'header' | 'filter', input: HeaderModelInput<T>): { leading: UtilModel[]; trailing: UtilModel[] } {
  const role = base === 'header' ? 'columnheader' : 'gridcell';
  const leading: UtilModel[] = [];
  const trailing: UtilModel[] = [];
  if (layout.hasRowDrag && !layout.dragRight) leading.push(utilCell(layout, 'drag', role, base, false));
  if (layout.hasRowSelect && !layout.selectRight) leading.push(utilCell(layout, 'select', role, base, false));
  if (layout.rowNumberWidth > 0) leading.push(utilCell(layout, 'number', role, base, false));
  if (layout.hasRowSelect && layout.selectRight) trailing.push(utilCell(layout, 'select', role, base, true));
  if (layout.hasRowDrag && layout.dragRight) trailing.push(utilCell(layout, 'drag', role, base, true));
  if (base === 'header') {
    for (const c of leading) c.content = c.util === 'select' && input.select ? 'select' : c.util === 'number' && input.rowNumberCorner !== false ? 'corner' : null;
    for (const c of trailing) c.content = c.util === 'select' && input.select ? 'select' : null;
    for (const c of [...leading, ...trailing]) c.slotted = c.content === 'select' && Boolean(input.slots?.wants('selectHeader'));
  }
  return { leading, trailing };
}

/** Everything the header draws, as plain data. No DOM and no framework. */
export function buildHeaderModel<T>(input: HeaderModelInput<T>): HeaderModel<T> {
  const { layout, state, gridId } = input;
  const n = layout.columns.length;
  const rows: Array<HeaderRowModel<T>> = [];
  const iconsOverridden = Boolean(input.slots?.wantsIcons?.());
  const zones = (render: (ci: number) => HeaderCell<T>) => {
    const left: Array<HeaderCell<T>> = [];
    for (let ci = 0; ci < layout.leftCount; ci++) left.push(render(ci));
    const center: Array<HeaderCell<T>> = [];
    for (let ci = input.colStart; ci < input.colEnd; ci++) center.push(render(ci));
    const right: Array<HeaderCell<T>> = [];
    for (let ci = layout.centerEnd; ci < n; ci++) right.push(render(ci));
    return { left, center, right };
  };

  // ---------- group header rows ----------
  const zoneIndex = (ci: number) => (ci < layout.leftCount ? 0 : ci >= layout.centerEnd ? 2 : 1);
  for (let level = 0; level < layout.bandRows; level++) {
    const bands = groupBands(layout.columns as ColumnDef<T>[], level, zoneIndex);
    const levelName = bandLevelName(level);
    const cell = (b: (typeof bands)[number], style: Style, cls: string): BandCellModel => {
      const keys = b.name ? input.groupKeys(b.key, level) : [];
      const collapsible = Boolean(b.name) && keys.length > 1;
      const collapsed = input.collapsedGroups[b.key] === true;
      let width = 0;
      for (let ci = b.start; ci < b.start + b.span; ci++) width += layout.widths[ci];
      const focused = input.focus?.level === levelName && input.focus.ci === b.start;
      const slot = Boolean(input.groupHeaders) && Boolean(b.name) && Boolean(input.slots?.wants('headerGroup'));
      return {
        type: 'band',
        key: `${b.key}-${b.start}`,
        cls: `${'cg-header-cell'} cg-header-band${cls}${b.name ? '' : ' cg-header-band-empty'}${focused ? ' cg-header-focused' : ''}`,
        style: { ...style, width: px(width) },
        attrs: {
          id: headerCellId(gridId, levelName, b.start),
          'data-band': `${level}:${b.start}`,
          role: 'columnheader',
          'aria-colindex': String(b.start + 1),
          'aria-colspan': b.span > 1 ? String(b.span) : null,
          'aria-expanded': collapsible ? String(!collapsed) : null,
        },
        name: b.name,
        groupKey: b.key,
        level,
        start: b.start,
        span: b.span,
        collapsible,
        collapsed,
        keys,
        slot,
        slotted: slot || (Boolean(b.name) && collapsible && iconsOverridden),
      };
    };
    const left = bands.filter((b) => b.start < layout.leftCount);
    const center = bands.filter((b) => b.start >= layout.leftCount && b.start < layout.centerEnd);
    const right = bands.filter((b) => b.start >= layout.centerEnd);
    const u = utilities(layout, 'header', { ...input, select: null, rowNumberCorner: false });
    rows.push({
      kind: 'band',
      key: `band${level}`,
      cls: 'cg-header-row cg-header-row-bands',
      ariaRowIndex: level + 1,
      centerWidth: layout.centerWidth,
      leading: u.leading,
      left: left.map((b) => cell(b, { 'inset-inline-start': px(layout.stickyLeft[b.start]) }, ` ${'cg-pinned-left'}`)),
      center: center.map((b) => cell(b, { 'inset-inline-start': px(layout.centerOffsets[b.start]) }, ' cg-cell-center-zone')),
      right: right.map((b, i) => {
        // A band sticks at the offset of its last (right-most) column
        const lastCi = (right[i + 1] ? right[i + 1].start : n) - 1;
        return cell(b, { 'inset-inline-end': px(layout.stickyRight[lastCi]) }, ` ${'cg-pinned-right'}${i === 0 ? ' cg-pinned-right-first' : ''}`);
      }),
      trailing: u.trailing,
      ordered: false,
      centerOrder: 0,
    });
  }

  // ---------- the column names ----------
  const headerCell = (ci: number): HeaderCellModel<T> => {
    const col = layout.columns[ci] as HeaderColumn<T>;
    const { style, cls } = zoneOf(layout, ci);
    const sortIdx = state.sortModel.findIndex((s) => s.colKey === col.key);
    const sortItem = sortIdx >= 0 ? state.sortModel[sortIdx] : null;
    const filtered = state.filters.some((f) => f.colKey === col.key);
    const sortable = col.sortable !== false;
    const numeric =
      col.align === 'right' ||
      (!col.align && (col.dataType === 'number' || col.dataType === 'currency' || col.dataType === 'percent' || col.dataType === 'bigint'));
    const drop = input.drop?.key === col.key ? input.drop.side : null;
    const userClass = headerClassOf(col, input.context);
    const renaming = input.renamingKey === col.key;
    const custom = Boolean(col.headerComponent);
    const wantsLabelSlot = renaming || (custom && Boolean(input.slots?.wants('header', col))) || (Boolean(col.headerRenderer) && !custom && Boolean(input.slots?.wants('header', col)));
    const slotIcon = !custom && col.headerIcon != null && Boolean(input.slots?.wants('headerIcon', col));
    const slotButtons = !custom && Boolean(col.headerButtons?.length) && Boolean(input.slots?.wants('headerButtons', col));
    const iconBits = iconsOverridden && !custom && (Boolean(sortItem) || filtered || (input.enableColumnMenu && !col.suppressMenu));
    return {
      type: 'header',
      key: col.key,
      cls: `${'cg-header-cell'}${cls}${numeric ? ` ${'cg-header-right'}` : ''}${sortItem ? ` ${'cg-header-sorted'}` : ''}${drop ? ` cg-drop-${drop}` : ''}${userClass ? ` ${userClass}` : ''}${col.headerOrientation === 'vertical' ? ' cg-header-vertical' : ''}${input.focus?.level === 'header' && input.focus.ci === ci ? ' cg-header-focused' : ''}`,
      style: input.features ? { ...input.features.styleOf(headerStyleOf(col, input.context)), ...style } : style,
      attrs: {
        id: headerCellId(gridId, 'header', ci),
        role: 'columnheader',
        'aria-colindex': String(ci + 1),
        'aria-sort': sortItem ? (sortItem.direction === 'asc' ? 'ascending' : 'descending') : sortable ? 'none' : null,
        title: headerTooltipOf(col, input.context) ?? col.title,
        'data-col-key': col.key,
        draggable: String(col.reorderable !== false && !col.lockPosition && !renaming),
      },
      col,
      ci,
      sort: sortItem ? { direction: sortItem.direction, order: sortIdx + 1 } : null,
      sortCount: state.sortModel.length,
      filtered,
      menu: input.enableColumnMenu && !col.suppressMenu,
      resizable: col.resizable !== false,
      label: wantsLabelSlot ? 'slot' : 'text',
      text: col.title,
      slotIcon,
      slotButtons,
      summary: Boolean(col.headerSummary),
      checkAll: col.dataType === 'boolean' && Boolean(col.headerCheckAll) && Boolean(input.canCheckAll),
      custom,
      renaming,
      slotted: wantsLabelSlot || slotIcon || slotButtons || iconBits || (Boolean(col.headerSummary) && !custom && Boolean(input.slots?.wants('headerSummary', col))),
    };
  };
  {
    const u = utilities(layout, 'header', input);
    const z = zones(headerCell);
    rows.push({ kind: 'header', key: 'header', cls: 'cg-header-row', ariaRowIndex: layout.bandRows + 1, centerWidth: layout.centerWidth, leading: u.leading, ...z, trailing: u.trailing, ordered: false, centerOrder: 0 });
  }

  // ---------- floating filters ----------
  // The boxes come with the header features, which load right after the first draw. Until then the row is there, empty.
  if (input.showFloatingFilters) {
    rows.push(
      input.features
        ? input.features.filterRow(input)
        : { kind: 'filter', key: 'filter', cls: 'cg-header-row cg-floating-filter-row', ariaRowIndex: 0, centerWidth: layout.centerWidth, leading: [], left: [], center: [], right: [], trailing: [], ordered: false, centerOrder: 0 }
    );
  }
  finish(rows);
  return { rows };
}

/**
 * Marks the cells a framework draws, and keeps the order of a row's cells when it does. A framework-drawn cell sits in a
 * portal target at the end of its row, so a pinned cell there would otherwise land after the cells drawn by the renderer.
 */
function finish<T>(rows: Array<HeaderRowModel<T>>): void {
  for (const row of rows) {
    const flow: Array<HeaderCell<T>> = [...row.leading, ...row.left, ...row.right, ...row.trailing];
    for (const zone of [row.leading, row.left, row.center, row.right, row.trailing]) {
      for (const c of zone) if (c.slotted) c.attrs['data-cg-cell'] = `${row.key}|${c.type[0]}:${c.key}`;
    }
    row.ordered = flow.some((c) => c.slotted);
    if (!row.ordered) continue;
    let k = 0;
    for (const c of row.leading) c.style.order = String(k++);
    for (const c of row.left) c.style.order = String(k++);
    row.centerOrder = k++;
    for (const c of row.right) c.style.order = String(k++);
    for (const c of row.trailing) c.style.order = String(k++);
  }
}
