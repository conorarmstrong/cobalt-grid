import { importFileInto, type GridImportOptions, type ImportHost as CoreImportHost } from '@cobalt-grid/core/internal/import-file';
import type { NoticeAction } from './notice.js';
import type { Translate } from './locale.js';

// Reads a file into the grid's rows. A part that loads on the first import. The reading is core's.

export type { GridImportOptions, GridImportResult, ImportFormat, ImportedWorkbook } from '@cobalt-grid/core/internal/import-file';

/** What an import reads from the grid. The grid sets it on each draw. */
export interface ImportHost<T> extends CoreImportHost<T> {
  t: Translate;
  showNotice: (text: string, action?: NoticeAction) => void;
}

/** Reads the file, changes and checks its records, and adds them to the grid in one undo step. */
export const importFile = importFileInto;

/** Imports a file that was dropped, and tells the person how it went. */
export async function importDropped<T>(host: { current: ImportHost<T> }, file: File, options: GridImportOptions<T>): Promise<void> {
  const { showNotice, t: tr } = host.current;
  try {
    const result = await importFile(host, file, options);
    showNotice(
      result.cancelled
        ? tr('importCancelled')
        : tr('importDone', { n: result.imported.toLocaleString() }) + (result.skipped > 0 ? ` ${tr('importSkipped', { n: result.skipped.toLocaleString() })}` : '')
    );
  } catch (e) {
    showNotice(`${tr('importFailed')}: ${e instanceof Error ? e.message : String(e)}`);
  }
}
