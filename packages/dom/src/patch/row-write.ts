import type { RowModel } from '../contracts/model.js';
import { cssValue } from '../model/css-value.js';
import { writeCell } from './cell-patch.js';
import { make } from './dom-util.js';
import { createVNode } from './vnode-patch.js';

/**
 * Makes the element of a row from its model: `.cg-row` with the leading utility cells, the pinned left cells, `.cg-center` with the
 * centre cells, the pinned right cells and the trailing utility cells. It writes a fresh row each time. The row pool, which keeps
 * rows between frames, uses `patchCell` for the cells and this order for the row.
 */
export function writeRow(doc: Document, m: RowModel): HTMLElement {
  const el = make(doc, 'div', m.cls.join(' '), { role: 'row', 'aria-rowindex': String(m.ariaRowIndex) });
  for (const k of Object.keys(m.attrs)) {
    if (m.attrs[k] !== undefined) el.setAttribute(k, m.attrs[k] as string);
    else el.removeAttribute(k);
  }
  for (const k of Object.keys(m.style)) {
    const v = cssValue(k, m.style[k]);
    if (v !== null) el.style.setProperty(k, v);
  }
  const lead = (m.lead ?? []).map((n) => createVNode(doc, n));
  if (m.bare) {
    el.append(...lead);
    return el;
  }
  const center = make(doc, 'div', 'cg-center');
  center.style.width = `${m.centerWidth}px`;
  const zone = (z: 'left' | 'center' | 'right', list: RowModel['cells']) => list.filter((c) => c.zone === z).map((c) => writeCell(doc, c));
  center.append(...zone('center', m.cells));
  el.append(...lead, ...zone('left', m.utility), ...zone('left', m.cells), center, ...zone('right', m.cells), ...zone('right', m.utility));
  return el;
}
