import type { VNode } from '../contracts/vnode.js';

// Small pieces the cell features share.

const ICON_PATHS = {
  copy: 'M5.5 5.5h8v8h-8zM2.5 10.5v-8h8',
  expand: 'M3 6V3h3M13 6V3h-3M3 10v3h3M13 10v3h-3',
} as const;

/** An icon of the grid's own set as nodes, drawn as the React `Icon` does */
export function iconNode(name: keyof typeof ICON_PATHS, size: number): VNode {
  return {
    tag: 'svg',
    ns: 'svg',
    cls: 'cg-icon',
    attrs: { width: size, height: size, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false' },
    children: [{ tag: 'path', attrs: { d: ICON_PATHS[name] } }],
  };
}

/** The data cells of the grid have an index. Pinned rows draw none, and the grid draws no buttons or marks in them. */
export const isInteractive = (attrs: Readonly<Record<string, string | undefined>>): boolean => attrs['data-ci'] !== undefined;

/** A style property as CSS spells it: `backgroundColor` is `background-color`. Custom properties are left alone. */
export const kebab = (name: string): string => (name.startsWith('--') ? name : name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`).replace(/^(webkit|moz|ms)-/, '-$1-'));

/**
 * Puts marks in a cell's `after` list: after the copy and read-more buttons a feature put first, and before the marks the core draws
 * for changes and the fill handle.
 */
export function addMarks(after: VNode[], marks: VNode[]): void {
  let at = 0;
  while (at < after.length && (after[at].attrs?.['data-cg-part'] === 'copyButton' || after[at].attrs?.['data-cg-part'] === 'readMoreButton')) at++;
  after.splice(at, 0, ...marks);
}
