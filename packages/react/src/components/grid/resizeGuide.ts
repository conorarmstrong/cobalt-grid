/** The guide line of `columnResizeMode: 'onRelease'`. It sits at the edge the column would have, inside its limits. */
export function createResizeGuide(
  root: HTMLElement,
  col: { minWidth?: number; maxWidth?: number },
  start: { x: number; width: number; scale: number; rtl: boolean; rightPinned: boolean }
) {
  const guide = root.appendChild(root.ownerDocument.createElement('div'));
  guide.className = 'cg-resize-guide';
  const move = (width: number) => {
    const w = Math.max(col.minWidth ?? 48, Math.min(col.maxWidth ?? 1200, width));
    const sign = (start.rtl ? -1 : 1) * (start.rightPinned ? -1 : 1);
    guide.style.left = `${start.x + (w - start.width) * start.scale * sign - root.getBoundingClientRect().left - root.clientLeft}px`;
  };
  move(start.width);
  return { move, remove: () => guide.remove() };
}
