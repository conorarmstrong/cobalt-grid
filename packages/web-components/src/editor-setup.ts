import type { ColumnDef, GridEngine, GridRow, GridState } from '@cobalt-grid/core';
import type { GridView, RenderFeature } from '@cobalt-grid/dom/internal';
import type { EditController } from './edit.js';
import type { EditorHost } from './editor-host.js';
import type { InPlace } from './in-place.js';
import { editorHostPart, inPlacePart } from './parts.js';
import type { ElementColumn } from './renderers.js';

/** What the shared editors and the in-place edits need of the element */
export interface EditorSetupHost<T extends Record<string, unknown>> {
  engine: GridEngine<T>;
  edit: EditController<T>;
  view(): GridView<T> | null;
  /** The features the view draws with. Setting it gives the view the editor feature. */
  features: { get(): Array<RenderFeature<T>>; set(next: Array<RenderFeature<T>>): void };
  addCss(css: string): void;
  viewport: HTMLElement;
  isEditable(col: ColumnDef<T>, row: GridRow<T>): boolean;
  isEditing(): boolean;
  /** What a cell shows when edited: a formula as A1 text */
  displayValue(row: GridRow<T>, col: ColumnDef<T>): unknown;
  isRtl(): boolean;
}

/**
 * What the element adds on top of its own editor once the editing code is in: the shared editors, which open in the cell, in a
 * pop-up or in a dialog, and the in-place edits of rating and progress cells. Each is a part of its own that loads when it is wanted.
 */
export class EditorSetup<T extends Record<string, unknown>> {
  readonly #h: EditorSetupHost<T>;
  #host: EditorHost<T> | null = null;
  #dropped = false;
  #inPlace: InPlace<T> | null = null;
  #inPlacePending = false;

  constructor(host: EditorSetupHost<T>) {
    this.#h = host;
    // The editors download at idle. An element that was drawn after they loaded takes them at once.
    const load = () => void editorHostPart.load().then(() => this.sync(host.engine.getState()));
    if (editorHostPart.get()) this.sync(host.engine.getState());
    else if ('requestIdleCallback' in globalThis) requestIdleCallback(load);
    else setTimeout(load, 0);
  }

  /** Called after each frame: puts in what has loaded and what the columns ask for */
  sync(state: GridState<T>): void {
    const h = this.#h;
    // The editors load at idle, and by then the element may have another engine and a setup of its own
    if (this.#dropped) return;
    const mod = editorHostPart.get();
    // An open editor is the element's own, and finishes first
    if (mod && !this.#host && h.view() && !h.isEditing()) {
      const host = (this.#host = mod.createElementEditorHost<T>({
        session: () => h.edit.session,
        canEdit: (row, col) => h.isEditable(col, row),
        initialOf: h.displayValue,
      }));
      h.addCss(mod.EDITOR_HOST_CSS);
      h.features.set([...h.features.get(), host.feature as RenderFeature<T>]);
    }
    if (!this.#inPlace && !this.#inPlacePending && state.visibleColumns.some((c) => (c as ElementColumn<T>).editInPlace)) {
      this.#inPlacePending = true;
      void inPlacePart.load().then((m) => {
        this.#inPlacePending = false;
        if (m && !this.#inPlace) {
          this.#inPlace = new m.InPlace<T>({ viewport: h.viewport, engine: h.engine, edit: () => h.edit, isEditable: h.isEditable, isRtl: h.isRtl });
        }
      });
    }
  }

  /** The element has another engine: the editor this made goes, and the next setup makes its own */
  drop(): void {
    this.#dropped = true;
    const feature = this.#host?.feature as RenderFeature<T> | undefined;
    if (feature) this.#h.features.set(this.#h.features.get().filter((f) => f !== feature));
  }

  /**
   * Starts an edit, or does what the key does in place. Undefined while the shared editors are not in, and then the element's own editor
   * opens, so a number typed at once is not lost.
   */
  start(rowIndex: number, colIndex: number, text: string | undefined, trigger: 'f2' | 'dblclick'): boolean | undefined {
    if (text !== undefined && this.#inPlace?.key(rowIndex, colIndex, text)) return true;
    return this.#host?.begin(rowIndex, colIndex, text !== undefined ? { kind: 'key', text } : { kind: trigger });
  }
}
