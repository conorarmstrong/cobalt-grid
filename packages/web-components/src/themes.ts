import { themeBlock } from './theme-block.js';
import { LATE_THEME_VARS } from './theme-vars-late.js';

/** The CSS of the themes that are not in the first load. */
export const LATE_THEME_CSS = Object.keys(LATE_THEME_VARS)
  .map((name) => themeBlock(`:host([theme="${name}"])`, LATE_THEME_VARS[name]))
  .join('');
