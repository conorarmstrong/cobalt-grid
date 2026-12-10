import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const read = (file: string) =>
  readFileSync(path.resolve(process.cwd(), 'packages/react/src', file), 'utf8');

// Next.js needs the directive on the modules that use React state or effects,
// so a server component can import the package without its own directive.
// The barrel cannot carry it, because `export *` is not allowed in a client
// boundary.
describe('client boundary', () => {
  it.each([
    'components/CobaltGrid.tsx',
    'components/IntegratedChart.tsx',
    'components/MultiViews.tsx',
    'hooks/useCobaltGrid.ts',
  ])('%s starts with use client', (file) => {
    expect(read(file).split('\n')[0]).toBe("'use client';");
  });

  it('keeps the barrel free of the directive', () => {
    expect(read('index.ts')).not.toMatch(/^'use client'/);
  });
});
