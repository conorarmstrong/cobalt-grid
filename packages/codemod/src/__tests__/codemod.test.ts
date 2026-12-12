// @vitest-environment node
import { afterAll, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { runCodemod, transformSource, unifiedDiff, formatReportMarkdown, formatReportJson } from '../index';
import { applyEdits } from '../context';

const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.resolve(here, '../../../..');
const fixture = (name: string): string => readFileSync(path.join(here, 'fixtures', name), 'utf8');
const snapshot = (name: string): string => path.join(here, 'fixtures', name);

const scratch: string[] = [];
afterAll(() => scratch.forEach((d) => rmSync(d, { recursive: true, force: true })));

/** Type-checks a converted source against the real Cobalt Grid types. */
function typeErrors(source: string): string[] {
  const dir = mkdtempSync(path.join(root, 'packages/codemod/.typecheck-'));
  scratch.push(dir);
  const file = path.join(dir, 'converted.tsx');
  writeFileSync(file, source);
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
    baseUrl: root,
    paths: {
      '@cobalt-grid/react': ['packages/react/src/index.ts'],
      '@cobalt-grid/core': ['packages/core/src/index.ts'],
    },
    types: [],
  };
  const program = ts.createProgram([file], options);
  return ts
    .getPreEmitDiagnostics(program)
    .filter((d) => d.file && path.resolve(d.file.fileName).startsWith(dir))
    .map((d) => `${d.file!.getLineAndCharacterOfPosition(d.start ?? 0).line + 1}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`);
}

describe('AG Grid fixture project', () => {
  const input = fixture('ag-grid/trades.in.txt');
  const result = transformSource(input, 'trades.tsx');

  it('matches the expected output', async () => {
    await expect(result.output).toMatchFileSnapshot(snapshot('ag-grid/trades.out.txt'));
  });

  it('type-checks against the Cobalt Grid types', () => {
    expect(typeErrors(result.output)).toEqual([]);
  });

  it('rewrites imports, JSX and columns', () => {
    const out = result.output;
    expect(out).toContain("import { CobaltGrid, type CobaltGridColumn, type CobaltGridApi } from '@cobalt-grid/react';");
    expect(out).toContain("import '@cobalt-grid/react/styles.css';");
    expect(out).not.toContain('ag-grid');
    expect(out).toContain('<CobaltGrid<Trade>');
    expect(out).toContain('columns={columnDefs}');
    expect(out).toContain('pagination={{ enabled: true, pageSize: 50 }}');
    expect(out).toContain("filterable: true, filterType: 'number'");
    expect(out).toContain("groupHeader: 'Position'");
    expect(out).toContain("dataType: 'number', align: 'right'");
    expect(out).toContain('api?.exportAs(\'csv\', \'trades.csv\')');
    expect(out).toContain('api.engine.setColumnHidden(\'qty\', true)');
  });

  it('reports no unconverted sites and leaves no TODO', () => {
    expect(result.findings.filter((f) => f.level === 'unconverted')).toEqual([]);
    expect(result.output).not.toContain('TODO(cobalt-grid-codemod)');
  });

  it('reports the theme wrapper class for review', () => {
    expect(result.findings.some((f) => f.level === 'review' && f.construct === 'theme class')).toBe(true);
  });

  it('keeps untouched lines byte for byte', () => {
    const before = input.split('\n');
    const after = new Set(result.output.split('\n'));
    for (const line of ['interface Trade {', '  id: string;', '  const apiRef = useRef<CobaltGridApi<Trade> | null>(null);', '      <button onClick={exportIt}>Export</button>']) {
      expect(after.has(line)).toBe(true);
    }
    expect(before.filter((l) => l.startsWith('  id:') || l.startsWith('  symbol:')).every((l) => after.has(l))).toBe(true);
  });

  it('is idempotent', () => {
    const again = transformSource(result.output, 'trades.tsx');
    expect(again.changed).toBe(false);
    expect(again.output).toBe(result.output);
  });
});

describe('AG Grid unconvertible cases', () => {
  const input = fixture('ag-grid/unconvertible.in.txt');
  const result = transformSource(input, 'unconvertible.tsx');

  it('matches the expected output', async () => {
    await expect(result.output).toMatchFileSnapshot(snapshot('ag-grid/unconvertible.out.txt'));
  });

  const lineOf = (needle: string): number => input.split('\n').findIndex((l) => l.includes(needle)) + 1;

  it('reports every unconverted site with its file, line and reason', () => {
    const un = result.findings.filter((f) => f.level === 'unconverted');
    const byConstruct = new Map(un.map((f) => [f.construct, f]));
    for (const [construct, needle] of [
      ['filterParams', 'filterParams'],
      ['rowGroup', 'rowGroup'],
      ['cellEditor', 'cellEditor'],
      ['valueSetter', 'valueSetter'],
      ['defaultColDef', 'defaultColDef'],
      ['animateRows', 'animateRows'],
      ['onCellValueChanged', 'onCellValueChanged'],
      ['localeText', 'localeText'],
      ['onGridReady', 'onGridReady={onReady}'],
    ] as const) {
      const f = byConstruct.get(construct);
      expect(f, construct).toBeDefined();
      expect(f!.file).toBe('unconvertible.tsx');
      expect(f!.line).toBe(lineOf(needle));
      expect(f!.reason.length).toBeGreaterThan(10);
    }
  });

  it('inserts a TODO comment at each site and keeps the original code in it', () => {
    const todos = result.output.split('TODO(cobalt-grid-codemod)').length - 1;
    expect(todos).toBeGreaterThanOrEqual(result.findings.filter((f) => f.level === 'unconverted').length - 1);
    expect(result.output).toContain("Original: filterParams: { buttons: ['reset'] }");
    expect(result.output).toContain('Original: defaultColDef={{ sortable: true }}');
  });

  it('leaves imports it cannot map and reports them', () => {
    expect(result.output).toContain("import { ModuleRegistry } from 'ag-grid-community';");
    expect(result.findings.some((f) => f.construct === 'ag-grid-community' && f.reason.includes('ModuleRegistry'))).toBe(true);
    expect(result.output).not.toContain("import 'ag-grid-enterprise'");
  });

  it('reports an api read from an AG Grid event parameter', () => {
    expect(result.findings.some((f) => f.construct === 'e.api')).toBe(true);
  });

  it('reports a generated key for review', () => {
    expect(result.findings.some((f) => f.level === 'review' && f.construct === 'column key')).toBe(true);
  });
});

describe('MUI DataGrid fixture project', () => {
  const input = fixture('mui/tickets.in.txt');
  const result = transformSource(input, 'tickets.tsx');

  it('matches the expected output', async () => {
    await expect(result.output).toMatchFileSnapshot(snapshot('mui/tickets.out.txt'));
  });

  it('type-checks against the Cobalt Grid types', () => {
    expect(typeErrors(result.output)).toEqual([]);
  });

  it('rewrites imports, JSX and columns', () => {
    const out = result.output;
    expect(out).toContain("import { CobaltGrid, type CobaltGridColumn, type CellRendererParams } from '@cobalt-grid/react';");
    expect(out).toContain("import type { RowId } from '@cobalt-grid/core';");
    expect(out).not.toContain('@mui');
    expect(out).toContain('<CobaltGrid');
    expect(out).toContain('enableRowSelection');
    expect(out).toContain('showStatusBar={false}');
    expect(out).toContain("sortModel={[{ colKey: 'hours', direction: 'desc' }]}");
    expect(out).toContain('pagination={{ enabled: true, pageIndex: 0, pageSize: 25 }}');
    expect(out).toContain("options: [{ value: 'Open', label: 'Open' }");
    expect(out).toContain('hidden: true');
    expect(out).toContain("pinned: 'left'");
    expect(out).toContain('valueGetter: ({ data: row }) =>');
    expect(out).toContain('onRowClicked={({ data: row }) =>');
    expect(out).not.toContain('columnVisibilityModel');
  });

  it('has nothing unconverted', () => {
    expect(result.findings.filter((f) => f.level === 'unconverted')).toEqual([]);
  });

  it('is idempotent', () => {
    expect(transformSource(result.output, 'tickets.tsx').changed).toBe(false);
  });
});

describe('MUI DataGrid unconvertible cases', () => {
  const input = fixture('mui/unconvertible.in.txt');
  const result = transformSource(input, 'unconvertible.tsx');

  it('matches the expected output', async () => {
    await expect(result.output).toMatchFileSnapshot(snapshot('mui/unconvertible.out.txt'));
  });

  it('reports each site with line numbers', () => {
    const un = result.findings.filter((f) => f.level === 'unconverted');
    const lines = input.split('\n');
    for (const construct of ['renderEditCell', 'headerAlign', 'type', 'getActions', 'valueGetter', 'slots', 'filterModel', 'processRowUpdate', 'sx']) {
      const f = un.find((x) => x.construct === construct);
      expect(f, construct).toBeDefined();
      expect(lines[f!.line - 1]).toContain(construct);
    }
  });

  it('drops an import only when the sole use sits inside a TODO comment that keeps it', () => {
    expect(result.output).not.toContain('@mui/x-data-grid');
    expect(result.output).toContain('Original: slots={{ toolbar: GridToolbar }}');
  });
});

describe('small cases', () => {
  const wrap = (cols: string, props = ''): string =>
    `import { AgGridReact } from 'ag-grid-react';\nexport const A = () => <AgGridReact columnDefs={[${cols}]} rowData={[]} ${props}/>;\n`;

  it('does not touch files with no grid imports', () => {
    const src = "import x from 'y';\nexport const a = { field: 'a' };\n";
    expect(transformSource(src, 'a.ts')).toEqual({ output: src, changed: false, findings: [] });
  });

  it('converts or flags API calls made through the onGridReady event parameter', () => {
    const r = transformSource(wrap('', 'onGridReady={(e) => { e.api.exportDataAsCsv(); e.api.sizeColumnsToFit(); }} '), 'ready.tsx');
    expect(r.output).toContain("onGridReady={(api) => { api.exportAs('csv');");
    expect(r.output).toContain('TODO(cobalt-grid-codemod)');
    expect(r.findings.some((f) => f.construct === 'api.sizeColumnsToFit')).toBe(true);
  });

  it('reports re-exports and require calls of grid modules instead of skipping them silently', () => {
    const src = "export type { ColDef } from 'ag-grid-community';\nexport * from '@mui/x-data-grid';\nconst g = require('ag-grid-react');\nconst h = import('ag-grid-enterprise');\n";
    const r = transformSource(src, 'reexport.ts');
    expect(r.findings.filter((f) => f.level === 'unconverted').map((f) => f.line)).toEqual([1, 2, 3, 4]);
    expect(r.output.match(/TODO\(cobalt-grid-codemod\)/g)).toHaveLength(4);
    expect(transformSource(r.output, 'reexport.ts').changed).toBe(false);
  });

  it('skips a file with syntax errors and says so', () => {
    const r = transformSource("import { AgGridReact } from 'ag-grid-react';\nconst = ;\n", 'bad.tsx');
    expect(r.changed).toBe(false);
    expect(r.findings[0].reason).toContain('syntax errors');
  });

  it('never drops an unknown column option without a report', () => {
    const r = transformSource(wrap("{ field: 'a', mysteryOption: 1 }"), 'a.tsx');
    expect(r.findings.map((f) => f.construct)).toContain('mysteryOption');
    expect(r.output).toContain('TODO(cobalt-grid-codemod)');
    expect(r.output).toContain('Original: mysteryOption: 1');
  });

  it('reports a spread attribute and a spread column', () => {
    const r = transformSource(wrap('...base, { field: "a" }', '{...rest} '), 'a.tsx');
    const constructs = r.findings.map((f) => f.construct);
    expect(constructs).toContain('spread props');
    expect(constructs).toContain('column element');
  });

  it('maps a string getRowId that is not inline to a report', () => {
    const r = transformSource(wrap("{ field: 'a' }", 'getRowId={byId} '), 'a.tsx');
    expect(r.findings.some((f) => f.construct === 'getRowId')).toBe(true);
  });

  it('converts the numeric column type and right alignment together', () => {
    const r = transformSource(wrap("{ field: 'a', type: ['numericColumn', 'rightAligned'] }"), 'a.tsx');
    expect(r.output).toContain("dataType: 'number', align: 'right'");
    expect(r.findings.filter((f) => f.level === 'unconverted')).toEqual([]);
  });

  it('reports a custom column type', () => {
    const r = transformSource(wrap("{ field: 'a', type: 'myType' }"), 'a.tsx');
    expect(r.findings.some((f) => f.construct === 'column type')).toBe(true);
  });

  it('flattens nested column groups with joined names', () => {
    const r = transformSource(
      wrap("{ headerName: 'A', children: [{ headerName: 'B', children: [{ field: 'x', headerName: 'X' }] }, { field: 'y', headerName: 'Y' }] }"),
      'a.tsx',
    );
    expect(r.output).toContain("groupHeader: 'A / B'");
    expect(r.output).toContain("groupHeader: 'A'");
    expect(r.output).not.toContain('children');
    expect(typeErrors(r.output.replace("'@cobalt-grid/react'", "'@cobalt-grid/react'") + '\n')).toEqual([]);
  });

  it('reports a getSelectedRows call it cannot place', () => {
    const src = `import { AgGridReact, type AgGridReactProps } from 'ag-grid-react';\nimport type { GridApi } from 'ag-grid-community';\nlet api: GridApi;\napi.sizeColumnsToFit();\nexport type P = AgGridReactProps;\n`;
    const r = transformSource(src, 'a.ts');
    expect(r.output).toContain('type CobaltGridProps');
    expect(r.findings.some((f) => f.construct === 'api.sizeColumnsToFit')).toBe(true);
  });

  it('applies edits by text range and rejects overlaps', () => {
    expect(applyEdits('abcdef', [{ start: 1, end: 3, text: 'X' }, { start: 4, end: 4, text: 'Y' }])).toBe('aXdYef');
    expect(() => applyEdits('abcdef', [{ start: 1, end: 4, text: 'X' }, { start: 3, end: 5, text: 'Y' }])).toThrow();
  });
});

describe('diff and report', () => {
  it('writes a unified diff with context', () => {
    const d = unifiedDiff('f.ts', 'a\nb\nc\nd\ne\nf\ng\nh\n', 'a\nb\nc\nX\ne\nf\ng\nh\n');
    expect(d).toContain('--- a/f.ts');
    expect(d).toContain('-d');
    expect(d).toContain('+X');
    expect(d).toContain('@@ -1,7 +1,7 @@');
  });

  it('does not count the final newline as a line', () => {
    expect(unifiedDiff('f.ts', 'a\nb\n', 'a\nX\n')).toBe('--- a/f.ts\n+++ b/f.ts\n@@ -1,2 +1,2 @@\n a\n-b\n+X\n');
  });

  it('marks a missing final newline', () => {
    expect(unifiedDiff('f.ts', 'a\nb', 'a\nb\n')).toBe(
      '--- a/f.ts\n+++ b/f.ts\n@@ -1,2 +1,2 @@\n a\n-b\n\\ No newline at end of file\n+b\n',
    );
  });

  it('returns nothing for equal text', () => {
    expect(unifiedDiff('f.ts', 'a\n', 'a\n')).toBe('');
  });

  it('formats Markdown and JSON reports with file, line and reason', () => {
    const report = {
      filesScanned: 1,
      filesChanged: 1,
      findings: [{ file: '/p/a.tsx', line: 3, column: 4, level: 'unconverted' as const, construct: 'x', reason: 'because' }],
    };
    expect(formatReportMarkdown(report, '/p')).toContain('a.tsx:3:4 `x`: because');
    expect(JSON.parse(formatReportJson(report, '/p')).findings[0]).toMatchObject({ file: 'a.tsx', line: 3, reason: 'because' });
  });
});

describe('runCodemod', () => {
  const make = (): string => {
    const dir = mkdtempSync(path.join(tmpdir(), 'cg-codemod-'));
    scratch.push(dir);
    mkdirSync(path.join(dir, 'src'));
    mkdirSync(path.join(dir, 'node_modules/x'), { recursive: true });
    writeFileSync(path.join(dir, 'src/a.tsx'), fixture('ag-grid/unconvertible.in.txt'));
    writeFileSync(path.join(dir, 'src/b.ts'), 'export const b = 1;\n');
    writeFileSync(path.join(dir, 'node_modules/x/c.tsx'), fixture('ag-grid/unconvertible.in.txt'));
    return dir;
  };

  it('changes nothing on a dry run and returns a diff', () => {
    const dir = make();
    const before = readFileSync(path.join(dir, 'src/a.tsx'), 'utf8');
    const r = runCodemod([dir], { dryRun: true });
    expect(readFileSync(path.join(dir, 'src/a.tsx'), 'utf8')).toBe(before);
    expect(r.diff).toContain('+import { CobaltGrid');
    expect(r.filesChanged).toBe(1);
    expect(r.filesScanned).toBe(2);
  });

  it('writes files, skips node_modules and returns findings', () => {
    const dir = make();
    const r = runCodemod([dir]);
    expect(readFileSync(path.join(dir, 'src/a.tsx'), 'utf8')).toContain('<CobaltGrid');
    expect(readFileSync(path.join(dir, 'node_modules/x/c.tsx'), 'utf8')).toContain('AgGridReact');
    expect(r.findings.length).toBeGreaterThan(5);
    expect(readdirSync(dir)).toContain('src');
  });
});

describe('AG Grid onSelectionChanged', () => {
  const grid = (attr: string) =>
    `import { AgGridReact } from 'ag-grid-react';\nexport const A = () => <AgGridReact rowData={[]} columnDefs={[{ field: 'a' }]} ${attr} />;\n`;

  it('renames a handler with no parameters to onSelectedRowIdsChange', () => {
    const out = transformSource(grid('onSelectionChanged={() => refresh()}'), 'a.tsx').output;
    expect(out).toContain('onSelectedRowIdsChange={() => refresh()}');
    expect(out).not.toContain('onSelectionChanged');
  });

  it('comments out a handler that reads the event, and names the new prop', () => {
    const out = transformSource(grid('onSelectionChanged={(e) => refresh(e.api)}'), 'a.tsx').output;
    expect(out).toContain('TODO(cobalt-grid-codemod)');
    expect(out).toContain('onSelectedRowIdsChange passes the selected row ids');
  });
});
