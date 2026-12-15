import { getCellValue, isCellEditable, type CellAddress, type ColumnDef, type GridRow, type RowId } from '@cobalt-grid/core';
import { cellAfterCommit, commitCellEdit, type EditRules, type EditSessionDeps } from '@cobalt-grid/core/internal';
import { editStartFor } from '@cobalt-grid/core/internal/lazy';
import type { EditorContext, EditorInstance, EditorPlacement, EditorRef, EditorSpec, EditTrigger } from '../contracts/editor.js';
import type { FeatureHooks, RenderFeature } from '../contracts/feature.js';
import type { KeyHandler } from '../contracts/view.js';
import { Dirty } from '../contracts/view.js';
import { late, lateLoad } from '../late.js';
import { inlineEditors } from './inline.js';

/** What the host of the adapter gives the editors: the commit path of the grid and its edit rules */
export type EditorHostSession<T> = Omit<EditSessionDeps<T>, 'engine'> & { rules: EditRules };

export interface EditorHostOptions<T> {
  /** The commit path, read at each commit so a changed `invalidEdits` is seen */
  session(): EditorHostSession<T>;
  /** Editors tried before the inline ones, earlier first. A ref loads when it first matches. */
  editors?: ReadonlyArray<EditorSpec<T> | EditorRef<T>>;
  /** Whether a cell can be edited. Without it the column's `editable` and the read-only switch decide. */
  canEdit?(row: GridRow<T>, col: ColumnDef<T>): boolean;
  /** What an editor opens with, when it is not the stored value: the text of a formula as the user reads it */
  initialOf?(row: GridRow<T>, col: ColumnDef<T>): unknown;
}

/** What the adapter drives. `begin` opens an editor, as a key or a double click does. */
export interface EditorHost<T> {
  readonly feature: RenderFeature<T>;
  /** Opens the editor of a cell. False when the cell cannot be edited or is not there. */
  begin(rowIndex: number, colIndex: number, trigger: EditTrigger): boolean;
  /** The key that starts an edit (typing, F2, Enter), for the last stage of the key chain */
  readonly keys: KeyHandler<T>;
}

interface Open<T> {
  rowId: RowId;
  colKey: string;
  placement: EditorPlacement;
  instance: EditorInstance;
  /** What goes into the page: the editor itself, or its pop-up or dialog around it */
  root: HTMLElement;
  ctx: EditorContext<T>;
}

const isRef = <T>(e: EditorSpec<T> | EditorRef<T>): e is EditorRef<T> => 'load' in e;

/**
 * The editor feature of the shared renderer. It opens an editor in the editing cell when the engine says a cell is edited, and closes
 * it when it is not. The editor goes in the cell, in a pop-up under it, or in a dialog, as the column's `editorPlacement` says.
 * Every exit goes through `commitCellEdit`, so the gate, `invalidEdits`, history and events are the grid's own.
 */
export function createEditorHost<T>(opts: EditorHostOptions<T>): EditorHost<T> {
  const specs: ReadonlyArray<EditorSpec<T> | EditorRef<T>> = [...(opts.editors ?? []), ...(inlineEditors as ReadonlyArray<EditorSpec<T>>)];
  const loaded = new Map<string, EditorSpec<T>>();
  let trigger: EditTrigger = { kind: 'api' };
  let beginView: ((ri: number, ci: number, t: EditTrigger) => boolean) | null = null;

  const feature: RenderFeature<T> = {
    id: 'editors',
    part: 'editing',
    cssParts: ['editing'],
    needed: () => true,
    deps: Dirty.EDIT,
    install(ctx): FeatureHooks<T> {
      const { engine, view } = ctx;
      let open: Open<T> | null = null;

      const close = () => {
        const o = open;
        open = null;
        if (!o) return;
        o.instance.destroy();
        o.root.remove();
      };
      const settle = () => {
        engine.setEditingCell(null);
        view.dom.viewport.focus();
      };
      const find = (row: GridRow<T>, col: ColumnDef<T>): EditorSpec<T> | null => {
        for (const s of specs) {
          if (!isRef(s)) {
            if (s.match(col, row)) return s;
            continue;
          }
          if (!s.match(col, row)) continue;
          const have = loaded.get(s.id);
          if (have) return have;
          // The editor loads, and the cell asks again when it is here
          void s.load().then(
            (spec) => {
              loaded.set(s.id, spec);
              ctx.invalidate(Dirty.EDIT);
            },
            (err: unknown) => {
              // The edit has no editor to open, so it ends, and the next one asks for the editor again
              console.error(`Cobalt Grid: the editor "${s.id}" could not be loaded`, err);
              settle();
            }
          );
          return null;
        }
        return null;
      };

      const mount = (row: GridRow<T>, col: ColumnDef<T>, ri: number, ci: number): void => {
        const spec = find(row, col);
        if (!spec) return;
        const placement = (col as { editorPlacement?: EditorPlacement }).editorPlacement ?? 'cell';
        const initial = opts.initialOf?.(row, col) ?? row.formulas?.[col.key] ?? getCellValue(row, col);
        const value = ctx.options().cellValue?.(ri, ci) ?? getCellValue(row, col);
        const target = { rowId: row.id, colKey: col.key };
        const live = () => open !== null && open.rowId === target.rowId && open.colKey === target.colKey;
        const at = (): CellAddress => {
          const s = engine.getState();
          return { rowIndex: Math.max(0, s.visibleRows.findIndex((r) => r.id === target.rowId)), colIndex: Math.max(0, s.visibleColumns.findIndex((c) => c.key === target.colKey)) };
        };
        const commit: EditorContext<T>['commit'] = (typed, move = null) => {
          if (!live()) return;
          const session = opts.session();
          // The commit, the end of the edit and the move draw once
          const blocked = view.hold(() => {
            const out = commitCellEdit({ ...session, engine }, target.rowId, target.colKey, typed);
            if (out.status === 'blocked') return out.message;
            const from = at();
            const s = engine.getState();
            engine.setEditingCell(null);
            const to = cellAfterCommit(move, from, { rows: s.visibleRows.length, cols: s.visibleColumns.length }, session.rules);
            if (to !== from) {
              engine.setActiveCell({ ...to, rowId: s.visibleRows[to.rowIndex]?.id, colKey: s.visibleColumns[to.colIndex]?.key });
              view.scrollToCell(to.rowIndex, to.colIndex);
            }
            return null;
          });
          if (blocked !== null) {
            // The editor stays, with the message
            open!.ctx = { ...open!.ctx, error: blocked };
            open!.instance.update?.(open!.ctx as EditorContext<unknown>);
            open!.instance.focus();
            return;
          }
          // The editor is out of the page when the grid has drawn, so taking the focus from it commits nothing
          view.dom.viewport.focus();
        };
        const cancel = () => {
          if (live()) settle();
        };
        const octx: EditorContext<T> = {
          params: { value, formattedValue: String(value ?? ''), row, column: col, rowIndex: ri, colIndex: ci, context: ctx.options().context },
          initial,
          trigger,
          placement,
          rowMode: false,
          commit,
          cancel,
          blur() {
            if (!live()) return;
            if (opts.session().rules.editBlur === 'cancel') cancel();
            else commit(open!.instance.value(), null);
          },
          commitRange: undefined,
          onDraft: () => undefined,
          t: ctx.t,
        };
        const instance = spec.create(octx);
        let root = instance.el;
        if (placement === 'popup') {
          root = document.createElement('div');
          root.className = 'cg-search-pop cg-editor-pop';
          root.style.position = 'fixed';
          root.appendChild(instance.el);
        } else if (placement === 'dialog') {
          root = document.createElement('div');
          root.className = 'cg-editor-backdrop';
          const box = document.createElement('div');
          box.className = 'cg-editor-dialog cg-editor-pop';
          box.setAttribute('role', 'dialog');
          box.setAttribute('aria-modal', 'true');
          box.setAttribute('aria-label', col.title);
          const title = document.createElement('span');
          title.className = 'cg-editor-dialog-title';
          title.textContent = col.title;
          box.append(title, instance.el);
          root.appendChild(box);
          // A click on the backdrop leaves the editor, so it saves or cancels as `editBlur` says
          root.addEventListener('pointerdown', (e) => {
            if (e.target === root) octx.blur();
          });
        }
        open = { ...target, placement, instance, root, ctx: octx };
        (placement === 'cell' ? view.getCellEl(ri, ci) : view.dom.popupLayer())?.appendChild(root);
        // A pop-up is placed before it takes the focus, so the focus does not scroll the page to where it was not yet put
        if (placement === 'popup') place(open, ri, ci);
        instance.focus();
      };

      /** A pop-up goes under its cell, or over it when there is no room. It follows the cell as the grid scrolls. */
      const place = (o: Open<T>, ri: number, ci: number) => {
        const rect = view.cellRect(ri, ci);
        if (!rect) {
          // The part that measures cells is not in yet. The pop-up is placed when it is.
          if (!late.geometry) void lateLoad('geometry').then((ok) => ok && open === o && place(o, ri, ci));
          return;
        }
        const h = o.root.offsetHeight;
        const win = o.root.ownerDocument.defaultView;
        const flip = win !== null && rect.bottom + h > win.innerHeight && rect.top - h > 0;
        o.root.style.top = `${flip ? rect.top - h : rect.bottom}px`;
        o.root.style.minWidth = `${rect.width}px`;
        if (ctx.options().dir === 'rtl') o.root.style.right = `${(win?.innerWidth ?? 0) - rect.right}px`;
        else o.root.style.left = `${rect.left}px`;
      };

      beginView = (ri, ci, t) => {
        const s = engine.getState();
        const row = s.visibleRows[ri];
        const col = s.visibleColumns[ci];
        if (!row || !col || row.kind === 'group' || row.kind === 'detail' || row.kind === 'loading') return false;
        if (!(opts.canEdit ? opts.canEdit(row, col) : isCellEditable(col, row, s.treeData, s.readOnly))) return false;
        trigger = t;
        engine.setEditingCell({ rowIndex: ri, colIndex: ci, rowId: row.id, colKey: col.key });
        return true;
      };

      return {
        afterPaint() {
          const s = engine.getState();
          const ec = s.editingCell;
          if (open && (!ec || ec.rowId !== open.rowId || ec.colKey !== open.colKey)) close();
          if (!ec) return;
          const ri = ec.rowId !== undefined ? s.visibleRows.findIndex((r) => r.id === ec.rowId) : ec.rowIndex;
          const ci = ec.colKey !== undefined ? s.visibleColumns.findIndex((c) => c.key === ec.colKey) : ec.colIndex;
          const row = s.visibleRows[ri];
          const col = s.visibleColumns[ci];
          if (!row || !col) return;
          if (!open) mount(row, col, ri, ci);
          else if (open.placement === 'cell') {
            // The cell element may have been given to another row, or drawn again
            const cell = view.getCellEl(ri, ci);
            if (cell && open.root.parentNode !== cell) cell.appendChild(open.root);
          } else if (open.placement === 'popup') place(open, ri, ci);
        },
        dispose: close,
      };
    },
  };

  const host: EditorHost<T> = {
    feature,
    begin: (ri, ci, t) => beginView?.(ri, ci, t) ?? false,
    keys: {
      id: 'editStart',
      key(k, _e, kc) {
        if (kc.editing || k.target !== 'body') return 'pass';
        const a = kc.engine.getState().activeCell;
        if (!a) return 'pass';
        const start = editStartFor(k, true);
        if (!start) return 'pass';
        const t: EditTrigger = start.kind === 'key' ? start : { kind: start.kind };
        return host.begin(a.rowIndex, a.colIndex, t) ? 'handled' : 'pass';
      },
    },
  };
  return host;
}
