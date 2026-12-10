import ts from 'typescript';
import { type Ctx, MARK } from './context.js';

const REACT = '@cobalt-grid/react';
const CORE = '@cobalt-grid/core';

const AG_SPECIFIERS: Record<string, [string, string]> = {
  AgGridReact: ['CobaltGrid', REACT],
  AgGridReactProps: ['CobaltGridProps', REACT],
  ColDef: ['CobaltGridColumn', REACT],
  ColGroupDef: ['CobaltGridColumn', REACT],
  GridApi: ['CobaltGridApi', REACT],
};

const MUI_SPECIFIERS: Record<string, [string, string]> = {
  DataGrid: ['CobaltGrid', REACT],
  DataGridPro: ['CobaltGrid', REACT],
  DataGridPremium: ['CobaltGrid', REACT],
  GridColDef: ['CobaltGridColumn', REACT],
  GridRenderCellParams: ['CellRendererParams', REACT],
  GridRowId: ['RowId', CORE],
};

export const isAgModule = (m: string): boolean => /^ag-grid-(react|community|enterprise)(\/|$)/.test(m);
export const isMuiModule =(m: string): boolean => /^@mui\/x-data-grid(-pro|-premium)?$/.test(m);

export interface ImportInfo {
  /** Local names of the grid component (AgGridReact, DataGrid, ...) mapped to their platform. */
  grid: Map<string, 'ag' | 'mui'>;
  /** Local names of column definition types. */
  columnTypes: Map<string, 'ag' | 'mui'>;
  /** Local names of the AG Grid GridApi type. */
  gridApi: Set<string>;
  /** Local name to new name, for specifiers imported without an alias. */
  renames: Map<string, string>;
  decls: ts.ImportDeclaration[];
}

export function collectImports(ctx: Ctx): ImportInfo {
  const info: ImportInfo = { grid: new Map(), columnTypes: new Map(), gridApi: new Set(), renames: new Map(), decls: [] };
  for (const st of ctx.sf.statements) {
    if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier)) continue;
    const mod = st.moduleSpecifier.text;
    const ag = isAgModule(mod);
    const mui = isMuiModule(mod);
    if (!ag && !mui) continue;
    info.decls.push(st);
    if (ag) ctx.hasAg = true;
    if (mui) ctx.hasMui = true;
    const bindings = st.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    const table = ag ? AG_SPECIFIERS : MUI_SPECIFIERS;
    for (const el of bindings.elements) {
      const imported = (el.propertyName ?? el.name).text;
      const local = el.name.text;
      const target = table[imported];
      if (!target) continue;
      if (target[0] === 'CobaltGrid') info.grid.set(local, ag ? 'ag' : 'mui');
      if (target[0] === 'CobaltGridColumn') info.columnTypes.set(local, ag ? 'ag' : 'mui');
      if (imported === 'GridApi' && ag) info.gridApi.add(local);
      if (!el.propertyName && local !== target[0]) info.renames.set(local, target[0]);
    }
  }
  return info;
}

interface Mapped {
  name: string;
  alias?: string;
  typeOnly: boolean;
  module: string;
}

function referencedOutsideEdits(ctx: Ctx, local: string, skipDecls: ts.ImportDeclaration[]): boolean {
  const ranges = ctx.edits.filter((e) => e.end > e.start);
  let found = false;
  const walk = (n: ts.Node): void => {
    if (found) return;
    if (skipDecls.includes(n as ts.ImportDeclaration)) return;
    if (ts.isIdentifier(n) && n.text === local) {
      const pos = n.getStart(ctx.sf);
      const parent = n.parent;
      const isName = (ts.isPropertyAccessExpression(parent) && parent.name === n) || (ts.isPropertyAssignment(parent) && parent.name === n);
      if (!isName && !ranges.some((r) => pos >= r.start && pos < r.end)) found = true;
    }
    ts.forEachChild(n, walk);
  };
  walk(ctx.sf);
  return found;
}

export function finishImports(ctx: Ctx, info: ImportInfo): void {
  if (!info.decls.length) return;
  const eol = ctx.text.includes('\r\n') ? '\r\n' : '\n';
  const mapped: Mapped[] = [];
  const seen = new Set<string>();
  const existing = new Set<string>();
  for (const st of ctx.sf.statements) {
    if (ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier) && [REACT, CORE].includes(st.moduleSpecifier.text)) {
      const nb = st.importClause?.namedBindings;
      if (nb && ts.isNamedImports(nb)) for (const e of nb.elements) existing.add(e.name.text);
    }
  }
  let styleDone = ctx.text.includes('@cobalt-grid/react/styles.css');

  const retained = new Map<ts.ImportDeclaration, string>();
  const handled = new Set<ts.ImportDeclaration>();
  for (const decl of info.decls) {
    const mod = (decl.moduleSpecifier as ts.StringLiteral).text;
    const clause = decl.importClause;
    if (!clause) {
      handled.add(decl);
      if (/\.css$/.test(mod)) {
        if (!styleDone) {
          const lit = decl.moduleSpecifier;
          ctx.add(lit.getStart(ctx.sf) + 1, lit.end - 1, '@cobalt-grid/react/styles.css');
          ctx.report(decl, 'AG Grid styles', 'the AG Grid stylesheet became the Cobalt Grid stylesheet: pick a theme with the theme prop', 'review');
          styleDone = true;
        } else removeStatement(ctx, decl);
      } else {
        removeStatement(ctx, decl);
        ctx.report(decl, mod, 'this side-effect import was removed: Cobalt Grid needs no module or licence registration', 'review');
      }
      continue;
    }
    const table = isAgModule(mod) ? AG_SPECIFIERS : MUI_SPECIFIERS;
    const keep: string[] = [];
    const bindings = clause.namedBindings;
    const unmappedNames: string[] = [];
    if (bindings && ts.isNamespaceImport(bindings)) unmappedNames.push(bindings.name.text);
    if (clause.name) unmappedNames.push(clause.name.text);
    if (bindings && ts.isNamedImports(bindings)) {
      for (const el of bindings.elements) {
        const imported = (el.propertyName ?? el.name).text;
        const target = table[imported];
        const typeOnly = clause.isTypeOnly || el.isTypeOnly;
        if (target) {
          const alias = el.propertyName && el.propertyName.text !== el.name.text ? el.name.text : undefined;
          const key = `${target[1]}|${target[0]}|${alias ?? ''}`;
          if (!seen.has(key) && !existing.has(alias ?? target[0])) mapped.push({ name: target[0], alias, typeOnly, module: target[1] });
          seen.add(key);
        } else if (referencedOutsideEdits(ctx, el.name.text, info.decls)) {
          keep.push(`${el.isTypeOnly ? 'type ' : ''}${el.getText(ctx.sf)}`.replace(/^type type /, 'type '));
          unmappedNames.push(imported);
        }
      }
    }
    if (unmappedNames.length) {
      ctx.report(decl, mod, `no Cobalt Grid equivalent for ${unmappedNames.join(', ')}: this import was left in place`);
      const prev = ctx.text.slice(Math.max(0, decl.getFullStart()), decl.getStart(ctx.sf));
      if (!prev.includes(MARK)) ctx.insert(decl.getStart(ctx.sf), `// ${MARK}: no Cobalt Grid equivalent for ${unmappedNames.join(', ')}.${eol}`);
    }
    const defaultPart = clause.name ? clause.name.text : '';
    const nsPart = bindings && ts.isNamespaceImport(bindings) ? `* as ${bindings.name.text}` : '';
    if (keep.length || defaultPart || nsPart) {
      const parts = [defaultPart, nsPart, keep.length ? `{ ${keep.join(', ')} }` : ''].filter(Boolean).join(', ');
      retained.set(decl, `import ${clause.isTypeOnly ? 'type ' : ''}${parts} from ${decl.moduleSpecifier.getText(ctx.sf)};`);
    }
  }

  const real = info.decls.filter((d) => d.importClause && !handled.has(d));
  const byModule = new Map<string, Mapped[]>();
  for (const m of mapped) byModule.set(m.module, [...(byModule.get(m.module) ?? []), m]);
  const lines: string[] = [];
  for (const [module, specs] of byModule) {
    const allType = specs.every((s) => s.typeOnly);
    const body = specs.map((s) => `${!allType && s.typeOnly ? 'type ' : ''}${s.alias ? `${s.name} as ${s.alias}` : s.name}`);
    lines.push(`import ${allType ? 'type ' : ''}{ ${body.join(', ')} } from '${module}';`);
  }
  real.forEach((decl, i) => {
    const text = [...(i === 0 ? lines : []), ...(retained.has(decl) ? [retained.get(decl)!] : [])].join(eol);
    const kept = retained.has(decl) && retained.get(decl) === decl.getText(ctx.sf);
    if (kept && i !== 0) return;
    if (text === '') removeStatement(ctx, decl);
    else ctx.add(decl.getStart(ctx.sf), decl.end, text);
  });
}

function removeStatement(ctx: Ctx, st: ts.Statement): void {
  const text = ctx.text;
  const start = st.getStart(ctx.sf);
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const after = /^[ \t]*\r?\n/.exec(text.slice(st.end));
  if (/^\s*$/.test(text.slice(lineStart, start)) && after) ctx.add(lineStart, st.end + after[0].length, '');
  else ctx.add(start, st.end, '');
}
