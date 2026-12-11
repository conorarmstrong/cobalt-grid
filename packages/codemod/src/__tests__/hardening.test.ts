// @vitest-environment node
import { afterAll, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runCodemod, transformSource, formatReportMarkdown } from '../index';

const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.resolve(here, '../../../..');
const scratch: string[] = [];
afterAll(() => scratch.forEach((d) => rmSync(d, { recursive: true, force: true })));

const GRID = `import { AgGridReact } from 'ag-grid-react';
export const A = () => <AgGridReact rowData={[]} columnDefs={[{ field: 'a' }]} />;
`;
const UNCONVERTIBLE = `import { AgGridReact } from 'ag-grid-react';
export const A = () => <AgGridReact rowData={[]} columnDefs={[{ field: 'a' }]} gridOptions={{}} />;
`;

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'cg-codemod-h-'));
  scratch.push(dir);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

function cli(args: string[]): { status: number | null; stderr: string } {
  const r = spawnSync(path.join(root, 'node_modules/.bin/vite-node'), [path.join(root, 'packages/codemod/src/cli.ts'), '--', ...args], {
    encoding: 'utf8',
    cwd: root,
  });
  return { status: r.status, stderr: r.stderr };
}

describe('--strict', () => {
  it('exits 0 without it and 1 with it when something was left', () => {
    const dir = project({ 'src/a.tsx': UNCONVERTIBLE });
    const report = path.join(dir, 'r.md');
    expect(cli(['--dry-run', '--report', report, dir]).status).toBe(0);
    expect(cli(['--dry-run', '--strict', '--report', report, dir]).status).toBe(1);
  });

  it('exits 0 with it when everything converted', () => {
    const dir = project({ 'src/a.tsx': GRID });
    expect(cli(['--dry-run', '--strict', '--report', path.join(dir, 'r.md'), dir]).status).toBe(0);
  });
});

describe('skipped and unsupported files', () => {
  it('names skipped build and dist directories', () => {
    const dir = project({ 'src/a.tsx': GRID, 'dist/x.js': 'export {};\n', 'build/y.js': 'export {};\n' });
    const r = runCodemod([dir], { dryRun: true });
    expect(r.skippedDirs.map((d) => path.basename(d)).sort()).toEqual(['build', 'dist']);
    expect(formatReportMarkdown(r, dir)).toContain('Skipped directories');
  });

  it('does not list node_modules or .git as skipped', () => {
    const dir = project({ 'src/a.tsx': GRID, 'node_modules/x/i.js': '', '.git/c': '' });
    expect(runCodemod([dir], { dryRun: true }).skippedDirs).toEqual([]);
  });

  it('reports a skipped directory that mentions AG Grid as not converted', () => {
    const dir = project({ 'build/x.tsx': GRID });
    const r = runCodemod([dir], { dryRun: true });
    expect(r.findings.filter((f) => f.level === 'unconverted' && f.construct === 'directory')).toHaveLength(1);
  });

  it('reports .vue and .html files that mention AG Grid or MUI DataGrid', () => {
    const dir = project({
      'a.vue': '<template><ag-grid-vue :columnDefs="c" /></template>\n<script>import { AgGridVue } from "ag-grid-vue3";</script>\n',
      'b.html': '<script src="ag-grid-community.min.js"></script>\n',
      'c.html': '<p>nothing here</p>\n',
      'd.vue': '<template><DataGrid /></template><script>import { DataGrid } from "@mui/x-data-grid";</script>\n',
    });
    const r = runCodemod([dir], { dryRun: true });
    const files = r.findings.filter((f) => f.construct === 'file').map((f) => path.basename(f.file));
    expect(files.sort()).toEqual(['a.vue', 'b.html', 'd.vue']);
    expect(r.findings.every((f) => f.level === 'unconverted')).toBe(true);
  });
});

describe('misses that used to be silent', () => {
  it('reports a column pushed later', () => {
    const src = `import { AgGridReact } from 'ag-grid-react';
const cols = [{ field: 'a' }];
cols.push({ field: 'z' });
export const A = () => <AgGridReact rowData={[]} columnDefs={cols} />;
`;
    const r = transformSource(src, 'a.tsx');
    expect(r.findings.some((f) => f.line === 3 && f.level === 'unconverted')).toBe(true);
    expect(r.output).toContain("TODO(cobalt-grid-codemod)");
  });

  it('reports a second columnDefs attribute on one element', () => {
    const src = `import { AgGridReact } from 'ag-grid-react';
export const A = () => <AgGridReact rowData={[]} columnDefs={[{ field: 'a' }]} columnDefs={[{ field: 'b' }]} />;
`;
    const r = transformSource(src, 'a.tsx');
    expect(r.findings.some((f) => f.reason.includes('more than once'))).toBe(true);
    expect(r.output).toContain("columns={[{ key: 'b'");
  });

  it('does not turn a component into a type argument', () => {
    const src = `import { useRef } from 'react';
import { AgGridReact } from 'ag-grid-react';
export const A = () => {
  const ref = useRef<AgGridReact>(null);
  return <AgGridReact ref={ref} rowData={[]} columnDefs={[{ field: 'a' }]} />;
};
`;
    const r = transformSource(src, 'a.tsx');
    expect(r.output).not.toContain('useRef<CobaltGrid>');
    expect(r.findings.some((f) => f.line === 4 && f.level === 'unconverted')).toBe(true);
  });
});
