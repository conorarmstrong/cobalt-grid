import React, { useEffect, useRef } from 'react';
import PropTypes from 'prop-types';
// The single-file build of the element and the core. It registers <cobalt-grid> when it loads.
import '@cobalt-grid/web-components/bundle';

/** Attributes the element reads as strings or numbers. */
const VALUE_ATTRS = {
  theme: 'theme',
  height: 'height',
  quickSearch: 'quick-search',
  pageSize: 'page-size',
  locale: 'locale',
  currency: 'currency',
  dir: 'dir',
  zoom: 'zoom',
  rowHeight: 'row-height',
};
/** Attributes the element reads as flags. */
const FLAG_ATTRS = {
  pagination: 'pagination',
  editable: 'editable',
  rowSelection: 'row-selection',
  contextMenu: 'context-menu',
  formulaBar: 'formula-bar',
  exportMenu: 'export-menu',
  undoButtons: 'undo-buttons',
  groupPanel: 'group-panel',
  floatingFilters: 'floating-filters',
};

/**
 * Cobalt Grid for Dash. It wraps the `<cobalt-grid>` custom element.
 * `rows` and `columns` are plain JSON. After an edit, a paste or a row change the new rows come back
 * through `rows`, and the last edited cell comes back through `cellEdit`.
 */
const CobaltGrid = (props) => {
  const { id, className, style, rows, columns } = props;
  const ref = useRef(null);
  // The rows this component gave back to Dash. They are already in the grid.
  const lastRows = useRef(null);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    if (ref.current && columns) ref.current.columns = columns;
  }, [columns]);

  useEffect(() => {
    if (!ref.current || !rows || rows === lastRows.current) return;
    ref.current.rows = rows;
  }, [rows]);

  // The attribute props, set as attributes so a removed prop clears the attribute
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    for (const [prop, attr] of Object.entries(VALUE_ATTRS)) {
      const value = props[prop];
      if (value === undefined || value === null) el.removeAttribute(attr);
      else el.setAttribute(attr, String(value));
    }
    for (const [prop, attr] of Object.entries(FLAG_ATTRS)) {
      if (props[prop]) el.setAttribute(attr, '');
      else el.removeAttribute(attr);
    }
    for (const [attr, value] of Object.entries(props.options || {})) {
      if (value === false || value === null || value === undefined) el.removeAttribute(attr);
      else el.setAttribute(attr, value === true ? '' : String(value));
    }
  });

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const publish = (extra) => {
      lastRows.current = el.rows;
      latest.current.setProps({ rows: el.rows, ...extra });
    };
    const on = (name, handler) => {
      el.addEventListener(name, handler);
      return () => el.removeEventListener(name, handler);
    };
    const offs = [
      on('cobalt-cell-edit', (e) => publish({ cellEdit: e.detail })),
      on('cobalt-rows-changed', () => publish()),
      on('cobalt-cells-changed', () => publish()),
      on('cobalt-row-click', (e) => latest.current.setProps({ clickedRow: e.detail })),
      on('cobalt-sort-change', (e) => latest.current.setProps({ sortModel: e.detail.sortModel })),
      on('cobalt-filter-change', (e) => latest.current.setProps({ filterState: e.detail })),
      on('cobalt-row-selection-change', (e) => latest.current.setProps({ selectedRowIds: e.detail.selectedRowIds })),
    ];
    return () => offs.forEach((off) => off());
  }, []);

  return <cobalt-grid ref={ref} id={id} class={className} style={style} />;
};

CobaltGrid.defaultProps = {
  editable: false,
  pagination: false,
  rowSelection: false,
  setProps: () => {},
};

CobaltGrid.propTypes = {
  /** The ID used to identify this component in Dash callbacks. */
  id: PropTypes.string,
  /** Class name of the element. */
  className: PropTypes.string,
  /** Style of the element. */
  style: PropTypes.object,
  /** Rows. Plain objects, or `{ id, data }` objects. After a change they come back as `{ id, data }` objects. */
  rows: PropTypes.arrayOf(PropTypes.object),
  /** Column definitions, such as `{ key: 'qty', title: 'Qty', dataType: 'number' }`. Functions cannot cross to the browser, so use only the JSON options. */
  columns: PropTypes.arrayOf(PropTypes.object),
  /** `obsidian`, `alpine`, `paper`, `midnight`, `liquid-glass`, `compact-terminal`, `high-contrast` or `auto`. */
  theme: PropTypes.string,
  /** A CSS length such as `420px`. */
  height: PropTypes.string,
  /** Text the grid filters its rows by. */
  quickSearch: PropTypes.string,
  /** Shows the pager. */
  pagination: PropTypes.bool,
  /** Rows per page. */
  pageSize: PropTypes.number,
  /** Lets the user edit cells. */
  editable: PropTypes.bool,
  /** A checkbox column. The ticked rows come back through `selectedRowIds`. */
  rowSelection: PropTypes.bool,
  /** The cell context menu. */
  contextMenu: PropTypes.bool,
  /** The formula bar. */
  formulaBar: PropTypes.bool,
  /** One Export menu in place of the CSV, XLSX and PDF buttons. */
  exportMenu: PropTypes.bool,
  /** Undo and Redo buttons in the toolbar. */
  undoButtons: PropTypes.bool,
  /** Shows the strip where a header is dropped to group by it. */
  groupPanel: PropTypes.bool,
  /** A row of filter inputs under the header. */
  floatingFilters: PropTypes.bool,
  /** Number format locale, such as `de-DE`. */
  locale: PropTypes.string,
  /** ISO 4217 code used by currency columns, such as `EUR`. */
  currency: PropTypes.string,
  /** `ltr`, `rtl` or `auto`. */
  dir: PropTypes.string,
  /** How large the sheet is drawn, from 0.5 to 2. */
  zoom: PropTypes.number,
  /** Row height in pixels. */
  rowHeight: PropTypes.number,
  /** Any other attribute of the element, by attribute name, such as `{ 'no-fill-handle': true }`. */
  options: PropTypes.object,
  /** The last edited cell, as `{ rowId, colKey, value }`. Read only. */
  cellEdit: PropTypes.shape({
    rowId: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
    colKey: PropTypes.string,
    value: PropTypes.any,
  }),
  /** The last clicked row, as `{ rowId, row }`. Read only. */
  clickedRow: PropTypes.object,
  /** The sort the user chose, as a list of `{ colKey, direction }`. Read only. */
  sortModel: PropTypes.arrayOf(PropTypes.object),
  /** The filters the user chose, as `{ quickSearch, filters }`. Read only. */
  filterState: PropTypes.object,
  /** Keys of the rows ticked in the checkbox column. Read only. */
  selectedRowIds: PropTypes.arrayOf(PropTypes.oneOfType([PropTypes.string, PropTypes.number])),
  /** Dash-assigned callback that reports prop changes to Dash. */
  setProps: PropTypes.func,
};

export default CobaltGrid;
