// Where the side bar has put the pivot panel, by element. The pivot part draws the panel there while a box is set, in place of under the grid.
export const pivotSide = new WeakMap<HTMLElement, HTMLElement>();

// The panel the side bar had open when it went with its element, by element, so it opens again when the element comes back.
export const sideOpen = new WeakMap<HTMLElement, string>();
