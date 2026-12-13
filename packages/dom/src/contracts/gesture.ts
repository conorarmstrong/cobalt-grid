import type { GridEngine, GridState } from '@cobalt-grid/core';
import type { EditSessionDeps } from '@cobalt-grid/core/internal';
import type { CssPartName } from './feature.js';
import type { CellHit, GridView, GridViewCallbacks, KeyHandler, ViewOptions } from './view.js';

/** A tiny first-load stub. The gesture itself loads through a lazy part. */
export interface GestureRef<T> {
  readonly id: string;
  /** 'rowDrag', 'touch', 'fill' or 'selectionTools' */
  readonly part: string;
  needed(options: ViewOptions<T>, state: GridState<T>): boolean;
  load(): Promise<GestureSpec<T>>;
}

export type GestureId = 'rangeDrag' | 'fillHandle' | 'rowDrag' | 'rowResize' | 'cellDnd' | 'touch' | 'inPlaceEdit' | (string & {});

export interface GestureSpec<T> {
  readonly id: GestureId;
  readonly cssParts: readonly CssPartName[];
  /** Higher runs first. Touch 100, fillHandle 90, rowDrag 80, rowResize 70, inPlaceEdit 60, cellDnd 50, rangeDrag 10. */
  readonly priority: number;
  readonly pointerTypes: ReadonlyArray<'mouse' | 'pen' | 'touch'>;
  /** Decides on pointerdown. Returns a session to take the gesture, or null to pass. */
  start(e: PointerEvent, hit: CellHit | null, ctx: GestureContext<T>): GestureSession | null;
  /** HTML5 drag and drop: a drag that starts on a row's handle or on the row. Returns true when the gesture took it. */
  dragStart?(e: DragEvent, hit: CellHit | null, ctx: GestureContext<T>): boolean;
  /** HTML5 drag and drop (cell DnD, external drops) */
  dragOver?(e: DragEvent, hit: CellHit | null, ctx: GestureContext<T>): boolean;
  drop?(e: DragEvent, hit: CellHit | null, ctx: GestureContext<T>): boolean;
  keys?: KeyHandler<T>;
}

export interface GestureSession {
  /** True when the adapter's own press handlers still run: the session only follows the pointer. Default false. */
  readonly passThrough?: boolean;
  /** Auto-scroll while the pointer is near or past the body edges */
  readonly autoScroll: boolean;
  readonly cursor?: string;
  /** The pointer moved. `hit` comes from `view.pointToCell(x, y, { clamp: true })`. */
  move(e: PointerEvent, hit: CellHit | null): void;
  /** Called after each auto-scroll step with a fresh hit for the last pointer position */
  scrolled?(hit: CellHit | null): void;
  end(e: PointerEvent, hit: CellHit | null): void;
  /** Escape, pointercancel, blur or destroy */
  cancel(): void;
}

export interface GestureContext<T> {
  readonly engine: GridEngine<T>;
  readonly view: GridView<T>;
  options(): ViewOptions<T>;
  /** Drop marks, ghost rows and range previews: `view.dom.bodyLayer` */
  layer: HTMLElement;
  /** The edit gate and commit, for fill and in-place edits */
  edit: EditSessionDeps<T>;
  callbacks: GridViewCallbacks<T>;
  /** Long press and double tap timing for touch */
  now(): number;
}
