import { addDefaultLocale, type LocaleKey } from '../locale.js';
import type { PartCx } from './host.js';

// The default English text of the lazy parts, under the keys the React grid uses, so a React language pack passed as `localeText` fills them.
// A part adds its words to the default text as it loads, so none of this is in the first load.
const TEXT = {
  noteLabel: 'Cell note',
  noteAdd: 'Add note',
  noteEdit: 'Edit note',
  noteDelete: 'Delete note',
  noteSave: 'Save',
  noteCancel: 'Cancel',
  mergeCells: 'Merge cells',
  unmergeCells: 'Unmerge cells',
  clearFilters: 'Clear filters',
  clearSort: 'Clear sort',
  autosizeAll: 'Autosize all columns',
  exportXlsx: 'Excel (.xlsx)',
  exportCsv: 'CSV (.csv)',
  popupLabel: 'Details',
  voiceStart: 'Start voice input',
  voiceStop: 'Stop voice input',
  voiceListening: 'Listening',
  voiceUnavailable: 'Voice input is not available in this browser',
  askLabel: 'Ask in plain words',
  askPlaceholder: 'Describe a filter in plain words',
  askRun: 'Apply',
  askWorking: 'Working',
  askApplied: 'Applied: {summary}',
  askFailed: 'Could not apply that: {message}',
  chatUndo: 'Undo',
} as const;

addDefaultLocale(TEXT as unknown as Partial<Record<LocaleKey, string>>);

/** The words of a part, in the grid's language where a pack or `localeText` has them */
export const tx = (cx: PartCx, key: keyof typeof TEXT, vars?: Record<string, string | number>): string => (cx.ctx.t as (key: string, vars?: Record<string, string | number>) => string)(key, vars);
