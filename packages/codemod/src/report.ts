import type { Finding } from './context.js';

export interface Report {
  filesScanned: number;
  filesChanged: number;
  findings: Finding[];
  /** Directories left out because of their name, such as `build` and `dist`. */
  skippedDirs?: string[];
}

export function formatReportMarkdown(report: Report, root: string): string {
  const rel = (f: string): string => (f.startsWith(root) ? f.slice(root.length).replace(/^[\\/]/, '') : f);
  const unconverted = report.findings.filter((f) => f.level === 'unconverted');
  const review = report.findings.filter((f) => f.level === 'review');
  const lines = [
    '# Cobalt Grid codemod report',
    '',
    `Files scanned: ${report.filesScanned}`,
    `Files changed: ${report.filesChanged}`,
    `Not converted: ${unconverted.length}`,
    `To review: ${review.length}`,
    `Skipped directories: ${(report.skippedDirs ?? []).length}`,
    '',
  ];
  const section = (title: string, items: Finding[]): void => {
    lines.push(`## ${title}`, '');
    if (!items.length) lines.push('None.', '');
    const byFile = new Map<string, Finding[]>();
    for (const f of items) byFile.set(f.file, [...(byFile.get(f.file) ?? []), f]);
    for (const [file, list] of byFile) {
      lines.push(`### ${rel(file)}`, '');
      for (const f of list) lines.push(`- ${rel(f.file)}:${f.line}:${f.column} \`${f.construct}\`: ${f.reason}`);
      lines.push('');
    }
  };
  section('Not converted', unconverted);
  section('Converted, but check', review);
  lines.push('## Skipped directories', '');
  if (!report.skippedDirs?.length) lines.push('None.');
  for (const d of report.skippedDirs ?? []) lines.push(`- ${rel(d)}`);
  lines.push('');
  lines.push('Each site that was not converted has a `TODO(cobalt-grid-codemod)` comment in the source.', '');
  return lines.join('\n');
}

export function formatReportJson(report: Report, root: string): string {
  const rel = (f: string): string => (f.startsWith(root) ? f.slice(root.length).replace(/^[\\/]/, '') : f);
  return JSON.stringify({ ...report, skippedDirs: (report.skippedDirs ?? []).map(rel), findings: report.findings.map((f) => ({ ...f, file: rel(f.file) })) }, null, 2) + '\n';
}
