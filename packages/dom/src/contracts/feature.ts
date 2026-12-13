import type { ColumnDef, GridEngine, GridRow, GridState, RowId } from '@cobalt-grid/core';
import type { ColumnLayout } from '../layout.js';
import type { CellContent, CellModel, CellParams, PoolRow, RowBodyModel, RowKind, RowModel } from './model.js';
import type { VNode } from './vnode.js';
import type { CellHit, DirtyMask, DomEventType, GridView, KeyHandler, ViewOptions, ViewportSnapshot } from './view.js';

/** A name in packages/dom/src/css/parts.json */
export type CssPartName = string;

export type FeatureId =
  | 'groupRows' | 'totals' | 'tree' | 'detail' | 'detailGrid' | 'fullWidth' | 'spans' | 'merges'
  | 'frozenRows' | 'stickyGroups' | 'autoHeight' | 'rowNumbers' | 'footerRow' | 'flash' | 'tooltips'
  | 'wrapText' | 'rowStyling' | 'density' | 'hoverColumn' | 'richContent' | 'conditionalFormat'
  | 'notes' | 'findHighlight' | 'remoteCursors' | 'captions' | 'cardView' | 'overlays' | 'loadingRows'
  | (string & {});

/** A tiny first-load stub. The module itself loads through a lazy part. */
export interface FeatureRef<T> {
  readonly id: FeatureId;
  /** The lazy part name. An existing part name where one exists. */
  readonly part: string;
  /** Pure and cheap. Called on update() and on engine emit with OPTIONS, ROWS or COLUMNS dirty. */
  needed(options: ViewOptions<T>, state: GridState<T>): boolean;
  /** core `createLazyPart(...).load`, shared by every grid on the page */
  load(): Promise<RenderFeature<T>>;
}

export interface RenderFeature<T> {
  readonly id: FeatureId;
  readonly part: string;
  readonly cssParts: readonly CssPartName[];
  needed(options: ViewOptions<T>, state: GridState<T>): boolean;
  /** Dirty bits that should rebuild models for this feature */
  readonly deps: DirtyMask;
  /** Called once per view when first needed. Returns the hooks. */
  install(ctx: FeatureContext<T>): FeatureHooks<T>;
}

export interface AnchorToken {
  readonly rowId: RowId;
  readonly offset: number;
}

export interface FeatureContext<T> {
  readonly engine: GridEngine<T>;
  readonly view: GridView<T>;
  options(): ViewOptions<T>;
  /** Marks rows or everything dirty from a timer or an async result */
  invalidate(mask: DirtyMask, rows?: Iterable<RowId>): void;
  /** The scroll anchor service: capture before heights change, restore after */
  anchor: { capture(): AnchorToken; restore(token: AnchorToken): void };
  /** For row-level keep-alive (span origins, detail rows with focus) */
  keepAlive(rowId: RowId, reason: string): () => void;
  /** Layout contributions are read by the view. Features may read the computed layout. */
  layout(): ColumnLayout<T>;
  /** Whether the framework draws this kind of whole-row content. When it does not, the feature draws a default. Added in step 5. */
  wantsRow(kind: 'groupRow' | 'detail' | 'fullWidth' | 'caption' | 'expandIcon' | 'loadingCell'): boolean;
  t: ViewOptions<T>['t'];
}

/** Hooks run in feature array order. Every hook is optional. */
export interface FeatureHooks<T> {
  // ---- layout (compute phase, before models)
  /** Utility widths and pinned bands. rowNumbers sets rowNumberWidth. footerRow and frozenRows add bands. */
  layout?(input: LayoutInput<T>): LayoutContribution;
  /** Spans: the view calls this when computing the column range (spanAwareStart) and cell widths */
  span?(ri: number, ci: number): { colSpan: number; rowSpan: number; covered: boolean } | undefined;
  maxColSpan?(): number;

  // ---- model build (compute phase)
  /** Claims a row kind. The first feature to return non-null wins. */
  rowKind?(row: GridRow<T>, ri: number): RowKindWriter<T> | null;
  /** Adds classes, attrs and style to a row. Returns a key part, or '' when this row has nothing from this feature. */
  rowModel?(m: RowModel, row: GridRow<T>, ri: number): string;
  /** Claims cell content for a column (rich types, actions). Called once per column per COLUMNS change. */
  cellContent?(col: ColumnDef<T>): ContentBuilder<T> | null;
  /** Decorates a cell: classes, title, before and after VNodes. Returns a key part. */
  cellModel?(m: CellModel, p: CellParams<T>, ri: number): string;
  /**
   * Says which columns `cellModel` and `cellContent` touch. The view writes the cells of the other columns on its quick path, which skips
   * the models, so a feature that decorates a few columns does not take the quick path from the rest. Asked once per column per frame.
   * Without it, a feature with `cellModel` or `cellContent` may touch every cell. Only for a feature that has no other row hook.
   */
  columns?(col: ColumnDef<T>): boolean;

  // ---- write and after phases
  /** Writes into the DOM after the core patch of a row. Only for what a VNode cannot express (animations restart). */
  patchRow?(row: PoolRow, m: RowModel): void;
  /** Read phase of the next frame: DOM measurements (auto height). Returns the rows whose height changed. */
  measure?(rows: ReadonlyArray<PoolRow>): ReadonlyArray<{ rowId: RowId; height: number }> | void;
  afterPaint?(v: ViewportSnapshot): void;

  // ---- input
  /** Runs before the view's own handlers for this event. Return true to stop. */
  event?(type: DomEventType, e: Event, hit: CellHit | null): boolean;
  keys?: KeyHandler<T>;
  /** Actions of the `data-cg-action` attributes that this feature drew */
  actions?: Readonly<Record<string, (hit: CellHit, e: Event) => void>>;

  dispose?(): void;
}

export interface LayoutInput<T> {
  state: GridState<T>;
  options: ViewOptions<T>;
  viewport: ViewportSnapshot;
}

export interface LayoutContribution {
  rowNumberWidth?: number;
  /** Extra row bands drawn by the same row writer in their own container */
  bands?: ReadonlyArray<RowBand>;
  /** Replaces the body entirely (card view). Only one feature may return this. */
  body?: BodyTakeover;
}

export interface RowBand {
  id: string;
  /** Container placement. 'stickyTop' stays under the header while its rows scroll (sticky groups and totals). */
  place: 'top' | 'bottom' | 'stickyTop' | 'stickyBottom';
  rows: ReadonlyArray<{ rowId: RowId; ri: number; zone: 'body' | 'pinnedTop' | 'pinnedBottom' | 'band' }>;
  cls: string;
}

export interface RowKindWriter<T> {
  kind: RowKind;
  /** Builds RowModel.body. The view still builds cls, attrs, style and cells for kinds that keep cells (total rows). */
  model(row: GridRow<T>, ri: number, env: { colStart: number; colEnd: number; layout: ColumnLayout<T> }): { body: RowBodyModel | null; keepCells: boolean; key: string; lead?: ReadonlyArray<VNode>; bare?: boolean };
  /** Step 5 draws the body of a row from `lead` and `bare` of the model, as VNodes, so the three writers share it. The three below are not called. */
  create?(rowEl: HTMLElement): void;
  patch?(rowEl: HTMLElement, body: RowBodyModel | null): { slotParent: HTMLElement | null };
  serialize?(body: RowBodyModel | null): VNode[];
}

export interface ContentBuilder<T> {
  /** Output for a cell. 'text' when the value has nothing rich. */
  build(p: CellParams<T>, interactive: boolean): CellContent;
  /** Key part for the content, normally derived from the value and the formatted value */
  key(p: CellParams<T>): string;
}

export interface BodyTakeover {
  mount(container: HTMLElement): void;
  paint(v: ViewportSnapshot): void;
  unmount(): void;
  /** Hit test inside the takeover, for gestures and events */
  cellAt(target: EventTarget | null): CellHit | null;
}
