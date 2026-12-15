import type React from 'react';
import type { ColumnDef, ConditionalFormat, ColumnKey, RowId } from '@cobalt-grid/core';
import type { Translate } from './locale.js';

// The props of the note editor and the rule list, which load with the `sheet` part

export interface SheetDialogsProps {
  dialog: { kind: 'note'; rowId: RowId; colKey: ColumnKey; text: string; x: number; y: number } | { kind: 'formats'; colKey: ColumnKey | null; x: number; y: number };
  columns: ColumnDef<unknown>[];
  formats: ConditionalFormat[];
  setFormats: (next: ConditionalFormat[]) => void;
  setNote: (rowId: RowId, colKey: ColumnKey, text: string | null) => void;
  close: () => void;
  t: Translate;
  dir: 'ltr' | 'rtl';
  themeClass: string;
  themeStyle?: React.CSSProperties;
  returnFocus: () => void;
}
