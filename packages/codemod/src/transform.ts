import ts from 'typescript';
import { applyEdits, Ctx, EditConflictError, type Finding, type Platform, unwrap } from './context.js';
import { convertColumns, convertSingleColumn } from './columns.js';
import { collectApiNames, convertApiCall } from './calls.js';
import { collectImports, finishImports, type ImportInfo } from './imports.js';
import { convertGridElement, flagLaterColumns, resolveArray } from './jsx.js';
import { flagOtherModuleUses } from './other-uses.js';

export interface TransformResult {
  output: string;
  changed: boolean;
  findings: Finding[];
}

const DROP_EXTRA_ARGS = new Set(['CobaltGridColumn', 'CellRendererParams', 'CobaltGridApi', 'CobaltGridProps']);

function scriptKind(file: string): ts.ScriptKind {
  if (/\.tsx$/.test(file)) return ts.ScriptKind.TSX;
  if (/\.(jsx|js|mjs|cjs)$/.test(file)) return ts.ScriptKind.JSX;
  return ts.ScriptKind.TS;
}

function visit(node: ts.Node, fn: (n: ts.Node) => void): void {
  fn(node);
  ts.forEachChild(node, (c) => visit(c, fn));
}

function isReference(id: ts.Identifier): boolean {
  const p = id.parent;
  if (!p) return false;
  if (ts.isImportSpecifier(p) || ts.isImportClause(p) || ts.isNamespaceImport(p) || ts.isExportSpecifier(p)) return false;
  if (ts.isPropertyAccessExpression(p) && p.name === id) return false;
  if (ts.isQualifiedName(p) && p.right === id) return false;
  if ((ts.isPropertyAssignment(p) || ts.isPropertyDeclaration(p) || ts.isPropertySignature(p) || ts.isMethodDeclaration(p) || ts.isMethodSignature(p) || ts.isEnumMember(p)) && p.name === id) return false;
  if (ts.isBindingElement(p) && p.propertyName === id) return false;
  if (ts.isShorthandPropertyAssignment(p)) return false;
  if (ts.isJsxAttribute(p)) return false;
  return true;
}

function typeIsColumnArray(type: ts.TypeNode | undefined, info: ImportInfo): Platform | undefined {
  if (!type) return undefined;
  let found: Platform | undefined;
  visit(type, (n) => {
    if (ts.isTypeReferenceNode(n) && ts.isIdentifier(n.typeName)) {
      const p = info.columnTypes.get(n.typeName.text);
      if (p) found = p;
    }
  });
  return found;
}

function isArrayType(type: ts.TypeNode): boolean {
  return ts.isArrayTypeNode(type) || (ts.isTypeReferenceNode(type) && type.typeName.getText() === 'Array') || ts.isParenthesizedTypeNode(type) || ts.isUnionTypeNode(type);
}

function convertAnnotated(ctx: Ctx, info: ImportInfo, converted: Set<ts.ArrayLiteralExpression>): void {
  const counter = { n: 0 };
  const handleArray = (arr: ts.ArrayLiteralExpression | undefined, platform: Platform): void => {
    if (!arr || converted.has(arr)) return;
    converted.add(arr);
    convertColumns(ctx, arr, platform, {}, counter);
  };
  visit(ctx.sf, (n) => {
    if (ts.isVariableDeclaration(n) || ts.isPropertyDeclaration(n)) {
      const platform = typeIsColumnArray(n.type, info);
      if (platform && n.type && n.initializer) {
        if (isArrayType(n.type)) {
          handleArray(resolveArray(ctx.sf, n.initializer), platform);
          if (ts.isIdentifier(n.name)) flagLaterColumns(ctx, n.name);
        }
        else if (ts.isObjectLiteralExpression(unwrap(n.initializer))) convertSingleColumn(ctx, unwrap(n.initializer) as ts.ObjectLiteralExpression, platform, counter);
      }
    }
    if (ts.isCallExpression(n) && n.typeArguments?.length && n.arguments[0]) {
      const platform = typeIsColumnArray(n.typeArguments[0], info);
      if (platform && isArrayType(n.typeArguments[0])) handleArray(resolveArray(ctx.sf, n.arguments[0]), platform);
    }
    if (ts.isAsExpression(n) || ts.isSatisfiesExpression(n)) {
      const platform = typeIsColumnArray(n.type, info);
      if (platform && isArrayType(n.type) && ts.isArrayLiteralExpression(n.expression)) handleArray(n.expression, platform);
    }
  });
}

export function transformSource(source: string, file: string): TransformResult {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, scriptKind(file));
  const ctx = new Ctx(file, sf);
  const info = collectImports(ctx);
  if (!info.decls.length) {
    if (!/ag-grid|@mui\/x-data-grid/.test(source)) return { output: source, changed: false, findings: [] };
    flagOtherModuleUses(ctx);
    if (!ctx.edits.length) return { output: source, changed: false, findings: [] };
    const output = applyEdits(source, ctx.edits);
    return { output, changed: output !== source, findings: ctx.findings };
  }
  const parseErrors = (sf as unknown as { parseDiagnostics?: ts.Diagnostic[] }).parseDiagnostics ?? [];
  if (parseErrors.length) {
    const pos = parseErrors[0].start ?? 0;
    const { line, character } = sf.getLineAndCharacterOfPosition(pos);
    return {
      output: source,
      changed: false,
      findings: [{ file, line: line + 1, column: character + 1, level: 'unconverted', construct: 'file', reason: 'the file has syntax errors, so it was not changed' }],
    };
  }

  const converted = new Set<ts.ArrayLiteralExpression>();
  const apiNames = collectApiNames(ctx, info);

  // Pass 1: grid elements, then annotated column lists. These run before the general walk
  // so that every commented-out node is known when the walk decides what to skip.
  visit(sf, (n) => {
    if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && ts.isIdentifier(n.tagName)) {
      const platform = info.grid.get(n.tagName.text);
      if (platform) convertGridElement(ctx, n, platform, converted);
    }
  });
  convertAnnotated(ctx, info, converted);

  // Pass 2: references, type arguments and API calls.
  const walk = (n: ts.Node): void => {
    if (ctx.skip.has(n)) return;
    if (ts.isIdentifier(n)) {
      const to = info.renames.get(n.text);
      if (to === 'CobaltGrid' && n.parent && ts.isTypeReferenceNode(n.parent) && n.parent.typeName === n) {
        // The component is a value. A type argument such as useRef<AgGridReact> has no Cobalt Grid equivalent.
        ctx.todoBefore(n, n.text, 'a grid component used as a type has no Cobalt Grid equivalent: use apiRef, whose current value is the API');
        ctx.replaceNode(n, 'unknown');
      } else if (to && isReference(n)) ctx.replaceNode(n, to);
    } else if (ts.isTypeReferenceNode(n) && ts.isIdentifier(n.typeName) && n.typeArguments && n.typeArguments.length > 1) {
      const to = info.renames.get(n.typeName.text);
      if (to && DROP_EXTRA_ARGS.has(to)) ctx.add(n.typeArguments[0].end, n.typeArguments[n.typeArguments.length - 1].end, '');
    } else if (ts.isCallExpression(n)) {
      convertApiCall(ctx, n, apiNames);
    } else if (ts.isPropertyAccessExpression(n) && n.name.text === 'api') {
      const base = ts.isNonNullExpression(n.expression) ? n.expression.expression : n.expression;
      if (ts.isPropertyAccessExpression(base) && base.name.text === 'current' && ts.isIdentifier(base.expression) && apiNames.componentRefs.has(base.expression.text)) {
        ctx.todoBefore(n, 'AgGridReact ref', 'the ref to the grid component has no Cobalt Grid equivalent: use apiRef, whose current value is the API');
      } else if (ts.isIdentifier(base) && apiNames.eventParams.has(base.text) && ctx.hasAg) {
        ctx.todoBefore(n, `${base.text}.api`, 'this handler receives an AG Grid event: port it to the Cobalt Grid callback and its API by hand');
      }
    } else if (ts.isJsxAttribute(n) && n.name.getText() === 'className') {
      const init = n.initializer;
      if (init && ts.isStringLiteral(init) && init.text.includes('ag-theme-')) {
        ctx.report(n, 'theme class', 'an AG Grid theme class has no effect on Cobalt Grid: use the theme prop on CobaltGrid', 'review');
      }
    }
    if (ctx.skip.has(n)) return;
    ts.forEachChild(n, walk);
  };
  walk(sf);

  flagOtherModuleUses(ctx);
  finishImports(ctx, info);

  let output: string;
  try {
    output = applyEdits(source, ctx.edits);
  } catch (e) {
    if (!(e instanceof EditConflictError)) throw e;
    return {
      output: source,
      changed: false,
      findings: [{ file, line: 1, column: 1, level: 'unconverted', construct: 'file', reason: `the file was not changed because two rewrites collided (${e.message})` }],
    };
  }
  ctx.findings.sort((a, b) => a.line - b.line || a.column - b.column);
  return { output, changed: output !== source, findings: ctx.findings };
}
