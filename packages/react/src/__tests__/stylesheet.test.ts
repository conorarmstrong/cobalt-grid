import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

// People copy this file to their own site, so it must not need another one.
it('the stylesheet stands alone and covers the workbook', () => {
  const css = readFileSync(path.resolve(process.cwd(), 'packages/react/src/styles/cobalt-grid.css'), 'utf8');
  expect(css).not.toMatch(/@import|url\(\s*['"]?\.{0,2}\//);
  expect(css).toContain('.cg-wb-tab');
});
