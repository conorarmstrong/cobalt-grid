// Writes examples/shadcn/cobalt-grid.json, the shadcn registry item for the grid, from
// examples/shadcn/cobalt-grid.tsx. Host the JSON anywhere static, then
//   npx shadcn@latest add https://<host>/cobalt-grid.json
//   node scripts/build-shadcn-registry.mjs           write the file
//   node scripts/build-shadcn-registry.mjs --check   fail if the file is stale
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = resolve(root, 'examples/shadcn/cobalt-grid.tsx');
export const output = resolve(root, 'examples/shadcn/cobalt-grid.json');

// The shadcn tokens the grid reads. The same mapping is in docs/THEMING.md, under shadcn/ui.
export const gridVars = {
  '--cg-radius': 'var(--radius)',
  '--cg-radius-sm': 'calc(var(--radius) - 4px)',
  '--cg-bg': 'var(--background)',
  '--cg-root-bg': 'var(--cg-bg)',
  '--cg-backdrop': 'none',
  '--cg-surface': 'var(--card)',
  '--cg-surface-elevated': 'var(--popover)',
  '--cg-header-bg': 'var(--muted)',
  '--cg-pinned-bg': 'var(--background)',
  '--cg-group-bg': 'var(--muted)',
  '--cg-row-stripe': 'color-mix(in srgb, var(--muted) 40%, var(--background))',
  '--cg-row-hover': 'var(--accent)',
  '--cg-row-selected': 'color-mix(in srgb, var(--primary) 12%, var(--background))',
  '--cg-border': 'var(--border)',
  '--cg-border-strong': 'var(--input)',
  '--cg-border-control': 'var(--muted-foreground)',
  '--cg-text': 'var(--foreground)',
  '--cg-text-muted': 'var(--muted-foreground)',
  '--cg-accent': 'var(--primary)',
  '--cg-accent-contrast': 'var(--primary-foreground)',
  '--cg-accent-soft': 'color-mix(in srgb, var(--primary) 16%, transparent)',
  '--cg-range-bg': 'color-mix(in srgb, var(--primary) 12%, transparent)',
  '--cg-success': '#16a34a',
  '--cg-danger': 'var(--destructive)',
  '--cg-warning': '#d97706',
  '--cg-flash-up': 'rgb(22 163 74 / 0.28)',
  '--cg-flash-down': 'color-mix(in srgb, var(--destructive) 28%, transparent)',
  '--cg-shadow': '0 12px 32px rgb(0 0 0 / 0.18), 0 2px 6px rgb(0 0 0 / 0.1)',
  '--cg-pin-shadow': 'rgb(0 0 0 / 0.14)',
  '--cg-skeleton': 'color-mix(in srgb, var(--muted-foreground) 18%, transparent)',
  'color-scheme': 'inherit',
};

export function registryItem() {
  return {
    $schema: 'https://ui.shadcn.com/schema/registry-item.json',
    name: 'cobalt-grid',
    type: 'registry:component',
    title: 'Cobalt Grid',
    description: 'A data grid with editing, filters, grouping and formulas, themed with your shadcn/ui tokens.',
    dependencies: ['@cobalt-grid/react'],
    files: [
      {
        path: 'registry/default/ui/cobalt-grid.tsx',
        type: 'registry:component',
        target: 'components/ui/cobalt-grid.tsx',
        content: readFileSync(source, 'utf8'),
      },
    ],
    css: { '.cg-root.cg-vars, .cg-portal.cg-vars': gridVars },
  };
}

const text = `${JSON.stringify(registryItem(), null, 2)}\n`;
if (process.argv.includes('--check')) {
  let current = '';
  try {
    current = readFileSync(output, 'utf8');
  } catch {
    // Missing counts as stale
  }
  if (current !== text) {
    console.error('examples/shadcn/cobalt-grid.json is stale. Run node scripts/build-shadcn-registry.mjs.');
    process.exit(1);
  }
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(output, text);
}
