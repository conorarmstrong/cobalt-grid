// Builds every starter under examples/starters against the local packages.
// Packs the packages into a temporary directory, copies each starter, points its
// @cobalt-grid dependencies at the tarballs, installs and runs its build script.
// Run `npm run build:packages` first. Never publishes anything.
// Pass starter names as arguments to check only those.
// Pass --npm to skip packing and install the packages from the public registry
// at the versions in each starter's package.json. Run it after a release.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PACKAGES, packAll } from './pack-packages.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const startersDir = path.join(root, 'examples/starters');
const fromNpm = process.argv.includes('--npm');
const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const names = readdirSync(startersDir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && d.name !== 'shared' && (only.length === 0 || only.includes(d.name)))
  .map((d) => d.name)
  .sort();

if (names.length === 0) {
  console.error('No starters found.');
  process.exit(1);
}

// Each React starter must stay copyable on its own (StackBlitz opens one folder),
// so the shared config is copied into it, not extended. Fail when a copy drifts.
const sharedFiles = ['vite.config.ts', 'tsconfig.json'];
const drifted = [];
for (const name of names) {
  if (!name.startsWith('react-')) continue;
  for (const file of sharedFiles) {
    const copy = readFileSync(path.join(startersDir, name, file), 'utf8');
    if (copy !== readFileSync(path.join(startersDir, 'shared', file), 'utf8')) drifted.push(`${name}/${file}`);
  }
}
if (drifted.length > 0) {
  console.error(`Differs from examples/starters/shared: ${drifted.join(', ')}. Copy the shared file over it.`);
  process.exit(1);
}

const work = mkdtempSync(path.join(tmpdir(), 'cobalt-grid-starters-'));
const tarballDir = path.join(work, 'tarballs');
mkdirSync(tarballDir);

const results = [];
try {
  const tarballs = fromNpm ? [] : packAll(tarballDir);
  const tarballFor = (pkg) => {
    const file = tarballs.find((t) => path.basename(t).startsWith(`cobalt-grid-${pkg}-`));
    if (!file) throw new Error(`No tarball packed for @cobalt-grid/${pkg}`);
    return file;
  };

  for (const name of names) {
    const dir = path.join(work, name);
    cpSync(path.join(startersDir, name), dir, {
      recursive: true,
      filter: (src) => !/[\\/](node_modules|dist)([\\/]|$)/.test(src),
    });

    // Swap each published name for its tarball. The overrides make the
    // dependencies between our own packages resolve to the tarballs as well.
    const pkgPath = path.join(dir, 'package.json');
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
    if (!fromNpm) {
      const overrides = {};
      for (const key of Object.keys(pkg.dependencies)) {
        if (!key.startsWith('@cobalt-grid/')) continue;
        pkg.dependencies[key] = `file:${tarballFor(key.slice('@cobalt-grid/'.length))}`;
      }
      for (const pkgName of PACKAGES) {
        overrides[`@cobalt-grid/${pkgName}`] = `file:${tarballFor(pkgName)}`;
      }
      pkg.overrides = overrides;
      writeFileSync(pkgPath, JSON.stringify(pkg, null, 2));
    }

    // What StackBlitz needs: a dev or start script and, for Vite, an index.html.
    const needs = [];
    if (!pkg.scripts?.dev && !pkg.scripts?.start) needs.push('a dev or start script');
    if (!existsSync(path.join(dir, 'index.html'))) needs.push('index.html');
    if (needs.length > 0) {
      console.error(`${name} lacks ${needs.join(' and ')}, which StackBlitz needs.`);
      results.push({ name, ok: false });
      continue;
    }

    console.log(`\n== ${name}`);
    try {
      execFileSync('npm', ['install', '--no-audit', '--no-fund'], { cwd: dir, stdio: 'inherit' });
      execFileSync('npm', ['run', 'build'], { cwd: dir, stdio: 'inherit' });
      results.push({ name, ok: true });
    } catch {
      results.push({ name, ok: false });
    }
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}

console.log('\nStarter results');
for (const r of results) console.log(`  ${r.ok ? 'pass' : 'FAIL'}  ${r.name}`);
if (results.some((r) => !r.ok)) process.exit(1);
console.log('All starters built.');
