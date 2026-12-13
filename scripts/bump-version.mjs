// Sets one version everywhere a lockstep release needs it, then refreshes the lockfile.
//   node scripts/bump-version.mjs 2.0.0
// Covers the root, every published package and its exact @cobalt-grid pins, the demos, the starters
// (caret ranges), the Dash example, the MCP server's reported version and the starters README.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PACKAGES } from './pack-packages.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const next = process.argv[2];
if (!next || !/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(next)) {
  console.error('Usage: node scripts/bump-version.mjs <major.minor.patch>');
  process.exit(1);
}
const at = (file) => path.join(root, file);
const old = JSON.parse(readFileSync(at('package.json'), 'utf8')).version;
const changed = [];

function editJson(file, change) {
  if (!existsSync(at(file))) return;
  const text = readFileSync(at(file), 'utf8');
  const data = JSON.parse(text);
  change(data);
  const out = `${JSON.stringify(data, null, 2)}\n`;
  if (out !== text) {
    writeFileSync(at(file), out);
    changed.push(file);
  }
}

// Exact pins between our packages, and caret ranges in apps that consume them
function pins(deps, caret) {
  if (!deps) return;
  for (const name of Object.keys(deps)) {
    if (name.startsWith('@cobalt-grid/') && !deps[name].startsWith('file:')) deps[name] = caret ? `^${next}` : next;
  }
}

editJson('package.json', (d) => (d.version = next));
for (const name of PACKAGES) {
  editJson(`packages/${name}/package.json`, (d) => {
    d.version = next;
    pins(d.dependencies, false);
    pins(d.peerDependencies, false);
  });
}
editJson('apps/demos/package.json', (d) => {
  d.version = next;
  pins(d.dependencies, true);
});
for (const dir of readdirSync(at('examples/starters'), { withFileTypes: true })) {
  if (dir.isDirectory()) editJson(`examples/starters/${dir.name}/package.json`, (d) => pins(d.dependencies, true));
}
editJson('examples/dash/package.json', (d) => (d.version = next));
editJson('examples/dash/package-info.json', (d) => (d.version = next));

function editText(file, from, to) {
  if (!existsSync(at(file))) return;
  const text = readFileSync(at(file), 'utf8');
  const out = text.replace(from, to);
  if (out !== text) {
    writeFileSync(at(file), out);
    changed.push(file);
  }
}
editText('examples/dash/pyproject.toml', /^version\s*=\s*"[^"]+"/m, `version = "${next}"`);
editText('packages/mcp/src/server.ts', new RegExp(`(version:\\s*')${old.replace(/\./g, '\\.')}(')`), `$1${next}$2`);
editText('examples/starters/README.md', new RegExp(`\\^${old.replace(/\./g, '\\.')}`, 'g'), `^${next}`);

execFileSync('npm', ['install', '--package-lock-only', '--ignore-scripts'], { cwd: root, stdio: 'ignore' });
console.log(`${old} to ${next}: ${changed.length} files, plus package-lock.json`);
