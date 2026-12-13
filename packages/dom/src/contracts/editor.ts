import type { ColumnDef, GridRow } from '@cobalt-grid/core';
import type { CssPartName } from './feature.js';
import type { CellParams } from './model.js';
import type { ViewOptions } from './view.js';

export type EditorPlacement = 'cell' | 'popup' | 'dialog';
export type EditMove = 'down' | 'up' | 'right' | 'left' | null;
export type EditTrigger =
  /** A printable key started the edit */
  | { kind: 'key'; text: string }
  | { kind: 'f2' }
  | { kind: 'enter' }
  | { kind: 'dblclick' }
  | { kind: 'api' }
  | { kind: 'inPlace' };

/** A tiny first-load stub. The editor itself loads through a lazy part. */
export interface EditorRef<T> {
  readonly id: string;
  /** The lazy part name: 'editors', 'search' or 'editing' */
  readonly part: string;
  match(col: ColumnDef<T>, row: GridRow<T>): boolean;
  load(): Promise<EditorSpec<T>>;
}

export interface EditorSpec<T> {
  /** 'text', 'number', 'date', 'select', 'boolean', 'largeText', 'search' and so on */
  readonly id: string;
  readonly cssParts: readonly CssPartName[];
  /** Earlier specs win. The default text editor matches everything and is last. */
  match(col: ColumnDef<T>, row: GridRow<T>): boolean;
  create(ctx: EditorContext<T>): EditorInstance;
}

export interface EditorContext<T> {
  readonly params: CellParams<T>;
  /** The raw value, or the formula text */
  readonly initial: unknown;
  readonly trigger: EditTrigger;
  readonly placement: EditorPlacement;
  readonly rowMode: boolean;
  readonly draft?: unknown;
  /** The message of `invalidEdits="block"` */
  readonly error?: string;
  commit(value: unknown, move?: EditMove): void;
  cancel(): void;
  /** The editor lost focus. The host reads the editor's value and commits or cancels as `editBlur` says. */
  blur(): void;
  /** Ctrl or Cmd with Enter. Absent in row mode. */
  commitRange?(value: unknown): void;
  onDraft(value: unknown): void;
  t: ViewOptions<T>['t'];
}

export interface EditorInstance {
  /** The editor's root, placed by the view in the cell, popup or dialog */
  readonly el: HTMLElement;
  focus(): void;
  value(): unknown;
  /** Keys the editor wants before the session's rules. Return true when consumed. */
  key?(e: KeyboardEvent): boolean;
  /** A new error, or new params in row mode */
  update?(ctx: EditorContext<unknown>): void;
  destroy(): void;
}

/** What a framework editor slot receives. Matches React `CellEditorParams` one to one. */
export interface EditorSlotParams<T> {
  value: unknown;
  initialText: string | null;
  row: GridRow<T>;
  column: ColumnDef<T>;
  commit: (value: unknown, move?: EditMove) => void;
  cancel: () => void;
  error?: string;
  errorTick?: number;
  autoFocus?: boolean;
  rowMode?: boolean;
  draft?: unknown;
  onDraft?: (value: unknown) => void;
  cancelOnBlur?: () => boolean;
  commitRange?: (value: unknown) => void;
  context?: unknown;
}
