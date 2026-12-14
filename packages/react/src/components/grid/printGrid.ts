import { escapeHtml, textPart } from '@cobalt-grid/core/internal';
import type { CobaltGridApi } from '../CobaltGrid.js';
import { chooseExport, type ExportEventParams, type ExportOptions } from './exportSelection.js';
import { createTranslator, type LocaleText } from './locale.js';

const STYLE =
  'body{font:12px/1.4 system-ui,sans-serif;color:#000;margin:16px}h1{font-size:16px;margin:0 0 12px}' +
  'table{border-collapse:collapse;width:100%}th,td{border:1px solid #888;padding:3px 6px;text-align:start;vertical-align:top}' +
  'th{background:#eee}thead{display:table-header-group}tr{break-inside:avoid}@page{margin:12mm}';

/**
 * Prints an HTML table through the browser's print dialog, from a hidden frame so the page itself is
 * not touched. `table` must be escaped HTML, as `exportToHTML` writes it. The page is not changed.
 */
function printTable(table: string, title: string, rtl: boolean): void {
  const dir = rtl ? 'rtl' : 'ltr';
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = 'position:fixed;inset-inline-end:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  const remove = () => frame.remove();
  frame.addEventListener('load', () => {
    const win = frame.contentWindow;
    if (!win) return remove();
    win.addEventListener('afterprint', remove);
    win.focus();
    win.print();
    // A browser that never fires `afterprint` still gets the frame removed
    setTimeout(remove, 60000);
  });
  frame.srcdoc =
    `<!DOCTYPE html><html dir="${dir}"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>` +
    `<style>${STYLE}</style></head><body><h1>${escapeHtml(title)}</h1>${table}</body></html>`;
  document.body.appendChild(frame);
}

/** Options for `printGrid`: what `exportAs` takes to choose rows and columns, and a title. */
export interface PrintOptions extends Pick<ExportOptions, 'rows' | 'columns' | 'processCell' | 'skipRow'> {
  /** Heading above the table. Default is the `exportTitle` text. */
  title?: string;
  /** Text for the default title. */
  localeText?: Partial<LocaleText>;
  /** Called before the print dialog opens. Return `false` to cancel. */
  onBeforeExport?: (params: ExportEventParams) => boolean | void;
  /** Called after the print dialog has been asked for. */
  onAfterExport?: (params: ExportEventParams) => void;
}

/**
 * Opens the browser's print dialog for the rows and columns a grid shows, as a plain table, and
 * writes no file. Pass the grid's `apiRef.current`. Needs a browser.
 */
export async function printGrid<T>(api: Pick<CobaltGridApi<T>, 'engine'>, options: PrintOptions = {}): Promise<void> {
  // The rows of a filter or sort that has not been applied yet are not the rows to print
  if (api.engine.isLoadingParts() || api.engine.getPartError()) await api.engine.ready();
  const text = await textPart.load();
  const { rows, columns } = chooseExport(api.engine.getState(), options);
  const started = text.startExport('print', options, rows, columns, 'print', options);
  if (!started) return;
  const title = options.title ?? createTranslator(options.localeText)('exportTitle');
  printTable(text.exportToHTML(started.rows, started.columns), title, document.documentElement.dir === 'rtl');
  started.finish();
}
