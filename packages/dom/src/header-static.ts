import type { ColumnDef, GridState } from '@cobalt-grid/core';
import { groupBands, headerClassOf, headerTooltipOf } from '@cobalt-grid/core';
import type { HeaderFocusTarget } from '@cobalt-grid/core/internal';
import type { ColumnLayout } from './layout.js';
import { createIcon } from './icons.js';
import { make } from './patch/make.js';
import { bandLevelName, headerCellId, px, utilities, zoneOf, type HeaderTranslate, type UtilModel } from './model/header-zone.js';

export interface StaticHeaderOptions<T> {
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
  context?: unknown;
  /** The columns under a group header */
  groupKeys: (key: string, level: number) => string[];
  /** The select-all box of the checkbox column. Null when there is none. */
  select: { checked: boolean; indeterminate: boolean; single: boolean } | null;
  rowNumberCorner?: boolean;
}

type Style = Record<string, string>;

/**
 * Draws the header as plain markup: group headers, column names, sort marks, widths and ARIA. It listens to nothing and keeps
 * nothing, so it is small enough for a first load. The interactive header, which loads after it, draws the same markup
 * (a test holds the two together) and takes over.
 */
export function drawStaticHeader<T>(host: HTMLElement, o: StaticHeaderOptions<T>): void {
  const doc = host.ownerDocument;
  const { layout, state, t } = o;
  const n = layout.columns.length;
  const rows: HTMLElement[] = [];

  const put = (el: HTMLElement, style: Style, attrs: Record<string, string | null>): HTMLElement => {
    for (const k of Object.keys(attrs)) if (attrs[k] !== null) el.setAttribute(k, attrs[k] as string);
    for (const k of Object.keys(style)) el.style.setProperty(k, style[k]);
    return el;
  };
  const row = (cls: string, ariaRowIndex: number, leading: HTMLElement[], left: HTMLElement[], center: HTMLElement[], right: HTMLElement[], trailing: HTMLElement[]) => {
    const el = make(doc, 'div', cls, { role: 'row' });
    if (ariaRowIndex > 0) el.setAttribute('aria-rowindex', String(ariaRowIndex));
    const mid = make(doc, 'div', 'cg-center');
    mid.style.width = `${layout.centerWidth}px`;
    mid.append(...center);
    el.append(...leading, ...left, mid, ...right, ...trailing);
    rows.push(el);
  };
  const util = (m: UtilModel): HTMLElement => {
    const el = put(make(doc, 'div', m.cls), m.style, m.attrs);
    if (m.content === 'corner') {
      const text = t('rowNumbersCorner');
      el.append(make(doc, 'button', 'cg-rn-corner', { type: 'button', tabindex: '-1', 'aria-label': text, title: text }));
    } else if (m.content === 'select' && o.select && !o.select.single) {
      const box = make(doc, 'input', 'cg-checkbox', { type: 'checkbox', 'aria-label': t('selectAllRows') });
      box.checked = o.select.checked;
      box.indeterminate = o.select.indeterminate;
      el.append(box);
    }
    return el;
  };

  // ---------- group headers ----------
  const zoneIndex = (ci: number) => (ci < layout.leftCount ? 0 : ci >= layout.centerEnd ? 2 : 1);
  for (let level = 0; level < layout.bandRows; level++) {
    const bands = groupBands(layout.columns as ColumnDef<T>[], level, zoneIndex);
    const levelName = bandLevelName(level);
    const cell = (b: (typeof bands)[number], style: Style, zone: string): HTMLElement => {
      const keys = b.name ? o.groupKeys(b.key, level) : [];
      const collapsible = Boolean(b.name) && keys.length > 1;
      const collapsed = o.collapsedGroups[b.key] === true;
      let width = 0;
      for (let ci = b.start; ci < b.start + b.span; ci++) width += layout.widths[ci];
      const focused = o.focus?.level === levelName && o.focus.ci === b.start;
      const el = put(
        make(doc, 'div', `cg-header-cell cg-header-band${zone}${b.name ? '' : ' cg-header-band-empty'}${focused ? ' cg-header-focused' : ''}`),
        { ...style, width: px(width) },
        {
          id: headerCellId(o.gridId, levelName, b.start),
          'data-band': `${level}:${b.start}`,
          role: 'columnheader',
          'aria-colindex': String(b.start + 1),
          'aria-colspan': b.span > 1 ? String(b.span) : null,
          'aria-expanded': collapsible ? String(!collapsed) : null,
        }
      );
      if (b.name) {
        const label = make(doc, 'span', 'cg-header-label');
        label.textContent = b.name;
        el.append(label);
        if (collapsible) el.append(createIcon(collapsed ? 'chevronRight' : 'chevronDown', 11, doc));
      }
      return el;
    };
    const left = bands.filter((b) => b.start < layout.leftCount);
    const center = bands.filter((b) => b.start >= layout.leftCount && b.start < layout.centerEnd);
    const right = bands.filter((b) => b.start >= layout.centerEnd);
    const u = utilities(layout, 'header', { select: null, rowNumberCorner: false });
    row(
      'cg-header-row cg-header-row-bands',
      level + 1,
      u.leading.map(util),
      left.map((b) => cell(b, { 'inset-inline-start': px(layout.stickyLeft[b.start]) }, ' cg-pinned-left')),
      center.map((b) => cell(b, { 'inset-inline-start': px(layout.centerOffsets[b.start]) }, ' cg-cell-center-zone')),
      right.map((b, i) => {
        // A band sticks at the offset of its last (right-most) column
        const lastCi = (right[i + 1] ? right[i + 1].start : n) - 1;
        return cell(b, { 'inset-inline-end': px(layout.stickyRight[lastCi]) }, ` cg-pinned-right${i === 0 ? ' cg-pinned-right-first' : ''}`);
      }),
      u.trailing.map(util)
    );
  }

  // ---------- the column names ----------
  const headerCell = (ci: number): HTMLElement => {
    const col = layout.columns[ci] as ColumnDef<T> & { wrapHeader?: boolean; headerOrientation?: string };
    const { style, cls } = zoneOf(layout, ci);
    const sortIdx = state.sortModel.findIndex((s) => s.colKey === col.key);
    const sortItem = sortIdx >= 0 ? state.sortModel[sortIdx] : null;
    const sortable = col.sortable !== false;
    const numeric = col.align === 'right' || (!col.align && (col.dataType === 'number' || col.dataType === 'currency' || col.dataType === 'percent' || col.dataType === 'bigint'));
    const userClass = headerClassOf(col, o.context);
    const el = put(
      make(
        doc,
        'div',
        `cg-header-cell${cls}${numeric ? ' cg-header-right' : ''}${sortItem ? ' cg-header-sorted' : ''}${userClass ? ` ${userClass}` : ''}${col.headerOrientation === 'vertical' ? ' cg-header-vertical' : ''}${o.focus?.level === 'header' && o.focus.ci === ci ? ' cg-header-focused' : ''}`
      ),
      style,
      {
        id: headerCellId(o.gridId, 'header', ci),
        role: 'columnheader',
        'aria-colindex': String(ci + 1),
        'aria-sort': sortItem ? (sortItem.direction === 'asc' ? 'ascending' : 'descending') : sortable ? 'none' : null,
        title: headerTooltipOf(col, o.context) ?? col.title,
        'data-col-key': col.key,
        draggable: String(col.reorderable !== false && !col.lockPosition),
      }
    );
    const label = make(doc, 'span', `cg-header-label${col.wrapHeader ? ' cg-header-wrap' : ''}`);
    label.textContent = col.title;
    el.append(label);
    if (sortItem) {
      const ind = make(doc, 'span', 'cg-sort-indicator');
      ind.append(createIcon(sortItem.direction === 'asc' ? 'sortAsc' : 'sortDesc', 12, doc));
      if (state.sortModel.length > 1) {
        const order = make(doc, 'span', 'cg-sort-order');
        order.textContent = String(sortIdx + 1);
        ind.append(order);
      }
      el.append(ind);
    }
    if (state.filters.some((f) => f.colKey === col.key)) {
      const b = make(doc, 'button', 'cg-header-btn cg-header-btn-active', { type: 'button', tabindex: '-1', 'aria-label': t('filter') });
      b.append(createIcon('filter', 12, doc));
      el.append(b);
    }
    if (o.enableColumnMenu && !col.suppressMenu) {
      const b = make(doc, 'button', 'cg-header-btn cg-header-menu-btn', { type: 'button', tabindex: '-1', 'aria-haspopup': 'dialog', 'aria-label': `${t('columnMenu')}: ${col.title}` });
      b.append(createIcon('menu', 12, doc));
      el.append(b);
    }
    if (col.resizable !== false) el.append(make(doc, 'span', 'cg-resize-handle', { draggable: 'true' }));
    return el;
  };
  const u = utilities(layout, 'header', { select: o.select, rowNumberCorner: o.rowNumberCorner });
  const range = (from: number, to: number) => {
    const out: HTMLElement[] = [];
    for (let ci = from; ci < to; ci++) out.push(headerCell(ci));
    return out;
  };
  row('cg-header-row', layout.bandRows + 1, u.leading.map(util), range(0, layout.leftCount), range(o.colStart, o.colEnd), range(layout.centerEnd, n), u.trailing.map(util));

  // The boxes of the floating filters come with the interactive header. Until then the row is there, empty.
  if (o.showFloatingFilters) row('cg-header-row cg-floating-filter-row', 0, [], [], [], [], []);
  host.replaceChildren(...rows);
}
