// The icons and the small helpers the side bar and its panels share. The paths are the grid's own icon set, on a 16 by 16 grid.

export type Tr = (key: string, vars?: Record<string, string | number>) => string;

export const ICONS = {
  sideBar: 'M2.5 3h11v10h-11zM10 3v10',
  columns: 'M2.5 3h11v10h-11zM6.2 3v10M9.8 3v10',
  filter: 'M2.5 3.5h11l-4.2 5v4l-2.6 1v-5z',
  pivot: 'M2.5 3h11v10h-11zM2.5 6.5h11M6 6.5v6.5',
  group: 'M2.5 3.5h11M5 8h8.5M7.5 12.5h6',
  close: 'M3.5 3.5l9 9M12.5 3.5l-9 9',
  grip: 'M6 3.5v.01M6 8v.01M6 12.5v.01M10 3.5v.01M10 8v.01M10 12.5v.01',
  chevronDown: 'M3.5 6 8 10.5 12.5 6',
  pin: 'M9.5 2.5l4 4-2.2.6-2.4 2.4.3 3-1.2 1.2-2.9-2.9L2.5 13.5M5.1 7.9l3 3',
  sigma: 'M12 3.5H4.5L8.5 8l-4 4.5H12',
} as const;

const NS = 'http://www.w3.org/2000/svg';

/** An icon from the grid's set, as an SVG that takes the text colour */
export function svg(path: string, size = 14): SVGSVGElement {
  const s = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ width: size, height: size, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) s.setAttribute(k, String(v));
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', path);
  s.append(p);
  return s;
}
