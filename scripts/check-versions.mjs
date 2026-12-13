// Fails when a published package or the Dash example differs from the root version.
//   node scripts/check-versions.mjs          compare with the root package.json
//   node scripts/check-versions.mjs 1.6.5    compare with a given version (the release tag)
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PACKAGES } from './pack-packages.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(path.join(root, file), 'utf8');
const json = (file) => JSON.parse(read(file)).version;

const expected = process.argv[2] ?? json('package.json');
const found = {
  ...Object.fromEntries(PACKAGES.map((name) => [`packages/${name}/package.json`, json(`packages/${name}/package.json`)])),
  'examples/dash/package.json': json('examples/dash/package.json'),
  'examples/dash/package-info.json': json('examples/dash/package-info.json'),
  'examples/dash/pyproject.toml': /^version\s*=\s*"([^"]+)"/m.exec(read('examples/dash/pyproject.toml'))?.[1],
};
const wrong = Object.entries(found).filter(([, version]) => version !== expected);
for (const [file, version] of wrong) console.error(`${file} is ${version ?? 'missing a version'}, expected ${expected}`);
if (wrong.length > 0) process.exit(1);
console.log(`All ${Object.keys(found).length} versions are ${expected}.`);
