/** CSS properties whose numbers are not lengths. The same set React uses for its inline styles, cut to what a grid draws. */
const UNITLESS = new Set(['order', 'z-index', 'opacity', 'flex', 'flex-grow', 'flex-shrink', 'line-height', 'font-weight', 'zoom', 'grid-row', 'grid-column', 'column-count']);

/** The text of one style value. A number is pixels, except for the unitless properties and custom properties. Null drops the declaration. */
export function cssValue(name: string, v: string | number | null | undefined): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return UNITLESS.has(name) || name.startsWith('--') ? String(v) : `${v}px`;
  // A value that could end the declaration is dropped, so app text cannot add declarations to the style
  return /[;{}]/.test(v) ? null : v;
}

/** The text of one attribute value. False, null and undefined drop the attribute. True is an empty attribute. */
export function attrValue(v: string | number | boolean | null | undefined): string | null {
  if (v === null || v === undefined || v === false) return null;
  return v === true ? '' : String(v);
}
