// The editor feature of the shared view, and the rules of the editors it places in a pop-up or a dialog. This is its own download:
// it loads at idle once the grid has its editing code, or sooner when an edit asks for it.
import type { ColumnDef, GridRow } from '@cobalt-grid/core';
import { DEFAULT_EDIT_RULES, type EditSessionDeps } from '@cobalt-grid/core/internal';
import { createEditorHost, type EditorHost } from '@cobalt-grid/dom/editors';

export type { EditorHost };

/** The editors of the element: the commit path is the editing code's, and the rules are the defaults. */
export function createElementEditorHost<T>(deps: {
  session: () => EditSessionDeps<T>;
  canEdit(row: GridRow<T>, col: ColumnDef<T>): boolean;
  initialOf(row: GridRow<T>, col: ColumnDef<T>): unknown;
}): EditorHost<T> {
  return createEditorHost<T>({ session: () => ({ ...deps.session(), rules: DEFAULT_EDIT_RULES }), canEdit: deps.canEdit, initialOf: deps.initialOf });
}

export const EDITOR_HOST_CSS = `
.cg-editor-pop{position:fixed;z-index:10000;box-sizing:border-box;padding:4px;color:var(--cg-text);background:var(--cg-surface-elevated);border:1px solid var(--cg-border-strong);border-radius:8px;box-shadow:var(--cg-shadow)}
.cg-editor-pop .cg-cell-editor:not(.cg-editor-ghost){box-sizing:border-box;min-width:160px;height:32px}
.cg-editor-backdrop{position:fixed;inset:0;z-index:10000;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.35)}
.cg-editor-dialog{box-sizing:border-box;display:flex;flex-direction:column;gap:8px;min-width:min(360px,90vw);max-width:90vw;max-height:90vh;padding:16px;overflow:auto;color:var(--cg-text);background:var(--cg-surface-elevated);border:1px solid var(--cg-border-strong);border-radius:8px;box-shadow:0 12px 40px rgba(0,0,0,.35)}
.cg-editor-dialog-title{font-weight:600}
.cg-cell-editor{width:100%;box-sizing:border-box;background:var(--cg-bg);color:var(--cg-text);border:1px solid var(--cg-accent);border-radius:3px;padding:2px 5px;font:inherit}
.cg-cell-editor-num{text-align:end}
.cg-cell-editor-invalid{border-color:var(--cg-danger)}
`;
