'use client';

import React, {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useIsomorphicLayoutEffect } from '../hooks/useIsomorphicLayoutEffect.js';
import {
  Workbook,
  WorkbookError,
  createWorkbookFormulaProvider,
  workbookFromXlsx,
  workbookToXlsxBytes,
  type CellMerge,
  type ColourScale,
  type ColumnDef,
  type ConditionalFormat,
  type FormulaCellProvider,
  type SheetNameError,
  type WorkbookEvent,
  type WorkbookSheet,
  type WorkbookSheetInit,
} from '@cobalt-grid/core';
import { CobaltGrid, type CobaltGridProps, type CobaltGridTheme } from './CobaltGrid.js';
import { addLocaleText, createTranslator, type LocaleKey, type LocalePack, type LocaleCode, useLocaleText } from './grid/locale.js';
import { LAZY_LOCALE_TEXT } from './grid/localeLazy.js';

// These components show strings the grid itself does not, so they bring them
addLocaleText(LAZY_LOCALE_TEXT);

type Rec = Record<string, unknown>;

// Stable, so React runs it when the rename box appears and not on every keystroke
const selectText = (el: HTMLInputElement | null): void => el?.select();

/** Imperative handle, filled in `apiRef` */
export interface CobaltWorkbookApi {
  readonly workbook: Workbook;
  /** The whole workbook as `.xlsx` bytes */
  exportXlsx: () => Uint8Array;
  /** Replaces the workbook with the contents of an `.xlsx` file */
  importXlsx: (bytes: Uint8Array | ArrayBuffer) => Promise<Workbook>;
}

const workbookKeys = new WeakMap<Workbook, number>();
let workbookCount = 0;
function workbookKey(wb: Workbook): number {
  let key = workbookKeys.get(wb);
  if (key === undefined) workbookKeys.set(wb, (key = ++workbookCount));
  return key;
}

export interface CobaltWorkbookProps {
  /**
   * A workbook you own. When omitted the component makes its own from `defaultSheets`.
   * With your own workbook, an import calls `onImport` and leaves the swap to you.
   */
  workbook?: Workbook;
  /** Sheets for the workbook the component makes. Ignored when `workbook` is set. */
  defaultSheets?: WorkbookSheetInit[];
  /**
   * The active sheet id. Applied on mount and again when it changes. With `onActiveSheetChange`
   * too, it is controlled: the workbook shows this sheet and asks the callback to change it.
   */
  activeSheetId?: string;
  onActiveSheetChange?: (sheetId: string) => void;
  /** Fired after a sheet is added, removed, renamed, moved or activated, whoever caused it */
  onWorkbookChange?: (event: WorkbookEvent, workbook: Workbook) => void;
  /** Fired after an `.xlsx` file was read. The argument is the new workbook. */
  onImport?: (workbook: Workbook) => void;
  onImportError?: (error: unknown) => void;
  /** Ask before a sheet is deleted. Defaults to `window.confirm` with the localised question. */
  confirmDelete?: (sheetName: string) => boolean;
  /** No adding, renaming, deleting, duplicating or reordering, and no cell edits */
  readOnly?: boolean;
  /** Show the import and export buttons. Import is hidden in read-only mode. Default true. */
  showFileButtons?: boolean;
  /** Name of the exported file, without extension. Default `workbook`. */
  fileName?: string;
  theme?: CobaltGridTheme;
  height?: number | string;
  className?: string;
  style?: React.CSSProperties;
  localeText?: LocalePack | LocaleCode;
  /** Passed to every sheet's `CobaltGrid` */
  gridProps?: Partial<
    Omit<CobaltGridProps<Rec>, 'engine' | 'formulaSheet' | 'extendFormulaProvider' | 'frozenRows' | 'columns' | 'rows' | 'theme' | 'height' | 'localeText'>
  >;
  apiRef?: React.MutableRefObject<CobaltWorkbookApi | null>;
}

const NAME_ERROR_KEY: Record<SheetNameError, LocaleKey> = {
  empty: 'sheetNameEmpty',
  'too-long': 'sheetNameTooLong',
  'invalid-characters': 'sheetNameInvalid',
  apostrophe: 'sheetNameApostrophe',
  duplicate: 'sheetNameDuplicate',
};

const extenderCache = new WeakMap<Workbook, Map<string, (base: FormulaCellProvider) => FormulaCellProvider>>();

const readOnlyCache = new WeakMap<ColumnDef<Rec>[], ColumnDef<Rec>[]>();

function readOnlyColumns(cols: ColumnDef<Rec>[]): ColumnDef<Rec>[] {
  let out = readOnlyCache.get(cols);
  if (!out) {
    out = cols.map((c) => ({ ...c, editable: false }));
    readOnlyCache.set(cols, out);
  }
  return out;
}

const frozenColumnsCache = new WeakMap<ColumnDef<Rec>[], Map<number, ColumnDef<Rec>[]>>();

/** The columns of a sheet with its first `frozenColumns` pinned left. Cached, so an unchanged sheet keeps its array. */
function withFrozenColumns(cols: ColumnDef<Rec>[], frozenColumns: number): ColumnDef<Rec>[] {
  const n = Math.min(frozenColumns, cols.length);
  if (n <= 0) return cols;
  let byCount = frozenColumnsCache.get(cols);
  if (!byCount) frozenColumnsCache.set(cols, (byCount = new Map()));
  let out = byCount.get(n);
  if (!out) byCount.set(n, (out = cols.map((c, i) => (i < n ? { ...c, pinned: 'left' as const } : c))));
  return out;
}

function downloadBytes(bytes: Uint8Array, filename: string): void {
  const blob = new Blob([bytes as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function readFileBytes(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') return file.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
}

interface RenameState {
  id: string;
  draft: string;
  error: SheetNameError | null;
}

interface MenuState {
  id: string;
  x: number;
  y: number;
}

/**
 * A workbook: one grid per sheet and an Excel-style tab strip. Sheets you have visited
 * stay mounted, so each keeps its scroll position, selection, sort and filters.
 */
export function CobaltWorkbook(props: CobaltWorkbookProps) {
  const {
    workbook: workbookProp,
    defaultSheets,
    activeSheetId: activeProp,
    onActiveSheetChange,
    onWorkbookChange,
    onImport,
    onImportError,
    confirmDelete,
    readOnly = false,
    showFileButtons = true,
    fileName = 'workbook',
    theme = 'obsidian',
    height = 540,
    className = '',
    style,
    localeText,
    gridProps,
    apiRef,
  } = props;

  const pack = useLocaleText(localeText);
  const t = useMemo(() => createTranslator(pack), [pack]);
  const baseId = useId();

  const [ownWorkbook, setOwnWorkbook] = useState(
    () => new Workbook({ sheets: defaultSheets, activeSheetId: activeProp })
  );
  const wb = workbookProp ?? ownWorkbook;

  // Re-render on every structural change. The revision is the snapshot.
  const subscribe = useCallback((cb: () => void) => wb.subscribe(() => cb()), [wb]);
  useSyncExternalStore(subscribe, () => wb.getRevision(), () => wb.getRevision());

  const sheets = wb.sheets;
  const controlled = activeProp !== undefined && onActiveSheetChange !== undefined;
  const activeId =
    controlled && sheets.some((s) => s.id === activeProp) ? (activeProp as string) : wb.activeSheetId;

  // ---- callbacks kept in refs so effects do not resubscribe ----
  const onChangeRef = useRef(onWorkbookChange);
  onChangeRef.current = onWorkbookChange;
  const onActiveRef = useRef(onActiveSheetChange);
  onActiveRef.current = onActiveSheetChange;
  const lastNotifiedActive = useRef(wb.activeSheetId);

  useEffect(() => {
    lastNotifiedActive.current = wb.activeSheetId;
    return wb.subscribe((event) => {
      onChangeRef.current?.(event, wb);
      if (wb.activeSheetId !== lastNotifiedActive.current) {
        lastNotifiedActive.current = wb.activeSheetId;
        onActiveRef.current?.(wb.activeSheetId);
      }
    });
  }, [wb]);

  // A controlled id drives the workbook too, so exports and the model agree with the screen
  useEffect(() => {
    if (controlled && sheets.some((s) => s.id === activeProp) && wb.activeSheetId !== activeProp) {
      lastNotifiedActive.current = activeProp as string;
      wb.setActiveSheet(activeProp as string);
    }
  }, [controlled, activeProp, sheets, wb]);

  // A value with no callback sets the sheet once it exists, and leaves the user free after that
  const appliedActive = useRef<{ wb: Workbook; id: string | undefined } | null>(null);
  useEffect(() => {
    if (controlled || activeProp === undefined) return;
    const last = appliedActive.current;
    if (last && last.wb === wb && last.id === activeProp) return;
    if (!wb.sheets.some((s) => s.id === activeProp)) return;
    appliedActive.current = { wb, id: activeProp };
    if (wb.activeSheetId !== activeProp) wb.setActiveSheet(activeProp);
  }, [controlled, activeProp, wb, sheets]);

  const select = useCallback(
    (id: string) => {
      if (controlled) {
        if (id !== activeId) onActiveRef.current?.(id);
      } else {
        wb.setActiveSheet(id);
      }
    },
    [controlled, activeId, wb]
  );

  // ---- own workbook is released when replaced or unmounted ----

  // ---- import and export ----
  const [importError, setImportError] = useState(false);
  const fileInput = useRef<HTMLInputElement | null>(null);

  const exportXlsx = useCallback(() => workbookToXlsxBytes(wb), [wb]);

  const importXlsx = useCallback(
    async (bytes: Uint8Array | ArrayBuffer) => {
      const next = await workbookFromXlsx(bytes);
      setImportError(false);
      if (!workbookProp) {
        setOwnWorkbook((prev) => {
          prev.dispose();
          return next;
        });
      }
      onImport?.(next);
      if (next.activeSheetId !== activeId) onActiveRef.current?.(next.activeSheetId);
      return next;
    },
    [workbookProp, onImport, activeId]
  );

  useEffect(() => {
    if (!apiRef) return;
    apiRef.current = { workbook: wb, exportXlsx, importXlsx };
    return () => {
      apiRef.current = null;
    };
  }, [apiRef, wb, exportXlsx, importXlsx]);

  const onFileChosen = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      await importXlsx(await readFileBytes(file));
    } catch (err) {
      setImportError(true);
      onImportError?.(err);
    }
  };

  // ---- rename ----
  const [renaming, setRenaming] = useState<RenameState | null>(null);
  const tabRefs = useRef(new Map<string, HTMLElement>());
  const refocusTab = useRef<string | null>(null);

  const startRename = (id: string) => {
    if (readOnly) return;
    const sheet = wb.getSheet(id);
    if (!sheet) return;
    select(id);
    setRenaming({ id, draft: sheet.name, error: null });
  };

  const finishRename = (commit: boolean) => {
    const state = renaming;
    if (!state) return;
    if (!commit) {
      refocusTab.current = state.id;
      setRenaming(null);
      return;
    }
    const sheet = wb.getSheet(state.id);
    const name = state.draft.trim();
    if (!sheet || name === sheet.name) {
      refocusTab.current = state.id;
      setRenaming(null);
      return;
    }
    const error = wb.validateSheetName(name, state.id);
    if (error) {
      setRenaming({ ...state, error });
      return;
    }
    try {
      wb.renameSheet(state.id, name);
    } catch (err) {
      if (!(err instanceof WorkbookError)) throw err;
    }
    refocusTab.current = state.id;
    setRenaming(null);
  };

  useIsomorphicLayoutEffect(() => {
    if (!renaming && refocusTab.current) {
      tabRefs.current.get(refocusTab.current)?.focus();
      refocusTab.current = null;
    }
  }, [renaming]);

  // ---- actions ----
  const addSheet = () => {
    if (readOnly) return;
    const sheet = wb.addSheet();
    if (controlled) onActiveRef.current?.(sheet.id);
  };

  const duplicate = (id: string) => {
    if (readOnly) return;
    wb.duplicateSheet(id);
  };

  const remove = (id: string) => {
    if (readOnly || sheets.length < 2) return;
    const sheet = wb.getSheet(id);
    if (!sheet) return;
    const ok = confirmDelete
      ? confirmDelete(sheet.name)
      : typeof window !== 'undefined' &&
        typeof window.confirm === 'function' &&
        window.confirm(t('confirmDeleteSheet', { name: sheet.name }));
    if (!ok) return;
    wb.removeSheet(id);
  };

  const move = (id: string, delta: number) => {
    if (readOnly) return;
    const at = wb.indexOf(id);
    if (at < 0) return;
    wb.moveSheet(id, at + delta);
    refocusTab.current = id;
  };

  // ---- context menu ----
  const [menu, setMenu] = useState<MenuState | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menu) return;
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus();
    const close = (e: Event) => {
      if (e.type === 'pointerdown' && menuRef.current?.contains(e.target as Node)) return;
      setMenu(null);
    };
    document.addEventListener('pointerdown', close, true);
    window.addEventListener('blur', close);
    return () => {
      document.removeEventListener('pointerdown', close, true);
      window.removeEventListener('blur', close);
    };
  }, [menu]);

  const closeMenu = (refocus = true) => {
    if (menu && refocus) tabRefs.current.get(menu.id)?.focus();
    setMenu(null);
  };

  const onMenuKeyDown = (e: React.KeyboardEvent) => {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? []);
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeMenu();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      items[(at + 1) % items.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      items[(at - 1 + items.length) % items.length]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      items[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      items[items.length - 1]?.focus();
    } else if (e.key === 'Tab') {
      closeMenu(false);
    }
  };

  // ---- drag to reorder ----
  const dragId = useRef<string | null>(null);
  const [drop, setDrop] = useState<number | null>(null);

  const dropIndexFor = (e: React.DragEvent, index: number): number => {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return e.clientX < rect.left + rect.width / 2 ? index : index + 1;
  };

  const endDrag = () => {
    dragId.current = null;
    setDrop(null);
  };

  const onDropOnTab = (e: React.DragEvent, index: number) => {
    const id = dragId.current;
    if (!id || readOnly) return;
    e.preventDefault();
    const insertAt = dropIndexFor(e, index);
    const from = wb.indexOf(id);
    endDrag();
    if (from < 0) return;
    wb.moveSheet(id, insertAt > from ? insertAt - 1 : insertAt);
  };

  // ---- keyboard ----
  const onTabKeyDown = (e: React.KeyboardEvent, sheet: WorkbookSheet, index: number) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    let target: number | null = null;
    if (e.key === 'ArrowRight') target = (index + 1) % sheets.length;
    else if (e.key === 'ArrowLeft') target = (index - 1 + sheets.length) % sheets.length;
    else if (e.key === 'Home') target = 0;
    else if (e.key === 'End') target = sheets.length - 1;
    if (target !== null) {
      e.preventDefault();
      const next = sheets[target];
      select(next.id);
      tabRefs.current.get(next.id)?.focus();
      return;
    }
    if (e.key === 'F2') {
      e.preventDefault();
      startRename(sheet.id);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      select(sheet.id);
    } else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      e.preventDefault();
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      setMenu({ id: sheet.id, x: rect.left, y: rect.top });
    }
  };

  // Ctrl+PageUp and Ctrl+PageDown switch sheets from anywhere inside, even in the grid
  const onRootKeyDownCapture = (e: React.KeyboardEvent) => {
    if (!e.ctrlKey || e.altKey || e.shiftKey) return;
    if (e.key !== 'PageUp' && e.key !== 'PageDown') return;
    if (renaming) return;
    const at = wb.indexOf(activeId);
    const next = sheets[e.key === 'PageUp' ? at - 1 : at + 1];
    e.preventDefault();
    e.stopPropagation();
    if (!next) return;
    select(next.id);
    if ((e.target as HTMLElement).closest('[role="tablist"]')) tabRefs.current.get(next.id)?.focus();
  };

  // ---- keep the active tab in view when there are many ----
  useEffect(() => {
    tabRefs.current.get(activeId)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [activeId]);

  // ---- mount a sheet's grid on first visit and keep it ----
  const visited = useRef(new Set<string>());
  visited.current.add(activeId);
  for (const id of Array.from(visited.current)) if (!sheets.some((s) => s.id === id)) visited.current.delete(id);

  // ---- per-sheet formula wrappers, stable between renders ----
  const extendFor = (id: string) => {
    let map = extenderCache.get(wb);
    if (!map) extenderCache.set(wb, (map = new Map()));
    let fn = map.get(id);
    if (!fn) {
      fn = (base) => createWorkbookFormulaProvider(wb, id, base);
      map.set(id, fn);
    }
    return fn;
  };

  // ---- read-only toggles columns on the shared engines ----
  const appliedColumns = useRef(new WeakMap<object, ColumnDef<Rec>[]>());
  const displayColumns = (sheet: WorkbookSheet): ColumnDef<Rec>[] =>
    withFrozenColumns(readOnly ? readOnlyColumns(sheet.columns) : sheet.columns, sheet.frozenColumns);
  useIsomorphicLayoutEffect(() => {
    for (const sheet of sheets) {
      const wanted = displayColumns(sheet);
      const had = appliedColumns.current.get(sheet.engine) ?? sheet.columns;
      if (had !== wanted) sheet.engine.setColumns(wanted);
      appliedColumns.current.set(sheet.engine, wanted);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheets, readOnly]);

  /** Merges, rules and scales kept with the sheet. A prop of `gridProps` wins. */
  const sheetTools = (sheet: WorkbookSheet): Partial<CobaltGridProps<Rec>> => ({
    ...(gridProps?.mergedCells ? {} : { mergedCells: sheet.merges as CellMerge[], onMergedCellsChange: (merges) => { wb.setSheetTools(sheet.id, { merges }); gridProps?.onMergedCellsChange?.(merges); } }),
    ...(gridProps?.conditionalFormats ? {} : { conditionalFormats: sheet.conditionalFormats as ConditionalFormat[], onConditionalFormatsChange: (params) => { wb.setSheetTools(sheet.id, { conditionalFormats: params.formats }); gridProps?.onConditionalFormatsChange?.(params); } }),
    ...(gridProps?.colourScales ? {} : { colourScales: sheet.colourScales as ColourScale[] }),
  });

  const tabId = (id: string) => `${baseId}-tab-${id}`;
  const panelId = (id: string) => `${baseId}-panel-${id}`;
  const menuSheet = menu ? wb.getSheet(menu.id) : undefined;
  const menuIndex = menu ? wb.indexOf(menu.id) : -1;

  return (
    <div
      className={`cg-vars cg-theme-${theme} cg-wb${className ? ` ${className}` : ''}`}
      style={{ height, ...style }}
      onKeyDownCapture={onRootKeyDownCapture}
    >
      {/* Sheets of another workbook can have the same ids, and a grid keeps the engine it was made with, so they get new grids */}
      <div key={workbookKey(wb)} className="cg-wb-panels">
        {sheets
          .filter((s) => visited.current.has(s.id))
          .map((sheet) => {
            const active = sheet.id === activeId;
            return (
              <div
                key={sheet.id}
                role="tabpanel"
                id={panelId(sheet.id)}
                aria-labelledby={tabId(sheet.id)}
                aria-hidden={active ? undefined : true}
                inert={!active}
                data-active={active ? 'true' : 'false'}
                className="cg-wb-panel"
              >
                <CobaltGrid<Rec>
                  {...(gridProps as Partial<CobaltGridProps<Rec>>)}
                  theme={theme}
                  height="100%"
                  localeText={localeText}
                  engine={sheet.engine}
                  formulaSheet={sheet.formulas}
                  frozenRows={sheet.frozenRows}
                  {...sheetTools(sheet)}
                  columns={displayColumns(sheet)}
                  extendFormulaProvider={extendFor(sheet.id)}
                />
              </div>
            );
          })}
      </div>

      <div className="cg-wb-bar">
        {renaming?.error && (
          <span id={`${baseId}-rename-error`} role="alert" className="cg-wb-error">
            {t(NAME_ERROR_KEY[renaming.error])}
          </span>
        )}
        {!readOnly && (
          <button type="button" className="cg-wb-add" onClick={addSheet} title={t('addSheet')} aria-label={t('addSheet')}>
            <span aria-hidden="true">+</span>
          </button>
        )}
        <div role="tablist" aria-label={t('sheetTabsLabel')} className="cg-wb-tabs">
          {sheets.map((sheet, index) => {
            const selected = sheet.id === activeId;
            const isRenaming = renaming?.id === sheet.id;
            const dropClass =
              drop === index ? ' cg-wb-drop-before' : drop === index + 1 && index === sheets.length - 1 ? ' cg-wb-drop-after' : '';
            return (
              <div
                key={sheet.id}
                ref={(el) => {
                  if (el) tabRefs.current.set(sheet.id, el);
                  else tabRefs.current.delete(sheet.id);
                }}
                role="tab"
                id={tabId(sheet.id)}
                aria-selected={selected}
                aria-controls={visited.current.has(sheet.id) ? panelId(sheet.id) : undefined}
                tabIndex={selected ? 0 : -1}
                className={`cg-wb-tab${selected ? ' cg-wb-tab-active' : ''}${dropClass}`}
                draggable={!readOnly && !isRenaming}
                onClick={() => select(sheet.id)}
                onDoubleClick={() => startRename(sheet.id)}
                onKeyDown={(e) => {
                  if (isRenaming) return;
                  onTabKeyDown(e, sheet, index);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  select(sheet.id);
                  setMenu({ id: sheet.id, x: e.clientX, y: e.clientY });
                }}
                onDragStart={(e) => {
                  dragId.current = sheet.id;
                  e.dataTransfer?.setData('text/plain', sheet.id);
                  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={(e) => {
                  if (!dragId.current || readOnly) return;
                  e.preventDefault();
                  setDrop(dropIndexFor(e, index));
                }}
                onDrop={(e) => onDropOnTab(e, index)}
                onDragEnd={endDrag}
              >
                {isRenaming && renaming ? (
                  <input
                    className="cg-wb-rename"
                    aria-label={t('sheetNameLabel')}
                    aria-invalid={renaming.error ? true : undefined}
                    aria-describedby={renaming.error ? `${baseId}-rename-error` : undefined}
                    value={renaming.draft}
                    maxLength={64}
                    autoFocus
                    ref={selectText}
                    onChange={(e) => setRenaming({ ...renaming, draft: e.target.value, error: null })}
                    onClick={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        finishRename(true);
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        finishRename(false);
                      }
                    }}
                    onBlur={() => {
                      const err = wb.validateSheetName(renaming.draft.trim(), renaming.id);
                      finishRename(err === null);
                    }}
                  />
                ) : (
                  <span className="cg-wb-tab-name">{sheet.name}</span>
                )}
              </div>
            );
          })}
        </div>
        {showFileButtons && (
          <div className="cg-wb-files">
            {!readOnly && (
              <>
                <button type="button" className="cg-wb-file-btn" onClick={() => fileInput.current?.click()}>
                  {t('importWorkbook')}
                </button>
                <input
                  ref={fileInput}
                  type="file"
                  accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  hidden
                  aria-label={t('importWorkbook')}
                  data-testid="cg-wb-file"
                  onChange={onFileChosen}
                />
              </>
            )}
            <button
              type="button"
              className="cg-wb-file-btn"
              onClick={() => downloadBytes(exportXlsx(), `${fileName}.xlsx`)}
            >
              {t('exportWorkbook')}
            </button>
          </div>
        )}
      </div>
      {importError && (
        <div role="alert" className="cg-wb-import-error">
          {t('importWorkbookFailed')}
        </div>
      )}

      {menu && menuSheet && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={t('sheetActions')}
          className="cg-wb-menu"
          style={{ left: menu.x, top: menu.y }}
          onKeyDown={onMenuKeyDown}
        >
          {(
            [
              ['renameSheet', () => startRename(menu.id), readOnly],
              ['duplicateSheet', () => duplicate(menu.id), readOnly],
              ['deleteSheet', () => remove(menu.id), readOnly || sheets.length < 2],
              ['moveSheetLeft', () => move(menu.id, -1), readOnly || menuIndex <= 0],
              ['moveSheetRight', () => move(menu.id, 1), readOnly || menuIndex >= sheets.length - 1],
            ] as Array<[LocaleKey, () => void, boolean]>
          ).map(([key, run, disabled]) => (
            <button
              key={key}
              type="button"
              role="menuitem"
              className="cg-wb-menu-item"
              disabled={disabled}
              onClick={() => {
                setMenu(null);
                run();
              }}
            >
              {t(key)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
