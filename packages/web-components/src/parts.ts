import { createLazyPart } from '@cobalt-grid/core';

/** The menus and the formula bar, which download the first time one is wanted. */
export const extrasPart = createLazyPart('menus', () => import('./extras.js'));
