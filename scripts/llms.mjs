// Generates llms.txt at the repository root from docs/*.md, in the llms.txt format:
// a title, a short summary, then links to each document with a one-line description.
//   node scripts/llms.mjs          writes llms.txt
//   node scripts/llms.mjs --check  fails when llms.txt is out of date (CI)
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BLOB = 'https://github.com/conorarmstrong/cobalt-grid/blob/main';

/** Documents to list first, in this order. Anything else in docs/ follows under Optional. */
const MAIN = ['GETTING_STARTED.md', 'API.md', 'EXAMPLES.md', 'AI.md', 'FORMULA_REFERENCE.md', 'THEMING.md', 'KEYBOARD.md', 'SSR.md', 'PROTOCOL.md', 'MIGRATION_GUIDE.md', 'ARCHITECTURE.md'];

/** One line for each known document. A document not listed here gets its first sentence. */
const BLURBS = {
  'GETTING_STARTED.md': 'Install the packages, build a first grid, then add editing, filtering, grouping, formulas, streaming data and a server-side row model.',
  'API.md': 'Every public name, type and default of the core, React, custom element and sync packages, including grid props, engine methods and localeText keys.',
  'AI.md': 'Giving a coding assistant the docs: the MCP server, the skill file and llms.txt.',
  'EXAMPLES.md': 'Starter projects you can run or open in StackBlitz.',
  'FORMULA_REFERENCE.md': 'Operators, references, error codes and the built-in functions of the Excel-compatible formula engine, and how to add your own.',
  'THEMING.md': 'The themes, every --cg-* CSS variable, how to build a custom theme and the classes you can style.',
  'KEYBOARD.md': 'Every key and pointer action in the React grid, and the accessibility attributes it sets.',
  'SSR.md': 'Rendering the React grid on the server, hydration, and setup for the Next.js App Router.',
  'PROTOCOL.md': 'The contract between a grid client and a server that holds the data: row blocks, edits, pushed changes, resync and presence.',
  'MIGRATION_GUIDE.md': 'Converting AG Grid and MUI DataGrid columns and source to Cobalt Grid, what maps and what has no equivalent.',
  'ARCHITECTURE.md': 'How the packages layer, how the engine pipeline and the renderer work, and what the design costs.',
  'ACCESSIBILITY.md': 'What the checks show against WCAG 2.2 level AA, and what they do not.',
  'BENCHMARKS.md': 'The two benchmarks, how to run them and how to read the results.',
  'DECISIONS.md': 'Open and accepted design decisions for the current phase of the roadmap.',
  'FEATURE_MATRIX.md': 'Cobalt Grid against AG Grid, MUI X, Handsontable, Syncfusion, DevExtreme, Kendo, TanStack Table and Tabulator: licences, features by area, and where Cobalt Grid is weaker.',
  'SUPPORT.md': 'Supported versions of React, Node, browsers, TypeScript and Vue, and how long a major version gets fixes.',
  'guides/angular.md': 'Using the typed Angular standalone component over the custom element.',
  'SKILL.md': 'Rules for coding assistants: look up names in the API reference before writing them.',
};

const strip = (s) =>
  s
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[`*_]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** The title and the first sentence of the first plain paragraph of a Markdown file. */
export function describe(text) {
  const lines = text.split('\n');
  const title = strip((lines.find((l) => /^#\s/.test(l)) ?? '').replace(/^#\s+/, ''));
  let fence = false;
  let para = [];
  let seenTitle = false;
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (fence) continue;
    if (/^#\s/.test(line)) {
      seenTitle = true;
      continue;
    }
    if (!seenTitle) continue;
    if (line.trim() === '') {
      if (para.length) break;
      continue;
    }
    // Headings, quotes, tables and lists are not the opening sentence
    if (/^(#|>|\||[-*]\s|\d+\.\s)/.test(line.trim())) {
      if (para.length) break;
      continue;
    }
    para.push(line.trim());
  }
  const flat = strip(para.join(' '));
  const m = /^(.+?[.!?])(\s|$)/.exec(flat);
  return { title, summary: m ? m[1] : flat };
}

export function build() {
  const docsDir = path.join(root, 'docs');
  const files = readdirSync(docsDir).filter((f) => f.endsWith('.md'));
  const guides = existsSync(path.join(docsDir, 'guides')) ? readdirSync(path.join(docsDir, 'guides')).filter((f) => f.endsWith('.md')).sort() : [];
  const entry = (rel) => {
    const found = describe(readFileSync(path.join(root, rel), 'utf8'));
    const title = found.title;
    const summary = BLURBS[rel.replace(/^docs\//, '').replace(/^skills\/cobalt-grid\//, '')] ?? found.summary;
    return `- [${title}](${BLOB}/${rel}): ${summary}`;
  };
  const main = MAIN.filter((f) => files.includes(f));
  const rest = files.filter((f) => !MAIN.includes(f)).sort();
  const skill = 'skills/cobalt-grid/SKILL.md';
  return [
    '# Cobalt Grid',
    '',
    '> Cobalt Grid is an MIT-licensed data grid and spreadsheet engine for React and Web Components. It has sorting, filtering, grouping, pivoting, tree data, formulas, virtualisation, a server-side row model and CSV, XLSX and PDF input and output.',
    '',
    'The docs are Markdown files in the repository. The @cobalt-grid/mcp package serves them to coding assistants over the Model Context Protocol.',
    '',
    '## Docs',
    '',
    ...main.map((f) => entry(`docs/${f}`)),
    '',
    '## Framework guides',
    '',
    ...guides.map((f) => entry(`docs/guides/${f}`)),
    '',
    '## Optional',
    '',
    ...rest.map((f) => entry(`docs/${f}`)),
    ...(existsSync(path.join(root, skill)) ? [entry(skill)] : []),
    '',
  ].join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = path.join(root, 'llms.txt');
  const text = build();
  if (process.argv.includes('--check')) {
    if (!existsSync(out) || readFileSync(out, 'utf8') !== text) {
      console.error('llms.txt is out of date. Run: node scripts/llms.mjs');
      process.exit(1);
    }
    console.log('llms.txt is up to date.');
  } else {
    writeFileSync(out, text);
    console.log(`Wrote llms.txt (${text.split('\n').filter((l) => l.startsWith('- [')).length} links).`);
  }
}
