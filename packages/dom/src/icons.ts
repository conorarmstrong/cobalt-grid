const PATHS = {
  sortAsc: 'M8 3v10M4 7l4-4 4 4',
  sortDesc: 'M8 13V3M4 9l4 4 4-4',
  filter: 'M2.5 3.5h11l-4.2 5v4l-2.6 1v-5z',
  menu: 'M3 4.5h10M3 8h10M3 11.5h10',
  chevronRight: 'M6 3.5 10.5 8 6 12.5',
  chevronDown: 'M3.5 6 8 10.5 12.5 6',
  close: 'M3.5 3.5l9 9M12.5 3.5l-9 9',
} as const;

export type HeaderIconName = keyof typeof PATHS;

const SVG_NS = 'http://www.w3.org/2000/svg';

/** An icon of the grid's own set, drawn as the React `Icon` does. Icons that point along the inline axis are mirrored in right-to-left layouts. */
export function createIcon(name: HeaderIconName, size: number, doc: Document = document): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', name === 'chevronRight' ? 'cg-icon cg-icon-dir' : name === 'filter' ? 'cg-icon cg-icon-closed' : 'cg-icon');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = doc.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', PATHS[name]);
  svg.appendChild(path);
  return svg;
}
