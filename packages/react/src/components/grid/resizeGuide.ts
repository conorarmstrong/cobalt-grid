/**
 * The guide line of `columnResizeMode: 'onRelease'`. It is drawn inside the grid root and follows the
 * edge the column would have, kept inside the column's limits.
 */
export function createResizeGuide(
  root: HTMLElement,
  col: { minWidth?: number; maxWidth?: number },
  start: { x: number; width: number; scale: number; rtl: boolean; rightPinned: boolean }
): { move: (width: number) => void; remove: () => void } {
  const guide = root.ownerDocument.createElement('div');
  guide.className = 'cg-resize-guide';
  guide.setAttribute('aria-hidden', 'true');
  root.appendChild(guide);
  const move = (width: number) => {
    const box = root.getBoundingClientRect();
    const clamped = Math.max(col.minWidth ?? 48, Math.min(col.maxWidth ?? 1200, width));
    const shift = (clamped - start.width) * start.scale * (start.rtl ? -1 : 1) * (start.rightPinned ? -1 : 1);
    guide.style.left = `${start.x + shift - box.left - root.clientLeft}px`;
  };
  move(start.width);
  return { move, remove: () => guide.remove() };
}
