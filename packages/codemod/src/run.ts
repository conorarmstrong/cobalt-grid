import { readdirSync, readFileSync, lstatSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Finding } from './context.js';
import { unifiedDiff } from './diff.js';
import { transformSource } from './transform.js';
import type { Report } from './report.js';

const SOURCE = /\.(tsx?|jsx?|mts|cts|mjs|cjs)$/;
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'coverage', '.git', '.next']);

export interface RunOptions {
  dryRun?: boolean;
}

export interface RunResult extends Report {
  skippedDirs: string[];
  diff: string;
}

/** Files the codemod cannot convert but that may still use the libraries. */
const UNSUPPORTED = /\.(vue|html?)$/;
const MENTIONS = /ag-grid|AgGrid|@mui\/x-data-grid/;
/** Skipped without a word of report: they are never project source. */
const QUIET_DIRS = new Set(['node_modules', '.git']);

interface Collected {
  sources: string[];
  unsupported: string[];
  skipped: string[];
}

function collect(target: string, out: Collected): void {
  // A link can lead out of the project, or round in a circle
  const st = lstatSync(target);
  if (st.isSymbolicLink()) return;
  if (st.isDirectory()) {
    for (const name of readdirSync(target)) {
      const child = path.join(target, name);
      if (SKIP_DIRS.has(name)) {
        if (!QUIET_DIRS.has(name) && lstatSync(child).isDirectory()) out.skipped.push(child);
        continue;
      }
      collect(child, out);
    }
  } else if (SOURCE.test(target) && !/\.d\.[cm]?ts$/.test(target)) out.sources.push(target);
  else if (UNSUPPORTED.test(target)) out.unsupported.push(target);
}

/** Counts files under a skipped directory that would have been read or reported. */
function countMentions(dir: string): number {
  let n = 0;
  for (const name of readdirSync(dir)) {
    if (QUIET_DIRS.has(name)) continue;
    const child = path.join(dir, name);
    const st = lstatSync(child);
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) n += countMentions(child);
    else if ((SOURCE.test(child) || UNSUPPORTED.test(child)) && MENTIONS.test(readFileSync(child, 'utf8'))) n++;
  }
  return n;
}

export function runCodemod(targets: string[], options: RunOptions = {}): RunResult {
  const found: Collected = { sources: [], unsupported: [], skipped: [] };
  for (const t of targets) collect(path.resolve(t), found);
  const files = found.sources.sort();
  const findings: Finding[] = [];
  for (const file of found.unsupported.sort()) {
    if (!MENTIONS.test(readFileSync(file, 'utf8'))) continue;
    findings.push({
      file,
      line: 1,
      column: 1,
      level: 'unconverted',
      construct: 'file',
      reason: `${path.extname(file)} files are not supported and this one mentions AG Grid or MUI DataGrid: port it by hand`,
    });
  }
  for (const dir of found.skipped.sort()) {
    const n = countMentions(dir);
    if (n === 0) continue;
    findings.push({
      file: dir,
      line: 1,
      column: 1,
      level: 'unconverted',
      construct: 'directory',
      reason: `the directory ${path.basename(dir)} is skipped, and ${n} file${n === 1 ? '' : 's'} in it mention AG Grid or MUI DataGrid: move it or convert them by hand`,
    });
  }
  const diffs: string[] = [];
  let changed = 0;
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    if (!/ag-grid|@mui\/x-data-grid/.test(source)) continue;
    const result = transformSource(source, file);
    findings.push(...result.findings);
    if (!result.changed) continue;
    changed++;
    if (options.dryRun) diffs.push(unifiedDiff(path.relative(process.cwd(), file), source, result.output));
    else writeFileSync(file, result.output);
  }
  return { filesScanned: files.length, filesChanged: changed, findings, skippedDirs: found.skipped.sort(), diff: diffs.join('') };
}
