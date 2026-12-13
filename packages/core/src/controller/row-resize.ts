/** Shortest and tallest a row may be set to by hand */
export const ROW_RESIZE_MIN = 16;
export const ROW_RESIZE_MAX = 800;
/** What Alt + Shift + Page Up or Page Down changes the height by */
export const ROW_RESIZE_STEP = 10;

export const clampRowHeight = (h: number): number => Math.min(ROW_RESIZE_MAX, Math.max(ROW_RESIZE_MIN, Math.round(h)));

/** The height a drag gives a row: it started at `start`, the pointer moved `dy` screen pixels, and the grid is drawn at `scale` */
export const draggedRowHeight = (start: number, dy: number, scale: number): number => clampRowHeight(start + dy / (scale || 1));
