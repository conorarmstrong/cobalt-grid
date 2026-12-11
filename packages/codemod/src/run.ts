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
  diff: string;
}

function collect(target: string, out: string[]): void {
  // A link can lead out of the project, or round in a circle
  const st = lstatSync(target);
  if (st.isSymbolicLink()) return;
  if (st.isDirectory()) {
    for (const name of readdirSync(target)) {
      if (SKIP_DIRS.has(name)) continue;
      collect(path.join(target, name), out);
    }
  } else if (SOURCE.test(target) && !/\.d\.[cm]?ts$/.test(target)) out.push(target);
}

export function runCodemod(targets: string[], options: RunOptions = {}): RunResult {
  const files: string[] = [];
  for (const t of targets) collect(path.resolve(t), files);
  files.sort();
  const findings: Finding[] = [];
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
  return { filesScanned: files.length, filesChanged: changed, findings, diff: diffs.join('') };
}
