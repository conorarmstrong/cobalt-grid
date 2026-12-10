import ts from 'typescript';
import {
  type Ctx,
  type Platform,
  boolValue,
  escapeComment,
  isFn,
  MARK,
  propName,
  quote,
  stringValue,
  unwrap,
} from './context.js';
import {
  checkComparatorRows,
  identifierIsUsed,
  looksLikeV5Params,
  type ParamSpec,
  rewriteParamsObject,
  rewriteRowParam,
  type Rewrite,
} from './params.js';

/** Values taken from grid-level props that belong on individual columns. */
export interface ColumnContext {
  hidden?: Set<string>;
  left?: Set<string>;
  right?: Set<string>;
}

type Prop = ts.ObjectLiteralElementLike;

const AGG_NAMES = new Set(['sum', 'avg', 'min', 'max', 'count', 'first', 'last', 'distinctCount']);

const AG_CELL_DATA_TYPES: Record<string, string> = {
  number: 'number',
  text: 'text',
  string: 'text',
  date: 'date',
  dateString: 'date',
  boolean: 'boolean',
};

const AG_FILTER_TYPES: Record<string, 'text' | 'number' | 'date' | 'set'> = {
  agTextColumnFilter: 'text',
  agNumberColumnFilter: 'number',
  agDateColumnFilter: 'date',
  agSetColumnFilter: 'set',
};

const MUI_TYPES: Record<string, string> = {
  string: 'text',
  number: 'number',
  date: 'date',
  dateTime: 'date',
  boolean: 'boolean',
  singleSelect: 'select',
};

const rowSpec: ParamSpec = { props: { data: [0, ['data']] }, names: ['row'] };
const valueRowSpec: ParamSpec = { props: { value: [0, []], data: [1, ['data']] }, names: ['value', 'row'] };
const rendererSpec: ParamSpec = {
  props: { value: [0, ['value']], valueFormatted: [0, ['formattedValue']], data: [0, ['row', 'data']] },
  names: ['params'],
};
const muiRendererSpec: ParamSpec = {
  props: { value: [0, ['value']], formattedValue: [0, ['formattedValue']], row: [0, ['row', 'data']], id: [0, ['row', 'id']] },
  names: ['params'],
};
const aggSpec: ParamSpec = { props: { values: [0, []] }, names: ['values'] };

const AG_HINTS: Record<string, string> = {
  rowGroup: 'row grouping is set on the grid: use the grouping prop of CobaltGrid',
  rowGroupIndex: 'row grouping is set on the grid: use the grouping prop of CobaltGrid',
  enableRowGroup: 'row grouping is set on the grid: use the grouping prop of CobaltGrid',
  pivot: 'pivoting is set on the grid: use the pivot prop of CobaltGrid',
  pivotIndex: 'pivoting is set on the grid: use the pivot prop of CobaltGrid',
  enablePivot: 'pivoting is set on the grid: use the pivot prop of CobaltGrid',
  checkboxSelection: 'selection is a grid option: use enableRowSelection on CobaltGrid',
  headerCheckboxSelection: 'selection is a grid option: use enableRowSelection on CobaltGrid',
  rowDrag: 'row dragging is a grid option: use enableRowDrag on CobaltGrid',
  autoHeight: 'cells are one line and row height is fixed',
  wrapText: 'cells are one line and row height is fixed',
  cellEditor: 'editors use cellEditor(params) with params.commit and params.cancel: write it by hand',
  cellEditorParams: 'editors use cellEditor(params) with params.commit and params.cancel: write it by hand',
  cellEditorSelector: 'editors use cellEditor(params) with params.commit and params.cancel: write it by hand',
  valueSetter: 'valueSetter(row, value) must return the new record: write it by hand',
  valueParser: 'typed text is converted by dataType: use valueSetter for custom parsing',
  filterParams: 'filter parameters are not supported: the filter UI is built in',
  floatingFilter: 'floating filters are a grid option: use showFloatingFilters on CobaltGrid',
  sort: 'initial sort is a grid option: use the sortModel prop of CobaltGrid',
  sortIndex: 'initial sort is a grid option: use the sortModel prop of CobaltGrid',
  headerComponent: 'use headerRenderer(column) and write it by hand',
  cellRendererParams: 'renderer parameters are not supported: close over the values in cellRenderer',
  tooltipField: 'use tooltip(value, row) and write it by hand',
  columnGroupShow: 'there is no per-child open or closed state for column groups',
};

function unconverted(ctx: Ctx, prop: Prop, construct: string, reason: string): void {
  const [start, end] = ctx.commentRange(prop);
  ctx.commentOut(prop, start, end, construct, reason);
}

function renameKey(ctx: Ctx, prop: Prop, to: string): void {
  if (ts.isShorthandPropertyAssignment(prop)) ctx.replaceNode(prop, `${to}: ${prop.name.text}`);
  else if ('name' in prop && prop.name) ctx.replaceNode(prop.name, to);
}

function initOf(prop: Prop): ts.Expression | undefined {
  if (ts.isPropertyAssignment(prop)) return prop.initializer;
  if (ts.isShorthandPropertyAssignment(prop)) return prop.name;
  return undefined;
}

function applyRewrite(ctx: Ctx, prop: Prop, construct: string, r: Rewrite): void {
  if (!r.ok) unconverted(ctx, prop, construct, `${r.reason}.`);
}

function rewriteFnProp(ctx: Ctx, prop: Prop, construct: string, spec: ParamSpec): void {
  applyRewrite(ctx, prop, construct, rewriteParamsObject(ctx, initOf(prop), spec));
}

export interface Counter {
  n: number;
}

export function convertColumns(
  ctx: Ctx,
  arr: ts.ArrayLiteralExpression,
  platform: Platform,
  cc: ColumnContext,
  counter: Counter,
  group?: string,
): void {
  for (const el of arr.elements) {
    const node = ts.isSpreadElement(el) ? undefined : unwrap(el);
    if (node && ts.isObjectLiteralExpression(node)) {
      if (platform === 'ag' && node.properties.some((p) => propName(p) === 'children')) convertGroup(ctx, node, cc, counter, group);
      else convertLeaf(ctx, node, platform, cc, counter, group);
    } else {
      ctx.todoBefore(el, 'column element', 'this column list element is not an object literal, so it cannot be converted');
    }
  }
}

function convertGroup(ctx: Ctx, obj: ts.ObjectLiteralExpression, cc: ColumnContext, counter: Counter, parent: string | undefined): void {
  const childrenProp = obj.properties.find((p) => propName(p) === 'children');
  const children = childrenProp && ts.isPropertyAssignment(childrenProp) ? unwrap(childrenProp.initializer) : undefined;
  if (!children || !ts.isArrayLiteralExpression(children)) {
    ctx.todoBefore(obj, 'column group', 'the children of this column group are not an array literal, so the group cannot be flattened');
    return;
  }
  const nameProp = obj.properties.find((p) => propName(p) === 'headerName');
  const nameInit = nameProp ? initOf(nameProp) : undefined;
  let name = parent;
  if (nameProp) {
    const lit = stringValue(nameInit);
    if (lit !== undefined) name = parent ? `${parent} / ${lit}` : lit;
    else if (!parent && nameInit) name = `\u0000${nameInit.getText(ctx.sf)}`;
    else {
      ctx.todoBefore(obj, 'column group', 'a nested group header is not a string literal, so the groupHeader cannot be joined');
      return;
    }
  }
  const extras = obj.properties.filter((p) => !['headerName', 'children'].includes(propName(p) ?? ''));
  let head = '';
  if (extras.length) {
    for (const e of extras) ctx.report(e, `column group option ${propName(e) ?? '?'}`, 'column group options have no Cobalt Grid equivalent');
    const originals = extras.map((e) => ctx.text.slice(e.getStart(ctx.sf), e.end)).join(', ');
    head = `/* ${MARK}: column group options have no equivalent. Original: ${escapeComment(originals)} */ `;
  }
  const first = children.elements[0];
  const last = children.elements[children.elements.length - 1];
  if (!first) {
    if (head) ctx.todoBefore(obj, 'column group', 'this column group has no children');
    ctx.removeProperty(obj);
    return;
  }
  ctx.add(obj.getStart(ctx.sf), first.getStart(ctx.sf), head);
  let tailStart = last.end;
  const trailing = /^[ \t]*,/.exec(ctx.text.slice(last.end));
  if (children.elements.hasTrailingComma && trailing) tailStart += trailing[0].length;
  let tailEnd = obj.end;
  const comma = /^[ \t]*,/.exec(ctx.text.slice(obj.end));
  if (comma && children.elements.hasTrailingComma) tailEnd += comma[0].length;
  ctx.add(tailStart, tailEnd, '');
  convertColumns(ctx, children, 'ag', cc, counter, name);
}

function groupText(group: string): string {
  return group.startsWith('\u0000') ? group.slice(1) : quote(group);
}

function convertLeaf(
  ctx: Ctx,
  obj: ts.ObjectLiteralExpression,
  platform: Platform,
  cc: ColumnContext,
  counter: Counter,
  group: string | undefined,
): void {
  const index = counter.n++;
  const props = obj.properties;
  const byName = new Map<string, Prop>();
  for (const p of props) {
    const n = propName(p);
    if (n !== undefined) byName.set(n, p);
  }
  const insert: string[] = [];
  const fieldProp = byName.get('field');
  const fieldInit = fieldProp ? initOf(fieldProp) : undefined;
  const fieldText = fieldInit?.getText(ctx.sf);
  const fieldValue = stringValue(fieldInit);
  const colIdProp = platform === 'ag' ? byName.get('colId') : undefined;
  const colIdInit = colIdProp ? initOf(colIdProp) : undefined;

  let keyText: string | undefined;
  if (colIdProp) keyText = colIdInit?.getText(ctx.sf);
  else if (fieldProp) {
    keyText = fieldText;
    insert.push(`key: ${fieldText}`);
  } else {
    keyText = quote(`col_${index}`);
    insert.push(`key: ${keyText}`);
    ctx.report(obj, 'column key', `the column has no field or colId, so the key ${keyText} was generated from its position`, 'review');
  }
  if (!byName.has('headerName')) insert.push(`title: ${fieldText ?? keyText}`);
  if (group !== undefined) insert.push(`groupHeader: ${groupText(group)}`);

  if (platform === 'mui') {
    const hide = byName.has('hide');
    if (fieldValue !== undefined) {
      if (cc.hidden?.has(fieldValue) && !hide) insert.push('hidden: true');
      if (cc.left?.has(fieldValue)) insert.push("pinned: 'left'");
      else if (cc.right?.has(fieldValue)) insert.push("pinned: 'right'");
    }
    const t = stringValue(byName.get('type') ? initOf(byName.get('type')!) : undefined);
    if (t === 'number' && !byName.has('align')) insert.push("align: 'right'");
  }

  if (insert.length) {
    const text = insert.join(', ') + (props.length ? ', ' : ' ');
    if (props.length) ctx.insert(props[0].getStart(ctx.sf), text);
    else ctx.insert(obj.getStart(ctx.sf) + 1, ` ${text}`);
  }

  const handled = new Set<Prop>();
  if (platform === 'ag') convertAgDataType(ctx, byName, handled);
  for (const p of props) {
    if (handled.has(p)) continue;
    if (ts.isSpreadAssignment(p)) {
      unconverted(ctx, p, 'spread in column', 'a spread cannot be analysed, so its properties are not converted.');
      continue;
    }
    const name = propName(p);
    if (name === undefined || ts.isMethodDeclaration(p) || ts.isGetAccessor(p) || ts.isSetAccessor(p)) {
      unconverted(ctx, p, 'column option', 'this property form (computed name, method or accessor) cannot be analysed.');
      continue;
    }
    if (platform === 'ag') convertAgProp(ctx, p, name);
    else convertMuiProp(ctx, p, name);
  }
}

function convertAgDataType(ctx: Ctx, byName: Map<string, Prop>, handled: Set<Prop>): void {
  const typeProp = byName.get('type');
  const cdtProp = byName.get('cellDataType');
  if (!typeProp && !cdtProp) return;
  const out: string[] = [];
  const problems: string[] = [];
  let dataType: string | undefined;
  let align: string | undefined;
  if (cdtProp) {
    const v = initOf(cdtProp);
    const s = stringValue(v);
    if (s !== undefined && AG_CELL_DATA_TYPES[s]) dataType = AG_CELL_DATA_TYPES[s];
    else problems.push(`cellDataType ${v ? v.getText(ctx.sf) : '?'} has no Cobalt Grid dataType: set dataType by hand`);
  }
  if (typeProp) {
    const v = initOf(typeProp);
    const names: string[] = [];
    let ok = true;
    if (v && stringValue(v) !== undefined) names.push(stringValue(v)!);
    else if (v && ts.isArrayLiteralExpression(v) && v.elements.every((e) => stringValue(e) !== undefined)) names.push(...v.elements.map((e) => stringValue(e)!));
    else ok = false;
    if (!ok) problems.push('type is not a string or an array of strings, so it cannot be mapped');
    for (const n of names) {
      if (n === 'numericColumn') {
        dataType ??= 'number';
        align = 'right';
      } else if (n === 'rightAligned') align = 'right';
      else problems.push(`column type "${n}" is not built in: custom column types need a hand port`);
    }
  }
  if (dataType) out.push(`dataType: ${quote(dataType)}`);
  if (align) out.push(`align: ${quote(align)}`);
  const first = [typeProp, cdtProp].filter((p): p is Prop => !!p).sort((a, b) => a.pos - b.pos)[0];
  const second = first === typeProp ? cdtProp : typeProp;
  const originals = [typeProp, cdtProp].filter((p): p is Prop => !!p).map((p) => p.getText(ctx.sf)).join(', ');
  let text = out.join(', ');
  if (problems.length) {
    for (const reason of problems) ctx.report(first, 'column type', `${reason}.`);
    const comment = `/* ${MARK}: ${escapeComment(problems.join('; '))}. Original: ${escapeComment(originals)} */`;
    text = text ? `${text}, ${comment}` : comment;
  }
  if (text) ctx.add(first.getStart(ctx.sf), first.end, text);
  else ctx.removeProperty(first);
  handled.add(first);
  ctx.skip.add(first);
  if (second) {
    ctx.removeProperty(second);
    handled.add(second);
  }
}

function convertAgProp(ctx: Ctx, p: Prop, name: string): void {
  const init = initOf(p);
  switch (name) {
    case 'field':
    case 'width':
    case 'minWidth':
    case 'maxWidth':
    case 'flex':
    case 'sortable':
    case 'resizable':
    case 'suppressMenu':
      return;
    case 'colId':
      return renameKey(ctx, p, 'key');
    case 'headerName':
      return renameKey(ctx, p, 'title');
    case 'headerTooltip':
      return renameKey(ctx, p, 'description');
    case 'hide':
      return renameKey(ctx, p, 'hidden');
    case 'editable':
      if (boolValue(init) !== undefined) return;
      if (isFn(init)) return rewriteFnProp(ctx, p, 'editable', rowSpec);
      return unconverted(ctx, p, 'editable', 'editable is not a boolean or an inline function, so its signature cannot be checked.');
    case 'pinned': {
      if (init?.kind === ts.SyntaxKind.TrueKeyword) return void ctx.replaceNode(init, "'left'");
      if (init?.kind === ts.SyntaxKind.NullKeyword || ['left', 'right'].includes(stringValue(init) ?? '')) return;
      return unconverted(ctx, p, 'pinned', 'pinned is not true, "left", "right" or null.');
    }
    case 'filter': {
      const b = boolValue(init);
      if (b !== undefined) return renameKey(ctx, p, 'filterable');
      const s = stringValue(init);
      if (s && AG_FILTER_TYPES[s]) {
        ctx.replaceNode(p, `filterable: true, filterType: ${quote(AG_FILTER_TYPES[s])}`);
        ctx.skip.add(p);
        return;
      }
      return unconverted(ctx, p, 'filter', `the filter ${init ? init.getText(ctx.sf) : '?'} has no Cobalt Grid equivalent: choose filterType by hand.`);
    }
    case 'suppressMovable': {
      const b = boolValue(init);
      if (b === undefined) return unconverted(ctx, p, 'suppressMovable', 'suppressMovable is not a boolean literal.');
      ctx.replaceNode(p, `reorderable: ${!b}`);
      ctx.skip.add(p);
      return;
    }
    case 'aggFunc': {
      const s = stringValue(init);
      if (s !== undefined) {
        if (AGG_NAMES.has(s)) return;
        return unconverted(ctx, p, 'aggFunc', `the aggregation "${s}" has no Cobalt Grid equivalent.`);
      }
      if (isFn(init)) return rewriteFnProp(ctx, p, 'aggFunc', aggSpec);
      return unconverted(ctx, p, 'aggFunc', 'aggFunc is not a built-in name or an inline function.');
    }
    case 'valueFormatter':
    case 'valueGetter':
    case 'cellClass':
    case 'cellStyle':
    case 'tooltipValueGetter':
    case 'cellRenderer':
    case 'colSpan':
    case 'rowSpan':
    case 'headerClass':
      return convertAgFunctionProp(ctx, p, name, init);
    case 'comparator': {
      const r = checkComparatorRows(init);
      if (!r.ok) unconverted(ctx, p, 'comparator', `${r.reason}.`);
      return;
    }
    default:
      return unconverted(ctx, p, name, `${AG_HINTS[name] ?? `no Cobalt Grid equivalent is known for the column option ${name}`}.`);
  }
}

function convertAgFunctionProp(ctx: Ctx, p: Prop, name: string, init: ts.Expression | undefined): void {
  if (name === 'headerClass') {
    if (stringValue(init) !== undefined) return;
    return unconverted(ctx, p, 'headerClass', 'headerClass must be a string in Cobalt Grid.');
  }
  if (name === 'cellClass' && stringValue(init) !== undefined) return;
  if (name === 'cellStyle' && init && ts.isObjectLiteralExpression(init)) {
    ctx.insert(init.getStart(ctx.sf), '() => (');
    ctx.insert(init.end, ')');
    return;
  }
  if (!isFn(init)) {
    return unconverted(ctx, p, name, `${name} is not an inline function${name === 'cellRenderer' ? ' (a component name or reference needs wrapping by hand)' : ''}, so its signature cannot be checked.`);
  }
  switch (name) {
    case 'valueGetter':
    case 'colSpan':
    case 'rowSpan':
      return rewriteFnProp(ctx, p, name, rowSpec);
    case 'cellRenderer':
      return rewriteFnProp(ctx, p, name, rendererSpec);
    case 'tooltipValueGetter': {
      const r = rewriteParamsObject(ctx, init, valueRowSpec);
      if (r.ok) renameKey(ctx, p, 'tooltip');
      else unconverted(ctx, p, name, `${r.reason}.`);
      return;
    }
    default:
      return rewriteFnProp(ctx, p, name, valueRowSpec);
  }
}

function convertMuiProp(ctx: Ctx, p: Prop, name: string): void {
  const init = initOf(p);
  switch (name) {
    case 'field':
    case 'description':
    case 'width':
    case 'minWidth':
    case 'maxWidth':
    case 'flex':
    case 'sortable':
    case 'filterable':
    case 'resizable':
    case 'editable':
    case 'align':
      return;
    case 'headerName':
      return renameKey(ctx, p, 'title');
    case 'hide':
      return renameKey(ctx, p, 'hidden');
    case 'disableColumnMenu':
      return renameKey(ctx, p, 'suppressMenu');
    case 'type': {
      const s = stringValue(init);
      if (s && MUI_TYPES[s]) {
        ctx.replaceNode(p, `dataType: ${quote(MUI_TYPES[s])}`);
        ctx.skip.add(p);
        if (s === 'dateTime') ctx.report(p, 'dateTime column', 'dateTime became a date column: the time of day is not carried', 'review');
        return;
      }
      return unconverted(ctx, p, 'type', `the column type ${init ? init.getText(ctx.sf) : '?'} has no Cobalt Grid dataType.`);
    }
    case 'valueOptions':
      return convertValueOptions(ctx, p, init);
    case 'valueGetter': {
      if (!isFn(init)) return unconverted(ctx, p, name, 'valueGetter is not an inline function, so its signature cannot be checked.');
      if (init.parameters.length < 2) {
        if (init.parameters.length === 0) return;
        return unconverted(ctx, p, name, 'valueGetter takes one parameter: a v5 params object needs rewriting by hand, and a v6 value is not available on the row.');
      }
      const first = init.parameters[0];
      if (!ts.isIdentifier(first.name) || identifierIsUsed(init, first.name.text)) {
        return unconverted(ctx, p, name, 'valueGetter reads its value parameter, which Cobalt Grid does not pass: read it from the row.');
      }
      if (init.parameters.length > 2) return unconverted(ctx, p, name, 'valueGetter takes a column parameter, which has no equivalent.');
      const row = init.parameters[1];
      ctx.add(first.getStart(ctx.sf), row.end, `{ data: ${row.name.getText(ctx.sf)} }`);
      return;
    }
    case 'valueFormatter': {
      if (!isFn(init)) return unconverted(ctx, p, name, 'valueFormatter is not an inline function, so its signature cannot be checked.');
      if (looksLikeV5Params(init)) return unconverted(ctx, p, name, 'valueFormatter reads a v5 params object: rewrite it as (value, row).');
      if (init.parameters.length > 2) return unconverted(ctx, p, name, 'valueFormatter takes a third parameter that has no equivalent.');
      applyRewrite(ctx, p, name, rewriteRowParam(ctx, init, 1));
      return;
    }
    case 'sortComparator': {
      if (!isFn(init)) return unconverted(ctx, p, name, 'sortComparator is not an inline function, so its signature cannot be checked.');
      if (init.parameters.length > 2) return unconverted(ctx, p, name, 'sortComparator reads row parameters, which are not passed on.');
      renameKey(ctx, p, 'comparator');
      return;
    }
    case 'renderCell': {
      const r = rewriteParamsObject(ctx, init, muiRendererSpec);
      if (r.ok) renameKey(ctx, p, 'cellRenderer');
      else unconverted(ctx, p, name, `${r.reason}.`);
      return;
    }
    default: {
      const hint =
        name === 'getActions' || name === 'renderEditCell' || name === 'renderHeader'
          ? 'write it by hand against the Cobalt Grid renderer API'
          : `no Cobalt Grid equivalent is known for the column option ${name}`;
      return unconverted(ctx, p, name, `${hint}.`);
    }
  }
}

function convertValueOptions(ctx: Ctx, p: Prop, init: ts.Expression | undefined): void {
  if (!init || !ts.isArrayLiteralExpression(init)) {
    return unconverted(ctx, p, 'valueOptions', 'valueOptions is not an array literal, so its options cannot be converted.');
  }
  const edits: Array<[ts.Node, string]> = [];
  for (const el of init.elements) {
    const s = stringValue(el);
    if (s !== undefined) edits.push([el, `{ value: ${quote(s)}, label: ${quote(s)} }`]);
    else if (ts.isNumericLiteral(el)) edits.push([el, `{ value: ${el.text}, label: ${quote(el.text)} }`]);
    else if (ts.isObjectLiteralExpression(el) && el.properties.every((q) => ['value', 'label'].includes(propName(q) ?? ''))) continue;
    else return unconverted(ctx, p, 'valueOptions', 'an option is not a string, a number or a { value, label } literal.');
  }
  for (const [n, t] of edits) ctx.replaceNode(n, t);
  renameKey(ctx, p, 'options');
}

/** Converts a single column object literal found outside an array, such as `const c: ColDef = {...}`. */
export function convertSingleColumn(ctx: Ctx, obj: ts.ObjectLiteralExpression, platform: Platform, counter: Counter): void {
  convertLeaf(ctx, obj, platform, {}, counter, undefined);
}
