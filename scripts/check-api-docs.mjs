// Keeps docs/API.md honest. Run `npm run build:packages` first, because the React and
// web component packages resolve `@cobalt-grid/core` types from its build output.
//
// Undocumented: every exported symbol of each publishable package, and every member of
// the main option and prop types, must appear in docs/API.md or the package README.
// Stale: a backticked name in docs/API.md that no longer exists in the source.
//
// A name counts as mentioned when it appears in an inline code span, a fenced code
// block or a heading. Prose without backticks does not count.
//
// Usage: node scripts/check-api-docs.mjs [--json]
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { PACKAGES } from './pack-packages.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API_DOC = 'docs/API.md';

// Types whose members must each be documented. `pkg` is where the type is exported.
const MEMBER_TYPES = [
  { pkg: 'core', type: 'GridOptions' },
  { pkg: 'core', type: 'ColumnDef' },
  { pkg: 'react', type: 'CobaltGridProps' },
  { pkg: 'react', type: 'CobaltGridColumn' },
];

// Names that may appear in backticks in the docs without being part of the API.
// Add to this list when the stale check flags a third-party or conceptual name.
const NOT_API = new Set([
  'React', 'ReactNode', 'CSSProperties', 'MutableRefObject', 'HTMLElement', 'HTMLTableElement',
  'ShadowRoot', 'CustomEvent', 'Uint8Array', 'ArrayBuffer', 'Promise', 'Record', 'Partial',
  'Omit', 'Array', 'Map', 'Set', 'Date', 'Error', 'JSON', 'Math', 'Intl', 'Response', 'Request',
  'Blob', 'File', 'URL', 'AbortSignal', 'WebSocket', 'EventSource', 'Worker', 'Storage',
  'DataTransfer', 'KeyboardEvent', 'MouseEvent', 'Event', 'Element', 'Node', 'Window',
  'TypeScript', 'JavaScript', 'Vite', 'Vue', 'Angular', 'Svelte', 'Solid', 'HTMX',
  'ARIA', 'CSV', 'XLSX', 'PDF', 'HTML', 'CSS', 'SSE', 'Excel', 'Google', 'Sheets',
  'ESM', 'Shadow', 'DOM', 'Enter', 'Escape', 'Shift', 'Ctrl', 'Alt', 'Tab', 'Space',
  'Home', 'End', 'PageUp', 'PageDown', 'Delete', 'Backspace', 'Control', 'Meta',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Cmd',
  // Names the docs use for values and platform features, not for exports.
  'Data', 'WeakMap', 'DecompressionStream', 'constructor', 'Unassigned',
  'String', 'ResizeObserver', 'ReadableStream', 'Iterable', 'AsyncIterable', 'Sheet1',
]);

function read(rel) {
  const p = path.join(root, rel);
  return existsSync(p) ? readFileSync(p, 'utf8') : '';
}

// ---------- Source side ----------

function parseConfig(pkgDir) {
  const cfg = ts.readConfigFile(path.join(pkgDir, 'tsconfig.json'), ts.sys.readFile);
  return ts.parseJsonConfigFileContent(cfg.config, ts.sys, pkgDir).options;
}

// Source entry points: the main index plus every subpath export that maps to dist/*.js.
function entryPoints(name) {
  const pkgDir = path.join(root, 'packages', name);
  const pkg = JSON.parse(readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
  const entries = new Set([path.join(pkgDir, 'src/index.ts')]);
  // Shared types the public API is made of, so their members count as known when the docs name them
  const shared = new Set();
  for (const [subpath, value] of Object.entries(pkg.exports ?? {})) {
    // Shared between the packages, and not public
    const internal = subpath === './internal' || subpath.startsWith('./internal/');
    const target = typeof value === 'string' ? value : value?.import;
    if (typeof target !== 'string' || !/^\.\/dist\/.+\.js$/.test(target)) continue;
    const file = path.join(pkgDir, target.replace('./dist/', './src/').replace(/\.js$/, '.ts'));
    if (existsSync(file)) (internal ? shared : entries).add(file);
  }
  return { pkgDir, entries: [...entries], shared: [...shared] };
}

function lineOf(node) {
  const sf = node.getSourceFile();
  const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
  return `${path.relative(root, sf.fileName)}:${line + 1}`;
}

function declLocation(symbol) {
  const decl = symbol.declarations?.[0];
  return decl ? lineOf(decl) : '';
}

function resolveAlias(checker, symbol) {
  return symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
}

const sourceByPackage = {};
const universeNames = new Set(); // every exported name in any package
const universeMembers = new Set(); // every member name and string literal in package source

function collectMembers(sf) {
  const visit = (node) => {
    if (
      (ts.isPropertySignature(node) ||
        ts.isMethodSignature(node) ||
        ts.isPropertyDeclaration(node) ||
        ts.isMethodDeclaration(node) ||
        ts.isGetAccessor(node) ||
        ts.isSetAccessor(node) ||
        ts.isEnumMember(node) ||
        ts.isPropertyAssignment(node) ||
        ts.isShorthandPropertyAssignment(node) ||
        ts.isFunctionDeclaration(node)) &&
      node.name &&
      (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name))
    ) {
      universeMembers.add(node.name.text);
    }
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      universeMembers.add(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}

for (const name of PACKAGES) {
  const { pkgDir, entries, shared } = entryPoints(name);
  const program = ts.createProgram([...entries, ...shared], parseConfig(pkgDir));
  const checker = program.getTypeChecker();
  const exported = new Map(); // name -> { symbol, where }
  for (const entry of entries) {
    const sf = program.getSourceFile(entry);
    const modSym = sf && checker.getSymbolAtLocation(sf);
    if (!modSym) continue;
    for (const sym of checker.getExportsOfModule(modSym)) {
      if (sym.name === 'default' || exported.has(sym.name)) continue;
      const real = resolveAlias(checker, sym);
      exported.set(sym.name, { symbol: real, where: declLocation(real) });
      universeNames.add(sym.name);
    }
  }
  for (const sf of program.getSourceFiles()) {
    const rel = path.relative(pkgDir, sf.fileName);
    if (rel.startsWith('src' + path.sep) && !/\.test\.tsx?$/.test(rel) && !rel.includes('__tests__')) {
      collectMembers(sf);
    }
  }
  sourceByPackage[name] = { program, checker, exported };
}

// Members of the named type.
function typeMembers(pkg, typeName) {
  const info = sourceByPackage[pkg];
  const entry = info.exported.get(typeName);
  if (!entry) return { error: `${typeName} is not exported from @cobalt-grid/${pkg}` };
  const type = info.checker.getDeclaredTypeOfSymbol(entry.symbol);
  return {
    members: info.checker.getPropertiesOfType(type).map((p) => ({
      name: p.name,
      where: declLocation(p),
    })),
  };
}

// The custom element: attributes, properties, methods, events.
function elementSurface() {
  const info = sourceByPackage['web-components'];
  const entry = info.exported.get('CobaltGridElement');
  const out = { attributes: [], properties: [], methods: [], events: [] };
  if (!entry) return { error: 'CobaltGridElement is not exported from @cobalt-grid/web-components' };
  const cls = entry.symbol.declarations?.find(ts.isClassDeclaration);
  if (!cls) return { error: 'CobaltGridElement is not a class declaration' };
  const lifecycle = new Set([
    'connectedCallback', 'disconnectedCallback', 'attributeChangedCallback', 'adoptedCallback',
  ]);
  const hasModifier = (m, kind) => m.modifiers?.some((x) => x.kind === kind);
  const seen = new Set();
  for (const m of cls.members) {
    if (!m.name || !ts.isIdentifier(m.name) || ts.isConstructorDeclaration(m)) continue;
    if (hasModifier(m, ts.SyntaxKind.PrivateKeyword) || hasModifier(m, ts.SyntaxKind.ProtectedKeyword)) continue;
    const name = m.name.text;
    if (hasModifier(m, ts.SyntaxKind.StaticKeyword)) {
      if (name === 'observedAttributes') {
        const visit = (n) => {
          if (ts.isArrayLiteralExpression(n)) {
            for (const e of n.elements) {
              if (ts.isStringLiteral(e)) out.attributes.push({ name: e.text, where: lineOf(e) });
            }
          }
          ts.forEachChild(n, visit);
        };
        visit(m);
      }
      continue;
    }
    if (lifecycle.has(name) || seen.has(name)) continue;
    seen.add(name);
    if (ts.isMethodDeclaration(m)) out.methods.push({ name, where: lineOf(m) });
    else out.properties.push({ name, where: lineOf(m) });
  }
  // Events: the first argument of every this.emit('...') call.
  const visitEmit = (n) => {
    if (
      ts.isCallExpression(n) &&
      ts.isPropertyAccessExpression(n.expression) &&
      n.expression.name.text === 'emit' &&
      n.arguments[0] &&
      ts.isStringLiteral(n.arguments[0]) &&
      !out.events.some((e) => e.name === n.arguments[0].text)
    ) {
      out.events.push({ name: n.arguments[0].text, where: lineOf(n) });
    }
    ts.forEachChild(n, visitEmit);
  };
  visitEmit(cls);
  return out;
}

// localeText keys: the keys of DEFAULT_LOCALE_TEXT.
function localeKeys() {
  const info = sourceByPackage['react'];
  const entry = info.exported.get('DEFAULT_LOCALE_TEXT');
  if (!entry) return { error: 'DEFAULT_LOCALE_TEXT is not exported from @cobalt-grid/react' };
  const type = info.checker.getTypeOfSymbol(entry.symbol);
  return {
    members: info.checker.getPropertiesOfType(type).map((p) => ({
      name: p.name,
      where: declLocation(p),
    })),
  };
}

// ---------- Docs side ----------

// Names found in inline code, fenced code and headings, plus every inline span.
function scanDoc(rel) {
  const text = read(rel);
  const tokens = new Map();
  const primary = new Set(); // names in a table's first cell or a heading
  const spans = [];
  const add = (str, line) => {
    for (const t of str.match(/[A-Za-z_$][\w$-]*/g) ?? []) {
      if (!tokens.has(t)) tokens.set(t, line);
      // Hyphenated names such as cobalt-sort-change stay whole. Index the parts too.
      if (t.includes('-')) for (const part of t.split('-')) if (part && !tokens.has(part)) tokens.set(part, line);
    }
  };
  let fenced = false;
  text.split('\n').forEach((raw, i) => {
    const line = i + 1;
    if (/^\s*```/.test(raw)) {
      fenced = !fenced;
      return;
    }
    if (fenced) return add(raw, line);
    if (/^#{1,6}\s/.test(raw)) {
      add(raw.replace(/^#+\s*/, ''), line);
      for (const t of raw.match(/[A-Za-z_$][\w$-]*/g) ?? []) primary.add(t);
    }
    const isRow = /^\s*\|/.test(raw);
    const firstCell = isRow ? (raw.split('|')[1] ?? '').trim() : '';
    for (const m of raw.matchAll(/`([^`]+)`/g)) {
      add(m[1], line);
      if (isRow && firstCell.startsWith('`' + m[1] + '`')) for (const t of m[1].match(/[A-Za-z_$][\w$-]*/g) ?? []) primary.add(t);
      spans.push({ text: m[1], line, firstCell: isRow && firstCell.startsWith('`' + m[1] + '`') });
    }
  });
  return { tokens, primary, spans };
}

// ---------- Checks ----------

const undocumented = []; // { group, name, where }
const problems = [];
let checked = 0;

const apiDoc = scanDoc(API_DOC);
// Exports have distinctive names, so any mention counts. Members often have common names
// such as `name` or `mode`, so a member counts only when it heads a table row or a heading.
const docsFor = (pkg, strict = false) => {
  const readme = scanDoc(`packages/${pkg}/README.md`);
  const key = strict ? 'primary' : 'tokens';
  return (name) => apiDoc[key].has(name) || readme[key].has(name);
};

for (const pkg of PACKAGES) {
  const mentioned = docsFor(pkg);
  for (const [name, { where }] of sourceByPackage[pkg].exported) {
    checked++;
    if (!mentioned(name)) undocumented.push({ group: `@cobalt-grid/${pkg} export`, name, where });
  }
}

for (const { pkg, type } of MEMBER_TYPES) {
  const res = typeMembers(pkg, type);
  if (res.error) {
    problems.push(res.error);
    continue;
  }
  const mentioned = docsFor(pkg, true);
  for (const m of res.members) {
    checked++;
    if (!mentioned(m.name)) undocumented.push({ group: `${type} member`, name: m.name, where: m.where });
  }
}

const el = elementSurface();
if (el.error) problems.push(el.error);
else {
  const mentioned = docsFor('web-components', true);
  for (const [group, list] of [
    ['<cobalt-grid> attribute', el.attributes],
    ['<cobalt-grid> property', el.properties],
    ['<cobalt-grid> method', el.methods],
    ['<cobalt-grid> event', el.events],
  ]) {
    for (const m of list) {
      checked++;
      if (!mentioned(m.name)) undocumented.push({ group, name: m.name, where: m.where });
    }
  }
}

const loc = localeKeys();
if (loc.error) problems.push(loc.error);
else {
  for (const k of loc.members) {
    checked++;
    if (!apiDoc.primary.has(k.name)) undocumented.push({ group: 'localeText key', name: k.name, where: k.where });
  }
}

// Stale names. Only forms that are clearly API are checked, to keep false positives low:
//  1. A span that is a single PascalCase name, optionally with generics or a call.
//  2. A dotted `engine.member` style span.
//  3. The first backticked name in a table row.
const stale = [];
const staleSeen = new Set();
const flag = (name, line, why) => {
  const key = `${name}@${line}`;
  if (staleSeen.has(key)) return;
  staleSeen.add(key);
  stale.push({ name, line, why });
};
const known = (n) => universeMembers.has(n) || universeNames.has(n);
for (const { text, line, firstCell } of apiDoc.spans) {
  const pascal = text.match(/^([A-Z][A-Za-z0-9]*[a-z][A-Za-z0-9]*)(<.*>)?(\(.*\))?$/);
  if (pascal) {
    if (!NOT_API.has(pascal[1]) && !universeNames.has(pascal[1])) flag(pascal[1], line, 'no such export');
    continue;
  }
  const dotted = text.match(/^([A-Za-z_$][\w$]*)\.([A-Za-z_$][\w$]*)(\(.*\))?$/);
  if (dotted && /^(engine|api|el|history|audit|formulaEngine|gridEngine|client)$/.test(dotted[1])) {
    if (!known(dotted[2])) flag(text, line, `no member named ${dotted[2]}`);
    continue;
  }
  if (firstCell) {
    const head = text.match(/^([A-Za-z_$][\w$-]*)(\(.*\))?$/);
    if (head && !known(head[1]) && !NOT_API.has(head[1])) flag(head[1], line, 'no such member or export');
  }
}

// ---------- Report ----------

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ checked, undocumented, stale, problems }, null, 2));
} else {
  if (problems.length) {
    console.log('Setup problems (the check could not run in full):');
    for (const p of problems) console.log(`  ${p}`);
    console.log('');
  }
  if (undocumented.length) {
    console.log(`Undocumented (${undocumented.length}). Add each name to ${API_DOC}, or the package README:`);
    const groups = new Map();
    for (const u of undocumented) {
      if (!groups.has(u.group)) groups.set(u.group, []);
      groups.get(u.group).push(u);
    }
    for (const [group, list] of groups) {
      console.log(`\n  ${group} (${list.length})`);
      for (const u of list) console.log(`    ${u.name}${u.where ? `    ${u.where}` : ''}`);
    }
    console.log('');
  }
  if (stale.length) {
    console.log(
      `Stale in ${API_DOC} (${stale.length}). Remove or rename each, or add it to NOT_API in this script if it is not API:`,
    );
    for (const s of stale) console.log(`  ${API_DOC}:${s.line}    ${s.name}    (${s.why})`);
    console.log('');
  }
  console.log(`check:docs: ${checked} names checked, ${undocumented.length} undocumented, ${stale.length} stale.`);
}

process.exit(undocumented.length || stale.length || problems.length ? 1 : 0);
