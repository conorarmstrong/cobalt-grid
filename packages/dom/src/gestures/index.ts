// The gestures of the shared body, for an adapter to hand to `createGridView`. Column resize and reorder are header gestures with their own modules.
export { rangeDragGesture, type RangeDragOptions } from './range-drag.js';
export { fillHandleGesture } from './fill-handle.js';
export { rowResizeGesture } from './row-resize.js';
export { rowDragGesture } from './row-drag.js';
export { createGestureHost, type GestureHost, type GestureHostDeps } from './host.js';
export { edgeDepth, edgeSpeed, scrollStep, signedSpeed, createAutoScroller, scrollArea, EDGE_ZONE, MAX_SPEED, type ScrollArea, type Insets, type AutoScroller, type AutoScrollOptions } from './auto-scroll.js';
