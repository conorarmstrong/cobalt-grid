#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { formatReportJson, formatReportMarkdown } from './report.js';
import { runCodemod } from './run.js';

const USAGE = `Usage: cobalt-grid-codemod [options] <path...>

Rewrites AG Grid and MUI DataGrid source files to Cobalt Grid.

Options:
  --dry-run        Print a diff and change nothing.
  --report <file>  Write the report to <file>. A .json name gives JSON, anything else Markdown.
                   Default when files are written: cobalt-grid-codemod-report.md
  --strict         Exit 1 when anything was left unconverted, including unsupported
                   files and skipped directories that mention AG Grid or MUI DataGrid.
  -h, --help       Show this help.
`;

function main(argv: string[]): number {
  const paths: string[] = [];
  let dryRun = false;
  let strict = false;
  let report: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') dryRun = true;
    else if (a === '--strict') strict = true;
    else if (a === '--report') {
      report = argv[++i];
      if (!report) {
        console.error('--report needs a file name.');
        return 2;
      }
    } else if (a === '-h' || a === '--help') {
      console.log(USAGE);
      return 0;
    } else if (a.startsWith('-')) {
      console.error(`Unknown option ${a}.\n\n${USAGE}`);
      return 2;
    } else paths.push(a);
  }
  if (!paths.length) {
    console.error(USAGE);
    return 2;
  }
  let result;
  try {
    result = runCodemod(paths, { dryRun });
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    return 2;
  }
  const root = process.cwd();
  if (dryRun) process.stdout.write(result.diff);
  const target = report ?? (dryRun ? undefined : 'cobalt-grid-codemod-report.md');
  if (target) {
    const body = target.endsWith('.json') ? formatReportJson(result, root) : formatReportMarkdown(result, root);
    writeFileSync(path.resolve(target), body);
  }
  const unconverted = result.findings.filter((f) => f.level === 'unconverted').length;
  const review = result.findings.length - unconverted;
  console.error(
    `${dryRun ? 'Would change' : 'Changed'} ${result.filesChanged} of ${result.filesScanned} files. ` +
      `Not converted: ${unconverted}. To review: ${review}.` +
      (target ? ` Report: ${target}` : ''),
  );
  for (const f of result.findings.filter((x) => x.level === 'unconverted')) {
    console.error(`${path.relative(root, f.file)}:${f.line}:${f.column} ${f.construct}: ${f.reason}`);
  }
  if (result.skippedDirs.length) {
    const names = result.skippedDirs.map((d) => path.relative(root, d)).join(', ');
    console.error(`Skipped directories by name: ${names}`);
  }
  return strict && unconverted > 0 ? 1 : 0;
}

process.exitCode = main(process.argv.slice(2));
