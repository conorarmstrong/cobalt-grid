// Packs each publishable package, then runs publint and attw on the tarballs
// and checks that every file named in `exports` is inside the tarball.
// Run `npm run build:packages` first. Never publishes anything.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { packAll } from './pack-packages.mjs';

const root = path.resolve(import.meta.dirname, '..');
const bin = (name) => path.join(root, 'node_modules', '.bin', name);
const work = mkdtempSync(path.join(tmpdir(), 'cobalt-grid-pack-'));
let failed = false;

function exportTargets(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => exportTargets(v, out));
  return out;
}

try {
  const tarballs = packAll(work);
  for (const tarball of tarballs) {
    console.log(`\n== ${path.basename(tarball)}`);
    try {
      execFileSync(bin('publint'), [tarball, '--strict'], { stdio: 'inherit' });
      // attw cannot resolve a plain CSS file and reports it as a failure, so
      // CSS entry points are excluded here and checked directly below.
      execFileSync(
        bin('attw'),
        [tarball, '--profile', 'esm-only', '--exclude-entrypoints', './styles.css', './styles.layered.css'],
        { stdio: 'inherit' },
      );

      const unpacked = path.join(work, path.basename(tarball, '.tgz'));
      mkdirSync(unpacked);
      execFileSync('tar', ['-xzf', tarball, '-C', unpacked]);
      const pkg = JSON.parse(readFileSync(path.join(unpacked, 'package', 'package.json'), 'utf8'));
      for (const target of exportTargets(pkg.exports)) {
        if (existsSync(path.join(unpacked, 'package', target))) {
          console.log(`export target present: ${target}`);
        } else {
          console.error(`MISSING from tarball: ${target} (exports of ${pkg.name})`);
          failed = true;
        }
      }
    } catch {
      failed = true;
    }
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}

if (failed) {
  console.error('\nPackage validation failed.');
  process.exit(1);
}
console.log('\nPackage validation passed.');
