import ts from 'typescript';
import { type Ctx, boolValue, propName, quote, stringValue, unwrap } from './context.js';
import type { ImportInfo } from './imports.js';

export interface ApiNames {
  /** Identifiers that hold a grid API. */
  direct: Set<string>;
  /** Identifiers that hold a ref to a grid API (`name.current`). */
  refs: Set<string>;
  /** Identifiers that hold a ref to the AgGridReact component (`name.current.api`). */
  componentRefs: Set<string>;
  /** Parameters typed as an AG Grid event or params object, whose `.api` has no Cobalt Grid form. */
  eventParams: Set<string>;
  /** Names of an onGridReady event parameter: `name.api` becomes the bare API once the handler is rewritten. */
  readyParams: Set<string>;
}

function mentions(node: ts.Node | undefined, names: Set<string>): boolean {
  if (!node) return false;
  let hit = false;
  const walk = (n: ts.Node): void => {
    if (ts.isTypeReferenceNode(n) && ts.isIdentifier(n.typeName) && names.has(n.typeName.text)) hit = true;
    ts.forEachChild(n, walk);
  };
  walk(node);
  return hit;
}

export function collectApiNames(ctx: Ctx, info: ImportInfo): ApiNames {
  const out: ApiNames = { direct: new Set(), refs: new Set(), componentRefs: new Set(), eventParams: new Set(), readyParams: new Set() };
  const gridNames = new Set([...info.grid].filter(([, p]) => p === 'ag').map(([n]) => n));
  const walk = (n: ts.Node): void => {
    if (ts.isParameter(n) && ts.isIdentifier(n.name) && n.type && ts.isTypeReferenceNode(n.type) && /(Event|Params)$/.test(n.type.typeName.getText(ctx.sf))) {
      out.eventParams.add(n.name.text);
    }
    if (ts.isVariableDeclaration(n) || ts.isParameter(n) || ts.isPropertyDeclaration(n)) {
      const name = n.name;
      const init = 'initializer' in n ? n.initializer : undefined;
      const typeArgs = init && ts.isCallExpression(init) ? init.typeArguments : undefined;
      const apiTyped = mentions(n.type, info.gridApi) || (typeArgs?.some((t) => mentions(t, info.gridApi)) ?? false);
      const compTyped = typeArgs?.some((t) => mentions(t, gridNames)) ?? false;
      const callee = init && ts.isCallExpression(init) ? init.expression.getText(ctx.sf) : '';
      if (ts.isIdentifier(name)) {
        if (apiTyped) (callee === 'useRef' ? out.refs : out.direct).add(name.text);
        if (compTyped && callee === 'useRef') out.componentRefs.add(name.text);
      } else if (ts.isArrayBindingPattern(name) && apiTyped) {
        const first = name.elements[0];
        if (first && ts.isBindingElement(first) && ts.isIdentifier(first.name)) out.direct.add(first.name.text);
      }
    }
    if (ts.isJsxAttribute(n) && n.name.getText() === 'onGridReady' && n.initializer && ts.isJsxExpression(n.initializer)) {
      const fn = n.initializer.expression;
      const p = fn && (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) ? fn.parameters[0] : undefined;
      if (p && ts.isObjectBindingPattern(p.name)) {
        for (const el of p.name.elements) {
          if ((el.propertyName ?? el.name).getText(ctx.sf) === 'api' && ts.isIdentifier(el.name)) out.direct.add(el.name.text);
        }
      } else if (p && ts.isIdentifier(p.name)) {
        out.direct.add('api');
        out.readyParams.add(p.name.text);
      }
    }
    ts.forEachChild(n, walk);
  };
  walk(ctx.sf);
  return out;
}

function receiverKind(e: ts.Expression, names: ApiNames): boolean {
  const base = ts.isNonNullExpression(e) ? e.expression : e;
  if (ts.isIdentifier(base)) return names.direct.has(base.text);
  if (ts.isPropertyAccessExpression(base) && base.name.text === 'api' && ts.isIdentifier(base.expression) && names.readyParams.has(base.expression.text)) return true;
  if (ts.isPropertyAccessExpression(base) && base.name.text === 'current') {
    const obj = base.expression;
    return ts.isIdentifier(obj) && names.refs.has(obj.text);
  }
  return false;
}

export function convertApiCall(ctx: Ctx, call: ts.CallExpression, names: ApiNames): void {
  const access = call.expression;
  if (!ts.isPropertyAccessExpression(access) || !receiverKind(access.expression, names)) return;
  const method = access.name.text;
  const args = call.arguments;
  const rename = (to: string): void => ctx.replaceNode(access.name, to);
  const no = (reason: string): void => ctx.todoBefore(call, `api.${method}`, reason);
  const recv = ts.isPropertyAccessExpression(access.expression) && access.expression.name.text === 'api' && ts.isIdentifier(access.expression.expression) && names.readyParams.has(access.expression.expression.text) ? 'api' : access.expression.getText(ctx.sf);

  switch (method) {
    case 'applyTransaction': {
      const a = args[0] ? unwrap(args[0]) : undefined;
      if (args.length === 1 && a && ts.isObjectLiteralExpression(a) && a.properties.every((p) => ts.isPropertyAssignment(p) && ['add', 'update', 'addIndex'].includes(propName(p) ?? ''))) {
        return rename('engine.applyTransaction');
      }
      return no('applyTransaction is converted only for an object literal with add, update and addIndex: Cobalt Grid remove takes row ids, not row data');
    }
    case 'exportDataAsCsv':
    case 'exportDataAsExcel': {
      const fmt = method === 'exportDataAsCsv' ? 'csv' : 'xlsx';
      if (args.length === 0) {
        rename('exportAs');
        ctx.insert(args.pos, quote(fmt));
        return;
      }
      const a = unwrap(args[0]);
      if (args.length === 1 && ts.isObjectLiteralExpression(a) && a.properties.length === 1 && propName(a.properties[0]) === 'fileName' && ts.isPropertyAssignment(a.properties[0])) {
        rename('exportAs');
        ctx.replaceNode(args[0], `${quote(fmt)}, ${a.properties[0].initializer.getText(ctx.sf)}`);
        return;
      }
      return no('export options other than fileName have no Cobalt Grid equivalent');
    }
    case 'autoSizeColumns':
      if (args.length <= 1) return;
      return no('the skipHeader argument has no Cobalt Grid equivalent');
    case 'autoSizeAllColumns':
      if (args.length === 0) return rename('autoSizeColumns');
      return no('the skipHeader argument has no Cobalt Grid equivalent');
    case 'ensureIndexVisible': {
      if (args.length === 1) return rename('scrollToRow');
      if (args.length === 2 && stringValue(args[1]) === 'top') {
        rename('scrollToRow');
        ctx.replaceNode(args[1], "'start'");
        return;
      }
      return no('only the top position maps to scrollToRow');
    }
    case 'setRowData':
      if (args.length === 1) return rename('engine.setRows');
      return no('setRowData takes one argument');
    case 'setQuickFilter':
      if (args.length === 1) return rename('engine.setQuickSearch');
      return no('setQuickFilter takes one argument');
    case 'setGridOption': {
      const key = stringValue(args[0]);
      const to = key === 'rowData' ? 'engine.setRows' : key === 'quickFilterText' ? 'engine.setQuickSearch' : undefined;
      if (to && args.length === 2) {
        rename(to);
        ctx.add(args[0].getStart(ctx.sf), args[1].getStart(ctx.sf), '');
        return;
      }
      return no(`the option ${args[0] ? args[0].getText(ctx.sf) : '?'} has no Cobalt Grid equivalent as a runtime call`);
    }
    case 'setColumnVisible': {
      if (args.length !== 2) return no('setColumnVisible takes a column and a flag');
      rename('engine.setColumnHidden');
      const b = boolValue(args[1]);
      ctx.replaceNode(args[1], b === undefined ? `!(${args[1].getText(ctx.sf)})` : String(!b));
      return;
    }
    case 'setColumnPinned': {
      const p = args[1];
      if (args.length === 2 && (p.kind === ts.SyntaxKind.NullKeyword || ['left', 'right'].includes(stringValue(p) ?? ''))) return rename('engine.setColumnPinned');
      return no('the pinned position is not "left", "right" or null');
    }
    case 'selectAll':
    case 'deselectAll':
      if (args.length === 0) {
        rename('engine.selectAllRows');
        ctx.insert(args.pos, method === 'selectAll' ? 'true' : 'false');
        return;
      }
      return no(`${method} takes no arguments in the supported form`);
    case 'getSelectedRows':
      if (args.length === 0 && !/[(]/.test(recv)) {
        ctx.replaceNode(
          call,
          `[...${recv}.state.selectedRowIds].flatMap((id) => { const row = ${recv}.engine.getRowById(id); return row ? [row.data] : []; })`,
        );
        ctx.skip.add(call);
        return;
      }
      return no('getSelectedRows could not be rewritten for this receiver');
    default:
      return no(`no Cobalt Grid equivalent is known for the API call ${method}`);
  }
}
