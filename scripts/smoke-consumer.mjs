// Consumer smoke test. Packs the three packages, installs the tarballs into a
// fresh temporary Vite React app, then type-checks and builds it. This proves
// the published layout works for a real consumer, including the ./styles.css
// export. Run `npm run build:packages` first. Never publishes anything.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { packAll } from './pack-packages.mjs';

const work = mkdtempSync(path.join(tmpdir(), 'cobalt-grid-smoke-'));
const tarballDir = path.join(work, 'tarballs');
const app = path.join(work, 'app');
mkdirSync(tarballDir);
mkdirSync(path.join(app, 'src'), { recursive: true });

const write = (file, content) => writeFileSync(path.join(app, file), content);
const run = (cmd, args) => execFileSync(cmd, args, { cwd: app, stdio: 'inherit' });

try {
  const tarballs = packAll(tarballDir);

  write(
    'package.json',
    JSON.stringify({ name: 'smoke-app', version: '0.0.0', private: true, type: 'module' }, null, 2),
  );
  write(
    'index.html',
    '<!doctype html><html><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>\n',
  );
  write(
    'vite.config.ts',
    "import { defineConfig } from 'vite';\nimport react from '@vitejs/plugin-react';\nexport default defineConfig({ plugins: [react()] });\n",
  );
  write(
    'tsconfig.json',
    JSON.stringify(
      {
        compilerOptions: {
          target: 'ES2022',
          module: 'ESNext',
          moduleResolution: 'bundler',
          jsx: 'react-jsx',
          strict: true,
          noEmit: true,
          skipLibCheck: false,
          types: [],
        },
        include: ['src', 'vite-env.d.ts'],
      },
      null,
      2,
    ),
  );
  write('vite-env.d.ts', '/// <reference types="vite/client" />\n');
  write(
    'src/main.tsx',
    [
      "import { createRoot } from 'react-dom/client';",
      "import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';",
      "import { defineCobaltGridElement } from '@cobalt-grid/web-components';",
      "import '@cobalt-grid/react/styles.css';",
      '',
      'interface Row { id: number; name: string }',
      "const columns: CobaltGridColumn<Row>[] = [",
      "  { key: 'id', title: 'Id', field: 'id', dataType: 'number' },",
      "  { key: 'name', title: 'Name', field: 'name' },",
      '];',
      "const rows: Row[] = [{ id: 1, name: 'One' }];",
      '',
      'defineCobaltGridElement();',
      "createRoot(document.getElementById('root')!).render(",
      '  <CobaltGrid<Row> rows={rows} columns={columns} height={300} />,',
      ');',
      '',
    ].join('\n'),
  );

  // Installing the three tarballs together lets npm satisfy the
  // @cobalt-grid/core dependency from the local tarball, not the registry.
  run('npm', ['install', '--no-audit', '--no-fund', ...tarballs]);
  run('npm', [
    'install',
    '--no-audit',
    '--no-fund',
    '--save-dev',
    'vite@^6',
    '@vitejs/plugin-react@^4',
    'typescript@^5',
    '@types/react@^19',
    '@types/react-dom@^19',
  ]);
  run('npm', ['install', '--no-audit', '--no-fund', 'react@^19', 'react-dom@^19']);

  run('npx', ['tsc', '-p', 'tsconfig.json']);
  run('npx', ['vite', 'build']);
  console.log('\nConsumer smoke test passed.');
} finally {
  rmSync(work, { recursive: true, force: true });
}
