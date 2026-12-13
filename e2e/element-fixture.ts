import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';

/** The built <cobalt-grid> bundle. Build it first with `npm run build:packages`. */
export const ELEMENT_BUNDLE = path.join(process.cwd(), 'packages/web-components/dist/cobalt-grid.bundle.js');

/**
 * Serve an HTML page and the element bundle under a route glob such as `**\/wc/**`. The page
 * imports `./cobalt-grid.bundle.js`. Every other file under the glob is the page.
 */
export async function serveElementPage(page: Page, glob: string, html: string | Buffer): Promise<void> {
  await page.route(glob, async (route) => {
    if (new URL(route.request().url()).pathname.endsWith('/cobalt-grid.bundle.js')) {
      await route.fulfill({ body: readFileSync(ELEMENT_BUNDLE), contentType: 'text/javascript' });
    } else {
      await route.fulfill({ body: html, contentType: 'text/html' });
    }
  });
}

export { S, ELEMENT_MARKUP, REACT_MARKUP, type Markup } from './element-selectors';
