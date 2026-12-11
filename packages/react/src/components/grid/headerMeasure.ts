/** Vertical room around a header label, in pixels */
const LABEL_PAD = 14;
/** Room kept beside a label for the sort mark and the menu button, in pixels */
const LABEL_SIDE = 58;

export interface Measurable {
  key: string;
  title: string;
  wrapHeader?: boolean;
  headerOrientation?: 'horizontal' | 'vertical';
}

/**
 * The height the header row needs for its wrapped or vertical labels, measured on hidden copies of
 * the cells so the result does not depend on which columns are drawn. Undefined when no label
 * needs more than the row's own height.
 */
export function measureHeaderHeight(header: HTMLElement, columns: ReadonlyArray<Measurable>, widths: ReadonlyArray<number>): number | undefined {
  let need = 0;
  const doc = header.ownerDocument;
  const probe = doc.createElement('div');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;inset-inline-start:0;top:0;height:auto';
  header.appendChild(probe);
  try {
    columns.forEach((c, i) => {
      const vertical = c.headerOrientation === 'vertical';
      if (!c.wrapHeader && !vertical) return;
      const cell = doc.createElement('div');
      cell.className = `cg-header-cell${vertical ? ' cg-header-vertical' : ''}`;
      cell.style.cssText = `position:static;height:auto;width:${widths[i]}px;padding-inline-end:${LABEL_SIDE}px`;
      const label = doc.createElement('span');
      label.className = `cg-header-label${c.wrapHeader ? ' cg-header-wrap' : ''}`;
      label.textContent = c.title;
      cell.appendChild(label);
      probe.appendChild(cell);
      need = Math.max(need, label.getBoundingClientRect().height + LABEL_PAD);
    });
  } finally {
    header.removeChild(probe);
  }
  const theme = parseFloat(getComputedStyle(header.parentElement ?? header).getPropertyValue('--cg-header-height'));
  return need > (Number.isFinite(theme) ? theme : 0) ? Math.ceil(need) : undefined;
}
