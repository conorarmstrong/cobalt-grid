import { parseColour } from './colour.js';
import type { ThemeTokenName } from './tokens.generated.js';

export const FONT_TOKENS = new Set<ThemeTokenName>(['--cg-font-family', '--cg-font-mono', '--cg-chart-font-family']);
export const LENGTH_TOKENS = new Set<ThemeTokenName>(['--cg-font-size', '--cg-header-height', '--cg-radius', '--cg-radius-sm', '--cg-cell-padding']);

// A theme value goes into a CSS declaration, and into a style sheet when `css()` is used. These cannot end the
// declaration or the rule, open a comment or a tag, or make the browser fetch anything.
const SAFE_CHARS = /^[\w\s.,%+\-*/()#'"!]*$/;
const FETCHES = /(?:url|src|image|image-set|-webkit-image-set|cross-fade|element|expression|paint)\s*\(|javascript:|\/\*/i;
const VAR = /var\(\s*--[\w-]+\s*(?:,[^()]*)?\)/g;
const LENGTH = /^-?(?:\d+\.?\d*|\.\d+)(?:px|rem|em|%|ch|pt|vh|vw)?$|^(?:calc|min|max|clamp|var)\(.*\)$/i;
const COLOUR_FORM = /^(?:[a-z]+|(?:var|color-mix|rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color|light-dark|linear-gradient)\(.+\))$/i;

/**
 * The value, when it is safe to write as the value of the token. Null when it is not: a length that is not
 * a length, a font name with punctuation in it, a colour that is neither a colour nor a CSS colour function,
 * or anything with `;`, braces, `<`, a backslash, `@`, a comment or a function that fetches.
 */
export function safeThemeValue(token: ThemeTokenName, value: string): string | null {
  const v = value.trim();
  if (v === '' || !SAFE_CHARS.test(v) || FETCHES.test(v) || !balanced(v)) return null;
  if (token === 'color-scheme') return /^(?:normal|light|dark|only|\s)+$/i.test(v) ? v : null;
  if (FONT_TOKENS.has(token)) return /^[\w\s,'"\-.]*$/.test(v.replace(VAR, '')) ? v : null;
  if (LENGTH_TOKENS.has(token)) return LENGTH.test(v) ? v : null;
  if (token === '--cg-shadow' || token === '--cg-pin-shadow' || token === '--cg-backdrop') return v;
  return parseColour(v) || COLOUR_FORM.test(v) ? v : null;
}

function balanced(v: string): boolean {
  let depth = 0;
  for (const c of v) {
    if (c === '(') depth++;
    else if (c === ')' && --depth < 0) return false;
  }
  return depth === 0;
}
