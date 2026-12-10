// Next.js consumer smoke test. Packs the packages, installs the tarballs into
// a fresh temporary Next.js App Router project and runs `next build`. The
// build prerenders the page on the server, so it catches DOM access at import
// time and missing client boundaries. Run `npm run build:packages` first.
// Never publishes anything.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { packAll } from './pack-packages.mjs';

const work = mkdtempSync(path.join(tmpdir(), 'cobalt-grid-smoke-next-'));
const tarballDir = path.join(work, 'tarballs');
const app = path.join(work, 'app');
mkdirSync(tarballDir);
mkdirSync(path.join(app, 'app'), { recursive: true });

const write = (file, content) => writeFileSync(path.join(app, file), content);
const run = (cmd, args) => execFileSync(cmd, args, { cwd: app, stdio: 'inherit' });

try {
  const tarballs = packAll(tarballDir);

  write(
    'package.json',
    JSON.stringify({ name: 'smoke-next-app', version: '0.0.0', private: true }, null, 2),
  );
  write('next.config.mjs', 'export default {};\n');
  write(
    'tsconfig.json',
    JSON.stringify(
      {
        compilerOptions: {
          target: 'ES2022',
          lib: ['dom', 'dom.iterable', 'esnext'],
          module: 'esnext',
          moduleResolution: 'bundler',
          jsx: 'preserve',
          strict: true,
          noEmit: true,
          skipLibCheck: true,
          esModuleInterop: true,
          resolveJsonModule: true,
          isolatedModules: true,
          incremental: true,
          plugins: [{ name: 'next' }],
        },
        include: ['next-env.d.ts', '**/*.ts', '**/*.tsx', '.next/types/**/*.ts'],
        exclude: ['node_modules'],
      },
      null,
      2,
    ),
  );
  write(
    'app/layout.tsx',
    [
      "import type { ReactNode } from 'react';",
      '',
      'export default function RootLayout({ children }: { children: ReactNode }) {',
      '  return (',
      '    <html lang="en">',
      '      <body>{children}</body>',
      '    </html>',
      '  );',
      '}',
      '',
    ].join('\n'),
  );
  // Server component page that renders a client component. The client
  // component carries its own directive, as a consumer would write it.
  write(
    'app/page.tsx',
    [
      "import Grid from './grid';",
      '',
      'export default function Page() {',
      '  return <Grid />;',
      '}',
      '',
    ].join('\n'),
  );
  write(
    'app/grid.tsx',
    [
      "'use client';",
      "import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';",
      "import { de } from '@cobalt-grid/react/locales/de';",
      "import '@cobalt-grid/react/styles.css';",
      '',
      'interface Row { id: number; name: string }',
      'const columns: CobaltGridColumn<Row>[] = [',
      "  { key: 'id', title: 'Id', field: 'id', dataType: 'number' },",
      "  { key: 'name', title: 'Name', field: 'name' },",
      '];',
      "const rows: Row[] = [{ id: 1, name: 'One' }];",
      '',
      'export default function Grid() {',
      '  return <CobaltGrid<Row> rows={rows} columns={columns} height={300} localeText={de} />;',
      '}',
      '',
    ].join('\n'),
  );

  // A server component that imports the grid directly, with no directive of
  // its own. The package must supply the client boundary.
  mkdirSync(path.join(app, 'app', 'server'));
  write(
    'app/server/page.tsx',
    [
      "import { CobaltGrid } from '@cobalt-grid/react';",
      "import { Backoff } from '@cobalt-grid/sync';",
      '',
      'export default function Page() {',
      '  // Evaluated during prerender, so the sync package must load on the server.',
      '  void Backoff;',
      "  return <CobaltGrid rows={[{ id: 1 }]} columns={[{ key: 'id', title: 'Id', field: 'id' }]} height={300} />;",
      '}',
      '',
    ].join('\n'),
  );

  const flags = ['--no-audit', '--no-fund'];
  run('npm', ['install', ...flags, ...tarballs]);
  run('npm', ['install', ...flags, 'next@^15', 'react@^19', 'react-dom@^19']);
  run('npm', [
    'install',
    ...flags,
    '--save-dev',
    'typescript@^5',
    '@types/react@^19',
    '@types/node@^22',
  ]);

  run('npx', ['next', 'build']);
  console.log('\nNext.js consumer smoke test passed.');
} finally {
  rmSync(work, { recursive: true, force: true });
}
