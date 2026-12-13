// Runs after tsc. Copies the docs, the skill and the example sources into dist, so an installed
// package reads its own copy: dist/docs, dist/docs/skills/cobalt-grid/SKILL.md, dist/examples.
import { chmodSync, cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { selectExampleFiles } from '../dist/examples.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = path.resolve(pkg, '..', '..');
const dist = path.join(pkg, 'dist');

rmSync(path.join(dist, 'docs'), { recursive: true, force: true });
rmSync(path.join(dist, 'examples'), { recursive: true, force: true });

// Markdown only. The images, handoff notes and other files are left out.
cpSync(path.join(root, 'docs'), path.join(dist, 'docs'), {
  recursive: true,
  filter: (src) => {
    const rel = path.relative(path.join(root, 'docs'), src).split(path.sep);
    if (rel[0] === 'assets' || rel[0] === 'handoffs') return false;
    return src === path.join(root, 'docs') || !path.extname(src) || src.endsWith('.md');
  },
});
const skill = path.join(root, 'skills', 'cobalt-grid', 'SKILL.md');
if (!existsSync(skill)) throw new Error(`Missing ${skill}`);
mkdirSync(path.join(dist, 'docs', 'skills', 'cobalt-grid'), { recursive: true });
cpSync(skill, path.join(dist, 'docs', 'skills', 'cobalt-grid', 'SKILL.md'));

const files = selectExampleFiles(root);
if (files.length === 0) throw new Error('No example files found to bundle');
for (const f of files) {
  mkdirSync(path.dirname(path.join(dist, 'examples', f)), { recursive: true });
  cpSync(path.join(root, f), path.join(dist, 'examples', f));
}

chmodSync(path.join(dist, 'cli.js'), 0o755);
console.log(`@cobalt-grid/mcp: bundled docs and ${files.length} example files`);
