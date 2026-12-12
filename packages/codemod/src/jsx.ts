import ts from 'typescript';
import { type Ctx, type Platform, boolValue, isFn, propName, quote, stringValue, unwrap } from './context.js';
import { type ColumnContext, convertColumns } from './columns.js';
import { type ParamSpec, rewriteParamsObject } from './params.js';

type Opening = ts.JsxOpeningElement | ts.JsxSelfClosingElement;

const getRowIdSpec: ParamSpec = { props: { data: [0, []] }, names: ['data'] };
const gridReadySpec: ParamSpec = { props: { api: [0, []] }, names: ['api'] };
const agRowEventSpec: ParamSpec = { props: { data: [0, ['data']], rowIndex: [1, []] }, names: ['row', 'rowIndex'] };
const muiRowEventSpec: ParamSpec = { props: { row: [0, ['data']], id: [0, ['id']] }, names: ['row'] };

const KEEP_AG = new Set(['style', 'key', 'rowHeight', 'loading', 'enableCharts', 'rows', 'columns']);
const KEEP_MUI = new Set(['rows', 'columns', 'style', 'key', 'rowHeight', 'loading', 'getRowId', 'showToolbar', 'className']);

const AG_HINTS: Record<string, string> = {
  defaultColDef: 'there is no defaultColDef prop: spread the shared values into each column',
  rowModelType: 'the server-side row model uses the serverSide prop with a ServerDataSource',
  serverSideDatasource: 'the server-side row model uses the serverSide prop with a ServerDataSource',
  localeText: 'localeText keys are different: map them by hand',
  getContextMenuItems: 'use contextMenuItems(params, defaults): it gets the built-in entries and returns the whole list',
  statusBar: 'the status bar content is fixed: use showStatusBar',
  floatingFilter: 'use showFloatingFilters on CobaltGrid',
  gridOptions: 'a gridOptions object cannot be analysed',
  onCellValueChanged: 'onCellValueChanged(changes, source) receives an array of { rowId, colKey, before, after }',
  groupDisplayType: 'grouping is set with the grouping prop',
  autoGroupColumnDef: 'grouping is set with the grouping prop',
  detailCellRenderer: 'use renderDetailRow(row)',
  theme: 'use the theme prop with a Cobalt Grid theme name',
  ref: 'use apiRef or onGridReady to reach the grid API',
  context: 'there is no grid context: close over the values instead',
};

const MUI_HINTS: Record<string, string> = {
  filterModel: 'filter operator names differ: use the filters prop by hand',
  sortModel: 'sortModel must be an array literal of { field, sort } with literal values to be converted',
  onSortModelChange: 'use onSortModelChange(sortModel) with sortModel: Cobalt Grid passes { colKey, direction } items, not { field, sort }',
  paginationModel: 'paginationModel must be an object literal of page and pageSize to be converted: the Cobalt Grid value is applied again when it changes',
  onPaginationModelChange: 'use onPaginationChange(pagination): it gets pageIndex and pageSize, and controls pagination when paired with the pagination prop',
  rowSelectionModel: 'use selectedRowIds and onSelectedRowIdsChange(ids)',
  onRowSelectionModelChange: 'use selectedRowIds and onSelectedRowIdsChange(ids)',
  processRowUpdate: 'use onCellValueChanged(changes, source)',
  onCellEditStop: 'use onCellValueChanged(changes, source)',
  slots: 'slots have no equivalent: see showToolbar, toolbarExtras and renderCell',
  slotProps: 'slotProps have no equivalent',
  sx: 'use the theme prop and --cg-* variables',
  localeText: 'localeText keys are different: map them by hand',
  density: 'use rowHeight or the compact-terminal theme',
  apiRef: 'create the ref with useRef<CobaltGridApi | null>(null)',
  columnGroupingModel: 'use groupHeader on each column',
  initialState: 'initialState has no equivalent: use the sortModel, filters, pagination and grouping props',
  columnVisibilityModel: 'columnVisibilityModel must be an object literal of boolean literals to be converted',
  pinnedColumns: 'pinnedColumns must be an object literal of string literal arrays to be converted',
};

function attrName(a: ts.JsxAttribute): string {
  return a.name.getText();
}

function attrExpr(a: ts.JsxAttribute): ts.Expression | undefined {
  const i = a.initializer;
  if (!i) return undefined;
  if (ts.isJsxExpression(i)) return i.expression ?? undefined;
  return i;
}

function attrText(ctx: Ctx, a: ts.JsxAttribute): string {
  const i = a.initializer;
  if (!i) return 'true';
  if (ts.isJsxExpression(i)) return i.expression ? i.expression.getText(ctx.sf) : 'undefined';
  return i.getText(ctx.sf);
}

function commentOutAttr(ctx: Ctx, a: ts.JsxAttribute | ts.JsxSpreadAttribute, construct: string, reason: string): void {
  ctx.commentOut(a, a.getStart(ctx.sf), a.end, construct, `${reason}.`);
}

function removeAttr(ctx: Ctx, a: ts.JsxAttribute): void {
  ctx.add(a.getFullStart(), a.end, '');
  ctx.skip.add(a);
}

function replaceAttr(ctx: Ctx, a: ts.JsxAttribute, text: string): void {
  ctx.add(a.getStart(ctx.sf), a.end, text);
  ctx.skip.add(a);
}

function renameAttr(ctx: Ctx, a: ts.JsxAttribute, to: string): void {
  ctx.replaceNode(a.name, to);
}

function fnProp(ctx: Ctx, a: ts.JsxAttribute, spec: ParamSpec): void {
  const r = rewriteParamsObject(ctx, attrExpr(a), spec);
  if (!r.ok) commentOutAttr(ctx, a, attrName(a), r.reason);
}

/** Finds the array literal that holds the column definitions behind a `columns` expression. */
export function resolveArray(sf: ts.SourceFile, expr: ts.Expression | undefined): ts.ArrayLiteralExpression | undefined {
  if (!expr) return undefined;
  const e = unwrap(expr);
  if (ts.isArrayLiteralExpression(e)) return e;
  if (!ts.isIdentifier(e)) return undefined;
  let found: ts.ArrayLiteralExpression | undefined;
  const fromInit = (init: ts.Expression | undefined): ts.ArrayLiteralExpression | undefined => {
    if (!init) return undefined;
    const u = unwrap(init);
    if (ts.isArrayLiteralExpression(u)) return u;
    if (ts.isCallExpression(u) && ts.isIdentifier(u.expression) && ['useMemo', 'useState', 'useRef'].includes(u.expression.text)) {
      const arg = u.arguments[0] ? unwrap(u.arguments[0]) : undefined;
      if (!arg) return undefined;
      if (ts.isArrayLiteralExpression(arg)) return arg;
      if (ts.isArrowFunction(arg) || ts.isFunctionExpression(arg)) {
        const body = arg.body;
        if (!ts.isBlock(body)) return fromInit(body as ts.Expression);
        const ret = body.statements.find(ts.isReturnStatement);
        return ret ? fromInit(ret.expression) : undefined;
      }
    }
    return undefined;
  };
  const walk = (n: ts.Node): void => {
    if (found) return;
    if (ts.isVariableDeclaration(n)) {
      if (ts.isIdentifier(n.name) && n.name.text === e.text) found = fromInit(n.initializer);
      else if (ts.isArrayBindingPattern(n.name)) {
        const first = n.name.elements[0];
        if (first && ts.isBindingElement(first) && ts.isIdentifier(first.name) && first.name.text === e.text) found = fromInit(n.initializer);
      }
    }
    ts.forEachChild(n, walk);
  };
  walk(sf);
  return found;
}

/**
 * Columns added to a list after it was built are not converted, so each add is reported.
 * Only a list named by an identifier can be added to.
 */
export function flagLaterColumns(ctx: Ctx, expr: ts.Expression | undefined): void {
  if (!expr) return;
  const id = unwrap(expr);
  if (!ts.isIdentifier(id)) return;
  const visitNode = (n: ts.Node): void => {
    if (
      ts.isCallExpression(n) &&
      ts.isPropertyAccessExpression(n.expression) &&
      ['push', 'unshift', 'splice'].includes(n.expression.name.text) &&
      ts.isIdentifier(n.expression.expression) &&
      n.expression.expression.text === id.text
    ) {
      const { line, character } = ctx.sf.getLineAndCharacterOfPosition(n.getStart(ctx.sf));
      const seen = ctx.findings.some((f) => f.line === line + 1 && f.column === character + 1 && f.construct === `${id.text}.${(n.expression as ts.PropertyAccessExpression).name.text}`);
      if (!seen) {
        ctx.todoBefore(n, `${id.text}.${n.expression.name.text}`, 'columns added to the list after it is built are not converted: convert them by hand');
      }
    }
    ts.forEachChild(n, visitNode);
  };
  visitNode(ctx.sf);
}

function booleanLiteralMap(expr: ts.Expression | undefined): Map<string, boolean> | undefined {
  if (!expr || !ts.isObjectLiteralExpression(unwrap(expr))) return undefined;
  const out = new Map<string, boolean>();
  for (const p of (unwrap(expr) as ts.ObjectLiteralExpression).properties) {
    const name = propName(p);
    const val = ts.isPropertyAssignment(p) ? boolValue(p.initializer) : undefined;
    if (name === undefined || val === undefined) return undefined;
    out.set(name, val);
  }
  return out;
}

function stringList(e: ts.Expression | undefined): string[] | undefined {
  if (!e || !ts.isArrayLiteralExpression(unwrap(e))) return undefined;
  const items = (unwrap(e) as ts.ArrayLiteralExpression).elements.map((x) => stringValue(x));
  return items.every((x) => x !== undefined) ? (items as string[]) : undefined;
}

export function convertGridElement(ctx: Ctx, el: Opening, platform: Platform, converted: Set<ts.ArrayLiteralExpression>): void {
  const attrs = new Map<string, ts.JsxAttribute>();
  for (const a of el.attributes.properties) {
    if (ts.isJsxSpreadAttribute(a)) commentOutAttr(ctx, a, 'spread props', 'spread props cannot be analysed, so none of their props were converted');
    else {
      const earlier = attrs.get(attrName(a));
      // React uses the last one, so the earlier one is dead. Say so rather than drop it unseen.
      if (earlier) commentOutAttr(ctx, earlier, attrName(a), `the attribute ${attrName(a)} is given more than once on this element and the last one is used, so this one was commented out`);
      attrs.set(attrName(a), a);
    }
  }
  const handled = new Set<string>();
  const cc: ColumnContext = {};

  if (platform === 'mui') {
    const vis = attrs.get('columnVisibilityModel');
    if (vis) {
      const map = booleanLiteralMap(attrExpr(vis));
      if (map) {
        cc.hidden = new Set([...map].filter(([, v]) => !v).map(([k]) => k));
        removeAttr(ctx, vis);
      } else commentOutAttr(ctx, vis, 'columnVisibilityModel', MUI_HINTS.columnVisibilityModel);
      handled.add('columnVisibilityModel');
    }
    const pin = attrs.get('pinnedColumns');
    if (pin) {
      const e = attrExpr(pin);
      const o = e && ts.isObjectLiteralExpression(unwrap(e)) ? (unwrap(e) as ts.ObjectLiteralExpression) : undefined;
      const left = o?.properties.find((p) => propName(p) === 'left');
      const right = o?.properties.find((p) => propName(p) === 'right');
      const l = left && ts.isPropertyAssignment(left) ? stringList(left.initializer) : left ? undefined : [];
      const r = right && ts.isPropertyAssignment(right) ? stringList(right.initializer) : right ? undefined : [];
      if (o && l && r && o.properties.length === (left ? 1 : 0) + (right ? 1 : 0)) {
        cc.left = new Set(l);
        cc.right = new Set(r);
        removeAttr(ctx, pin);
      } else commentOutAttr(ctx, pin, 'pinnedColumns', MUI_HINTS.pinnedColumns);
      handled.add('pinnedColumns');
    }
  }

  const colsAttr = attrs.get(platform === 'ag' ? 'columnDefs' : 'columns');
  if (colsAttr) {
    handled.add(colsAttr.name.getText());
    if (platform === 'ag') renameAttr(ctx, colsAttr, 'columns');
    const arr = resolveArray(ctx.sf, attrExpr(colsAttr));
    flagLaterColumns(ctx, attrExpr(colsAttr));
    if (arr) {
      if (!converted.has(arr)) {
        converted.add(arr);
        convertColumns(ctx, arr, platform, cc, { n: 0 });
      }
    } else {
      ctx.todoBefore(colsAttr, 'columns', 'the column definitions are not an array literal in this file, so they were not converted');
    }
  }

  const pag = attrs.get('pagination');
  if (platform === 'ag') convertAgProps(ctx, attrs, handled, pag);
  else convertMuiProps(ctx, attrs, handled, pag);

  for (const [name, a] of attrs) {
    if (handled.has(name)) continue;
    const keep = platform === 'ag' ? KEEP_AG : KEEP_MUI;
    if (name === 'className' && platform === 'ag') {
      convertClassName(ctx, a);
      continue;
    }
    if (keep.has(name) || name === 'className' || name.startsWith('data-') || name.startsWith('aria-')) continue;
    const hints = platform === 'ag' ? AG_HINTS : MUI_HINTS;
    const what = platform === 'ag' ? 'AgGridReact' : 'DataGrid';
    commentOutAttr(ctx, a, name, hints[name] ?? `no Cobalt Grid equivalent is known for the ${what} prop ${name}`);
  }
}

function convertClassName(ctx: Ctx, a: ts.JsxAttribute): void {
  const s = stringValue(attrExpr(a));
  if (s === undefined || !s.includes('ag-theme-')) return;
  const tokens = s.split(/\s+/).filter(Boolean);
  const themes = tokens.filter((t) => t.startsWith('ag-theme-'));
  const rest = tokens.filter((t) => !t.startsWith('ag-theme-'));
  if (themes.length === 1 && themes[0] === 'ag-theme-alpine') {
    replaceAttr(ctx, a, `${rest.length ? `className=${quote(rest.join(' ')).replace(/^'|'$/g, '"')} ` : ''}theme="alpine"`);
    return;
  }
  commentOutAttr(ctx, a, 'theme class', `${themes.join(', ')} has no direct Cobalt Grid theme: choose one with the theme prop`);
}

function setPagination(ctx: Ctx, pag: ts.JsxAttribute | undefined, fields: string[]): void {
  if (!pag) return;
  replaceAttr(ctx, pag, `pagination={{ ${fields.join(', ')} }}`);
}

function convertAgProps(ctx: Ctx, attrs: Map<string, ts.JsxAttribute>, handled: Set<string>, pag: ts.JsxAttribute | undefined): void {
  const take = (name: string): ts.JsxAttribute | undefined => {
    const a = attrs.get(name);
    if (a) handled.add(name);
    return a;
  };
  const rename: Record<string, string> = {
    rowData: 'rows',
    pinnedTopRowData: 'pinnedTopRows',
    pinnedBottomRowData: 'pinnedBottomRows',
    rowDragManaged: 'enableRowDrag',
  };
  for (const [from, to] of Object.entries(rename)) {
    const a = take(from);
    if (a) renameAttr(ctx, a, to);
  }
  const quick = take('quickFilterText');
  if (quick) {
    renameAttr(ctx, quick, 'quickSearch');
    ctx.report(quick, 'quickFilterText', 'quickSearch is applied again when it changes. Pair it with onQuickSearchChange to control it', 'review');
  }
  const getRowId = take('getRowId');
  if (getRowId) fnProp(ctx, getRowId, getRowIdSpec);
  const ready = take('onGridReady');
  if (ready) fnProp(ctx, ready, gridReadySpec);
  for (const n of ['onRowClicked', 'onRowDoubleClicked']) {
    const a = take(n);
    if (a) fnProp(ctx, a, agRowEventSpec);
  }
  const sel = take('onSelectionChanged');
  if (sel) {
    const f = attrExpr(sel);
    if (isFn(f) && f.parameters.length === 0) renameAttr(ctx, sel, 'onSelectedRowIdsChange');
    else commentOutAttr(ctx, sel, 'onSelectionChanged', 'the handler receives an event with api: onSelectedRowIdsChange passes the selected row ids');
  }
  const size = take('paginationPageSize');
  take('pagination');
  if (pag) {
    const fields = [`enabled: ${attrText(ctx, pag)}`];
    if (size) {
      fields.push(`pageSize: ${attrText(ctx, size)}`);
      removeAttr(ctx, size);
    }
    setPagination(ctx, pag, fields);
  } else if (size) commentOutAttr(ctx, size, 'paginationPageSize', 'paginationPageSize needs pagination to be set');
  const rs = take('rowSelection');
  if (rs) {
    const v = attrExpr(rs);
    const multi = stringValue(v) === 'multiple' || (v && ts.isObjectLiteralExpression(v) && v.properties.length === 1 && propName(v.properties[0]) === 'mode' && ts.isPropertyAssignment(v.properties[0]) && stringValue(v.properties[0].initializer) === 'multiRow');
    if (multi) {
      replaceAttr(ctx, rs, 'enableRowSelection');
      ctx.report(rs, 'rowSelection', 'Cobalt Grid selects by checkbox or Space, not by clicking the row', 'review');
    } else commentOutAttr(ctx, rs, 'rowSelection', 'only multiple selection maps to enableRowSelection');
  }
  const tree = take('treeData');
  const path = take('getDataPath');
  if (tree) {
    const fields = [`enabled: ${attrText(ctx, tree)}`];
    if (path) {
      fields.push(`getDataPath: ${attrText(ctx, path)}`);
      removeAttr(ctx, path);
    }
    replaceAttr(ctx, tree, `treeData={{ ${fields.join(', ')} }}`);
  } else if (path) commentOutAttr(ctx, path, 'getDataPath', 'getDataPath needs treeData to be set');
  const md = take('masterDetail');
  if (md) replaceAttr(ctx, md, `masterDetail={{ enabled: ${attrText(ctx, md)} }}`);
}

function convertMuiProps(ctx: Ctx, attrs: Map<string, ts.JsxAttribute>, handled: Set<string>, pag: ts.JsxAttribute | undefined): void {
  const take = (name: string): ts.JsxAttribute | undefined => {
    const a = attrs.get(name);
    if (a) handled.add(name);
    return a;
  };
  const cb = take('checkboxSelection');
  if (cb) renameAttr(ctx, cb, 'enableRowSelection');
  const hf = take('hideFooter');
  if (hf) {
    const b = hf.initializer ? boolValue(attrExpr(hf)) : true;
    if (b !== undefined) replaceAttr(ctx, hf, `showStatusBar={${!b}}`);
    else replaceAttr(ctx, hf, `showStatusBar={!(${attrText(ctx, hf)})}`);
  }
  const rowClick = take('onRowClick');
  if (rowClick) {
    const r = rewriteParamsObject(ctx, attrExpr(rowClick), muiRowEventSpec);
    if (r.ok) renameAttr(ctx, rowClick, 'onRowClicked');
    else commentOutAttr(ctx, rowClick, 'onRowClick', r.reason);
  }
  const dbl = take('onRowDoubleClick');
  if (dbl) {
    const r = rewriteParamsObject(ctx, attrExpr(dbl), muiRowEventSpec);
    if (r.ok) renameAttr(ctx, dbl, 'onRowDoubleClicked');
    else commentOutAttr(ctx, dbl, 'onRowDoubleClick', r.reason);
  }
  const sort = take('sortModel');
  if (sort) convertMuiSort(ctx, sort);
  const pm = take('paginationModel');
  take('pagination');
  if (pm || pag) {
    const fields = [`enabled: ${pag ? attrText(ctx, pag) : 'true'}`];
    let ok = true;
    if (pm) {
      const o = attrExpr(pm);
      const lit = o && ts.isObjectLiteralExpression(unwrap(o)) ? (unwrap(o) as ts.ObjectLiteralExpression) : undefined;
      const page = lit?.properties.find((p) => propName(p) === 'page');
      const size = lit?.properties.find((p) => propName(p) === 'pageSize');
      if (lit && lit.properties.length === (page ? 1 : 0) + (size ? 1 : 0) && lit.properties.every((p) => ts.isPropertyAssignment(p))) {
        if (page && ts.isPropertyAssignment(page)) fields.push(`pageIndex: ${page.initializer.getText(ctx.sf)}`);
        if (size && ts.isPropertyAssignment(size)) fields.push(`pageSize: ${size.initializer.getText(ctx.sf)}`);
      } else ok = false;
    }
    if (ok) {
      if (pag) {
        setPagination(ctx, pag, fields);
        if (pm) removeAttr(ctx, pm);
      } else setPagination(ctx, pm, fields);
    } else if (pm) {
      commentOutAttr(ctx, pm, 'paginationModel', MUI_HINTS.paginationModel);
      if (pag) setPagination(ctx, pag, fields);
    }
  }
}

function convertMuiSort(ctx: Ctx, attr: ts.JsxAttribute): void {
  const e = attrExpr(attr);
  const arr = e ? unwrap(e) : undefined;
  const edits: Array<[ts.Node, string]> = [];
  let ok = !!arr && ts.isArrayLiteralExpression(arr);
  if (ok) {
    for (const item of (arr as ts.ArrayLiteralExpression).elements) {
      const o = ts.isObjectLiteralExpression(item) ? item : undefined;
      const f = o?.properties.find((p) => propName(p) === 'field');
      const s = o?.properties.find((p) => propName(p) === 'sort');
      if (!o || !f || !s || o.properties.length !== 2 || !ts.isPropertyAssignment(f) || !ts.isPropertyAssignment(s) || !['asc', 'desc'].includes(stringValue(s.initializer) ?? '')) {
        ok = false;
        break;
      }
      edits.push([f.name, 'colKey'], [s.name, 'direction']);
    }
  }
  if (!ok) return commentOutAttr(ctx, attr, 'sortModel', MUI_HINTS.sortModel);
  for (const [n, t] of edits) ctx.replaceNode(n, t);
}
